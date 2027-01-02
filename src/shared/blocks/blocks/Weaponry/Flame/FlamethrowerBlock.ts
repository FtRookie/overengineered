import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { fireTriggerInput, WeaponConfig } from "shared/blocks/blocks/Weaponry/WeaponConfig";
import { FlameProjectileSpawner } from "shared/weaponProjectiles/FlameProjectileLogic";
import { WeaponFireSound } from "shared/weaponProjectiles/WeaponFireSound";
import { WeaponFiring } from "shared/weaponProjectiles/WeaponFiring";
import { WeaponHeat } from "shared/weaponProjectiles/WeaponHeat";
import { WeaponModule } from "shared/weaponProjectiles/WeaponModuleSystem";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const spreadDegrees = 1;

const definition = {
	input: {
		fireTrigger: fireTriggerInput,
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type FlamethrowerModel = BlockModel & {
	readonly ColBox: BasePart;
	readonly MainPart: BasePart;
	readonly moduleMarkers: Folder;
};

class Logic extends InstanceBlockLogic<typeof definition, FlamethrowerModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const module = WeaponModule.forBlock(this.instance);
		if (!module) {
			this.disableAndBurn();
			return;
		}

		const fireTrigger = this.initializeInputCache("fireTrigger");
		const firing = new WeaponFiring(module, (originPart, { modifiers }) => {
			const spread = WeaponHeat.randomSpread(spreadDegrees);
			FlameProjectileSpawner.instance?.send(originPart, { originPart, spread, modifiers });
		});

		this.onDisable(() => {
			if (!this.isDestroying()) firing.stop();
		});
		this.onTicc(({ dt }) => firing.step(dt, fireTrigger.get()));
	}
}

// fixme: picked, not tried
export const FlamethrowerBlock = {
	...BlockCreation.defaults,
	id: "flamethrower",
	displayName: "Flamethrower",
	description: "Sprays fire that falls with gravity and burns what it lands on",
	limit: WeaponConfig.limits.flamethrower,
	heat: { kind: "work", generation: 0.7, max: 0.7 },
	weaponConfig: {
		type: "CORE",
		projectile: "flame",
		fireRate: 12,
		modifier: {
			speedModifier: { value: 130 },
			heatDamage: { value: 25 },
		},
		markers: {
			output1: { emitsProjectiles: true },
		},
	},
	logic: { definition, ctor: Logic, events: WeaponFireSound.events },
} as const satisfies BlockBuilder;
