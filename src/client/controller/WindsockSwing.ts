import { CollectionService, RunService, Workspace } from "@rbxts/services";
import { gustAt } from "client/controller/GameEnvironmentController";
import { HostedService } from "engine/shared/di/HostedService";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { Physics } from "shared/Physics";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

const KNOT = (1852 / 3600) * GameDefinitions.METERS_TO_STUDS;

const Windsock = {
	/** On the sock, placed level beside its pole */
	tag: "Windsock",
	pole: "WindsockPole",
	/** Fully extended in this wind (FAA AC 150/5345-27E), and turning with it from the lower one (27D) */
	extended: 15 * KNOT,
	turning: 3 * KNOT,
	/** Radians below level with no wind; hanging lower, the mouth cuts through the pole */
	droop: math.rad(60),
	/** Share of the way to the wind's direction and height covered each second */
	response: 1.5,
	/** Radians of sway at full extension */
	swayYaw: math.rad(7),
	swayPitch: math.rad(5),
	/** Studs from the camera past which it holds still */
	range: 1000,
	checkInterval: 1,
} as const;

type Sock = {
	readonly part: BasePart;
	/** Where the sock is tied to the pole */
	readonly hinge: Vector3;
	/** The sock from the hinge, level and pointing along -Z */
	readonly offset: CFrame;
	yaw: number;
	droop: number;
	fill: number;
};

const yawOf = (direction: Vector3) => math.atan2(-direction.X, -direction.Z);

/** Points the windsocks down the player's wind and gusts, hanging when it is calm or there is no air */
@injectable
export class WindsockSwing extends HostedService {
	constructor(@inject playerData: PlayerDataStorage) {
		super();

		const socks = new Map<Instance, Sock>();
		const sockOf = (part: Instance): Sock | undefined => {
			const known = socks.get(part);
			if (known) return known;

			const pole = part.Parent?.FindFirstChild(Windsock.pole);
			if (!part.IsA("BasePart") || !pole?.IsA("BasePart")) return;

			const hinge = new Vector3(pole.Position.X, part.Position.Y, pole.Position.Z);
			const yaw = yawOf(part.Position.sub(hinge));
			const sock: Sock = {
				part,
				hinge,
				offset: new CFrame(hinge).mul(CFrame.Angles(0, yaw, 0)).ToObjectSpace(part.CFrame),
				yaw,
				droop: Windsock.droop,
				fill: 0,
			};
			socks.set(part, sock);
			return sock;
		};

		const windNow = () => {
			const { windVelocity, gust } = playerData.config.get().environment.physics;
			return new Vector3(windVelocity.X, 0, windVelocity.Z).add(gustAt(gust));
		};
		const windAt = (sock: Sock, wind: Vector3) => {
			const { airDensityMultiplier } = playerData.config.get().environment.physics;
			const height = Physics.LocalHeight.fromGlobal(sock.hinge.Y);
			return Physics.GetAirDensityOnHeight(height, airDensityMultiplier) > 0 ? wind : Vector3.zero;
		};

		const swing = (sock: Sock, wind: Vector3, dt: number) => {
			const share = math.min(dt * Windsock.response, 1);
			const speed = wind.Magnitude;
			sock.fill += (math.min(speed / Windsock.extended, 1) - sock.fill) * share;
			sock.droop = Windsock.droop * (1 - sock.fill);
			if (speed >= Windsock.turning) {
				// the short way round
				sock.yaw += (((yawOf(wind) - sock.yaw + math.pi) % (2 * math.pi)) - math.pi) * share;
			}

			const now = time();
			const yaw = sock.yaw + math.noise(now * 0.9, 0.5) * 2 * Windsock.swayYaw * sock.fill;
			const pitch = -sock.droop + math.noise(now * 1.7, 9.5) * 2 * Windsock.swayPitch * sock.fill;
			sock.part.CFrame = new CFrame(sock.hinge)
				.mul(CFrame.Angles(0, yaw, 0))
				.mul(CFrame.Angles(pitch, 0, 0))
				.mul(sock.offset);
		};

		let near: Sock[] = [];
		let swinging: RBXScriptConnection | undefined;
		const stop = () => {
			swinging?.Disconnect();
			swinging = undefined;
		};
		this.onDisable(stop);

		this.event.loop(Windsock.checkInterval, () => {
			const camera = Workspace.CurrentCamera;
			if (!camera) return stop();

			const wind = windNow();
			near = [];
			let moving = false;
			for (const part of CollectionService.GetTagged(Windsock.tag)) {
				const sock = sockOf(part);
				if (!sock || camera.CFrame.Position.sub(sock.hinge).Magnitude > Windsock.range) continue;

				near.push(sock);
				moving ||= sock.fill > 0.01 || windAt(sock, wind) !== Vector3.zero;
			}

			if (!moving) {
				stop();
				for (const sock of near) swing(sock, Vector3.zero, 0);
				return;
			}

			swinging ??= RunService.PreRender.Connect((dt) => {
				const wind = windNow();
				for (const sock of near) swing(sock, windAt(sock, wind), dt);
			});
		});
	}
}
