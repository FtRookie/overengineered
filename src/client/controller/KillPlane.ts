import { MergedShapes } from "client/blocks/MergedShapes";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { BlockDamageController } from "engine/shared/BlockDamageController";
import { RemoteEvents } from "shared/RemoteEvents";
import { CustomDebrisService } from "shared/service/CustomDebrisService";
import { TagUtils } from "shared/utils/TagUtils";

export const initKillPlane = (instance: BasePart, onTouch?: (part: BasePart) => void): SignalConnection => {
	return instance.Touched.Connect((part) => {
		if (part.HasTag(TagUtils.allTags.OBSTACLEPROOF_MATERIAL)) return;
		// the real blocks touch it once they are back
		if (MergedShapes.release(part)) return;

		let parent: Instance = part;
		while (true as boolean) {
			if (parent.FindFirstChild("Humanoid")) {
				const human = parent.WaitForChild("Humanoid") as Humanoid | undefined;
				// Characters are now composed of Damageables, route damage through DamageController
				if (human && human === LocalPlayer.humanoid.get()) {
					BlockDamageController.instance?.applyDamage(part, { impactDamage: human.MaxHealth * 0.1 });
				}

				return;
			}

			const nextparent = parent.Parent;
			if (!nextparent) break;

			parent = nextparent;
		}

		part.BreakJoints();
		CustomDebrisService.set(part, math.random(20, 60));

		onTouch?.(part);
	});
};
export const initLavaKillPlane = (instance: BasePart, onTouch?: (part: BasePart) => void): SignalConnection => {
	return initKillPlane(instance, (part) => {
		if (part.HasTag(TagUtils.allTags.LAVAPROOF_MATERIAL)) return;

		RemoteEvents.Burn.send([part]);
		part.AssemblyLinearVelocity = part.AssemblyLinearVelocity.add(
			new Vector3(math.random() * 18 - 6, 25, math.random() * 18 - 6),
		);

		onTouch?.(part);
	});
};
