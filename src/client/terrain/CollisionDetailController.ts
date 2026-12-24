import { CollectionService, Players, Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { PerspectiveService } from "shared/PerspectiveService";

const Detail = {
	interval: 0.2,
	/** Tiles out from the character's tile that always use the detailed collision: 1 makes a 3x3 block */
	around: 1,
	/** Seconds of travel ahead whose tiles are switched to the detailed collision */
	lookahead: 2.5,
	/** Seconds a tile stays detailed after it stops being wanted, so turning back does not switch it again */
	hold: 3,
} as const;

type DetailTile = {
	readonly part: BasePart;
	readonly center: Vector2;
	readonly half: number;
	readonly replaces: readonly string[];
	readonly coarse: BasePart[];
	wantedAt: number;
	active: boolean;
};

const setActive = (tile: DetailTile, active: boolean) => {
	tile.active = active;
	tile.part.CanCollide = active;

	if (active) {
		const mesh = Workspace.FindFirstChild("IslandMesh");
		for (const name of tile.replaces) {
			const coarse = mesh?.FindFirstChild(name, true);
			if (coarse?.IsA("BasePart")) tile.coarse.push(coarse);
		}
		// snow changes the grip of the coarse colliders
		tile.part.CustomPhysicalProperties = tile.coarse[0]?.CustomPhysicalProperties;
	}
	for (const coarse of tile.coarse) coarse.CanCollide = !active;
	if (!active) tile.coarse.clear();
};

/**
 * Exact terrain collision where the local player is and is heading. Each tagged model holds per-triangle collision
 * tiles, each standing in for the coarse terrain colliders of the same square (its `Replaces` attribute, comma
 * separated); on this client only, a tile collides and its coarse colliders do not while the tile is in the block round
 * the character or on the path ahead. The server keeps the coarse collision
 */
export class CollisionDetailController extends HostedService {
	static readonly tag = "TerrainDetail";

	constructor() {
		super();

		const models = new Map<Instance, readonly DetailTile[]>();
		let checking = false;

		const check = () => {
			if (models.size() === 0) {
				checking = false;
				return;
			}

			const now = time();
			const root = PerspectiveService.rootOf(Players.LocalPlayer);
			if (root) {
				const from = root.Position;
				const velocity = root.AssemblyLinearVelocity;
				const ahead = new Vector2(velocity.X, velocity.Z).mul(Detail.lookahead);

				for (const [, tiles] of models) {
					for (const tile of tiles) {
						const reach = tile.half * (1 + 2 * Detail.around);
						const dx = math.abs(from.X - tile.center.X);
						const dz = math.abs(from.Z - tile.center.Y);
						if (dx <= reach && dz <= reach) {
							tile.wantedAt = now;
							continue;
						}

						// the path ahead, sampled at half-tile spacing so no tile it crosses is skipped
						const samples = math.ceil(ahead.Magnitude / tile.half);
						for (let i = 1; i <= samples; i++) {
							const at = ahead.mul(i / samples);
							if (math.abs(from.X + at.X - tile.center.X) > tile.half) continue;
							if (math.abs(from.Z + at.Y - tile.center.Y) > tile.half) continue;

							tile.wantedAt = now;
							break;
						}
					}
				}
			}

			for (const [, tiles] of models) {
				for (const tile of tiles) {
					const wanted = now - tile.wantedAt < Detail.hold;
					if (wanted !== tile.active) setActive(tile, wanted);
				}
			}
			task.delay(Detail.interval, check);
		};

		const added = (instance: Instance) => {
			if (!instance.IsA("Model") || models.has(instance)) return;

			const tiles: DetailTile[] = [];
			for (const part of instance.GetDescendants()) {
				if (!part.IsA("BasePart")) continue;

				const replaces = part.GetAttribute("Replaces");
				if (!typeIs(replaces, "string")) continue;

				tiles.push({
					part,
					center: new Vector2(part.Position.X, part.Position.Z),
					half: math.max(part.Size.X, part.Size.Z) / 2,
					replaces: replaces.split(","),
					coarse: [],
					wantedAt: -math.huge,
					active: false,
				});
			}
			if (tiles.isEmpty()) return;

			models.set(instance, tiles);
			if (checking) return;

			checking = true;
			task.defer(check);
		};
		const removed = (instance: Instance) => {
			const tiles = models.get(instance);
			if (!tiles) return;

			models.delete(instance);
			for (const tile of tiles) {
				if (tile.active) setActive(tile, false);
			}
		};

		this.event.subscribeRegistration(() => {
			for (const instance of CollectionService.GetTagged(CollisionDetailController.tag)) {
				added(instance);
			}

			return [
				CollectionService.GetInstanceAddedSignal(CollisionDetailController.tag).Connect(added),
				CollectionService.GetInstanceRemovedSignal(CollisionDetailController.tag).Connect(removed),
			];
		});
	}
}
