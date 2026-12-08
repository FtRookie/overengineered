import { Instances } from "engine/shared/fixes/Instances";
import { ServerBlockLogic } from "server/blocks/ServerBlockLogic";
import { ServerPartUtils } from "server/plots/ServerPartUtils";
import { BlockManager } from "shared/building/BlockManager";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { PropellantBlockLogic } from "shared/blocks/blocks/grouped/PropellantBlocks";

// for the sender to run a physics step between the handoff and the destroy reaching it
const heldPushSec = 0.25;

const isOwnable = (part: BasePart) => {
	const [ownable] = part.CanSetNetworkOwnership();
	return ownable;
};

@injectable
export class PropellantBlockServerLogic extends ServerBlockLogic<typeof PropellantBlockLogic> {
	constructor(logic: typeof PropellantBlockLogic, @inject playModeController: PlayModeController) {
		super(logic, playModeController);

		// Middleware rather than the synchronizer's own callback: that one only ever runs on clients, and
		// breaking the weld, handing over the halves and destroying them are all server-authoritative. The
		// push is the sender's, in Logic's `propel`.
		// Block validity and ownership are already covered by the global middleware.
		logic.events.replicate.addServerMiddleware((invoker, arg) => {
			const { block, willDisintegrate, force, symmetric } = arg;

			const top = block.FindFirstChild("Top") as BasePart | undefined;
			const bottom = block.FindFirstChild("Bottom") as BasePart | undefined;

			// read before the weld goes
			const wasAnchored = top !== undefined && !isOwnable(top);
			const before = top?.AssemblyLinearVelocity ?? Vector3.zero;

			Instances.findChild(block, "ColBox", "WeldTop")?.Destroy();

			const scale = BlockManager.manager.scale.get(block) ?? Vector3.one;
			const impulse = math.max(1, scale.X * scale.Y * scale.Z) * force;
			const share = symmetric ? impulse / 2 : impulse;

			// a half still welded to an anchored part did not move
			if (top && isOwnable(top)) {
				ServerPartUtils.recordRelease(top, before.add(top.CFrame.UpVector.mul(share / top.AssemblyMass)));
			}
			if (bottom && isOwnable(bottom)) {
				const kick = symmetric ? bottom.CFrame.UpVector.mul(share / bottom.AssemblyMass) : Vector3.zero;
				ServerPartUtils.recordRelease(bottom, before.add(kick));
			}

			// before the destroy: an assembly that is never handed over freezes in place instead of replicating
			if (invoker && invoker.Parent) {
				for (const d of [top, bottom]) {
					// the engine's own answer, not an anchored check: it rejects parts welded to an anchored
					// part too, so an assembly root read here also rejects a half that the weld break frees
					if (!d || !isOwnable(d)) continue;
					d.SetNetworkOwner(invoker);
				}

				// the sender's local velocity pins only come down once ownership is theirs
				logic.propel2c.send(invoker, { block });
			}

			if (willDisintegrate) {
				const destroy = () => {
					top?.Destroy();
					bottom?.Destroy();
				};

				// the sender's push on a half freed from an anchored assembly lands at the handoff, and goes
				// to whatever is left of the assembly if the half is gone by then
				if (wasAnchored) task.delay(heldPushSec, destroy);
				else destroy();
			}

			return { success: true, value: arg };
		});
	}
}
