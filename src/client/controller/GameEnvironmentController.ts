import { RunService, Workspace } from "@rbxts/services";
import { LocalPlayerController } from "client/controller/LocalPlayerController";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { Component } from "engine/shared/component/Component";
import { BuildingManager } from "shared/building/BuildingManager";
import { Physics } from "shared/Physics";
import type { PlayModeController } from "client/modes/PlayModeController";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { SharedPlot } from "shared/building/SharedPlot";

/** Peak speed and gusts a minute of the synced gusts, which every client works out from the server's clock */
const syncedGustMax = 20;
const syncedGustRate = 6;

/** This moment's gust, flat; zero between gusts */
export const gustAt = (config: PhysicsConfiguration["gust"]): Vector3 => {
	if (!config.enabled) return Vector3.zero;

	// math.noise returned 0 for every input near the raw server time (about 1.8e9), so the time is kept within a day
	const now = Workspace.GetServerTimeNow() % 86400;
	const strength = config.sync
		? math.clamp(math.noise(now / 300, 300.5) + 0.5, 0, 1) * syncedGustMax
		: config.strength;
	if (strength <= 0) return Vector3.zero;

	const rate = config.sync ? syncedGustRate : config.frequency;
	// scaled so `rate` is the measured number of gusts a minute
	const burst = math.clamp(math.noise((now * rate) / 8, 0.5) * 4, 0, 1);
	if (burst <= 0) return Vector3.zero;

	const angle = math.noise(now / 120, 700.5) * 4 * math.pi;
	return new Vector3(math.cos(angle), 0, math.sin(angle)).mul(strength * burst * burst);
};

@injectable
export class GameEnvironmentController extends Component {
	constructor(@inject playerData: PlayerDataStorage, @inject plot: SharedPlot, @inject mode: PlayModeController) {
		super();

		// the only writer of these while enabled, so an unchanged value needs no engine write
		let lastAirDensity: number | undefined;
		let lastGravity: number | undefined;
		let lastGlobalWind: Vector3 | undefined;
		// whoever disabled it may have written its own values meanwhile, so the first update writes every one
		this.onEnable(() => {
			lastAirDensity = undefined;
			lastGravity = undefined;
			lastGlobalWind = undefined;
		});

		this.event.subscribe(RunService.PostSimulation, (dt) => {
			const playerHeight = LocalPlayerController.getPlayerRelativeHeight();
			const gravity = Physics.GetGravityOnHeight(
				playerHeight,
				playerData.config.get().environment.physics.customGravity,
			);

			const airDensity = Physics.GetAirDensityOnHeight(
				playerHeight,
				playerData.config.get().environment.physics.airDensityMultiplier,
			);
			if (airDensity !== lastAirDensity) {
				lastAirDensity = airDensity;
				Workspace.AirDensity = airDensity;
			}
			if (gravity !== lastGravity) {
				lastGravity = gravity;
				Workspace.Gravity = gravity;
			}

			let wind = playerData.config.get().environment.physics.windVelocity;
			const steady = wind.X !== 0 || wind.Z !== 0;
			const gust =
				mode.get() === "ride" ? gustAt(playerData.config.get().environment.physics.gust) : Vector3.zero;
			if ((steady || gust !== Vector3.zero) && mode.get() === "ride") {
				wind = wind.apply((c) => math.clamp(c, -10000, 10000));
				if (steady && wind.div(10) !== lastGlobalWind) {
					lastGlobalWind = wind.div(10);
					Workspace.GlobalWind = lastGlobalWind;
				}

				wind = new Vector3(wind.X, 0, wind.Z).add(gust);
				const max = wind.div(10).Abs();

				const apply = (part: BasePart, wind: Vector3, times = 1) => {
					// per axis in plain numbers: this runs for every part of the build every tick
					const delta = wind.sub(part.AssemblyLinearVelocity);
					const signX = math.sign(wind.X);
					const signZ = math.sign(wind.Z);
					const x = math.min(math.abs(delta.X), max.X) * math.sign(delta.X);
					const z = math.min(math.abs(delta.Z), max.Z) * math.sign(delta.Z);

					part.ApplyImpulse(
						new Vector3(math.sign(x) === signX ? x * times : 0, 0, math.sign(z) === signZ ? z * times : 0),
					);
				};

				const config = playerData.config.get().environment.physics;
				const vel = new Vector3(
					wind.X * (gravity / config.customGravity) * dt,
					0,
					wind.Z * (gravity / config.customGravity) * dt,
				);

				for (const block of plot.getBlocks()) {
					for (const part of block.GetDescendants()) {
						if (!part.IsA("BasePart")) continue;
						apply(part, vel);
					}
				}
				for (const [part, { blocks }] of BuildingManager.merged) apply(part, vel, blocks.size());

				const playerPart = LocalPlayer.humanoid.get()?.RootPart;
				if (playerPart) {
					apply(
						playerPart,
						new Vector3(
							wind.X * (gravity / config.customGravity) * dt,
							0,
							wind.Z * (gravity / config.customGravity) * dt,
						),
					);
				}
			}
		});
	}
}
