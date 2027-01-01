import { Component } from "engine/shared/component/Component";
import { InstanceComponent } from "engine/shared/component/InstanceComponent";
import { Transforms } from "engine/shared/component/Transforms";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import type { ReadonlyObservableValue } from "engine/shared/event/ObservableValue";

const globalScale = new ObservableValue<number>(1);
export class AutoUIScaledControl extends InstanceComponent<GuiObject | ScreenGui> {
	static initializeGlobalScale(scale: ReadonlyObservableValue<number>) {
		scale.subscribe((sc) => {
			Transforms.create() //
				.transformObservable(globalScale, sc, Transforms.quadOut02)
				.run(globalScale, true);
		}, true);
		scale.subscribe((scale) => $trace("GUI scaling set to", scale));
	}

	private readonly scale;

	constructor(instance: GuiObject | ScreenGui) {
		super(instance);
		this.scale = this.getComponent(AutoUIScaledComponent);
	}

	getScale() {
		return this.scale.getScale();
	}
}

export class AutoUIScaledComponent extends Component {
	private readonly uiscale: UIScale;
	private readonly update: () => void;
	private readable?: { readonly scale: number; readonly fit: () => Vector2 };

	constructor(parent: InstanceComponent<GuiObject | ScreenGui>) {
		super();

		const instance = parent.instance;
		let uiscale = instance.FindFirstChild("UIScale") as UIScale | undefined;
		if (!uiscale) {
			uiscale = new Instance("UIScale");
			uiscale.Parent = instance;
		}
		this.uiscale = uiscale;

		const findScreen = (instance: Instance): ScreenGui => {
			if (instance.IsA("ScreenGui")) return instance;

			const parent = instance.Parent;
			if (!parent) throw "Could not find screeen";

			return findScreen(parent);
		};
		const screen = findScreen(instance);

		const update = (this.update = () => {
			const asize = screen.AbsoluteSize;
			const mult = globalScale.get();
			const scale = math.min((asize.Y / 1080) * mult, 9999999);
			if (!this.readable) {
				uiscale.Scale = scale;
				return;
			}

			const fit = this.readable.fit();
			const most = math.min(asize.X / math.max(fit.X, 1), asize.Y / math.max(fit.Y, 1));
			uiscale.Scale = math.min(math.max(scale, this.readable.scale * math.min(mult, 1)), most);
		});

		this.event.subscribeObservable(this.event.readonlyObservableFromInstanceParam(screen, "AbsoluteSize"), update);
		this.event.subscribeObservable(globalScale, update);
		this.onEnable(update);
	}

	getScale() {
		return this.uiscale.Scale;
	}

	/** Keeps the scale from going under `scale` on a small screen, and what is `fit` large at scale 1 on the screen */
	keepReadable(scale: number, fit: () => Vector2) {
		this.readable = { scale, fit };
		this.update();
	}
}
