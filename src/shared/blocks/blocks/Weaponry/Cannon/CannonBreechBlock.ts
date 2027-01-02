import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { fireTriggerInput, WeaponConfig } from "shared/blocks/blocks/Weaponry/WeaponConfig";
import { ShellProjectileSpawner } from "shared/weaponProjectiles/ShellProjectileLogic";
import { WeaponFireSound } from "shared/weaponProjectiles/WeaponFireSound";
import { WeaponFiring } from "shared/weaponProjectiles/WeaponFiring";
import { WeaponModule } from "shared/weaponProjectiles/WeaponModuleSystem";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	input: {
		fireTrigger: fireTriggerInput,
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type CannonBreechModel = BlockModel & {
	readonly ColBox: BasePart;
	readonly MainPart: BasePart;
	readonly moduleMarkers: Folder;
};

class Logic extends InstanceBlockLogic<typeof definition, CannonBreechModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const module = WeaponModule.forBlock(this.instance);
		if (!module) {
			this.disableAndBurn();
			return;
		}

		const fireTrigger = this.initializeInputCache("fireTrigger");
		const firing = new WeaponFiring(module, (originPart, { module, modifiers }, spread) => {
			ShellProjectileSpawner.instance?.send(originPart, {
				originPart,
				spread,
				modifiers,
				blast: module.block.weaponConfig?.blast,
				caliber: module.block.weaponConfig?.caliber,
			});
		});

		this.onDisable(() => {
			if (!this.isDestroying()) firing.stop();
		});
		this.onTicc(({ dt }) => firing.step(dt, fireTrigger.get()));
	}
}
const logic = { definition, ctor: Logic, events: WeaponFireSound.events };

const { limits, cannonBlast, modifiers, passing } = WeaponConfig;
const heat = { kind: "work", generation: 0.6, max: 0.6 } as const;

const light = { fireRate: 1 / 6, blast: cannonBlast.light, caliber: 75 }; // Pak 43
const medium = { fireRate: 1 / 8, blast: cannonBlast.medium, caliber: 120 }; // L/44
const heavy = { fireRate: 1 / 12, blast: cannonBlast.heavy, caliber: 152 }; // 2A82

const lightParts = ["lightcannonbarrel", "lightcannonbase"];
const mediumParts = ["mediumcannonbarrel", "mediumcannonboreevacuator", "mediumcannonmuzzle"];
const heavyParts = ["heavycannonbarrel", "heavycannonbase"];

const base = { maxStacked: 1, staysCool: true };
const speedOf = (value: number) => ({ speedModifier: { value } });

export const CannonBlocks = [
	{
		...BlockCreation.defaults,
		id: "cannonbreech",
		displayName: "Cannon Breech",
		description: "The tried and true method of destroying things",
		limit: limits.cannon,
		heat,
		weaponConfig: {
			type: "CORE",
			projectile: "shell",
			fireRate: 0.3,
			modifier: { speedModifier: { value: 1 } },
			markers: {
				output1: { emitsProjectiles: false, allowedBlockIds: ["lightcannonbase", "heavycannonbase"] },
			},
		},
		logic,
	},
	{
		...BlockCreation.defaults,
		id: "lightcannonbase",
		displayName: "Light Cannon Base",
		description: "Smol boom",
		limit: limits.cannon,
		weaponConfig: passing(speedOf(2200), lightParts, { ...light, ...base }),
	},
	{
		...BlockCreation.defaults,
		id: "lightcannonbarrel",
		displayName: "Light Cannon Barrel",
		description: "",
		limit: limits.cannonBarrels,
		heat,
		weaponConfig: passing(modifiers.barrel, lightParts, light),
	},
	{
		...BlockCreation.defaults,
		id: "heavycannonbase",
		displayName: "Heavy Cannon Base",
		description: "Big boom",
		limit: limits.cannon,
		weaponConfig: passing(speedOf(2900), heavyParts, { ...heavy, ...base }),
	},
	{
		...BlockCreation.defaults,
		id: "heavycannonbarrel",
		displayName: "Heavy Cannon Barrel",
		description: "",
		limit: limits.cannonBarrels,
		heat,
		weaponConfig: passing(modifiers.barrel, heavyParts, heavy),
	},
	{
		...BlockCreation.defaults,
		id: "mediumcannonbreech",
		displayName: "Medium Cannon Breech",
		description: "Medium boom",
		limit: limits.cannon,
		heat,
		weaponConfig: passing(speedOf(2600), mediumParts, { ...medium, type: "CORE", projectile: "shell" }),
		logic,
	},
	{
		...BlockCreation.defaults,
		id: "mediumcannonbarrel",
		displayName: "Medium Cannon Barrel",
		description: "",
		limit: limits.cannonBarrels,
		heat,
		weaponConfig: passing(modifiers.barrel, mediumParts, medium),
	},
	{
		...BlockCreation.defaults,
		id: "mediumcannonboreevacuator",
		displayName: "Medium Cannon Bore Evacuator",
		description: "",
		limit: limits.cannonBarrels,
		heat,
		weaponConfig: passing({}, mediumParts, { ...medium, type: "FILLER" }),
	},
	{
		...BlockCreation.defaults,
		id: "mediumcannonmuzzle",
		displayName: "Medium Cannon Muzzle",
		description: "",
		limit: limits.cannon,
		heat,
		weaponConfig: passing(modifiers.muzzle, [], medium),
	},
] satisfies BlockBuilder[];
