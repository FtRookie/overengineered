import { Debris } from "@rbxts/services";
import { EffectBase } from "shared/effects/EffectBase";
import { ReplicatedAssets } from "shared/ReplicatedAssets";
import { Sound } from "shared/Sound";
import type { EffectCreator } from "shared/effects/EffectBase";

type Args = {
	readonly part: BasePart; // the muzzle, or what is left of the gun
};
type GunJamAsset = Folder & { readonly Smoke: ParticleEmitter; readonly Click: Sound };

const smokeSeconds = 2;

/** A gun that overheats: smoke out of its muzzle for a moment and the click of a trigger that fires nothing */
@injectable
export class GunJamEffect extends EffectBase<Args> {
	static instance?: GunJamEffect;

	constructor(@inject creator: EffectCreator) {
		super(creator, "gun_jam_effect", "RemoteEvent");
		GunJamEffect.instance = this;
	}

	override justRun({ part }: Args): void {
		if (!part) return;

		this.click(part);
		if (!this.shown) return;

		const smoke = this.asset().Smoke.Clone();
		smoke.Parent = part;
		smoke.Enabled = true;
		task.delay(smokeSeconds, () => (smoke.Enabled = false));
		Debris.AddItem(smoke, smokeSeconds + smoke.Lifetime.Max);
	}

	/** Only the click, and for this player alone */
	click(part: BasePart) {
		const sound = Sound.cloneRouted(this.asset().Click);
		sound.Parent = part;
		sound.Play();
		Debris.AddItem(sound, Sound.unloadedLifetime);
	}

	private asset() {
		return ReplicatedAssets.waitForAsset<GunJamAsset>("Effects", "GunJam");
	}
}
