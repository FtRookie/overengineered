import { applyModifiers } from "shared/weaponProjectiles/BaseProjectileLogic";
import type { WeaponOutput } from "shared/weaponProjectiles/WeaponModuleSystem";

/** Impulse for each point of damage that is not heat: on the gun as its recoil, and on what the round strikes */
export const impulsePerDamage = 4;
/** The same per point of a shell's blast pressure, as it has no impact damage */
// a heavy shell then pushes about as hard as two Small Rocket Engines at full thrust, for as long as its push lasts
const recoilPerPressure = 10;
/** Seconds a shot pushes for. Longer than most guns take between shots, whose pushes then run into one */
const pushSeconds = 0.15;
const shellPushSeconds = 0.3;

type Push = {
	readonly body: BasePart;
	readonly impulse: Vector3; // from the body, which may turn meanwhile
	readonly seconds: number;
	left: number;
};

/** The recoil of one gun, as a push over a short time rather than a jolt */
export class WeaponRecoil {
	private readonly pushes: Push[] = [];

	/** Starts the push of a shot that leaves in `direction` */
	kick({ module, modifiers }: WeaponOutput, direction: Vector3) {
		const body = module.getBody();
		const blast = module.block.weaponConfig?.blast;
		const punch = blast
			? blast.pressure * recoilPerPressure
			: applyModifiers(0, modifiers, "impactDamage") * impulsePerDamage;
		if (!body || punch === 0) return;
		const kick = applyModifiers(punch, modifiers, "recoilModifier");

		const seconds = blast ? shellPushSeconds : pushSeconds;
		this.pushes.push({
			body,
			impulse: body.CFrame.VectorToObjectSpace(direction.mul(-kick)),
			seconds,
			left: seconds,
		});
	}

	/** Has to run every tick, also once the trigger is let go */
	step(dt: number) {
		for (let i = this.pushes.size() - 1; i >= 0; i--) {
			const push = this.pushes[i];
			const share = math.min(dt, push.left) / push.seconds;
			push.left -= dt;
			push.body.ApplyImpulse(push.body.CFrame.VectorToWorldSpace(push.impulse.mul(share)));
			if (push.left <= 0) this.pushes.remove(i);
		}
	}
}
