import { GameDefinitions } from "shared/data/GameDefinitions";
import { GameEnvironment } from "shared/data/GameEnvironment";

export type LocalHeight = number & { /** @hidden @deprecated */ ___nominal: "LocalHeight" };

export namespace Physics {
	export namespace LocalHeight {
		/** Returns a {@link LocalHeight} from a global Y value */
		export function fromGlobal(value: number): LocalHeight {
			return (value - GameDefinitions.HEIGHT_OFFSET) as LocalHeight;
		}

		/** Returns a {@link LocalHeight} from a "global-height-offset"-relative Y value */
		export function fromLocal(value: number): LocalHeight {
			return value as LocalHeight;
		}
	}

	const gravDiffModifier = GameEnvironment.EarthGravity / GameEnvironment.ZeroGravityHeight;
	export function GetGravityModifierOnHeight(value: LocalHeight, base?: number): number {
		return math.clamp(Physics.GetGravityOnHeight(value) / (base ?? GameEnvironment.EarthGravity), 0, 1);
	}

	export function GetGravityOnHeight(value: LocalHeight, base?: number): number {
		return math.max((base ?? GameEnvironment.EarthGravity) - value * gravDiffModifier, 0);
	}

	const airDensDiffModifier = GameEnvironment.EarthAirDensity / GameEnvironment.ZeroAirHeight;
	export function GetAirDensityModifierOnHeight(value: LocalHeight, multiplier: number = 1): number {
		const scale = math.max(multiplier, 0);
		return math.clamp(Physics.GetAirDensityOnHeight(value, scale) / GameEnvironment.EarthAirDensity, 0, scale);
	}

	export function GetAirDensityOnHeight(value: LocalHeight, multiplier: number = 1) {
		return math.max(GameEnvironment.EarthAirDensity - value * airDensDiffModifier, 0) * math.max(multiplier, 0);
	}

	// standard atmosphere: the speed of sound follows density^(1 / 8.51) up to 11 km, where air has 0.297 of its
	// density at sea level, and stays the same above
	const soundDensityExponent = 1 / 8.51;
	const soundDensityFloor = 0.297;
	/** Mach 1 in studs per second. The air density setting has no part in it: it does not change the temperature */
	export function GetSpeedOfSoundOnHeight(value: LocalHeight): number {
		const density = math.max(Physics.GetAirDensityModifierOnHeight(value), soundDensityFloor);
		return GameDefinitions.SPEED_OF_SOUND * density ** soundDensityExponent;
	}
}
