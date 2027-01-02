import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { fireTriggerInput, WeaponConfig } from "shared/blocks/blocks/Weaponry/WeaponConfig";
import { Colors } from "shared/Colors";
import { PLASMA_BASE_SPEED, PlasmaProjectileSpawner } from "shared/weaponProjectiles/PlasmaProjectileLogic";
import { WeaponFireSound } from "shared/weaponProjectiles/WeaponFireSound";
import { WeaponFiring } from "shared/weaponProjectiles/WeaponFiring";
import { WeaponHeat } from "shared/weaponProjectiles/WeaponHeat";
import { WeaponModule } from "shared/weaponProjectiles/WeaponModuleSystem";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	input: {
		projectileColor: {
			displayName: "Projectile Color",
			types: {
				color: {
					config: Colors.pink,
				},
			},
		},
		fireTrigger: fireTriggerInput,
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type PlasmaGunModel = BlockModel & {
	readonly ColBox: BasePart;
	readonly MainPart: BasePart;
	readonly moduleMarkers: Folder;
};

class Logic extends InstanceBlockLogic<typeof definition, PlasmaGunModel> {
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
			const body = module.instance.PrimaryPart;
			if (!body) return;

			const direction = WeaponHeat.directionOf(originPart.GetPivot(), spread);
			PlasmaProjectileSpawner.instance?.send(originPart, {
				originPart,
				startPosition: originPart.Position.add(direction),
				baseVelocity: direction.mul(PLASMA_BASE_SPEED),
				modifiers,
				color: projectileColor.get(),
				platformVelocity: body.AssemblyLinearVelocity,
				firingBlock: module.instance,
			});
		});

		this.onDisable(() => {
			if (!this.isDestroying()) firing.stop();
		});
		this.onTicc(({ dt }) => firing.step(dt, fireTrigger.get()));
	}
}

const { limits, passing } = WeaponConfig;
const heat = { kind: "work", generation: 0.7, max: 0.7 } as const;
const parts = ["plasmagunbarrel", "plasmaseparatormuzzle", "plasmashotgunmuzzle"];
const muzzle = { emitsProjectiles: true };

export const PlasmaBlocks = [
	{
		...BlockCreation.defaults,
		id: "plasmagun",
		displayName: "Plasma Gun",
		description: '"Hey, just what you see pal"',
		limit: limits.plasmaGun,
		heat,
		weaponConfig: {
			type: "CORE",
			projectile: "plasma",
			fireRate: 2.5,
			modifier: {
				speedModifier: { value: 1194 }, // 1200 with the speed it starts at
			},
			markers: {
				output1: { emitsProjectiles: true, allowedBlockIds: parts },
			},
		},
		logic: { definition, ctor: Logic, events: WeaponFireSound.events },
	},
	{
		...BlockCreation.defaults,
		id: "plasmagunbarrel",
		displayName: "Plasma Gun Barrel",
		description: "Channel the energy",
		limit: limits.plasmaGunBarrel,
		heat,
		weaponConfig: passing({ speedModifier: { value: 1.01, isRelative: true } }, parts),
	},
	{
		...BlockCreation.defaults,
		id: "plasmaseparatormuzzle",
		displayName: "Plasma Separator Muzzle",
		description: "Splits a plasma projectile into two",
		limit: limits.plasmaGun,
		heat,
		weaponConfig: passing({}, [], { markers: { inputMarker: {}, output1: muzzle, output2: muzzle } }),
	},
	{
		...BlockCreation.defaults,
		id: "plasmashotgunmuzzle",
		displayName: "Plasma Shotgun Muzzle",
		description: "Subdivides a plasma projectile",
		limit: limits.plasmaGun,
		heat,
		weaponConfig: passing({}, [], {
			markers: {
				inputMarker: {},
				output1: muzzle,
				output2: muzzle,
				output3: muzzle,
				output4: muzzle,
				output5: muzzle,
				output6: muzzle,
				output7: muzzle,
				output8: muzzle,
				output9: muzzle,
			},
		}),
	},
	// fixme: placeholder values, and a placeholder model made from the unused Accumulator
	{
		...BlockCreation.defaults,
		id: "plasmaupgrade",
		displayName: "Plasma Upgrade",
		description: "MO' POWA BABY",
		limit: limits.plasmaUpgrade,
		heat,
		weaponConfig: {
			type: "UPGRADE",
			modifier: {
				speedModifier: { value: 1.15, isRelative: true },
				impactDamage: { value: 1.15, isRelative: true },
			},
			maxStacked: 2,
			markers: {
				upgradeMarker: { allowedBlockIds: ["plasmagun", "plasmagunbarrel"] },
				upgradeMarker2: { allowedBlockIds: ["plasmagun", "plasmagunbarrel"] },
			},
		},
	},
] satisfies BlockBuilder[];
