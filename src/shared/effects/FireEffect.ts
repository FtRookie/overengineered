import { ReplicatedStorage, TweenService } from "@rbxts/services";
import { EffectBase } from "shared/effects/EffectBase";
import { Sound } from "shared/Sound";
import type { EffectCreator } from "shared/effects/EffectBase";

type Args = {
	readonly part: BasePart;
	readonly extinguish?: boolean;
};

const NATURAL_FADE_SEC = 25;

function startFade(obj: Instance, goal: { [key: string]: unknown }): void {
	const natural = TweenService.Create(obj, new TweenInfo(NATURAL_FADE_SEC, Enum.EasingStyle.Linear), goal);
	natural.Play();

	natural.Completed.Connect((status) => {
		if (status === Enum.PlaybackState.Completed) obj.Destroy();
	});

	// Extinguishing — instant kill, no fade.
	const conn = obj.GetAttributeChangedSignal("_FireExtinguishing").Connect(() => {
		if (obj.GetAttribute("_FireExtinguishing") !== true) return;
		conn.Disconnect();
		natural.Cancel();
		obj.Destroy();
	});
}

@injectable
export class FireEffect extends EffectBase<Args> {
	static instance?: FireEffect;
	static readonly fadeSeconds = NATURAL_FADE_SEC;

	constructor(@inject creator: EffectCreator) {
		super(creator, "effect_fire");
		FireEffect.instance = this;
	}

	override justRun({ part, extinguish }: Args): void {
		if (!part) return;

		if (extinguish) {
			for (const c of part.GetDescendants()) {
				if (c.GetAttribute("_FireEffect") === true) c.SetAttribute("_FireExtinguishing", true);
			}
			return;
		}

		// Anchored parts can't burn — no movement, no destruction, visual is pointless.
		if (part.Anchored) return;

		for (const value of ReplicatedStorage.Assets.Effects.Fire.GetChildren()) {
			// one fire in four is heard
			if (value.IsA("Sound") && math.random(1, 4) !== 1) continue;

			const obj = Sound.cloneRouted(value);
			obj.SetAttribute("_FireEffect", true);
			// hidden, not left out: heat seekers find fires by what is parented here
			if (!this.shown && (obj.IsA("ParticleEmitter") || obj.IsA("PointLight"))) obj.Enabled = false;
			obj.Parent = part;

			let goal: { [key: string]: unknown };
			if (obj.IsA("ParticleEmitter")) goal = { Rate: 0 };
			else if (obj.IsA("PointLight")) goal = { Brightness: 0 };
			else if (obj.IsA("Sound")) {
				obj.Play();
				goal = { Volume: 0 };
			} else continue;

			startFade(obj, goal);
		}
	}

	extinguish(part: BasePart) {
		this.send(part, { part, extinguish: true });
	}
}
