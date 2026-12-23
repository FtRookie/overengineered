import { Debris, ReplicatedStorage } from "@rbxts/services";
import { EffectBase } from "shared/effects/EffectBase";
import type { EffectCreator } from "shared/effects/EffectBase";

type Args = {
	readonly part: BasePart;
};
/** What a light knock to a player's limb shows in place of sparks */
@injectable
export class SweatEffect extends EffectBase<Args> {
	constructor(@inject creator: EffectCreator) {
		super(creator, "sweat_effect");
	}

	override justRun({ part }: Args): void {
		if (!part || !this.shown) return;

		const sweat = ReplicatedStorage.Assets.Effects.Sweat.Clone();
		sweat.Parent = part;
		// destroying an emitter removes its drops, so it stops emitting first and goes once the last has fallen
		task.delay(0.3, () => (sweat.Enabled = false));
		Debris.AddItem(sweat, 0.3 + sweat.Lifetime.Max);
	}
}
