import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { machineGunAmmo } from "shared/blocks/blocks/Weaponry/Machinegun/MachineGunAmmoBlocks";
import { fireTriggerInput, WeaponConfig } from "shared/blocks/blocks/Weaponry/WeaponConfig";
import { Colors } from "shared/Colors";
import { BulletProjectileSpawner } from "shared/weaponProjectiles/BulletProjectileLogic";
import { WeaponFireSound } from "shared/weaponProjectiles/WeaponFireSound";
import { WeaponFiring } from "shared/weaponProjectiles/WeaponFiring";
import { WeaponModule } from "shared/weaponProjectiles/WeaponModuleSystem";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: ["ammo", "projectileColor", "fireTrigger"],
	input: {
		ammo: {
			displayName: "Ammo",
			connectorHidden: true,
			types: {
				enum: {
					config: "standard",
					elementOrder: ["standard", "armorPiercing", "incendiary", "highVelocity"],
					elements: {
						standard: { displayName: "Standard" },
						armorPiercing: { displayName: "Armor Piercing", tooltip: "More damage and more recoil" },
						incendiary: { displayName: "Incendiary", tooltip: "Heats what it hits, for less damage" },
						highVelocity: { displayName: "High Velocity", tooltip: "Faster bullets, for less damage" },
					},
				},
			},
		},
		projectileColor: {
			displayName: "Tracer Color",
			types: {
				color: {
					config: Colors.yellow,
				},
			},
		},
		fireTrigger: fireTriggerInput,
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type MachineGunLoaderModel = BlockModel & {
	readonly ColBox: BasePart;
	readonly MainPart: BasePart;
	readonly moduleMarkers: Folder;
};

class Logic extends InstanceBlockLogic<typeof definition, MachineGunLoaderModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const module = WeaponModule.forBlock(this.instance);
		if (!module) {
			this.disableAndBurn();
			return;
		}

		const fireTrigger = this.initializeInputCache("fireTrigger");
		const projectileColor = this.initializeInputCache("projectileColor");
		const firing = new WeaponFiring(module, (originPart, { module, modifiers }, spread) => {
			BulletProjectileSpawner.instance?.send(originPart, {
				originPart,
				spread,
				modifiers,
				color: projectileColor.get(),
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

const { limits, modifiers, passing } = WeaponConfig;
const heat = { kind: "work", generation: 0.4, max: 0.4 } as const;

const light = { fireRate: 800 / 60, caliber: 7.62 }; // M240
const medium = { fireRate: 600 / 60, caliber: 12.7 }; // M2HB
const heavy = { fireRate: 400 / 60, caliber: 30 }; // 2A42

const lightParts = ["lightmgbarrel", "armoredlightmgbarrel", "lightmuzzlebrake"];
const mediumParts = ["mediummgbarrel", "armoredmediummgbarrel", "mediummuzzlebrake"];
const heavyParts = ["heavymachinegunbarrel", "heavymachinegunmuzzle"];

const receiver = (
	damage: number,
	speed: number,
	calibre: { readonly fireRate: number; readonly caliber: number },
	leadsTo: readonly string[],
) =>
	({
		type: "CORE",
		projectile: "bullet",
		...calibre,
		modifier: { impactDamage: { value: damage }, speedModifier: { value: speed } },
		ammo: machineGunAmmo,
		markers: {
			output1: { emitsProjectiles: true, allowedBlockIds: [...leadsTo] },
			upgradeMarker: {},
		},
	}) satisfies BlockBuilder["weaponConfig"];

export const MachineGunBlocks = [
	{
		...BlockCreation.defaults,
		id: "mgloader",
		displayName: "Machine Gun Loader",
		description: "Pew pew",
		limit: limits.mgLoader,
		heat,
		weaponConfig: receiver(225, 2000, { ...light, fireRate: 5.3 }, lightParts),
		logic,
	},
	{
		...BlockCreation.defaults,
		id: "lightmgbarrel",
		displayName: "Light Machine Gun Barrel",
		description: "",
		limit: limits.mgBarrels,
		heat,
		weaponConfig: passing(modifiers.barrel, lightParts, light),
	},
	{
		...BlockCreation.defaults,
		id: "armoredlightmgbarrel",
		displayName: "Armored Light Machine Gun Barrel",
		description: "",
		limit: limits.armoredMgBarrels,
		heat,
		weaponConfig: passing(modifiers.armoredBarrel, lightParts, light),
	},
	{
		...BlockCreation.defaults,
		id: "lightmuzzlebrake",
		displayName: "Light Machine Gun Muzzle",
		description: "",
		limit: limits.mgLoader,
		heat,
		weaponConfig: passing(modifiers.muzzle, [], light),
	},
	{
		...BlockCreation.defaults,
		id: "mediumreceiver",
		displayName: "Medium Machine Gun Receiver",
		description: "Pew pew",
		limit: limits.mgLoader,
		heat,
		weaponConfig: receiver(375, 2200, { ...medium, fireRate: 575 / 60 }, mediumParts),
		logic,
	},
	{
		...BlockCreation.defaults,
		id: "mediummgbarrel",
		displayName: "Medium Machine Gun Barrel",
		description: "",
		limit: limits.mgBarrels,
		heat,
		weaponConfig: passing(modifiers.barrel, mediumParts, medium),
	},
	{
		...BlockCreation.defaults,
		id: "armoredmediummgbarrel",
		displayName: "Armored Medium Machine Gun Barrel",
		description: "",
		limit: limits.armoredMgBarrels,
		heat,
		weaponConfig: passing(modifiers.armoredBarrel, mediumParts, medium),
	},
	{
		...BlockCreation.defaults,
		id: "mediummuzzlebrake",
		displayName: "Medium Machine Gun Muzzle",
		description: "",
		limit: limits.mgLoader,
		heat,
		weaponConfig: passing(modifiers.muzzle, [], medium),
	},
	{
		...BlockCreation.defaults,
		id: "heavymachinegunreceiver",
		displayName: "Heavy Machine Gun Receiver",
		description: "Pew pew",
		limit: limits.mgLoader,
		heat,
		weaponConfig: receiver(750, 2500, heavy, heavyParts),
		logic,
	},
	{
		...BlockCreation.defaults,
		id: "heavymachinegunbarrel",
		displayName: "Heavy Machine Gun Barrel",
		description: "",
		limit: limits.mgBarrels,
		heat,
		weaponConfig: passing(modifiers.barrel, heavyParts, heavy),
	},
	{
		...BlockCreation.defaults,
		id: "heavymachinegunmuzzle",
		displayName: "Heavy Machine Gun Muzzle",
		description: "",
		limit: limits.mgLoader,
		heat,
		weaponConfig: passing(modifiers.muzzle, [], heavy),
	},
] satisfies BlockBuilder[];
