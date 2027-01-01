import { Objects } from "engine/shared/fixes/Objects";
import { PlayerRank } from "engine/shared/PlayerRank";
import { BlockLimits } from "shared/blocks/BlockLimits";
import { BlockGroups } from "shared/building/BlockGroups";
import { BuildingManager } from "shared/building/BuildingManager";
import type { GameMaterialId } from "engine/shared/data/Materials";
import type { PlayerBlockLimits } from "server/database/PlayerDatabase";
import type { PlayerId } from "server/PlayerId";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { BuildingPlot } from "shared/building/BuildingPlot";
import type { SharedPlot } from "shared/building/SharedPlot";

/**
 * Server-side value checks for client-supplied building requests. roblox-ts types are compile-time only,
 * and the building remotes are unvalidated on the wire, so an exploiter can send any garbage (NaN CFrames,
 * disallowed materials, oversized blobs). These reject it before it reaches the plot.
 */
export namespace PlacementValidation {
	const MAX_CONFIG_ENTRIES = 256;

	export function finite(n: number): boolean {
		// NaN fails self-compare; ±inf fail the bounds
		return n === n && n < math.huge && n > -math.huge;
	}
	export function finiteVector(v: Vector3): boolean {
		return finite(v.X) && finite(v.Y) && finite(v.Z);
	}
	function finiteCFrame(cf: CFrame): boolean {
		const [x, y, z, r00, r01, r02, r10, r11, r12, r20, r21, r22] = cf.GetComponents();
		return (
			finite(x) &&
			finite(y) &&
			finite(z) &&
			finite(r00) &&
			finite(r01) &&
			finite(r02) &&
			finite(r10) &&
			finite(r11) &&
			finite(r12) &&
			finite(r20) &&
			finite(r21) &&
			finite(r22)
		);
	}

	function checkMaterial(material: GameMaterialId | undefined): string | undefined {
		if (material === undefined) return undefined;
		if (!BuildingManager.AllowedMaterials.includes(material)) return "Disallowed material";
		return undefined;
	}
	function checkColor(color: Color4 | undefined): string | undefined {
		if (color === undefined) return undefined;
		if (!finite(color.alpha) || color.alpha < 0 || color.alpha > 1) return "Invalid color alpha";
		if (!finite(color.color.R) || !finite(color.color.G) || !finite(color.color.B)) return "Invalid color";
		return undefined;
	}
	function checkScale(scale: Vector3 | undefined): string | undefined {
		if (scale === undefined) return undefined;
		if (!finiteVector(scale)) return "Invalid scale";
		if (scale.findMin() < BuildingManager.MinScale) return "Scale too small";
		if (scale.findMax() > BuildingManager.MaxScale) return "Scale too large";
		return undefined;
	}
	/** The block's code inputs against the length limit in its definition, the same one the code editor reads */
	function checkCode(config: PlacedBlockConfig, block: Block): string | undefined {
		for (const [name, input] of pairs(block.logic?.definition.input ?? {})) {
			const limit = input.types.code?.lengthLimit;
			if (limit === undefined) continue;

			// a wire keeps the value it replaced, and disconnecting it puts that back
			let value: unknown = config[name as BlockConnectionName];
			while (typeIs(value, "table")) {
				const { config: inner, prevConfig } = value as { config?: unknown; prevConfig?: unknown };
				value = inner ?? prevConfig;
			}
			if (typeIs(value, "string") && value.size() > limit) return `Code is over the limit of ${limit} bytes`;
		}

		return undefined;
	}
	export function checkConfig(config: PlacedBlockConfig | undefined, block: Block | undefined): string | undefined {
		if (config === undefined) return undefined;
		if (!typeIs(config, "table")) return "Invalid config";
		if (Objects.size(config) > MAX_CONFIG_ENTRIES) return "Config too large";
		return block && checkCode(config, block);
	}

	/** The block's own values, whatever else is placed with it and wherever */
	export function validatePlace(block: PlaceBlockRequest, info: Block): string | undefined {
		if (!finiteCFrame(block.location)) return "Invalid location";
		if (block.uuid !== undefined && !typeIs(block.uuid, "string")) return "Invalid uuid";
		if (block.collidable !== undefined && !typeIs(block.collidable, "boolean")) return "Invalid collidable";
		if (block.unpainted !== undefined && !typeIs(block.unpainted, "boolean")) return "Invalid unpainted";
		if (block.group !== undefined && !BlockGroups.isValidPath(block.group)) return "Invalid group";
		if (block.customData !== undefined && !typeIs(block.customData, "table")) return "Invalid custom data";
		if (block.welds !== undefined && !typeIs(block.welds, "table")) return "Invalid welds";
		return (
			checkMaterial(block.material) ??
			checkColor(block.color) ??
			checkScale(block.scale) ??
			checkConfig(block.config, info)
		);
	}
	export type BatchContext = {
		readonly blockList: BlockList;
		readonly playerId: PlayerId;
		readonly limits: PlayerBlockLimits | undefined;
		readonly achieved: (achievementId: string) => boolean;
		readonly plot: SharedPlot;
		/** The plot the blocks join: its blocks count toward the limits and its uuids may not repeat. Undefined when
		 *  the blocks replace everything on it, as an import does */
		readonly joining: BuildingPlot | undefined;
	};

	/**
	 * Everything a player may place, checked for a whole batch at once: each block's values, requirements, the plot
	 * bounds and uuids, then the family limits with the player's grants. The place remote and an import both go
	 * through it, so a build shared as a code carries nothing the importer could not place themselves. A slot load
	 * does not: grandfathered saves depend on blocks over today's limits. Admins skip the block requirements, the
	 * bounds and the limits
	 */
	export function validatePlaceBatch(
		blocks: readonly PlaceBlockRequest[],
		context: BatchContext,
	): string | undefined {
		const { blockList, playerId, limits, achieved, plot, joining } = context;
		const isAdmin = PlayerRank.isAdminById(playerId);
		const player: BlockLimits.Player = { isDev: PlayerRank.isDevById(playerId), isAdmin, achieved };
		for (const block of blocks) {
			const b = blockList.blocks[block.id];
			if (!b) return "Unknown block id";

			const validationError = validatePlace(block, b);
			if (validationError !== undefined) return validationError;

			if (!BlockLimits.isVisible(b, player, limits)) return `Unknown block id ${b.id}`;

			const refusal = BlockLimits.refusalOf(b, player, limits);
			if (refusal !== undefined) return refusal;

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

		if (isAdmin) return undefined;

		// Counted by family, not by id: two members of one family in the same batch draw from the same pool,
		// so counting them separately would let a batch place twice the family's limit. Every id is known to
		// be registered by the loop above. A grant raises one id rather than its family, so the member kept per
		// family to resolve the limit against is the one with the lowest.
		const counts = new Map<string, number>();
		const member = new Map<string, Block>();
		for (const { id } of blocks) {
			const regblock = blockList.blocks[id]!;
			const family = BlockLimits.familyOf(regblock);

			counts.set(family, (counts.get(family) ?? 0) + BlockLimits.costOf(regblock));
			const kept = member.get(family);
			if (!kept || BlockLimits.limitOf(regblock, limits) < BlockLimits.limitOf(kept, limits)) {
				member.set(family, regblock);
			}
		}

		const onPlot = joining?.getBlocks() ?? [];

		for (const [family, count] of counts) {
			const regblock = member.get(family)!;
			const limit = BlockLimits.limitOf(regblock, limits);
			const placed = BlockLimits.countPlaced(onPlot, blockList, family);

			// A private server lifts ordinary limits, but not a unique block's; judged on the limit before grants, so a
			// grant only ever adds to it.
			const unique = BlockLimits.limitOf(regblock, undefined) <= 1;
			if (placed + count > limit && (game.PrivateServerOwnerId === 0 || unique)) {
				return `Type limit exceeded for ${regblock.id}.${unique ? "" : " Maybe you should play on a private server?"}`;
			}
		}

		return undefined;
	}

	export function validatePaint({ color, material, unpainted }: PaintBlocksRequest): string | undefined {
		if (unpainted !== undefined && !typeIs(unpainted, "boolean")) return "Invalid unpainted";
		return checkMaterial(material) ?? checkColor(color);
	}
	export function validateEdit(blocks: EditBlocksRequest["blocks"]): string | undefined {
		for (const block of blocks) {
			if (block.position !== undefined && !finiteCFrame(block.position)) return "Invalid edit position";

			const scaleError = checkScale(block.scale);
			if (scaleError !== undefined) return scaleError;
		}

		return undefined;
	}
}
