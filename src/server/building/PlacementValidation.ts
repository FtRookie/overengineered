import { RunService } from "@rbxts/services";
import { Objects } from "engine/shared/fixes/Objects";
import { PlayerRank } from "engine/shared/PlayerRank";
import { BlockManager } from "shared/building/BlockManager";
import { BuildingManager } from "shared/building/BuildingManager";
import type { PlayerDatabaseData } from "server/database/PlayerDatabase";
import type { PlayerId } from "server/PlayerId";
import type { BuildingPlot } from "shared/building/BuildingPlot";
import type { SharedPlot } from "shared/building/SharedPlot";

export namespace PlacementValidation {
	export type BatchContext = {
		readonly blockList: BlockList;
		readonly playerId: PlayerId;
		readonly features: PlayerDatabaseData["features"];
		readonly plot: SharedPlot;
		/** The plot the blocks join: its blocks count toward the limits and its uuids may not repeat. Undefined when
		 *  the blocks replace everything on it, as an import does */
		readonly joining: BuildingPlot | undefined;
	};

	/**
	 * Everything a player may place, checked for a whole batch at once: devOnly, required features, the plot bounds
	 * and uuids, then the per-id limits. The place remote and an import both go through it, so a build shared as a
	 * code carries nothing the importer could not place themselves
	 */
	export function validatePlaceBatch(
		blocks: readonly PlaceBlockRequest[],
		context: BatchContext,
	): string | undefined {
		const { blockList, playerId, features, plot, joining } = context;
		for (const block of blocks) {
			const b = blockList.blocks[block.id];
			if (!b) return "Unknown block id";

			if (b.devOnly && !RunService.IsStudio() && !PlayerRank.isDevById(playerId)) {
				return `Unknown block id ${b.id}`;
			}

			if (
				!PlayerRank.isDevById(playerId) &&
				!(b.requiredFeatures ?? Objects.empty).all((c) => (features ?? Objects.empty).contains(c))
			) {
				return `Not enough permissions to place ${b.id}`;
			}

			if (
				!BuildingManager.serverBlockCanBePlacedAt(plot, b, block.location, block.scale ?? Vector3.one, playerId)
			) {
				return "Can't be placed here";
			}

			// if block with the same uuid already exists
			if (block.uuid !== undefined && joining?.tryGetBlock(block.uuid)) {
				return "Invalid block placement data";
			}
		}

		const countBy = <T, K>(arr: readonly T[], keyfunc: (value: T) => K): Map<K, number> => {
			const result = new Map<K, number>();
			for (const value of arr) {
				const key = keyfunc(value);
				result.set(key, (result.get(key) ?? 0) + 1);
			}

			return result;
		};

		const onPlot = joining?.getBlocks() ?? [];
		const counts = countBy(blocks, (b) => b.id);
		for (const [id, count] of counts) {
			const regblock = blockList.blocks[id];
			if (!regblock) {
				return "Unknown block id";
			}

			const placed = onPlot.count((placed_block) => BlockManager.manager.id.get(placed_block) === id);

			if (placed + count > regblock.limit && (game.PrivateServerOwnerId === 0 || regblock.limit === 1)) {
				return `Type limit exceeded for ${regblock.id}. ${regblock.limit !== 1 ? " Maybe you should play on a private server?" : ""}`;
			}
		}

		return undefined;
	}
}
