import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { WeaponConfig } from "shared/blocks/blocks/Weaponry/WeaponConfig";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	input: {},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type PlasmaSeparatorMuzzleModel = BlockModel & {
	readonly ColBox: BasePart;
	readonly MainPart: BasePart;
	readonly moduleMarkers: Folder;
};

export type { Logic as PlasmaSeparatorMuzzleBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, PlasmaSeparatorMuzzleModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);
	}
}

export const PlasmaSeparatorMuzzleBlock = {
	...BlockCreation.defaults,
	id: "plasmaseparatormuzzle",
	displayName: "Plasma Separator Muzzle",
	description: "Splits a plasma projectile into two",
	limit: WeaponConfig.limits.plasmaGun,
	heat: { kind: "work", generation: 0.7, max: 0.7 },

	weaponConfig: {
		type: "PROCESSOR",
		modifier: {},
		markers: {
			inputMarker: {},
			output1: {
				emitsProjectiles: true,
			},
			output2: {
				emitsProjectiles: true,
			},
		},
	},

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
