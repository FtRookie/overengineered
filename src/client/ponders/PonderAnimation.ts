import type { SceneRunner } from "client/scene/SceneRunner";
import type { Component } from "engine/shared/component/Component";

/**
 * How a block arrives in a ponder: `apply` poses the model, already at its final placement `final`, for an eased
 * progress from 0 (just appearing) to 1 (in place), over `duration` seconds of the ponder's clock.
 */
export type PonderAnimation = {
	readonly duration: number;
	readonly style?: Enum.EasingStyle;
	readonly direction?: Enum.EasingDirection;
	readonly begin: (model: Model, final: CFrame) => (alpha: number) => void;
};

type Faded = { readonly transparency: number; readonly set: (transparency: number) => void };
const transparencies = (instance: Instance): Faded[] => {
	if (instance.IsA("BasePart") || instance.IsA("Decal") || instance.IsA("UIStroke")) {
		const target = instance;
		return [{ transparency: target.Transparency, set: (t) => (target.Transparency = t) }];
	}
	if (!instance.IsA("GuiObject")) return [];

	const gui = instance;
	const result: Faded[] = [
		{ transparency: gui.BackgroundTransparency, set: (t) => (gui.BackgroundTransparency = t) },
	];
	if (gui.IsA("TextLabel") || gui.IsA("TextButton") || gui.IsA("TextBox")) {
		result.push({ transparency: gui.TextTransparency, set: (t) => (gui.TextTransparency = t) });
		result.push({ transparency: gui.TextStrokeTransparency, set: (t) => (gui.TextStrokeTransparency = t) });
	}
	if (gui.IsA("ImageLabel") || gui.IsA("ImageButton")) {
		result.push({ transparency: gui.ImageTransparency, set: (t) => (gui.ImageTransparency = t) });
	}
	return result;
};

/** Every visible part, decal and GUI element, with the transparency it ends at; a fully transparent one stays hidden throughout */
const visibleParts = (model: Model) =>
	model
		.GetDescendants()
		.flatmap(transparencies)
		.filter((f) => f.transparency < 1);
const setFade = (parts: ReturnType<typeof visibleParts>, alpha: number) => {
	for (const { transparency, set } of parts) {
		set(transparency + (1 - transparency) * (1 - alpha));
	}
};

export namespace PonderAnimation {
	/** Fades in where it stands */
	export const fade: PonderAnimation = {
		duration: 0.3,
		begin: (model) => {
			const parts = visibleParts(model);
			return (alpha) => setFade(parts, alpha);
		},
	};

	/** Falls from the sky into place, fading in as it falls */
	export const drop: PonderAnimation = {
		duration: 0.6,
		direction: Enum.EasingDirection.InOut,
		style: Enum.EasingStyle.Sine,
		begin: (model, final) => {
			const parts = visibleParts(model);
			const height = 12;
			return (alpha) => {
				model.PivotTo(final.add(new Vector3(0, height * (1 - alpha), 0)));
				setFade(parts, alpha);
			};
		},
	};

	/**
	 * Plays `animation` on `model`, which is at its final placement, on the runner's clock and owned by `scope`,
	 * after `delay` seconds hidden at its start; `finished` runs once the model is in place
	 */
	export function play(
		runner: SceneRunner,
		scope: Component,
		model: Model,
		animation: PonderAnimation,
		finished?: () => void,
		delay = 0,
	) {
		const apply = animation.begin(model, model.GetPivot());
		const start = () =>
			runner.tween(scope, animation.duration, apply, animation.style, animation.direction, finished);
		if (delay <= 0) return start();

		apply(0);
		runner.tween(scope, delay, () => {}, undefined, undefined, start);
	}
}
