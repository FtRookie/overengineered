import { Physics } from "shared/Physics";

/** What the heating reads of a player's physics settings */
type PhysicsSettings = {
	readonly simplified_aerodynamics?: boolean;
	readonly airDensityMultiplier?: number;
};

/** Heating by the air at hypersonic speed, of wings and Ablators only */
export namespace AirHeating {
	/** Studs per second it starts at. Planes in realistic aerodynamics have far more drag, so they get less far */
	export const startSpeed = { simplified: 2500, realistic: 1500 } as const;
	/** Heat per second for each square stud of a block's surface, per unit of {@link excessOf} */
	export const gain = 3;
	/** Studs ahead of a wing, along its path, that an Ablator shields it from */
	export const shieldReach = 12;

	/** How far past the start speed a part flies, in thousands of studs per second, times the air's density; 0 below it */
	export function excessOf(part: BasePart, settings: PhysicsSettings | undefined): number {
		const speed = part.AssemblyLinearVelocity.Magnitude;
		const start = startSpeed[(settings?.simplified_aerodynamics ?? true) ? "simplified" : "realistic"];
		if (speed <= start) return 0;

		const density = Physics.GetAirDensityModifierOnHeight(
			Physics.LocalHeight.fromGlobal(part.Position.Y),
			math.clamp(settings?.airDensityMultiplier ?? 1, 0, 5),
		);
		return ((speed - start) / 1000) * density;
	}

	/** How squarely a moving part's top meets the air, from 0 to 1 */
	export function facing(part: BasePart): number {
		const velocity = part.AssemblyLinearVelocity;
		return velocity.Magnitude === 0 ? 0 : math.max(0, part.CFrame.UpVector.Dot(velocity.Unit));
	}
}
