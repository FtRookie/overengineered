import { WeaponFireSound } from "shared/weaponProjectiles/WeaponFireSound";
import { WeaponHeat } from "shared/weaponProjectiles/WeaponHeat";
import { WeaponRecoil } from "shared/weaponProjectiles/WeaponRecoil";
import type { WeaponModule, WeaponOutput } from "shared/weaponProjectiles/WeaponModuleSystem";

/** The trigger, reload, recoil and sound of a gun that fires separate shots for as long as its trigger is held */
export class WeaponFiring {
	private readonly trigger: WeaponHeat.Trigger;
	private readonly recoil = new WeaponRecoil();
	private readonly sound: WeaponFireSound.Broadcaster;
	private nextReady = 0;

	/** `shoot` sends off one shot from one muzzle */
	constructor(
		private readonly module: WeaponModule,
		private readonly shoot: (marker: BasePart, output: WeaponOutput, spread: Vector2 | undefined) => void,
	) {
		this.trigger = new WeaponHeat.Trigger(module.instance);
		this.sound = new WeaponFireSound.Broadcaster(module.instance);
	}

	/** Every tick, as the recoil of a shot goes on once the trigger is let go */
	step(dt: number, pulled: boolean) {
		const { module, sound } = this;
		this.recoil.step(dt);

		const fireRate = module.fireRate() ?? 0;
		const interval = fireRate > 0 ? 1 / fireRate : 0;
		sound.prepare(interval, module.outputs);
		if (!this.trigger.fires(pulled)) {
			sound.stop();
			return;
		}
		sound.fire(interval, module.outputs);

		if (time() < this.nextReady) return;
		this.nextReady = time() + interval;

		for (const output of module.outputs) {
			for (const { markerInstance } of output.outputs) {
				this.recoil.kick(output, markerInstance.GetPivot().RightVector.mul(-1));
				this.shoot(markerInstance, output, WeaponHeat.spreadOf(module.instance, output));
			}
		}
	}

	/** Stops the sound for everyone, when the gun burns with its trigger held */
	stop() {
		this.sound.stop();
	}
}
