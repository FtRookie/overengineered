import { BlockCreation } from "shared/blocks/BlockCreation";
import { laserHeat } from "shared/blocks/blocks/Weaponry/Laser/LaserEmitterBlock";
import { WeaponConfig } from "shared/blocks/blocks/Weaponry/WeaponConfig";
import type { BlockBuilder } from "shared/blocks/Block";

export const LaserLensBlock = {
	...BlockCreation.defaults,
	id: "laserlens",
	displayName: "Laser Lens",
	description: "Like a magnifying glass to an ant hill: more damage, less range",
	limit: WeaponConfig.limits.laserLens,
	heat: { kind: "work", generation: 0.5, max: 0.5 },
	weaponConfig: {
		type: "PROCESSOR",
		modifier: {
			heatDamage: { value: laserHeat * 0.25 },
			rangeModifier: { value: 0.8, isRelative: true },
		},
		markers: {
			inputMarker: {},
			marker1: { emitsProjectiles: true, allowedBlockIds: ["laserlens"] },
		},
	},
} as const satisfies BlockBuilder;
