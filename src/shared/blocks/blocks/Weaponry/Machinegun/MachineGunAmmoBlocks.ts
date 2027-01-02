import { BlockCreation } from "shared/blocks/BlockCreation";
import { WeaponConfig } from "shared/blocks/blocks/Weaponry/WeaponConfig";
import type { BlockBuilder } from "shared/blocks/Block";
import type { ProjectileModifier } from "shared/weaponProjectiles/BaseProjectileLogic";

/** What each choice of a machine gun's Ammo input does to its shots. Recoil goes by the damage, so it follows */
// fixme: picked, not tried
export const machineGunAmmo = {
	standard: {},
	armorPiercing: { impactDamage: { value: 1.5, isRelative: true } },
	incendiary: { impactDamage: { value: 0.8, isRelative: true }, heatDamage: { value: 0.1 } },
	// added, as heat spreads a shot by what multiplies its speed
	highVelocity: { impactDamage: { value: 0.85, isRelative: true }, speedModifier: { value: 600 } },
} as const satisfies { readonly [k in string]: ProjectileModifier };

// The Ammo input took the place of these; they stay for the builds that have them, and do nothing
const replaced = {
	...BlockCreation.defaults,
	description: "",
	hidden: true,
	limit: WeaponConfig.limits.mgAmmo,
	weaponConfig: { type: "FILLER", modifier: {}, markers: { upgradeMarker: {} } },
} as const satisfies Partial<BlockBuilder>;

export const MachineGunAmmoBlocks = [
	{ ...replaced, id: "ammunitionblock", displayName: "Machine Gun Ammo Box" },
	{ ...replaced, id: "incendiaryammunition", displayName: "Machine Gun Incendiary Ammo Box" },
	{ ...replaced, id: "apammo", displayName: "Machine Gun AP Ammo Box" },
	{ ...replaced, id: "ammobox", displayName: "Medium Machine Gun Ammo Box" },
	{ ...replaced, id: "heavymachinegundrum", displayName: "Heavy Machine Gun Ammo Drum" },
] satisfies BlockBuilder[];
