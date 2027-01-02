import { Physics } from "shared/Physics";

/** What the heating reads of a player's physics settings */
type PhysicsSettings = {
	readonly simplified_aerodynamics?: boolean;
	readonly airDensityMultiplier?: number;
	readonly airHeating?: boolean;
};

/** Heating by the air at hypersonic speed, of wings and Ablators only */
export namespace AirHeating {
	/** Studs per second it starts at. Planes in realistic aerodynamics have far more drag, so they get less far */
	export const startSpeed = { simplified: 2500, realistic: 1500 } as const;
	/** Heat per second for each square stud of a block's surface, per unit of {@link excessOf} */
	export const gain = 3;
	/** Studs ahead of a wing, along its path, that an Ablator shields it from */
	export const shieldReach = 12;

	const plasticFriction = new PhysicalProperties(Enum.Material.Plastic).Friction;
	const maxRoughness = 4;

	/** How far past the start speed a part flies, in thousands of studs per second, times the air's density; 0 below it */
	export function excessOf(part: BasePart, settings: PhysicsSettings | undefined): number {
		if (settings?.airHeating === false) return 0;

		const speed = part.AssemblyLinearVelocity.Magnitude;
		const start = startSpeed[(settings?.simplified_aerodynamics ?? true) ? "simplified" : "realistic"];
		if (speed <= start) return 0;

		const density = Physics.GetAirDensityModifierOnHeight(
			Physics.LocalHeight.fromGlobal(part.Position.Y),
			math.clamp(settings?.airDensityMultiplier ?? 1, 0, 5),
		);
		return ((speed - start) / 1000) * density;
	}

	/**
	 * How much more a surface of this friction is heated than one of plastic. By the Reynolds analogy air heats a surface
	 * in proportion to the drag of its skin, but roughness adds more drag than heat: Norris's fit to experiments is the
	 * ratio of the two frictions to the power of 0.68 Pr^0.215, 0.63 in air, and no more past a ratio of 4. A material's
	 * friction stands in for its roughness
	 */
	export function roughnessOf(friction: number): number {
		return math.clamp(friction / plasticFriction, 1 / maxRoughness, maxRoughness) ** 0.63;
	}

	/** How squarely a moving part's top meets the air, from 0 to 1 */
	export function facing(part: BasePart): number {
		const velocity = part.AssemblyLinearVelocity;
		return velocity.Magnitude === 0 ? 0 : math.max(0, part.CFrame.UpVector.Dot(velocity.Unit));
	}
}
