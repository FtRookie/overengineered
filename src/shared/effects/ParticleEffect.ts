import { Workspace } from "@rbxts/services";
import { BlockManager } from "shared/building/BlockManager";
import { EffectBase } from "shared/effects/EffectBase";
import type { EffectCreator } from "shared/effects/EffectBase";

type Args = {
	readonly particle: ParticleEmitter;
	readonly isEnabled?: boolean;
	readonly acceleration?: Vector3;
	readonly scale?: number;
	/**
	 * Absolute, not a factor on the current value: a caller sending this every update would otherwise compound
	 * it. Deliberately separate from `scale`, which callers mean differently — a rocket scales by block size,
	 * an extinguisher by blast radius, and only the first of those wants a longer-lived particle.
	 */
	readonly lifetime?: NumberRange;
	readonly color?: Color3;
	readonly colorSequence?: ColorSequence;
	/** Seconds after which each client disables the particle itself, so the effect does not wait on a second, droppable send */
	readonly duration?: number;
};
/** Whether an emitter an effect has set would be running with the setting on */
const RUNNING = "effectRunning";
const setRunning = (particle: ParticleEmitter, running: boolean, shown: boolean) => {
	if (particle.GetAttribute(RUNNING) !== running) particle.SetAttribute(RUNNING, running);
	particle.Enabled = running && shown;
};

@injectable
export class ParticleEffect extends EffectBase<Args> {
	static instance?: ParticleEffect;

	constructor(@inject creator: EffectCreator) {
		super(creator, "particle_effect");
		ParticleEffect.instance = this;
	}

	/** @client Also applies to the emitters already running, which are sent nothing while they stay on */
	setShown(shown: boolean): void {
		if (shown === this.shown) return;

		this.shown = shown;
		for (const particle of Workspace.WaitForChild("Plots").GetDescendants()) {
			if (!particle.IsA("ParticleEmitter")) continue;

			const running = particle.GetAttribute(RUNNING);
			if (running !== undefined) particle.Enabled = shown && running === true;
		}
	}

	override justRun({
		particle,
		isEnabled,
		acceleration,
		color,
		scale,
		lifetime,
		colorSequence,
		duration,
	}: Args): void {
		if (!particle || !particle.Parent) return;

		const part = particle.Parent;
		if (!BlockManager.isActiveBlockPart(part)) return;

		if (scale) {
			particle.Size = new NumberSequence(
				particle.Size.Keypoints.map((k) => new NumberSequenceKeypoint(k.Time, k.Value * scale, k.Envelope)),
			);
		}

		if (lifetime) particle.Lifetime = lifetime;
		// callers also switch the emitter on themselves just before sending, so it is switched off here
		const running = isEnabled ?? (particle.Enabled || particle.GetAttribute(RUNNING) === true);
		setRunning(particle, running, this.shown);
		if (acceleration !== undefined) particle.Acceleration = acceleration;
		if (color) particle.Color = new ColorSequence(color);
		if (colorSequence) particle.Color = colorSequence;

		if (duration === undefined) return;
		task.delay(duration, () => {
			if (particle.Parent) setRunning(particle, false, this.shown);
		});
	}
}
