import { GunJamEffect } from "shared/effects/GunJamEffect";
import type { WeaponOutput } from "shared/weaponProjectiles/WeaponModuleSystem";

/** Set by the server on a gun's firing block: how hot it is, 1 being where its barrels glow in full, and more past it */
export const gunHeatAttribute = "gunHeat";
/** Set by the server on a firing block that does not fire until it has cooled */
export const gunJammedAttribute = "gunJammed";

// fixme: picked, not tried
const spread = {
	least: 0.5, // degrees at full heat, without barrels
	perSpeed: 10, // degrees at full heat for each time its own speed the barrels add to the shot
	most: 6,
} as const;

/** How a gun's heat spoils its aim */
export namespace WeaponHeat {
	/** A gun's trigger, which only clicks while the gun is jammed */
	export class Trigger {
		private pulled = false;

		constructor(private readonly gun: BlockModel) {}

		/** Whether the gun fires now; every tick, with whether the trigger is pulled */
		fires(pulled: boolean): boolean {
			const justPulled = pulled && !this.pulled;
			this.pulled = pulled;
			if (!pulled) return false;
			if (this.gun.GetAttribute(gunJammedAttribute) !== true) return true;

			if (justPulled && this.gun.PrimaryPart) GunJamEffect.instance?.click(this.gun.PrimaryPart);
			return false;
		}
	}

	/** How far a shot goes off its bore, in radians to two sides; undefined from a cold gun */
	export function spreadOf(gun: BlockModel, { modifiers }: WeaponOutput): Vector2 | undefined {
		const heat = math.clamp((gun.GetAttribute(gunHeatAttribute) as number | undefined) ?? 0, 0, 1);
		if (heat === 0) return;

		// only what multiplies the speed is a barrel's doing
		let gain = 1;
		for (const { speedModifier } of modifiers) {
			if (speedModifier?.isRelative) gain *= speedModifier.value;
		}
		const most = math.clamp(spread.least + spread.perSpeed * (gain - 1), spread.least, spread.most);

		return randomSpread(most * heat);
	}

	/** A way off the bore by up to so many degrees, which {@link directionOf} takes no more than `spread.most` of */
	export function randomSpread(degrees: number): Vector2 {
		// the root spreads the shots evenly over the circle
		const off = math.rad(degrees) * math.sqrt(math.random());
		const around = math.random() * 2 * math.pi;
		return new Vector2(math.cos(around) * off, math.sin(around) * off);
	}

	/** The way a shot leaves a muzzle. `off` may come from another client */
	export function directionOf(muzzle: CFrame, off: Vector2 | undefined): Vector3 {
		const straight = muzzle.RightVector.mul(-1);
		if (!typeIs(off, "Vector2") || !(off.Magnitude <= math.rad(spread.most) + 0.001)) return straight;

		return straight.add(muzzle.UpVector.mul(math.tan(off.X))).add(muzzle.LookVector.mul(math.tan(off.Y))).Unit;
	}
}
