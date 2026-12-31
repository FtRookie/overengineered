import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { ArmoredMachineGunBarrels } from "shared/blocks/blocks/Weaponry/Machinegun/ArmoredMachineGunBarrels";
import { MachineGunBarrels } from "shared/blocks/blocks/Weaponry/Machinegun/MachineGunBarrels";
import { MachineGunMuzzleBrakes } from "shared/blocks/blocks/Weaponry/Machinegun/MachineGunMuzzleBrakes";
import { WeaponConfig } from "shared/blocks/blocks/Weaponry/WeaponConfig";
import { Colors } from "shared/Colors";
import { applyModifiers } from "shared/weaponProjectiles/BaseProjectileLogic";
import { BulletProjectileSpawner } from "shared/weaponProjectiles/BulletProjectileLogic";
import { WeaponFireSound } from "shared/weaponProjectiles/WeaponFireSound";
import { WeaponModule } from "shared/weaponProjectiles/WeaponModuleSystem";
import { WeaponReloadController } from "shared/weaponProjectiles/WeaponReloadController";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

/**
 * Recoil per point of impact damage.
 *
 * There is no calibre value anywhere in the codebase, so the shot's own damage stands in for it: a round
 * that hits harder shoves harder. Chosen so a bare loader still kicks about as hard as the flat impulse it
 * replaces, and a heavy barrel is felt rather than free.
 */
const RECOIL_PER_DAMAGE = 0.08;

const definition = {
	input: {
		projectileColor: {
			displayName: "Tracer Color",
			types: {
				color: {
					config: Colors.yellow,
				},
			},
		},
		fireTrigger: {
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
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type MachineGunLoaderModel = BlockModel & {
	readonly ColBox: BasePart;
	readonly MainPart: BasePart;
	readonly moduleMarkers: Folder;
};

export { Logic as MachineGunLoaderBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, MachineGunLoaderModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const module = WeaponModule.forBlock(this.instance);
		if (!module) {
			this.disableAndBurn();
			return;
		}

		const reload = new WeaponReloadController();

		const fireTrigger = this.initializeInputCache("fireTrigger");
		const projectileColor = this.initializeInputCache("projectileColor");

		// Hold-to-fire: every tick read the trigger straight from the input (fresh, so disable/re-enable
		// needs no special handling) and pour out shots while held, throttled by the reload gate.
		const fireSound = new WeaponFireSound.Broadcaster(this.instance);
		// Everyone stops hearing it when the gun burns, not just when the trigger is released.
		this.onDisable(() => {
			if (this.isDestroying()) return;
			fireSound.stop();
		});

		this.onTicc((ctx) => {
			if (!fireTrigger.get()) {
				fireSound.stop();
				return;
			}

			const fireRate = module.fireRate();
			// Replicated as a toggle, not per round: the cadence is fixed while the trigger is held, so every
			// client can reproduce it from the interval alone.
			fireSound.fire(fireRate === undefined ? 0 : 1 / fireRate, module.outputs);

			if (!reload.tryFire(fireRate)) return;

			const color = projectileColor.get();

			for (const e of module.outputs) {
				const body = e.module.getBody();

				for (const o of e.outputs) {
					const direction = o.markerInstance.GetPivot().RightVector.mul(-1);

					// Recoil scales with damage, so a bigger barrel costs more than weight. Base 0 to match the
					// projectile: the loader's own 130 arrives as a modifier, not as a starting value.
					const punch = applyModifiers(0, e.modifiers, "impactDamage") * RECOIL_PER_DAMAGE;
					body?.ApplyImpulse(direction.mul(-punch));
					BulletProjectileSpawner.instance?.send(o.markerInstance, {
						originPart: o.markerInstance,
						modifiers: e.modifiers,
						color,
					});
				}
			}
		});
	}
}

export const MachineGunLoader = {
	...BlockCreation.defaults,
	id: "mgloader",
	displayName: "Machine Gun Loader",
	description: "Pew pew",
	limit: WeaponConfig.limits.mgLoader,
	heat: { kind: "work", generation: 0.4, max: 0.4 },

	weaponConfig: {
		type: "CORE",
		projectile: "bullet",
		fireRate: 5.3,
		modifier: {
			impactDamage: {
				value: 130,
			},
			speedModifier: {
				value: 1000,
			},
		},
		markers: {
			output1: {
				emitsProjectiles: true,
				allowedBlockIds: [...MachineGunBarrels, ...ArmoredMachineGunBarrels, ...MachineGunMuzzleBrakes].map(
					(v) => v.id,
				),
			},
			upgradeMarker: { allowedBlockIds: [`ammunitionblock`, `incendiaryammunition`] },
		},
	},

	logic: { definition, ctor: Logic, events: WeaponFireSound.events },
} as const satisfies BlockBuilder;
