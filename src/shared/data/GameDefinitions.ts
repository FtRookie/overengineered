import { Players, RunService } from "@rbxts/services";
import { PlayerRank } from "engine/shared/PlayerRank";

export type RadialUnit = "radian" | "degree" | "rpm";
export type DistanceUnit = "studs" | "meters" | "feet" | "miles";
export type WeightUnit = "rmu" | "kgs" | "lbs";
export type PowerUnit = "hp" | "kw" | "w";

export namespace GameDefinitions {
	export const isOfficialAwms = false;

	// Building
	export const MAX_SLOTS = 125; // against slot spam; PLAYER_STORAGE_CAP is the limit players meet

	export const SLOT_SIZE_CAP = 3_670_016; // 3.5 MB of JSON per slot, under 4MB that a datastore can hold
	export const PLAYER_STORAGE_CAP = 5_242_880; // 5MB for the player, of Zstd as the backend stores it

	export const REFERENCE_FPS = 60;

	export const MAX_ANGULAR_SPEED = 40;
	export const HEIGHT_OFFSET = -16384;

	// Units
	export const STUDS_TO_METERS = 0.28;
	export const METERS_TO_STUDS = 1 / STUDS_TO_METERS;
	export const STUDS_TO_KMH = 1.008;
	export const STUDS_TO_FEET = STUDS_TO_METERS * 3.280839895;
	export const STUDS_TO_MILES = STUDS_TO_FEET / 5280;
	export const STUDS_TO_MPH = STUDS_TO_MILES * 3600;

	/** Dry air at 20°C, 343 m/s. At ground level only: see Physics.GetSpeedOfSoundOnHeight */
	export const SPEED_OF_SOUND = 343 * METERS_TO_STUDS;

	export const RMU_TO_KG = 21.952;

	export const EARTH_GRAVITY = 9.80665;

	export const TORQUE_TO_NM = RMU_TO_KG * STUDS_TO_METERS * STUDS_TO_METERS;
	export const TORQUE_TO_LBFT = TORQUE_TO_NM / (0.45359237 * EARTH_GRAVITY * 0.3048);

	export const POWER_TO: Record<PowerUnit, number> = {
		hp: TORQUE_TO_NM / (550 * 0.3048 * 0.45359237 * EARTH_GRAVITY),
		kw: TORQUE_TO_NM / 1000,
		w: TORQUE_TO_NM,
	};
	export const RADIANS_TO: Record<RadialUnit, number> = {
		radian: 1,
		degree: math.deg(1),
		rpm: math.deg(1) / 6,
	};
	export const STUDS_TO: Record<DistanceUnit, number> = {
		studs: 1,
		meters: STUDS_TO_METERS,
		feet: STUDS_TO_FEET,
		miles: STUDS_TO_MILES,
	};
	export const RMU_TO: Record<WeightUnit, number> = {
		rmu: 1,
		kgs: RMU_TO_KG,
		lbs: RMU_TO_KG * 2.2046226218,
	};

	const icicle = 101023772575559;
	export const isTesting = RunService.IsStudio() || game.PlaceId === icicle;

	export function getMaxSlots(player: Player) {
		return PlayerRank.isDev(player) ? math.huge : MAX_SLOTS;
	}

	export function getEnvironmentInfo(): readonly string[] {
		const ret = [];

		ret.push("[Underengineered build]");
		if (Players.LocalPlayer) {
			ret.push(
				`User: ${Players.LocalPlayer.UserId} @${Players.LocalPlayer.Name} ${Players.LocalPlayer.DisplayName}`,
			);
		} else {
			ret.push("Server");
		}

		ret.push(`Build: ${RunService.IsStudio() ? "🔒 Studio" : game.PlaceVersion}`);
		ret.push(`Server: ${RunService.IsStudio() ? "🔒 Studio" : game.JobId}`);

		return ret;
	}
}
