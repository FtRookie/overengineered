import { AssetService, CollectionService, RunService, Workspace } from "@rbxts/services";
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
	/** Radians below level with no wind, for the sock that does not bend; hanging lower, its mouth cuts through the pole */
	droop: math.rad(60),
	/** Share of the way to the wind's direction and height covered each second */
	response: 1.5,
	/** Radians of sway at full extension */
	swayYaw: math.rad(7),
	swayPitch: math.rad(5),
	/** Studs from the camera past which it holds still */
	range: 500,
	checkInterval: 1,
} as const;

/** The bending sock, drawn over the placed one with the same measures, in studs and shares of its length */
const Fabric = {
	/** From the pole's axis to the mouth, and on to the tail */
	cord: 1.12,
	length: 3.8,
	mouthRadius: 0.68,
	tailRadius: 0.33,
	cordWidth: 0.03,
	/** Bands along it, each `rings` rings long, checkered in quarters */
	bands: 5,
	rings: 2,
	segments: 12,
	red: Color3.fromRGB(214, 46, 54),
	white: Color3.fromRGB(222, 226, 230),
	dark: Color3.fromRGB(30, 30, 32),
	/** Radians below level with no wind, of the hoop at the mouth and of the cloth past it */
	hoopDroop: math.rad(35),
	clothDroop: math.rad(84),
	/** How much of the length is between hanging and filled */
	fold: 0.35,
	/** How much of the length the hoop holds open */
	open: 0.2,
	/** Thickness of the hanging cloth */
	flat: 0.45,
	/** Radians the ripples turn the tail at full extension, their waves along the sock, and radians a second */
	ripple: math.rad(12),
	waves: 1.3,
	rippleSpeed: 9,
} as const;
const fabricRings = Fabric.bands * Fabric.rings + 1;

type FabricMesh = {
	readonly mesh: EditableMesh;
	readonly part: MeshPart;
	/** Ring after ring from the mouth */
	readonly cloth: readonly number[];
	/** Four corners of each cord, two at the pole and two at the mouth */
	readonly cords: readonly number[];
};

/** The middle of the sock lying level, which the mesh is laid out around: vertices off centre draw shifted */
const fabricCenter = new Vector3(0, 0, -(Fabric.cord + Fabric.length) / 2);
const segmentAngle = (segment: number) => ((segment + 0.5) / Fabric.segments) * 2 * math.pi;
const cordOffsets = [0, 1, 2, 3].map((i) => {
	const angle = (i / 4) * 2 * math.pi;
	const across = new Vector3(-math.sin(angle), math.cos(angle), 0).mul(Fabric.cordWidth / 2);
	return { mouth: new Vector3(math.cos(angle), math.sin(angle), 0).mul(Fabric.mouthRadius), across };
});

/** Poses the sock's vertices, without ripples when there is no `now`; the mesh points down -Z from the pole */
const drape = (mesh: EditableMesh, cloth: readonly number[], cords: readonly number[], fill: number, now?: number) => {
	const hoopPitch = -Fabric.hoopDroop * (1 - fill);
	const hoop = CFrame.Angles(hoopPitch, 0, 0);
	const mouth = hoop.LookVector.mul(Fabric.cord);
	cordOffsets.forEach((cord, i) => {
		const tied = mouth.add(hoop.VectorToWorldSpace(cord.mouth));
		const across = hoop.VectorToWorldSpace(cord.across);
		mesh.SetPosition(cords[i * 4], across.sub(fabricCenter));
		mesh.SetPosition(cords[i * 4 + 1], across.mul(-1).sub(fabricCenter));
		mesh.SetPosition(cords[i * 4 + 2], tied.add(across).sub(fabricCenter));
		mesh.SetPosition(cords[i * 4 + 3], tied.sub(across).sub(fabricCenter));
	});

	const step = Fabric.length / (fabricRings - 1);
	let at = mouth;
	for (let ring = 0; ring < fabricRings; ring++) {
		const along = ring / (fabricRings - 1);
		const loose = math.min(along / Fabric.open, 1);
		const filled = math.clamp((fill * (1 + Fabric.fold) - along) / Fabric.fold, 0, 1);
		const hang = hoopPitch + (-Fabric.clothDroop - hoopPitch) * loose;

		const wave = along * Fabric.waves * 2 * math.pi - (now ?? 0) * Fabric.rippleSpeed;
		const ripple = now === undefined ? 0 : Fabric.ripple * along * fill;
		const pitch = hang + (hoopPitch - hang) * filled + math.sin(wave) * ripple * 0.6;
		const frame = CFrame.Angles(0, math.sin(wave * 0.8 + 1) * ripple, 0).mul(CFrame.Angles(pitch, 0, 0));
		if (ring > 0) at = at.add(frame.LookVector.mul(step));

		const radius = Fabric.mouthRadius + (Fabric.tailRadius - Fabric.mouthRadius) * along;
		const right = frame.RightVector.mul(radius);
		const up = frame.UpVector.mul(radius * (1 - (1 - Fabric.flat) * (1 - filled) * loose));
		const center = at.sub(fabricCenter);
		for (let segment = 0; segment < Fabric.segments; segment++) {
			const angle = segmentAngle(segment);
			mesh.SetPosition(
				cloth[ring * Fabric.segments + segment],
				center.add(right.mul(math.cos(angle))).add(up.mul(math.sin(angle))),
			);
		}
	}
};

// yields; undefined once the device's editable memory is spent
const buildFabric = (placed: MeshPart): FabricMesh | undefined => {
	let mesh: EditableMesh | undefined;
	try {
		mesh = AssetService.CreateEditableMesh() as EditableMesh | undefined;
		if (!mesh) return;

		const cloth: number[] = [];
		for (let i = 0; i < fabricRings * Fabric.segments; i++) cloth.push(mesh.AddVertex(Vector3.zero));
		const cords: number[] = [];
		for (let i = 0; i < cordOffsets.size() * 4; i++) cords.push(mesh.AddVertex(Vector3.zero));
		drape(mesh, cloth, cords, 1);

		const red = mesh.AddColor(Fabric.red, 1);
		const white = mesh.AddColor(Fabric.white, 1);
		const dark = mesh.AddColor(Fabric.dark, 1);
		const quad = (a: number, b: number, c: number, d: number, color: number) => {
			for (const face of [mesh!.AddTriangle(a, b, c), mesh!.AddTriangle(a, c, d)]) {
				mesh!.SetFaceColors(face, [color, color, color]);
			}
		};

		const quarter = Fabric.segments / 4;
		for (let ring = 0; ring < fabricRings - 1; ring++) {
			const band = math.floor(ring / Fabric.rings);
			for (let segment = 0; segment < Fabric.segments; segment++) {
				const nextSegment = (segment + 1) % Fabric.segments;
				const a = ring * Fabric.segments;
				const b = a + Fabric.segments;
				// quarters centred on the sides, the top and the bottom
				const side = math.floor(((segment + 1 + quarter / 2) % Fabric.segments) / quarter);
				quad(
					cloth[a + segment],
					cloth[a + nextSegment],
					cloth[b + nextSegment],
					cloth[b + segment],
					(band + side) % 2 === 0 ? red : white,
				);
			}
		}
		for (let i = 0; i < cords.size(); i += 4) quad(cords[i], cords[i + 1], cords[i + 3], cords[i + 2], dark);

		const shape = AssetService.CreateMeshPartAsync(Content.fromObject(mesh), {
			CollisionFidelity: Enum.CollisionFidelity.Box,
		});
		// a copy of the placed one, which draws both sides of its faces: a script cannot set that
		const part = placed.Clone();
		part.ClearAllChildren();
		CollectionService.RemoveTag(part, Windsock.tag);
		part.ApplyMesh(shape);
		part.Size = shape.Size;
		shape.Destroy();
		part.Name = "WindsockFabric";
		part.Color = new Color3(1, 1, 1);
		part.Material = Enum.Material.Fabric;
		part.CanCollide = false;
		part.CanQuery = false;
		part.CanTouch = false;
		return { mesh, part, cloth, cords };
	} catch {
		mesh?.Destroy();
	}
};

type Sock = {
	readonly part: MeshPart;
	/** Where the sock is tied to the pole */
	readonly hinge: Vector3;
	/** The sock from the hinge, level and pointing along -Z */
	readonly offset: CFrame;
	yaw: number;
	fill: number;
	fabric?: FabricMesh;
	/** Building, or could not be built */
	rigid?: "building" | "failed";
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
			if (!part.IsA("MeshPart") || !pole?.IsA("BasePart")) return;

			const hinge = new Vector3(pole.Position.X, part.Position.Y, pole.Position.Z);
			const yaw = yawOf(part.Position.sub(hinge));
			const sock: Sock = {
				part,
				hinge,
				offset: new CFrame(hinge).mul(CFrame.Angles(0, yaw, 0)).ToObjectSpace(part.CFrame),
				yaw,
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
			if (speed >= Windsock.turning) {
				// the short way round
				sock.yaw += (((yawOf(wind) - sock.yaw + math.pi) % (2 * math.pi)) - math.pi) * share;
			}

			const now = time();
			const yaw = sock.yaw + math.noise(now * 0.9, 0.5) * 2 * Windsock.swayYaw * sock.fill;
			const heading = new CFrame(sock.hinge).mul(CFrame.Angles(0, yaw, 0));
			if (sock.fabric) {
				const { mesh, part, cloth, cords } = sock.fabric;
				part.CFrame = heading.mul(new CFrame(fabricCenter));
				drape(mesh, cloth, cords, sock.fill, now);
				return;
			}

			const sway = math.noise(now * 1.7, 9.5) * 2 * Windsock.swayPitch * sock.fill;
			const pitch = -Windsock.droop * (1 - sock.fill) + sway;
			sock.part.CFrame = heading.mul(CFrame.Angles(pitch, 0, 0)).mul(sock.offset);
		};

		let near: Sock[] = [];
		const release = (sock: Sock) => {
			if (!sock.fabric) return;

			sock.fabric.part.Destroy();
			sock.fabric.mesh.Destroy();
			sock.fabric = undefined;
			sock.part.LocalTransparencyModifier = 0;
		};
		const weave = (sock: Sock) => {
			if (sock.fabric || sock.rigid) return;

			sock.rigid = "building";
			task.spawn(() => {
				const fabric = buildFabric(sock.part);
				sock.rigid = fabric ? undefined : "failed";
				if (!fabric) return;

				sock.fabric = fabric;
				if (!near.includes(sock)) return release(sock);

				swing(sock, Vector3.zero, 0);
				fabric.part.Parent = sock.part.Parent;
				sock.part.LocalTransparencyModifier = 1;
			});
		};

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
				if (!sock) continue;
				if (camera.CFrame.Position.sub(sock.hinge).Magnitude > Windsock.range) {
					release(sock);
					continue;
				}

				near.push(sock);
				weave(sock);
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
