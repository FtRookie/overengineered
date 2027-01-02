import type { HelpArticle } from "client/gui/help/HelpArticle";
import type { PonderBuilder } from "client/ponders/Ponder";
import type { BlockLogicFullBothDefinitions, GenericBlockLogicCtor } from "shared/blockLogic/BlockLogic";
import type { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import type { BlockCreation, BlockMirrorBehaviour } from "shared/blocks/BlockCreation";
import type { BlockCost, BlockLimitFamily, BlockLimits } from "shared/blocks/BlockLimits";
import type { BlockHeat } from "shared/HeatSources";
import type { ProjectileKind, ProjectileModifier } from "shared/weaponProjectiles/BaseProjectileLogic";

export type BlockCategoryPath = readonly string[];
export type LogicImmediateUpdate = (block: BlockModel) => void;
export type LogicPreview = (
	block: BlockModel,
	parent: Instance,
) => { readonly update: () => void; readonly destroy: () => void };
/** @client */
export type BlockPonder = (ponder: PonderBuilder) => void;
/** @client */
export type BlockHelpPage = {
	readonly write: (article: HelpArticle) => void;
	// The help menu name for every block sharing this page, listed once under it
	readonly family?: string;
	// Blocks the page names, linked under it
	readonly related?: readonly string[];
};
export type BlockLogicInfo = {
	readonly definition: BlockLogicFullBothDefinitions;
	readonly ctor: GenericBlockLogicCtor;
	readonly events?: { readonly [k in string]?: BlockSynchronizer<{ readonly block: BlockModel }> };
	readonly immediate?: LogicImmediateUpdate;
	readonly preview?: LogicPreview;
};
export type BlockModelSource = {
	readonly model: (self: BlockBuilder) => BlockModel;
	readonly category: (self: BlockBuilder, model: BlockModel) => BlockCategoryPath;
};
export type BlockSearchInfo = {
	/** Aliases that are not checked for sub-string */
	readonly aliases?: readonly string[];
	/** Aliases that are checked for sub-string */
	readonly partialAliases?: readonly string[];
};

export type BlockMarkerPositions = {
	readonly [name in string]?: Vector3;
};
export type BlockWeldRegions = Model;
/** A CORE fires, a PROCESSOR changes the shot that passes through it, a FILLER does nothing to it, an UPGRADE feeds the block it touches */
export type WeaponBlockType = "CORE" | "PROCESSOR" | "FILLER" | "UPGRADE";
type WeaponMarkerName = string;
export type BlockBuilder = {
	readonly id: string;
	readonly displayName: string;
	readonly description: string;
	/** Is the block hidden from the block list */
	readonly hidden?: boolean;
	readonly logic?: BlockLogicInfo;
	/** A demonstration of the block, opened from its title in the build tool */
	readonly ponder?: BlockPonder;
	// A help article about the block, listed under Blocks in the help popup
	readonly page?: BlockHelpPage;
	readonly weaponConfig?: {
		type: WeaponBlockType;
		// What a CORE fires
		projectile?: ProjectileKind;
		modifier: ProjectileModifier;
		ammo?: { readonly [k in string]: ProjectileModifier }; // of a CORE, by the value of its `ammo` input
		staysCool?: boolean; // does not glow with the barrels after it when the gun has fired for long
		maxStacked?: number; // how many of the block do something to one shot; unset, all of them
		/** Shots per second (fire-rate / reload gate). Omit for no limit. */
		fireRate?: number;
		caliber?: number; // mm, for how it sounds
		/**
		 * Blast a projectile from this block makes on impact, for weapons whose damage IS the explosion
		 * rather than the hit. Read from the emitting module, so calibre decides it.
		 */
		blast?: {
			readonly radius: number;
			readonly pressure: number;
			readonly direct?: number; // damage to what the round itself strikes
		};
		markers: Record<
			WeaponMarkerName,
			{
				emitsProjectiles?: boolean;
				allowedBlockIds?: string[];
				//allowedTypes: weaponBlockTypes[];
			}
		>;
	};
	readonly limit: number;
	/**
	 * Draw from a shared limit pool instead of this block's own `limit`, like a logic definition's `group`.
	 * The pool size is declared once in BlockLimits, so `limit` is ignored on a block that sets this.
	 */
	readonly limitFamily?: BlockLimitFamily;
	/** What one of these draws from its pool, for blocks costlier than their neighbours. Defaults to 1. */
	readonly cost?: BlockCost;
	readonly mirror: {
		readonly behaviour: BlockMirrorBehaviour;
		readonly replacementId?: string;
	};

	readonly physics?: {
		impactDamageStrength?: number; // times the health of a plain block of its material
		forcedDamageThreshold?: number; // share of max health an impact must reach to do any damage
		rolls?: boolean; // its spin and rubbing along a surface do no impact damage, only hitting one
		impactHeatStrength?: number; // multiplier on heat generated from impact (0 = no heat, default 1)
		// how it explodes once destroyed, with Impact destruction on: studs at its usual size, and pressure as TNT has it
		breakBlast?: { readonly radius: number; readonly pressure: number };
	};
	// What thermal views see of the block; unset gives off no heat of its own
	readonly heat?: BlockHeat;

	// Who sees and may place the block; unset lets everyone. The `BlockLimits` helpers cover developers, grants and achievements
	readonly requirements?: BlockLimits.Requirements;
	readonly logicPriority?: number;
	// The model axis along which its hand-made weld regions keep their distance to the ColBox faces when scaled
	// (PlotWelder), as a shaft's end caps keep their thickness along its length; across it they scale with the block
	readonly weldBorderAxis?: "X" | "Y" | "Z";
	// A part of the block that is a cylinder along its own Y axis, whose two round ends the Shape tool can pick, and
	// how many flat sides its mesh has, the first corner on the part's X axis
	readonly rims?: { readonly part: string; readonly sides: number };
	// Weld regions worked out from the placed block itself, in place of its asset's: frames around its pivot and sizes,
	// in studs (PlotWelder). Returning nothing falls back to the asset's
	readonly weldRegionsOf?: (
		block: BlockModel,
	) => readonly { readonly cframe: CFrame; readonly size: Vector3 }[] | undefined;
	// How much a build full of this block weighs toward being a lag machine (`LagScore`); unset weighs nothing
	readonly lagWeight?: number;
	// Puts a race run on the Boosted board, as every block in Movement › Propulsion does without it
	readonly boosted?: boolean;
	// Its settings last while the build is on the plot, rides included, and are in no save
	readonly volatile?: boolean;
	readonly featured?: boolean; // Generates a special button
	readonly search?: BlockSearchInfo;

	/** @server */
	readonly modelSource: BlockModelSource;

	/** @server */
	readonly weldRegionsSource: (self: BlockBuilder, model: BlockModel) => BlockWeldRegions;
	/** @server */
	readonly markerPositionsSource: (self: BlockBuilder, model: BlockModel) => BlockMarkerPositions;
};
export type BlockBuilderWithoutId = Omit<BlockBuilder, "id">;
export type BlockBuilderWithoutIdAndDefaults = MakePartial<BlockBuilderWithoutId, keyof typeof BlockCreation.defaults>;
export type BlockBuildersWithoutIdAndDefaults = { readonly [k in string]: BlockBuilderWithoutIdAndDefaults };

declare global {
	type BlockId = string;

	type Block = Omit<BlockBuilder, "id" | (`${string}Source` & keyof BlockBuilder)> & {
		readonly id: BlockId;
		readonly logicPriority: number;
		readonly model: BlockModel;
		readonly category: BlockCategoryPath;
		readonly markerPositions: BlockMarkerPositions;
		readonly weldRegions: BlockWeldRegions;
		// The regions saves from before v47 were built with, from the asset's `WeldRegionsV46` folder (PlotWelder)
		readonly weldRegionsV46?: BlockWeldRegions;
	};

	type GenericBlockList = {
		readonly [k in BlockId]: Block | undefined;
	};
	type BlockList = {
		readonly blocks: GenericBlockList;
		readonly sorted: readonly Block[];
	};
}
