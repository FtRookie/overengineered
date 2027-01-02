import type { BlockLogicFullInputDef } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";
import type { ProjectileModifier } from "shared/weaponProjectiles/BaseProjectileLogic";

type PartConfig = NonNullable<BlockBuilder["weaponConfig"]>;

export const fireTriggerInput = {
	displayName: "Fire",
	types: {
		bool: {
			config: false,
			control: {
				config: {
					enabled: true,
					key: "F",
					switch: false,
					reversed: false,
				},
				canBeReversed: false,
				canBeSwitch: false,
			},
		},
	},
} as const satisfies BlockLogicFullInputDef;

export namespace WeaponConfig {
	const laserEmitter = 10;
	const plasmaGun = 20;
	const mgLoader = 50;
	const cannon = 25;

	/** Per-machine placement caps. Derived values keep the original ratios (barrel = gun ×15, lens = emitter ×10). */
	export const limits = {
		cannon,
		cannonBarrels: cannon * 10,
		flamethrower: 20,
		laserEmitter,
		laserLens: laserEmitter * 5,
		plasmaGun, // Muzzles are automatically the same limit
		plasmaGunBarrel: plasmaGun * 10,
		plasmaUpgrade: plasmaGun * 2,
		mgLoader,
		mgBarrels: mgLoader * 15,
		mgAmmo: mgLoader * 4,
		armoredMgBarrels: mgLoader * 5,
	};

	/**
	 * Cannon blast per calibre. A shell's damage is entirely its explosion — the impact itself is never
	 * scored — so these are the whole of a cannon's output.
	 */
	export const cannonBlast = {
		light: { radius: 6, pressure: 1500 },
		medium: { radius: 10, pressure: 2500 },
		heavy: { radius: 15, pressure: 4000 },
	} as const;

	/** What the parts of a machine gun or cannon do to a shot, each of them once more */
	// fixme: picked, not tried
	export const modifiers = {
		barrel: {
			speedModifier: { value: 1.02, isRelative: true },
			recoilModifier: { value: 0.97, isRelative: true },
		},
		// heavier, so it takes up more of the kick
		armoredBarrel: {
			speedModifier: { value: 1.02, isRelative: true },
			recoilModifier: { value: 0.94, isRelative: true },
		},
		muzzle: {
			speedModifier: { value: 1.05, isRelative: true },
			recoilModifier: { value: 0.65, isRelative: true },
		},
	} as const satisfies { readonly [k in string]: ProjectileModifier };

	/** A part that passes the shot on to the blocks in `leadsTo`, or fires it with none of them in front */
	export function passing(
		modifier: ProjectileModifier,
		leadsTo: readonly string[],
		rest?: Partial<PartConfig>,
	): PartConfig {
		return {
			type: "PROCESSOR",
			modifier,
			markers: {
				output1: { emitsProjectiles: true, allowedBlockIds: [...leadsTo] },
				inputMarker: {},
			},
			...rest,
		};
	}
}
