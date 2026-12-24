import { RunService, Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { GetUnloadables } from "shared/MapLoadingConfigurator";

const Spin = {
	/** Radians a second about X, then Z: 1.5 times the 0.07 and 0.03 a frame at 20 frames a second of a1k0n.net's donut.js */
	x: 2.1,
	z: 0.9,
	/** Studs from the camera past which it holds still */
	range: 1000,
	checkInterval: 1,
} as const;

/** Turns the MAKS cube the way the spinning ASCII donut turns, while it is on the map and near the camera */
export class MaksCubeSpin extends HostedService {
	constructor() {
		super();

		const cube = GetUnloadables()
			.find((unloadable) => unloadable.Name === "MAKS")
			?.FindFirstChildWhichIsA("BasePart", true);
		if (!cube) return;

		const home = new CFrame(cube.Position);
		let spinning: RBXScriptConnection | undefined;
		const stop = () => {
			spinning?.Disconnect();
			spinning = undefined;
		};
		this.onDisable(stop);

		this.event.loop(Spin.checkInterval, () => {
			const camera = Workspace.CurrentCamera;
			const near =
				camera !== undefined &&
				cube.IsDescendantOf(Workspace) &&
				camera.CFrame.Position.sub(home.Position).Magnitude < Spin.range;
			if (!near) return stop();

			spinning ??= RunService.PreRender.Connect(() => {
				const now = time();
				cube.CFrame = home
					.mul(CFrame.Angles(0, 0, (now * Spin.z) % (2 * math.pi)))
					.mul(CFrame.Angles((now * Spin.x) % (2 * math.pi), 0, 0));
			});
		});
	}
}
