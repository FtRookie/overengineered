import { RunService } from "@rbxts/services";
import { BlockManager } from "shared/building/BlockManager";
import type { AchievementId } from "server/AchievementList";

export type BlockLimitFamily = keyof typeof families;

// TypeScript has no integer type, and a `number` property cannot be narrowed to whole values without a
// generic the block definitions do not pass through. Enumerating the scale is what rejects a decimal.
/** Do not use decimals in cost or family definitions */
export type BlockCost = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 64;

/** Per-player grants keyed by block id, structural so shared code need not reach into the server's row type. */
type Limits = { readonly [id in string]: number } | undefined;

/**
 * How many of a block a plot may hold. Resolved in one place because the placement check, the block list
 * counter and the locked-block gate all have to agree.
 */
export namespace BlockLimits {
	/** What a block's requirements may ask about the player, answered from the same data on the client and the server */
	export type Player = {
		readonly isDev: boolean;
		readonly isAdmin: boolean;
		readonly achieved: (achievementId: AchievementId) => boolean;
	};
	export type Requirements = {
		/** Whether the block is listed; a hidden block is refused as unknown. Unset lists it for everyone */
		readonly visibility?: (player: Player) => boolean;
		/** Why the player may not place the block, or undefined. Unset lets everyone */
		readonly canPlace?: (player: Player) => string | undefined;
	};

	const granted = (block: Block, limits: Limits) => (limits?.[block.id] ?? 0) > 0;

	/** A grant for the block lists it whatever its `visibility` says */
	export function isVisible(block: Block, player: Player, limits: Limits): boolean {
		const visibility = block.requirements?.visibility;
		return !visibility || granted(block, limits) || visibility(player);
	}

	/** Why the player may not place the block, or undefined. A grant for the block lifts any refusal, as being an admin does */
	export function refusalOf(block: Block, player: Player, limits: Limits): string | undefined {
		const canPlace = block.requirements?.canPlace;
		if (!canPlace || player.isAdmin || granted(block, limits)) return;
		return canPlace(player);
	}

	const developer = (player: Player) => RunService.IsStudio() || player.isDev;

	/** Developers, and anyone in Studio */
	export const developersOnly: Requirements = {
		visibility: developer,
		canPlace: (player) => (developer(player) ? undefined : "Developers only"),
	};

	/** Listed only once granted; developers see it either way */
	export const grantedOnly: Requirements = { visibility: (player) => player.isDev };

	/** Every listed achievement completed; `reason` tells the player what to complete */
	export function achievements(achievementIds: readonly AchievementId[], reason: string): Requirements {
		return { canPlace: (player) => (achievementIds.all((id) => player.achieved(id)) ? undefined : reason) };
	}

	/** The pool a block draws from. Without a `limitFamily` a block is its own family, keyed by its id. */
	export function familyOf(block: Block): string {
		return block.limitFamily ?? block.id;
	}

	/** The family pool or the block's own limit, raised by whatever the player was granted for this block id. */
	export function limitOf(block: Block, limits: Limits): number {
		const base = block.limitFamily === undefined ? block.limit : families[block.limitFamily];
		return base + (limits?.[block.id] ?? 0);
	}

	/** What one placed block draws from its pool, so a costlier block fills it faster. */
	export function costOf(block: Block): number {
		return block.cost ?? 1;
	}

	/** How much of `family` the plot already holds. Sums cost over every member, not just the id being placed. */
	export function countPlaced(placed: readonly BlockModel[], blockList: BlockList, family: string): number {
		let used = 0;
		for (const model of placed) {
			const block = blockList.blocks[BlockManager.manager.id.get(model)];
			if (block !== undefined && familyOf(block) === family) {
				used += costOf(block);
			}
		}

		return used;
	}
}

const families = {
	// structure
	basic: 15000,

	//logic
	radio: 200,

	// drivetrain; the PBR set is capped harder because those models are far heavier
	wheel: 400,
	pbrwheel: 200,
	gear: 300,

	// joints and actuators, the expensive part being the physics constraint each one creates
	hinge: 1000,
	slider: 300,

	// propulsion and flight
	engine: 400,
	propellant: 200,
	wing: 1000,
	parachutes: 40,

	// ordnance
	tnt: 200,

	// interaction
	button: 250,
	seat: 100,

	// utility
	lamp: 400,
	display: 256,
	rope: 100,

	// special
	rom: 1,
} as const;
