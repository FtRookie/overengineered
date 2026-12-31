import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { CannonBases } from "shared/blocks/blocks/Weaponry/Cannon/CannonBases";
import { WeaponConfig } from "shared/blocks/blocks/Weaponry/WeaponConfig";
import { Colors } from "shared/Colors";
import { applyModifiers } from "shared/weaponProjectiles/BaseProjectileLogic";
import { ShellProjectileSpawner } from "shared/weaponProjectiles/ShellProjectileLogic";
import { WeaponFireSound } from "shared/weaponProjectiles/WeaponFireSound";
import { WeaponModule } from "shared/weaponProjectiles/WeaponModuleSystem";
import { WeaponReloadController } from "shared/weaponProjectiles/WeaponReloadController";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

/** Recoil per point of impact damage. Kept in step with the machine gun, whose loader documents the choice. */
const RECOIL_PER_DAMAGE = 0.08;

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

type CannonBreechModel = BlockModel & {
	readonly ColBox: BasePart;
	readonly MainPart: BasePart;
	readonly moduleMarkers: Folder;
};

export { Logic as CannonBreechBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, CannonBreechModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const module = WeaponModule.forBlock(this.instance);
		if (!module) {
			this.disableAndBurn();
			return;
		}

		const reload = new WeaponReloadController();

		const fireTrigger = this.initializeInputCache("fireTrigger");

		// Hold-to-fire: read the trigger straight from the input each tick and pour out shots while
		// held, throttled by the reload gate.
		const fireSound = new WeaponFireSound.Broadcaster(this.instance);
		// Everyone stops hearing it when the gun burns, not just when the trigger is released.
		this.onDisable(() => {
			if (this.isDestroying()) return;
			fireSound.stop();
		});

		this.onTicc(() => {
			if (!fireTrigger.get()) {
				fireSound.stop();
				return;
			}

			const fireRate = module.fireRate();
			// Replicated as a toggle, not per round: the cadence is fixed while the trigger is held, so every
			// client can reproduce it from the interval alone.
			fireSound.fire(fireRate === undefined ? 0 : 1 / fireRate, module.outputs);

			if (!reload.tryFire(fireRate)) return;
			for (const e of module.outputs) {
				const body = e.module.getBody();

				for (const o of e.outputs) {
					const direction = o.markerInstance.GetPivot().RightVector.mul(-1);

					// Was a flat impulse shared by every calibre, so a bigger barrel cost only weight. Base 0
					// to match the projectile: the breech's own damage arrives as a modifier, not as a start.
					const punch = applyModifiers(0, e.modifiers, "impactDamage") * RECOIL_PER_DAMAGE;
					body?.ApplyImpulse(direction.mul(-punch));
					ShellProjectileSpawner.instance?.send(o.markerInstance, {
						originPart: o.markerInstance,
						modifiers: e.modifiers,
						blast: e.module.block.weaponConfig?.blast,
					});
				}
			}
		});
	}
}

export const CannonBreech = {
	...BlockCreation.defaults,
	id: "cannonbreech",
	displayName: "Cannon Breech",
	description: "The tried and true method of destroying things",
	limit: WeaponConfig.limits.cannon,
	heat: { kind: "work", generation: 0.6, max: 0.6 },
	weaponConfig: {
		type: "CORE",
		projectile: "shell",
		fireRate: 0.3,
		modifier: {
			speedModifier: {
				value: 1,
			},
		},
		markers: {
			output1: {
				emitsProjectiles: false,
				allowedBlockIds: [...CannonBases.map((v) => v.id)],
			},
		},
	},

	logic: { definition, ctor: Logic, events: WeaponFireSound.events },
} as const satisfies BlockBuilder;
