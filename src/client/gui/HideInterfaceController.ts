import { ReplicatedStorage, StarterGui, UserInputService } from "@rbxts/services";
import { customChatOpen } from "client/controller/ChatWindowController";
import { Anim } from "client/gui/Anim";
import { FloatingWindow } from "client/gui/FloatingWindow";
import { Cutscene } from "client/scene/Cutscene";
import { ButtonControl } from "engine/client/gui/Button";
import { Interface } from "engine/client/gui/Interface";
import { Keybinds, touchButtonsVisible } from "engine/client/Keybinds";
import { OverlayValueStorage } from "engine/shared/component/OverlayValueStorage";
import { HostedService } from "engine/shared/di/HostedService";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import type { MainScreenLayout } from "client/gui/MainScreenLayout";
import type { SharedPlots } from "shared/building/SharedPlots";

const hideInterfaceKeybind = Keybinds.registerDefinition(
	"interface_hide",
	["Interface", "Hide interface"],
	[
		["LeftShift", "G"],
		["RightShift", "G"],
	],
);

@injectable
export class HideInterfaceController extends HostedService {
	// The player's own hide toggle
	readonly visible = new ObservableValue(true);
	// Whether the HUD (main screens, floating windows, touch buttons) shows: the player's toggle and every other
	// owner that hides it (an open Ponder) each hold a key, so one closing never undoes another's hide
	readonly hud = OverlayValueStorage.bool();

	private readonly hudGuis = [Interface.getUnscaled(), Interface.getInterface()] as const;
	private currentUnhideScreen?: ScreenGui;

	constructor(@inject mainScreen: MainScreenLayout, @inject plots: SharedPlots, @inject keybinds: Keybinds) {
		super();

		this.hud.and("player", this.visible);
		this.event.subscribeObservable(
			this.hud,
			(shown) => {
				for (const ui of this.hudGuis) {
					ui.Enabled = shown;
				}

				FloatingWindow.interfaceVisible.set(shown);
				touchButtonsVisible.set(shown);
			},
			true,
		);

		this.event.subscribeObservable(this.visible, (visible) => {
			if (visible) {
				this.currentUnhideScreen?.Destroy();
				this.currentUnhideScreen = undefined;
			}
		});

		this.event.subscribeRegistration(() =>
			keybinds.fromDefinition(hideInterfaceKeybind).onDown(() => {
				if (UserInputService.GetFocusedTextBox() || Cutscene.isPlaying) return "Pass";

				this.visible.toggle();
				return "Sink";
			}),
		);

		this.visible.subscribe((visible) => {
			// the popup layer is only ever hidden by the player: a Ponder lives in it
			Interface.getPopupUI().Enabled = visible;

			// Hide core gui (excluding backpack)
			StarterGui.SetCoreGuiEnabled(Enum.CoreGuiType.All, visible);
			StarterGui.SetCoreGuiEnabled(Enum.CoreGuiType.Backpack, false);
			if (customChatOpen.get()) StarterGui.SetCoreGuiEnabled(Enum.CoreGuiType.Chat, false);

			// Plot owner gui hide
			plots.plots.forEach((plot) => {
				const ownerGui = plot.instance.FindFirstChild(ReplicatedStorage.Assets.Guis.PlotOwnerGui.Name) as
					BillboardGui | undefined;
				if (ownerGui) {
					ownerGui.Enabled = visible;
				}
			});
		});

		const hideButton = this.parentGui(mainScreen.addTopRightButton("Hide", 18887954146, "Hide interface"));
		this.parent(
			new ButtonControl(hideButton.instance, () => {
				this.currentUnhideScreen = this.createUnhideGui(hideButton.instance);
				this.visible.set(false);
			}),
		);
	}

	private createUnhideGui(button: GuiButton): ScreenGui {
		const [screen, ghost] = Anim.createScreenForAnimating(button);
		ghost.Transparency = 0.8;

		new ButtonControl(ghost, () => this.visible.set(true)).enable();
		return screen;
	}
}
