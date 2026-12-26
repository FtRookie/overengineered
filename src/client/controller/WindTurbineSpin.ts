import { CollectionService, RunService, Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { Physics } from "shared/Physics";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

const Turbine = {
	/** On the blades, whose pivot is the middle of the hub with Z along the axle, toward the tower */
	tag: "WindTurbineFan",
	/** The tower beside the blades, whose pivot is on its own axis */
	stand: "Stand",
	/** Radians a second with no wind set */
	baseSpeed: 0.8,
	/** Radians a second added by each stud a second of the player's wind */
	perWind: 0.01,
	/** Three blades turning much faster than this look like they flicker or turn backwards */
	maxSpeed: 6,
	/** Share of the way to a new speed covered each second */
	response: 0.5,
	/** Radians a second the turbine turns to face the wind; 0.1 to 0.3 degrees is typical (patent US 11378057) */
	yawRate: math.rad(0.3),
	/** Radians between the directions of the two turbines furthest apart */
	yawSpread: math.rad(5),
	/** Studs from the camera past which it holds still */
	range: 10000,
	checkInterval: 1,
} as const;

type WindTurbine = {
	readonly fan: PVInstance;
	readonly stand: PVInstance;
	/** The tower as placed */
	readonly base: CFrame;
	/** The blades as placed, from the tower */
	readonly hub: CFrame;
	/** Which way the axle points as placed */
	readonly heading: number;
	readonly offset: number;
	/** How far it is turned from where it was placed */
	yaw: number;
	/** The yaw that faces the wind */
	aim: number;
	/** The yaw the tower was last drawn at */
	drawn?: number;
};

const headingOf = (direction: Vector3) => math.atan2(direction.X, direction.Z);
const turnToward = (turbine: WindTurbine, dt: number) => {
	const step = Turbine.yawRate * dt;
	turbine.yaw += math.clamp(turbine.aim - turbine.yaw, -step, step);
};

/** Turns the wind turbines to face the player's wind, and their blades faster in it and not at all without air */
@injectable
export class WindTurbineSpin extends HostedService {
	constructor(@inject playerData: PlayerDataStorage) {
		super();

		const turbines = new Map<Instance, WindTurbine>();
		const turbineOf = (fan: Instance): WindTurbine | undefined => {
			const known = turbines.get(fan);
			if (known) return known;

			const stand = fan.Parent?.FindFirstChild(Turbine.stand);
			if (!fan.IsA("PVInstance") || !stand?.IsA("PVInstance")) return;

			const base = stand.GetPivot();
			const offset = (math.random() - 0.5) * Turbine.yawSpread;
			const turbine: WindTurbine = {
				fan,
				stand,
				base,
				// a random start, so copies in a row do not spin in step
				hub: base.ToObjectSpace(fan.GetPivot()).mul(CFrame.Angles(0, 0, math.random() * 2 * math.pi)),
				heading: headingOf(fan.GetPivot().ZVector),
				offset,
				yaw: offset,
				aim: offset,
			};
			turbines.set(fan, turbine);
			return turbine;
		};

		let near: WindTurbine[] = [];
		let target = 0;
		let speed: number | undefined;
		let angle = 0;

		let spinning: RBXScriptConnection | undefined;
		const stop = () => {
			spinning?.Disconnect();
			spinning = undefined;
		};
		this.onDisable(stop);

		this.event.loop(Turbine.checkInterval, () => {
			const camera = Workspace.CurrentCamera;
			if (!camera) return stop();

			const { airDensityMultiplier, windVelocity } = playerData.config.get().environment.physics;
			const wind = new Vector3(windVelocity.X, 0, windVelocity.Z);

			near = [];
			target = 0;
			for (const fan of CollectionService.GetTagged(Turbine.tag)) {
				const turbine = turbineOf(fan);
				if (!turbine) continue;

				const height = Physics.LocalHeight.fromGlobal(turbine.base.mul(turbine.hub).Y);
				const air = Physics.GetAirDensityOnHeight(height, airDensityMultiplier) > 0;
				if (!air) {
					turbine.aim = turbine.yaw;
				} else if (wind.Magnitude > 0) {
					const facing = headingOf(wind) - turbine.heading + turbine.offset;
					// the short way round
					turbine.aim = turbine.yaw + ((facing - turbine.yaw + math.pi) % (2 * math.pi)) - math.pi;
				}

				if (camera.CFrame.Position.sub(turbine.base.Position).Magnitude > Turbine.range) {
					turnToward(turbine, Turbine.checkInterval);
					continue;
				}

				near.push(turbine);
				if (air) {
					const spin = Turbine.baseSpeed + wind.Magnitude * Turbine.perWind;
					target = math.max(target, math.min(spin, Turbine.maxSpeed));
				}
			}

			speed ??= target;
			if (near.isEmpty() || (target === 0 && speed < 0.01)) return stop();

			spinning ??= RunService.PreRender.Connect((dt) => {
				speed = speed! + (target - speed!) * math.min(dt * Turbine.response, 1);
				angle = (angle + speed * dt) % (2 * math.pi);

				const spin = CFrame.Angles(0, 0, angle);
				for (const turbine of near) {
					turnToward(turbine, dt);

					const tower = turbine.base.mul(CFrame.Angles(0, turbine.yaw, 0));
					turbine.fan.PivotTo(tower.mul(turbine.hub).mul(spin));
					if (turbine.drawn === turbine.yaw) continue;

					turbine.drawn = turbine.yaw;
					turbine.stand.PivotTo(tower);
				}
			});
		});
	}
}
