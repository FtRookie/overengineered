import { ServiceIntegrityChecker } from "client/integrity/ServiceIntegrityChecker";
import { AutoUIScaledComponent } from "engine/client/gui/AutoUIScaledControl";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { Colors } from "engine/shared/Colors";
import { ComponentChildren } from "engine/shared/component/ComponentChildren";
import { InstanceComponent } from "engine/shared/component/InstanceComponent";
import { OverlayValueStorage } from "engine/shared/component/OverlayValueStorage";
import { HostedService } from "engine/shared/di/HostedService";
import { Element } from "engine/shared/Element";
import { EventHandler } from "engine/shared/event/EventHandler";
import type { BlurController } from "client/controller/BlurController";
import type { ReadonlyObservableValue } from "engine/shared/event/ObservableValue";

/** The smallest scale of a window: most text in them is 18 to 24, which this leaves at 12 to 17 pixels */
const MIN_SCALE = 0.7;
/** How much of the screen's width or height a window may take up */
const FILLED = 0.98;

export type { Popup };
class Popup extends InstanceComponent<ScreenGui> {
	readonly bg?: Control;

	/** `backdrop` false skips the dimmed background and the blur, for a popup that shows the world itself */
	constructor(
		readonly control: InstanceComponent<GuiObject>,
		readonly backdrop = true,
	) {
		const gui = Element.create("ScreenGui", { Name: `popup_${control.instance.Name}`, IgnoreGuiInset: true });
		ServiceIntegrityChecker.whitelistInstance(gui);

		super(gui);

		this.parentGui(control);
		// a full-screen window says by its FitWidth and FitHeight attributes how much room its parts need; one that says
		// nothing keeps the interface's scale
		const window = control.instance;
		const width = (window.GetAttribute("FitWidth") as number | undefined) ?? window.Size.X.Offset;
		const height = (window.GetAttribute("FitHeight") as number | undefined) ?? window.Size.Y.Offset;
		const scaled = this.getComponent(AutoUIScaledComponent);
		if (width > 0) scaled.keepReadable(MIN_SCALE, () => new Vector2(width, height).div(FILLED));

		control.onDisable(() => this.disable());
		control.onDestroy(() => this.destroy());
		if (!backdrop) return;

		const bg = this.parent(
			new Control(
				Element.create("Frame", {
					Size: new UDim2(1, 0, 1, 0),
					BackgroundColor3: Colors.black,
					ZIndex: -9999,
				}),
			),
		);
		this.bg = bg;

		const visible = control.visibilityComponent().visible;
		bg.valuesComponent()
			.get("BackgroundTransparency")
			.addBasicTransform()
			.addChildOverlay(visible.createBased((enabled) => (enabled ? 0.5 : 1)));
		bg.valuesComponent() //
			.get("Active")
			.addChildOverlay(visible);

		control //
			.visibilityComponent()
			.addWaitForTransform(bg.valuesComponent().get("BackgroundTransparency"));

		this.onInject((di) => {
			const blur = di.resolve<BlurController>();
			this.event.subscribeDestroyable(
				blur.blur.addChildOverlay(visible.createBased((visible) => (visible ? 12 : undefined))),
			);
		});
	}
}

@injectable
export class PopupController extends HostedService {
	private readonly _isShown;
	readonly isShown: ReadonlyObservableValue<boolean>;
	/** Like `isShown`, but counting only the popups with a backdrop, which are the ones that blur the world */
	private readonly isBlurred;
	private readonly children;
	readonly screen: ScreenGui;

	constructor(@inject blur: BlurController) {
		super();
		this.screen = Interface.getPopupUI();

		this.children = this.parent(new ComponentChildren<Popup>()) //
			.withParentInstance(this.screen);

		this._isShown = OverlayValueStorage.bool();
		this.isBlurred = OverlayValueStorage.bool();
		{
			const visible = (c: Popup) => c.control.visibilityComponent().visible.get();
			// the last opened visible popup is the one on top, and the one gamepad focus belongs to
			let top: Popup | undefined;
			const updateVisibility = () => {
				const children = this.children.children.get();
				this._isShown.and(undefined, children.any(visible));
				this.isBlurred.and(
					undefined,
					children.any((c) => c.backdrop && visible(c)),
				);

				const shown = children.filter(visible);
				const nextTop = shown[shown.size() - 1];
				if (nextTop === top) return;

				top = nextTop;
				top?.control.event.refocusGamepad();
			};

			const eh = new EventHandler();
			this.onDisable(() => eh.unsubscribeAll());
			this.event.subscribeObservable(this.children.children, (items) => {
				eh.unsubscribeAll();

				for (const item of items) {
					const sub = item.control.visibilityComponent().visible.subscribe(updateVisibility);
					eh.register(sub);
				}

				updateVisibility();
			});
		}

		this.isShown = this._isShown;
		this.event.subscribeDestroyable(
			blur.blur.addChildOverlay(this.isBlurred.createBased((visible) => (visible ? 12 : undefined))),
		);

		const controls = LocalPlayer.getPlayerModule().GetControls();
		this.event.subscribeObservable(
			this.isShown,
			(shown) => {
				if (shown) controls.Disable();
				else controls.Enable();
			},
			true,
		);
	}

	/** The open popups' controls, in the order they were opened */
	getShown(): readonly InstanceComponent<GuiObject>[] {
		return this.children.getAll().map((c) => c.control);
	}

	showPopup(control: InstanceComponent<GuiObject>): Popup {
		return this.children.add(PopupController.justCreatePopup(control));
	}

	/** Shows `control` as the only popup: the others close now. One opened later, such as an alert, shows over it */
	showExclusivePopup(control: InstanceComponent<GuiObject>, backdrop = true): Popup {
		const popup = this.children.add(new Popup(control, backdrop));
		for (const other of this.children.getAll()) {
			if (other === popup || !other.control.isEnabled()) continue;
			other.control.hideThenDestroy();
		}

		return popup;
	}

	static justCreatePopup(control: InstanceComponent<GuiObject>): Popup {
		return new Popup(control);
	}
}
