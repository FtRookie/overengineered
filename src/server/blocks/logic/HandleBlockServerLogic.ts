import { t } from "engine/shared/t";
import { ServerBlockLogic } from "server/blocks/ServerBlockLogic";
import { BlockManager } from "shared/building/BlockManager";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { HandleBlockLogic } from "shared/blocks/blocks/HandleBlock";

type Grab = { readonly pivot: CFrame; readonly point: Vector3; readonly distance: number };

@injectable
export class HandleBlockServerLogic extends ServerBlockLogic<typeof HandleBlockLogic> {
	private readonly following = new Set<DragDetector>();

	constructor(logic: typeof HandleBlockLogic, @inject playModeController: PlayModeController) {
		super(logic, playModeController);

		logic.events.update.invoked.Connect((player, args) => {
			t.typeCheckWithThrow(args, logic.updateType);
			const { block, enabled, shared, dragMode, response, torque } = args;
			if (!this.isValidBlock(block, player)) return;
			const detector = block.Main.DragDetector;
			detector.Enabled = enabled;
			// the follow drag style is a function set here, so its drags have to be processed on the server
			detector.RunLocally = shared && dragMode !== "follow"; // some weirdness
			detector.DragStyle = logic.enumToDragStyle[dragMode];
			detector.Responsiveness = response;
			if (dragMode === "follow") this.follow(detector, block.Main);
			if (!shared) {
				detector.PermissionPolicy = Enum.DragDetectorPermissionPolicy.Scriptable;
				detector.SetPermissionPolicyFunction((p: Player) => p === player); // Set only for self
			}
			if (shared) {
				detector.PermissionPolicy = Enum.DragDetectorPermissionPolicy.Everybody;
				detector.SetPermissionPolicyFunction(() => true); // Might be redundant
			}

			const scalev = BlockManager.getBlockDataByBlockModel(block).scale ?? Vector3.one;
			const scale = math.max(1, scalev.X * scalev.Y * scalev.Z);
			detector.MaxTorque = torque * scale;
		});
	}

	/** Keeps the grabbed point on the cursor ray at the distance it was grabbed from, so the build moves with the player */
	private follow(detector: DragDetector, part: BasePart) {
		if (this.following.has(detector)) return;
		this.following.add(detector);

		let grab: Grab | undefined;
		const connections = [
			detector.DragStart.Connect((_, ray, _view, hit) => {
				grab = {
					pivot: part.GetPivot(),
					point: hit.Position,
					distance: hit.Position.sub(ray.Origin).Magnitude,
				};
			}),
			detector.DragEnd.Connect(() => (grab = undefined)),
		];
		// returning nothing leaves the build where it is
		detector.SetDragStyleFunction((ray: Ray) => {
			if (!grab) return;

			const point = ray.Origin.add(ray.Direction.Unit.mul(grab.distance));
			return grab.pivot.add(point.sub(grab.point));
		});
		detector.Destroying.Connect(() => {
			for (const connection of connections) connection.Disconnect();
			this.following.delete(detector);
		});
	}
}
