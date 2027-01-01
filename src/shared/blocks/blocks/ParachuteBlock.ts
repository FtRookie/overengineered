import { AssetService, Players, ReplicatedStorage, RunService, Workspace } from "@rbxts/services";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockLimits } from "shared/blocks/BlockLimits";
import { Motion } from "shared/blocks/PonderHelpers";
import { PublicEffects } from "shared/blocks/PublicEffects";
import { Colors } from "shared/Colors";
import { GameEnvironment } from "shared/data/GameEnvironment";
import type { PonderScope } from "client/ponders/Ponder";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: ["deploy", "canopySize", "canopyColor", "canopyImage"],
	input: {
		deploy: {
			displayName: "Deploy",
			types: {
				bool: {
					config: false,
					control: {
						config: {
							enabled: true,
							key: "P",
							reversed: false,
							switch: false,
						},
						canBeReversed: true,
						canBeSwitch: false,
					},
				},
			},
		},
		canopySize: {
			displayName: "Canopy Size",
			unit: "studs",
			types: { number: { config: 24, clamp: { showAsSlider: true, min: 8, max: 64 } } },
			connectorHidden: true,
		},
		canopyColor: {
			displayName: "Canopy Color",
			types: { color: { config: Colors.white } },
			connectorHidden: true,
		},
		canopyImage: {
			displayName: "Canopy Image",
			tooltip: "Image ID to cover the canopy, in place of Canopy Color. Empty for none",
			types: { string: { config: "", imageId: true } },
			connectorHidden: true,
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type ParachuteModel = BlockModel & {
	Pack: BasePart;
};

const maxEditableCanopies = 8; // per client; past it, the bone rig
const apexX = -1.65; // pack-local X where the lines meet, from the canopy as arranged against the pack in Studio

// the canopy mesh, measured in its own units in Studio: lines meet at the bottom, the skirt is the ring where the cloth
// starts, crown at the top; the lines join the skirt at seams a half step around from +X
const meshShape = {
	linesY: -19.3,
	skirtY: 7.07,
	crownY: 19.3,
	skirtRadius: 10.26,
	seamAngle: math.pi / 16,
} as const;

const sizeClamp = definition.input.canopySize.types.number.clamp;
const defaultSize = definition.input.canopySize.types.number.config;

// drag coefficient for a lone Parachute block (mass 3.07, measured in Studio) under a fully open default-size canopy
// to fall at `speed` studs/s at Gravity 70 and ground-level air
const calibratedDrag = (speed: number) =>
	(2 * 3.07 * 70) / (GameEnvironment.EarthAirDensity * math.pi * (defaultSize / 2) ** 2 * speed ** 2);

// fixme: tuning values, set to taste
const packedDrag = calibratedDrag(670);
const openDrag = calibratedDrag(11); // a player wearing one lands at about 25 studs/s
const packedFraction = 0.12; // packed radius over open radius
const ejectSpeed = 40; // studs/s
// fixme: recalled as the fill constant of a solid flat circular canopy (Knacke, Parachute Recovery Systems Design Manual), not checked against the source
const fillDiameters = 8; // canopy diameters of travel to fill
const cubeFraction = 0.03; // of the canopy's diameter
const cubeMassPerStud = 0.04; // per stud of canopy diameter; light cubes are flung apart by drag at high speed
const inflation = 0.5; // outward push, as a fraction of drag
const holdOpenAcceleration = 30; // studs/s², outward on each cube while descending
const minDescentSpeed = 2; // studs/s; slower counts as landed, so the canopy can collapse
const maxRepulsion = 10; // times holdOpenAcceleration, reached at a third of the open spacing
const fabricDamping = 10; // per second; neighbouring cubes' velocity difference closes at this rate
const clusterAcceleration = 200; // studs/s² on each cube of two canopies at the same spot
const clusterSpacing = 2; // canopies push apart until this many rim radii apart, summed
const tautFraction = 0.95; // of the line length
// the lines are springs scaled to the load: a rope between a heavy machine and the light cubes is more mass ratio than
// the solver holds, and the cubes fly apart
const lineStretch = 0.02; // of the line length, under the load's own weight
const maxLineLoad = 10; // times the load's own weight, shared across the lines
const cubeLoadFraction = 0.02; // of the load's mass, per cube, so a heavy load still gets stiff lines
const slowestStepRate = 60; // Hz; Adaptive stepping may run an assembly this slowly
const lineDiameters = 2; // line length, in canopy diameters
const maxLineReach = 2.5; // canopy diameters from where the lines meet; a cube past it is held there
const detachedSeconds = 20; // a cut-away canopy drifts this long before it is removed
// another player's canopy is placed from its owner's sends rather than simulated against a pack that moves in jumps
const poseInterval = 1 / 15; // seconds between the owner's sends
const poseSmoothing = 15; // per second, how fast the drawn shape closes on the last one received
// studs from the pack: the furthest a cube is let go, with a diameter to spare for where the lines meet
const maxPoseReach = sizeClamp.max * (maxLineReach + 1);

// bone rig: lines meet at the root bone; each chain runs root > line bone > skirt bone > bones up to the crown; the
// canopy opens along +Y
const template = () => ReplicatedStorage.Assets.Effects.ParachuteCanopyRig;

// world space, this frame
interface Shape {
	readonly apex: Vector3;
	readonly rim: readonly Vector3[];
	readonly center: Vector3; // of the rim
	readonly crown: Vector3;
	readonly axis: Vector3; // apex towards rim
}

// line lengths of a canopy, in skirt radii
interface Lines {
	readonly lineRadii: number; // apex to skirt
	readonly crownLineRadii: number; // apex to crown
	readonly crownRibRadii: number; // skirt to crown
}

interface Canopy {
	readonly part: MeshPart;
	readonly lines: Lines;
	readonly pose: (shape: Shape) => void;
	readonly destroy: () => void;
}

const editableLines: Lines = {
	lineRadii:
		math.sqrt((meshShape.skirtY - meshShape.linesY) ** 2 + meshShape.skirtRadius ** 2) / meshShape.skirtRadius,
	crownLineRadii: (meshShape.crownY - meshShape.linesY) / meshShape.skirtRadius,
	crownRibRadii:
		math.sqrt((meshShape.crownY - meshShape.skirtY) ** 2 + meshShape.skirtRadius ** 2) / meshShape.skirtRadius,
};

let editableCanopies = 0;

// undefined when the client is out of editable memory, at its cap, or the APIs are off
const createEditableCanopy = (diameter: number, count: number): Canopy | undefined => {
	if (editableCanopies >= maxEditableCanopies) return;
	editableCanopies++;

	const source = template();
	let mesh: EditableMesh | undefined;
	let part: MeshPart;
	let vertices: number[];
	try {
		mesh = AssetService.CreateEditableMeshAsync(Content.fromUri(source.MeshId));
		// with the API off in the experience's Security settings, creating works and the first read throws
		vertices = mesh.GetVertices();
		const created = AssetService.CreateMeshPartAsync(Content.fromObject(mesh), {
			CollisionFidelity: Enum.CollisionFidelity.Box,
		});
		// ApplyMesh leaves the template's rendering (DoubleSided, colour, material) on the clone
		part = source.Clone();
		part.ClearAllChildren();
		part.ApplyMesh(created);
		created.Destroy();
	} catch {
		mesh?.Destroy();
		editableCanopies--;
		return;
	}

	const loaded = mesh;
	const studsPerUnit = diameter / (2 * meshShape.skirtRadius);

	let low = new Vector3(math.huge, math.huge, math.huge);
	let high = low.mul(-1);

	// cloth vertex: angle in rim segments, distance from axis in skirt radii, depth skirt (0) to crown (1); the lines'
	// skirt ends are cloth vertices on the skirt, so they follow the rim
	const canopyIds: number[] = [];
	const segments: number[] = [];
	const radii: number[] = [];
	const depths: number[] = [];
	// line ends where the lines meet: offset from that point, studs
	const lineIds: number[] = [];
	const lineOffsets: Vector3[] = [];
	for (const id of vertices) {
		const position = loaded.GetPosition(id);
		low = low.Min(position);
		high = high.Max(position);

		if (position.Y < 0) {
			lineIds.push(id);
			lineOffsets.push(position.sub(new Vector3(0, meshShape.linesY, 0)).mul(studsPerUnit));
			continue;
		}

		const angle = math.atan2(position.Z, position.X) - meshShape.seamAngle;
		canopyIds.push(id);
		segments.push(((angle / (2 * math.pi)) * count) % count); // Luau % is floored, never negative
		radii.push(math.sqrt(position.X * position.X + position.Z * position.Z) / meshShape.skirtRadius);
		depths.push((position.Y - meshShape.skirtY) / (meshShape.crownY - meshShape.skirtY));
	}

	part.Size = high.sub(low).mul(studsPerUnit);

	let frame = CFrame.identity;
	return {
		part,
		lines: editableLines,
		pose: ({ apex, rim, center, crown, axis }) => {
			// crown towards +Y
			const out = rim[0].sub(center);
			const radial = out.sub(axis.mul(out.Dot(axis)));
			if (radial.Magnitude > 1e-3) frame = CFrame.fromMatrix(Vector3.zero, radial.Unit, axis);
			part.CFrame = frame.add(center);
			const dome = crown.sub(center);

			for (let i = 0; i < canopyIds.size(); i++) {
				const segment = segments[i];
				const k = math.floor(segment);
				const from = rim[k % count];
				const to = rim[(k + 1) % count];
				const edge = from.add(to.sub(from).mul(segment - k));
				const world = edge.sub(center).mul(radii[i]).add(dome.mul(depths[i]));
				loaded.SetPosition(canopyIds[i], frame.VectorToObjectSpace(world).div(studsPerUnit));
			}

			const meet = frame.VectorToObjectSpace(apex.sub(center));
			for (let i = 0; i < lineIds.size(); i++) {
				loaded.SetPosition(lineIds[i], meet.add(lineOffsets[i]).div(studsPerUnit));
			}
		},
		destroy: () => {
			editableCanopies--;
			part.Destroy();
			loaded.Destroy();
		},
	};
};

interface Chain {
	readonly line: Bone;
	readonly cloth: readonly Bone[]; // the skirt bone, then each bone after it towards the crown
}

const rootOf = (part: MeshPart) => part.FindFirstChildWhichIsA("Bone")!;

const chainsOf = (part: MeshPart): Chain[] => {
	const chains: Chain[] = [];
	for (const line of rootOf(part).GetChildren()) {
		if (!line.IsA("Bone")) continue;

		const cloth: Bone[] = [];
		let bone = line.FindFirstChildWhichIsA("Bone");
		while (bone) {
			cloth.push(bone);
			bone = bone.FindFirstChildWhichIsA("Bone");
		}
		chains.push({ line, cloth });
	}

	// in order around the axis, so neighbouring chains hang from neighbouring rim cubes
	const angleOf = (chain: Chain) => {
		const at = part.CFrame.PointToObjectSpace(chain.cloth[0].WorldPosition);
		return math.atan2(at.Z, at.X);
	};
	chains.sort((a, b) => angleOf(a) < angleOf(b));
	return chains;
};

// the rig as modelled, measured once; radii and heights in skirt radii
interface RigShape extends Lines {
	readonly chains: number;
	readonly skirtRadius: number; // studs
	// per chain, per cloth bone after the skirt: its distance from the axis over its skirt's, and its height above its
	// skirt as a fraction of the crown's
	readonly cloth: readonly (readonly { readonly radius: number; readonly height: number }[])[];
}

let measured: RigShape | undefined;
const rigShape = (): RigShape => {
	if (measured) return measured;

	const part = template();
	const inPart = (bone: Bone) => part.CFrame.PointToObjectSpace(bone.WorldPosition);
	const root = inPart(rootOf(part));
	const radial = (v: Vector3) => new Vector2(v.X - root.X, v.Z - root.Z).Magnitude;
	const crownY = part.Size.Y / 2; // top of the mesh

	const chains = chainsOf(part);
	let skirtY = 0;
	let skirtRadius = 0;
	let line = 0;
	for (const chain of chains) {
		const skirt = inPart(chain.cloth[0]);
		skirtY += skirt.Y;
		skirtRadius += radial(skirt);
		line += skirt.sub(root).Magnitude;
	}
	const n = chains.size();
	skirtY /= n;
	skirtRadius /= n;
	const crownHeight = crownY - skirtY;

	const cloth = chains.map((chain) => {
		const skirt = inPart(chain.cloth[0]);
		const levels: { radius: number; height: number }[] = [];
		for (let i = 1; i < chain.cloth.size(); i++) {
			const at = inPart(chain.cloth[i]);
			levels.push({ radius: radial(at) / radial(skirt), height: (at.Y - skirt.Y) / (crownY - skirt.Y) });
		}
		return levels;
	});

	measured = {
		chains: n,
		skirtRadius,
		lineRadii: line / n / skirtRadius,
		crownLineRadii: (crownY - root.Y) / skirtRadius,
		crownRibRadii: math.sqrt(skirtRadius ** 2 + crownHeight ** 2) / skirtRadius,
		cloth,
	};
	return measured;
};

// rotation turning `from` to point along `to`
const turn = (from: Vector3, to: Vector3) => {
	if (from.Magnitude < 1e-6 || to.Magnitude < 1e-6) return CFrame.identity;

	const a = from.Unit;
	const b = to.Unit;
	const cross = a.Cross(b);
	const sin = cross.Magnitude;
	if (sin < 1e-6) return CFrame.identity;
	return CFrame.fromAxisAngle(cross.div(sin), math.atan2(sin, a.Dot(b)));
};

const createRigCanopy = (diameter: number): Canopy => {
	const shape = rigShape();
	const part = template().Clone();
	const scale = diameter / 2 / shape.skirtRadius;

	// bones at rest in the part's space, scaled to this canopy
	const rest = new Map<Bone, CFrame>();
	for (const bone of part.GetDescendants()) {
		if (!bone.IsA("Bone")) continue;
		const at = part.CFrame.ToObjectSpace(bone.WorldCFrame);
		rest.set(bone, at.Rotation.add(at.Position.mul(scale)));
	}
	part.Size = part.Size.mul(scale);
	const openSize = part.Size;
	// bones move and turn but do not scale, so cloth drawn open-sized around a packed rim crosses through the axis;
	// the part is sized to the rim instead
	let drawnScale = 1;

	const root = rest.get(rootOf(part))!;
	const chains = chainsOf(part);
	const first = rest.get(chains[0].cloth[0])!.Position.sub(root.Position);
	const firstOut = new Vector3(first.X, 0, first.Z).Unit; // chain 0's skirt direction, part space
	const restFrame = CFrame.fromMatrix(Vector3.zero, firstOut, Vector3.yAxis);
	const targets: Vector3[] = [];
	const rests: CFrame[] = [];

	let rotation = CFrame.identity;
	return {
		part,
		lines: shape,
		destroy: () => part.Destroy(),
		pose: ({ apex, rim, center, crown, axis }) => {
			// the part's +Y along the axis, chain 0 towards rim cube 0, the root on the apex
			const out = rim[0].sub(center);
			const radial = out.sub(axis.mul(out.Dot(axis)));
			if (radial.Magnitude > 1e-3) {
				rotation = CFrame.fromMatrix(Vector3.zero, radial.Unit, axis).mul(restFrame.Inverse());
			}

			let spread = 0;
			for (const at of rim) {
				const fromCenter = at.sub(center);
				spread += fromCenter.sub(axis.mul(fromCenter.Dot(axis))).Magnitude;
			}
			const opened = math.clamp(spread / rim.size() / (diameter / 2), packedFraction, 1);
			if (math.abs(opened - drawnScale) > 0.01) {
				drawnScale = opened;
				part.Size = openSize.mul(opened);
			}

			const frame = new CFrame(apex.sub(rotation.mul(root.Position.mul(drawnScale)))).mul(rotation);
			part.CFrame = frame;

			const dome = crown.sub(center);
			for (let k = 0; k < chains.size(); k++) {
				const { line, cloth } = chains[k];
				const levels = shape.cloth[k];
				const lineRest = frame.mul(rest.get(line)!);

				const skirtAt = rim[k];
				const count = cloth.size();
				for (let i = 0; i < count; i++) {
					rests[i] = frame.mul(rest.get(cloth[i])!);
					if (i === 0) {
						targets[i] = skirtAt;
						continue;
					}

					const { radius, height } = levels[i - 1];
					targets[i] = center.add(skirtAt.sub(center).mul(radius)).add(dome.mul(height));
				}

				// on the apex rather than its rest point up the axis, so each line runs straight along its rope
				line.WorldCFrame = new CFrame(apex)
					.mul(turn(rests[0].Position.sub(lineRest.Position), skirtAt.sub(apex)))
					.mul(lineRest.Rotation);

				// each bone turned to point at the next as it does at rest; the last keeps the one before it
				let bend = CFrame.identity;
				for (let i = 0; i < count; i++) {
					if (i + 1 < count) {
						bend = turn(rests[i + 1].Position.sub(rests[i].Position), targets[i + 1].sub(targets[i]));
					}
					cloth[i].WorldCFrame = new CFrame(targets[i]).mul(bend).mul(rests[i].Rotation);
				}
			}
		},
	};
};

interface Deployment {
	taut: boolean;
	filled: number;
	detached: boolean;
	readonly diameter: number; // studs
	readonly color: Color3;
	readonly image: number; // asset ID, 0 for none
}

interface Line {
	readonly spring: SpringConstraint;
	readonly hook: Attachment;
	readonly length: number; // studs
}

interface Rig {
	readonly model: Model;
	readonly canopy: Canopy;
	readonly anchor: Attachment;
	readonly cutAway: () => void;
	readonly cubes: readonly BasePart[];
	readonly forces: readonly VectorForce[];
	readonly crown: BasePart;
	readonly crownForce: VectorForce;
	readonly ring: readonly RopeConstraint[];
	readonly lines: readonly Line[];
	readonly cubeMass: number;
	readonly lineLength: number; // studs
	readonly openChord: number; // studs between neighbouring cubes, fully open
	// last frame's, read by the other canopies
	center: Vector3;
	rimRadius: number; // studs
	remote: boolean; // another player's, placed from the owner's sends until it is cut away
	// remote: rim cubes then the crown, in the pack's space, as drawn and as last received
	readonly shown: Vector3[];
	target?: { readonly rim: readonly Vector3[]; readonly crown: Vector3 };
	sinceSent: number; // owner: seconds since the shape was last sent
}

const rigs = new Map<ParachuteModel, Rig>();
const deployments = new Map<ParachuteModel, Deployment>();
let canopyFolder: Folder | undefined;

const stowCanopy = (block: ParachuteModel) => {
	const rig = rigs.get(block);
	if (rig) {
		rig.anchor.Destroy();
		rig.model.Destroy();
		rig.canopy.destroy();
	}
	rigs.delete(block);
	deployments.delete(block);
};

PublicEffects.register("publicParachutes", (shouldStop) => {
	for (const [block] of deployments) {
		if (shouldStop(block)) stowCanopy(block);
	}
});

const rimPositions: Vector3[] = [];
const rimPushes: Vector3[] = [];

// mean distance of the rim cubes from the axis through their center
const spreadAround = (center: Vector3, axis: Vector3, count: number) => {
	let spread = 0;
	for (let i = 0; i < count; i++) {
		const out = rimPositions[i].sub(center);
		spread += out.sub(axis.mul(out.Dot(axis))).Magnitude;
	}
	return spread / count;
};

// a backstop for the springs, whose force is capped
export const leash = (cube: BasePart, apex: Vector3, apexVelocity: Vector3, reach: number) => {
	const out = cube.Position.sub(apex);
	const distance = out.Magnitude;
	if (!(distance > reach)) return;

	const direction = out.div(distance);
	cube.CFrame = new CFrame(apex.add(direction.mul(reach)));
	const outward = cube.AssemblyLinearVelocity.sub(apexVelocity).Dot(direction);
	if (outward > 0) cube.AssemblyLinearVelocity = cube.AssemblyLinearVelocity.sub(direction.mul(outward));
};

const stepRig = (block: ParachuteModel, rig: Rig, deployment: Deployment, dt: number) => {
	const radius = deployment.diameter / 2;
	const count = rig.cubes.size();

	const apex = rig.anchor.WorldPosition;
	const holder = rig.anchor.Parent;
	const apexVelocity = holder?.IsA("BasePart") ? holder.AssemblyLinearVelocity : Vector3.zero;
	const maxReach = deployment.diameter * maxLineReach;
	for (const cube of rig.cubes) leash(cube, apex, apexVelocity, maxReach);
	leash(rig.crown, apex, apexVelocity, maxReach);

	let center = Vector3.zero;
	let velocity = Vector3.zero;
	for (let i = 0; i < count; i++) {
		const cube = rig.cubes[i];
		rimPositions[i] = cube.Position;
		center = center.add(cube.Position);
		velocity = velocity.add(cube.AssemblyLinearVelocity);
	}
	center = center.div(count);
	velocity = velocity.div(count);

	const load = holder?.IsA("BasePart") ? holder.AssemblyMass : rig.cubeMass;
	// Gravity falls to 0 with height (GameEnvironmentController), and lines scaled to it would hold nothing there
	const weight = load * math.max(Workspace.Gravity, GameEnvironment.EarthGravity);
	for (const line of rig.lines) {
		// fixme: m·rate²/4 is an explicit integrator's stability bound, assumed for Roblox's spring; heavy loads thrashed without it
		const stiffness = math.min(
			weight / (rig.lines.size() * lineStretch * line.length),
			(rig.cubeMass * slowestStepRate ** 2) / 4,
		);
		line.spring.Stiffness = stiffness;
		line.spring.Damping = 2 * math.sqrt(stiffness * rig.cubeMass);
		line.spring.MaxForce = (weight * maxLineLoad) / rig.lines.size();
		line.spring.Enabled = line.hook.WorldPosition.sub(apex).Magnitude > line.length; // slack: no push
	}
	let reach = 0;
	for (let i = 0; i < count; i++) reach += rimPositions[i].sub(apex).Magnitude;
	reach /= count;

	const toCenter = center.sub(apex);
	const axis =
		toCenter.Magnitude > 0.001
			? toCenter.Unit
			: deployment.detached
				? rig.crown.Position.sub(center).Unit
				: block.Pack.CFrame.RightVector.mul(-1);

	const rimRadius = spreadAround(center, axis, count);
	const open = math.clamp(rimRadius / radius, 0, 1);
	const speed = velocity.Magnitude;

	if (!deployment.taut) {
		deployment.taut = deployment.detached || reach >= rig.lineLength * tautFraction;
	} else if (deployment.filled < 1) {
		deployment.filled = math.min(deployment.filled + (dt * speed) / (fillDiameters * deployment.diameter), 1);
		const eased = deployment.filled * deployment.filled * (3 - 2 * deployment.filled); // smoothstep
		const chord = rig.openChord * (packedFraction + (1 - packedFraction) * eased);
		for (const rope of rig.ring) rope.Length = chord;
	}

	const mouth = math.max(open, packedFraction);
	const spreadFraction = (mouth - packedFraction) / (1 - packedFraction);
	const coefficient = packedDrag + (openDrag - packedDrag) * spreadFraction;
	const area = math.pi * (radius * mouth) ** 2;
	const dragEach = (0.5 * Workspace.AirDensity * coefficient * area * speed * speed) / count;
	const drag = speed < 0.01 ? Vector3.zero : velocity.Unit.mul(-dragEach);
	// air pushes the rim out as far as the ring ropes allow; the steady part holds the shape at low drag
	const descending = deployment.taut && speed >= minDescentSpeed;
	const push = descending ? dragEach * inflation + rig.cubes[0].AssemblyMass * holdOpenAcceleration : 0;

	for (let i = 0; i < count; i++) {
		const out = rimPositions[i].sub(center);
		const radial = out.sub(axis.mul(out.Dot(axis)));
		rimPushes[i] = radial.Magnitude > 0.001 ? drag.add(radial.Unit.mul(push)) : drag;
	}

	// cubes repel, inverse-square on the open spacing and capped, so they spread evenly and never touch
	if (deployment.taut) {
		const strength = rig.cubes[0].AssemblyMass * holdOpenAcceleration;
		const nearest = rig.openChord / math.sqrt(maxRepulsion);
		for (let i = 0; i < count; i++) {
			for (let j = i + 1; j < count; j++) {
				const apart = rimPositions[i].sub(rimPositions[j]);
				if (apart.Magnitude < 0.001) continue;

				const distance = math.max(apart.Magnitude, nearest);
				const repel = apart.Unit.mul(strength * (rig.openChord / distance) ** 2);
				rimPushes[i] = rimPushes[i].add(repel);
				rimPushes[j] = rimPushes[j].sub(repel);
			}
		}
	}

	// neighbouring cubes resist moving against each other, as fabric does
	const damping = rig.cubeMass * fabricDamping;
	for (let i = 0; i < count; i++) {
		const j = (i + 1) % count;
		const drag = rig.cubes[j].AssemblyLinearVelocity.sub(rig.cubes[i].AssemblyLinearVelocity).mul(damping);
		rimPushes[i] = rimPushes[i].add(drag);
		rimPushes[j] = rimPushes[j].sub(drag);
	}

	// overlapping canopies push apart, harder the deeper, so a cluster spreads out
	rig.center = center;
	rig.rimRadius = rimRadius;
	let away = Vector3.zero;
	for (const [, other] of rigs) {
		if (other === rig) continue;

		const offset = center.sub(other.center);
		const distance = offset.Magnitude;
		const clearance = (rig.rimRadius + other.rimRadius) * clusterSpacing;
		if (distance >= clearance || distance < 0.001) continue;
		away = away.add(offset.Unit.mul(1 - distance / clearance));
	}
	const shove = away.mul(rig.cubes[0].AssemblyMass * clusterAcceleration);

	for (let i = 0; i < count; i++) rig.forces[i].Force = rimPushes[i].add(shove);
	rig.crownForce.Force = drag.add(axis.mul(push)).add(shove); // the same air pushes the crown out past the rim

	rig.canopy.pose({ apex, rim: rimPositions, center, crown: rig.crown.Position, axis });
};

const easeRemote = (rig: Rig, dt: number) => {
	const target = rig.target;
	if (!target) return;

	const blend = 1 - math.exp(-dt * poseSmoothing);
	const count = rig.cubes.size();
	for (let i = 0; i < count; i++) rig.shown[i] = rig.shown[i].Lerp(target.rim[i], blend);
	rig.shown[count] = rig.shown[count].Lerp(target.crown, blend);
};

const stepRemote = (block: ParachuteModel, rig: Rig) => {
	const frame = block.Pack.CFrame;
	const count = rig.cubes.size();

	let center = Vector3.zero;
	for (let i = 0; i < count; i++) {
		const world = frame.PointToWorldSpace(rig.shown[i]);
		rig.cubes[i].CFrame = new CFrame(world);
		rimPositions[i] = world;
		center = center.add(world);
	}
	center = center.div(count);
	const crown = frame.PointToWorldSpace(rig.shown[count]);
	rig.crown.CFrame = new CFrame(crown);

	const apex = rig.anchor.WorldPosition;
	const toCenter = center.sub(apex);
	const axis = toCenter.Magnitude > 0.001 ? toCenter.Unit : frame.RightVector.mul(-1);

	rig.center = center;
	rig.rimRadius = spreadAround(center, axis, count);

	rig.canopy.pose({ apex, rim: rimPositions, center, crown, axis });
};

/** Rim cubes then the crown, each within reach of the pack; NaN and infinities fail the comparison */
export const isValidParachutePose = (rim: readonly Vector3[], crown: Vector3): boolean => {
	if (rim.size() !== rigShape().chains) return false;
	if (!(crown.Magnitude <= maxPoseReach)) return false;
	for (const position of rim) {
		if (!(position.Magnitude <= maxPoseReach)) return false;
	}
	return true;
};

const sendPose = (block: ParachuteModel, rig: Rig) => {
	const frame = block.Pack.CFrame;
	events.pose.send({
		block,
		rim: rig.cubes.map((cube) => frame.PointToObjectSpace(cube.Position)),
		crown: frame.PointToObjectSpace(rig.crown.Position),
	});
};

// connected only while a parachute is deployed
let stepping: RBXScriptConnection | undefined;
const step = (dt: number) => {
	for (const [block, deployment] of deployments) {
		// fixme: live clients reach here with the Pack gone and its Destroying unfired; how it leaves is unconfirmed
		if (!block.FindFirstChild("Pack")) {
			stowCanopy(block);
			continue;
		}

		const rig = rigs.get(block);
		if (!rig) continue;

		if (rig.remote) {
			easeRemote(rig, dt);
			stepRemote(block, rig);
			continue;
		}

		stepRig(block, rig, deployment, dt);
		if (deployment.detached) continue;

		rig.sinceSent += dt;
		if (rig.sinceSent < poseInterval) continue;
		rig.sinceSent = 0;
		sendPose(block, rig);
	}

	if (deployments.size() > 0) return;
	stepping?.Disconnect();
	stepping = undefined;
};

const deployCanopy = (block: ParachuteModel, deployment: Deployment) => {
	const pack = block.Pack;
	const diameter = deployment.diameter;
	const count = rigShape().chains;

	const canopy = createEditableCanopy(diameter, count) ?? createRigCanopy(diameter);
	// stowed, redeployed or destroyed while the mesh loaded
	if (deployments.get(block) !== deployment || rigs.has(block) || pack.Parent === undefined) {
		canopy.destroy();
		return;
	}
	const shape = canopy.lines;
	const radius = diameter / 2;
	const remote = PublicEffects.ownerOf(block) !== Players.LocalPlayer?.UserId;

	const model = new Instance("Model");
	model.Name = "Parachute";

	const cloth = canopy.part;
	cloth.Name = "Cloth";
	cloth.Color = deployment.color;
	if (deployment.image > 0) cloth.TextureID = `rbxassetid://${deployment.image}`;
	cloth.Anchored = true;
	cloth.CanCollide = false;
	cloth.CanQuery = false;
	cloth.CanTouch = false;
	cloth.Parent = model;

	const anchor = new Instance("Attachment");
	anchor.Name = "ParachuteLines";
	anchor.Position = new Vector3(apexX, 0, 0);
	anchor.Parent = pack;

	const lineLength = diameter * lineDiameters;
	// the crown sits as far past the rim as the canopy was modelled, however long the lines
	const domeDepth = radius * (shape.crownLineRadii - math.sqrt(shape.lineRadii ** 2 - 1));
	const crownLineLength = math.sqrt(lineLength ** 2 - radius ** 2) + domeDepth;
	const openChord = 2 * radius * math.sin(math.pi / count);
	const cubeSize = diameter * cubeFraction;
	const packedRadius = radius * packedFraction;
	const mouth = pack.CFrame.mul(new CFrame(apexX - cubeSize, 0, 0));
	const cubeMass = math.max(cubeMassPerStud * diameter, pack.AssemblyMass * cubeLoadFraction);
	const density = math.clamp(cubeMass / cubeSize ** 3, 0.01, 100);

	const rope = (from: Attachment, to: Attachment, length: number) => {
		const constraint = new Instance("RopeConstraint");
		constraint.Attachment0 = from;
		constraint.Attachment1 = to;
		constraint.Length = length;
		constraint.Parent = model;
		return constraint;
	};

	const lines: Line[] = [];
	const line = (hook: Attachment, length: number) => {
		const spring = new Instance("SpringConstraint");
		spring.Attachment0 = anchor;
		spring.Attachment1 = hook;
		spring.FreeLength = length;
		spring.Enabled = !remote;
		spring.Parent = model;
		lines.push({ spring, hook, length });
	};

	// fixme: should be a Studio asset
	const looseCube = (name: string, cframe: CFrame) => {
		const part = new Instance("Part");
		part.Name = name;
		part.Size = Vector3.one.mul(cubeSize);
		part.Transparency = 1;
		part.CanQuery = false;
		part.CanTouch = false;
		part.EnableFluidForces = false;
		part.CustomPhysicalProperties = new PhysicalProperties(density, 2, 0, 100, 1); // max friction, outweighs the ground's
		part.CFrame = cframe;
		return part;
	};

	const cube = (name: string, cframe: CFrame, linesLength: number) => {
		const part = looseCube(name, cframe);
		part.Anchored = remote;
		part.CanCollide = !remote;
		part.Parent = model;

		const hook = new Instance("Attachment");
		hook.Parent = part;
		line(hook, linesLength);

		const force = new Instance("VectorForce");
		force.RelativeTo = Enum.ActuatorRelativeTo.World;
		force.ApplyAtCenterOfMass = true;
		force.Attachment0 = hook;
		force.Force = Vector3.zero;
		force.Parent = part;

		const apart = new Instance("NoCollisionConstraint");
		apart.Part0 = pack;
		apart.Part1 = part;
		apart.Parent = part;

		return { part, hook, force };
	};

	const rim: ReturnType<typeof cube>[] = [];
	for (let i = 0; i < count; i++) {
		const around = (i / count) * 2 * math.pi;
		const offset = new CFrame(0, math.cos(around) * packedRadius, math.sin(around) * packedRadius);
		rim.push(cube(`Rim${i}`, mouth.mul(offset), lineLength));
	}
	// packed, neighbouring cubes overlap; colliding, they settle face to face into a square
	for (let i = 0; i < count; i++) {
		const apart = new Instance("NoCollisionConstraint");
		apart.Part0 = rim[i].part;
		apart.Part1 = rim[(i + 1) % count].part;
		apart.Parent = rim[i].part;
	}
	const crown = cube("Crown", mouth.mul(new CFrame(-cubeSize, 0, 0)), crownLineLength);

	const cubes = rim.map((c) => c.part);
	const forces = rim.map((c) => c.force);
	const ring = rim.map((c, i) => rope(c.hook, rim[(i + 1) % count].hook, openChord * packedFraction));
	for (const c of rim) rope(c.hook, crown.hook, radius * shape.crownRibRadii);

	if (!canopyFolder) {
		canopyFolder = new Instance("Folder");
		canopyFolder.Name = "Parachutes";
		canopyFolder.Parent = Workspace;
	}
	model.Parent = canopyFolder;

	const parts = [...cubes, crown.part];
	if (!remote) {
		const launch = pack.CFrame.RightVector.mul(-ejectSpeed);
		for (const part of parts) {
			part.AssemblyLinearVelocity = pack.AssemblyLinearVelocity;
			part.ApplyImpulse(launch.mul(part.AssemblyMass));
		}
	}

	// the lines keep their joined end, now on a loose part instead of the pack
	const cutAway = () => {
		// another player's canopy drifts off under this client's physics from where it was last drawn
		if (rig.remote) {
			rig.remote = false;
			deployment.taut = true;
			deployment.filled = 1;
			for (const rope of ring) rope.Length = openChord;
			for (const part of parts) {
				part.Anchored = false;
				part.CanCollide = true;
				part.AssemblyLinearVelocity = pack.AssemblyLinearVelocity;
			}
		}

		const linesEnd = looseCube("LinesEnd", new CFrame(anchor.WorldPosition));
		if (pack.Parent) {
			const apart = new Instance("NoCollisionConstraint");
			apart.Part0 = pack;
			apart.Part1 = linesEnd;
			apart.Parent = linesEnd;
		}
		linesEnd.Parent = model;
		linesEnd.AssemblyLinearVelocity = pack.AssemblyLinearVelocity;

		anchor.Parent = linesEnd;
		anchor.Position = Vector3.zero;
	};

	const rig: Rig = {
		model,
		canopy,
		anchor,
		cutAway,
		cubes,
		forces,
		crown: crown.part,
		crownForce: crown.force,
		ring,
		lines,
		cubeMass: density * cubeSize ** 3,
		lineLength,
		openChord,
		center: mouth.Position,
		rimRadius: packedRadius,
		remote,
		shown: parts.map((part) => pack.CFrame.PointToObjectSpace(part.Position)),
		sinceSent: 0,
	};
	rigs.set(block, rig);
	if (deployment.detached) cutAway(); // cut away while the mesh loaded
	if (rig.remote) stepRemote(block, rig);
	else stepRig(block, rig, deployment, 0);
};

const detachCanopy = (block: ParachuteModel) => {
	const deployment = deployments.get(block);
	if (!deployment || deployment.detached) return;

	deployment.detached = true;
	rigs.get(block)?.cutAway();
	task.delay(detachedSeconds, () => {
		if (deployments.get(block) === deployment) stowCanopy(block);
	});
};

const updateEventType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<ParachuteModel>(),
	action: t.union(t.const("deploy"), t.const("detach")),
	size: t.numberWithBounds(sizeClamp.min, sizeClamp.max),
	color: t.color,
	image: t.numberWithBounds(0, 2 ** 53),
});

const update = ({ block, action, size, color, image }: t.Infer<typeof updateEventType>) => {
	if (!PublicEffects.isShown("publicParachutes", block)) return;
	if (!block.FindFirstChild("Pack")) return;
	if (action === "detach") {
		detachCanopy(block);
		return;
	}
	if (deployments.has(block)) return;
	if (size !== size) return; // NaN, which math.clamp passes through

	const deployment: Deployment = {
		taut: false,
		filled: 0,
		detached: false,
		diameter: math.clamp(size, sizeClamp.min, sizeClamp.max),
		color,
		image: image % 1 === 0 ? image : 0,
	};
	deployments.set(block, deployment);
	// a cut-away canopy goes with its block too, so none outlasts the ride
	block.Pack.Destroying.Once(() => stowCanopy(block));
	stepping ??= RunService.PostSimulation.Connect(step);
	task.spawn(() => deployCanopy(block, deployment)); // CreateMeshPartAsync yields; the synchronizer runs handlers inline
};

const poseEventType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<ParachuteModel>(),
	rim: t.array(t.vector3),
	crown: t.vector3,
});

const receivePose = ({ block, rim, crown }: t.Infer<typeof poseEventType>) => {
	const rig = rigs.get(block);
	if (!rig?.remote) return; // the owner's own send, fired locally too
	if (!isValidParachutePose(rim, crown)) return;

	rig.target = { rim, crown };
};

const events = {
	update: new BlockSynchronizer("b_parachute_update", updateEventType, update),
	pose: new BlockSynchronizer("b_parachute_pose", poseEventType, receivePose, "UnreliableRemoteEvent", { rim: 0.01 }),
} as const;

export type { Logic as ParachuteBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, ParachuteModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		let canopySize: number = definition.input.canopySize.types.number.config;
		this.onkFirstInputs(["canopySize"], ({ canopySize: value }) => (canopySize = value));
		let canopyColor: Color3 = definition.input.canopyColor.types.color.config;
		this.onkFirstInputs(["canopyColor"], ({ canopyColor: value }) => (canopyColor = value));
		let canopyImage = 0;
		this.onkFirstInputs(["canopyImage"], ({ canopyImage: value }) => {
			const id = tonumber(value.gsub("^%s*rbxassetid://", "")[0]);
			canopyImage = id !== undefined && id > 0 && id % 1 === 0 && id <= 2 ** 53 ? id : 0;
		});

		// first true deploys, the next detaches
		let deployed = false;
		let detached = false;
		this.onk(["deploy"], ({ deploy }) => {
			if (!deploy || detached) return;

			const action = deployed ? "detach" : "deploy";
			if (deployed) detached = true;
			deployed = true;
			events.update.sendOrBurn(
				{ block: this.instance, action, size: canopySize, color: canopyColor, image: canopyImage },
				this,
			);
		});
	}
}

const ponder = BlockCreation.ponder((p) => {
	const height = 50;
	// the smallest canopy, so its lines fit the scene
	const diameter = sizeClamp.min;
	const radius = diameter / 2;
	const lineLength = diameter * lineDiameters;
	// fixme: scripted, not the block's drag or the game's gravity; picked so the fall can be followed in the scene
	const openSpeed = 2;
	const fillSeconds = 1;
	const gravity = 35;

	/** Moves the pack down, never below the floor */
	const load = (s: PonderScope, pack: string) => {
		let fallen = 0;
		return (by: number) => {
			fallen = math.min(fallen + by, height);
			Motion.moveFromPlaced(s, [pack], new CFrame(0, -fallen, 0));
			return fallen >= height;
		};
	};

	/**
	 * Far enough back to show the load and the open canopy above it, which the ponder's own view, framed on the floor,
	 * cuts off; diagonal, where the ponder's box leaves the most room
	 */
	const view = (s: PonderScope) => {
		const yaw = math.rad(135);
		const pitch = math.rad(10);
		const focus = s.ponder.origin.Position.add(new Vector3(0, height * 0.8, 0));
		const eye = focus.add(
			new Vector3(math.sin(yaw) * math.cos(pitch), math.sin(pitch), math.cos(yaw) * math.cos(pitch)).mul(105),
		);
		const frame = CFrame.lookAt(eye, focus);
		s.lookThrough(() => frame, 45);
	};

	let cut: (() => void) | undefined;

	p.setTitle("Parachute", "Slowing a fall")
		.setFloorSize(60)
		.step(4, (s) => {
			cut = undefined;
			view(s);
			s.placeBlock("pack", "parachute", new CFrame(0, height, 0)) //
				.highlightBlock("pack", "The Parachute opens a canopy when Deploy turns true, P by default");
		})
		.step(3.5, (s) => {
			view(s);
			s.configure("pack", { deploy: { type: "bool", config: true } }).text(
				"Deploying opens the canopy, which slows the fall",
			);

			const count = rigShape().chains;
			const scene = s.ponder.scene;
			const canopy = createEditableCanopy(diameter, count) ?? createRigCanopy(diameter);
			// closed or restarted while the mesh loaded
			if (scene.isDestroyed()) {
				canopy.destroy();
				return;
			}
			const cloth = canopy.part;
			cloth.Color = definition.input.canopyColor.types.color.config;
			cloth.Anchored = true;
			cloth.CanCollide = false;
			cloth.CanQuery = false;
			cloth.CanTouch = false;
			cloth.Parent = s.ponder.world;
			scene.onDestroy(() => canopy.destroy());

			const shape = canopy.lines;
			const rim: Vector3[] = [];
			const drop = load(s, "pack");
			const pack = s.model<ParachuteModel>("pack").Pack;
			let speed = 0;
			let out = 0; // how far the canopy has left the pack, along the lines
			let filled = 0;
			let detachedApex: Vector3 | undefined;
			cut = () => (detachedApex = pack.CFrame.PointToWorldSpace(new Vector3(apexX, 0, 0)));

			s.sceneLoop((dt) => {
				const attached = detachedApex === undefined;
				if (attached && out >= lineLength * tautFraction) filled = math.min(filled + dt / fillSeconds, 1);
				const eased = filled * filled * (3 - 2 * filled); // smoothstep, as the canopy fills
				const open = packedFraction + (1 - packedFraction) * eased;

				speed += gravity * dt;
				if (attached) speed += (openSpeed - speed) * (1 - math.exp(-dt * 8 * eased));
				if (drop(speed * dt)) speed = 0;

				// out of the pack at the eject speed, until the lines are taut
				const rimRadius = radius * open;
				const reach = math.sqrt(lineLength ** 2 - rimRadius ** 2);
				out = math.min(out + ejectSpeed * dt, reach);

				if (detachedApex) detachedApex = detachedApex.add(new Vector3(3, -openSpeed, 0).mul(dt));
				const frame = pack.CFrame;
				const apex = detachedApex ?? frame.PointToWorldSpace(new Vector3(apexX, 0, 0));
				const axis = Vector3.yAxis;
				const center = apex.add(axis.mul(out));
				for (let i = 0; i < count; i++) {
					const around = (i / count) * 2 * math.pi;
					rim[i] = center
						.add(Vector3.xAxis.mul(math.cos(around) * rimRadius))
						.add(Vector3.zAxis.mul(math.sin(around) * rimRadius));
				}
				const dome = rimRadius * (shape.crownLineRadii - math.sqrt(shape.lineRadii ** 2 - 1));
				canopy.pose({ apex, rim, center, crown: center.add(axis.mul(dome)), axis });
			});
		})
		.step(5, (s) => {
			cut?.();
			view(s);
			s.text("Deploying again cuts the canopy away, and the Parachute falls");
		})
		.step(4, (s) => {
			view(s);
			s.highlightBlock("pack", "Canopy Size, Canopy Color and Canopy Image set how the canopy looks");
		});
});

export const ParachuteBlock = {
	...BlockCreation.defaults,
	id: "parachute",
	displayName: "Parachute",
	description: "Opens a canopy that slows the machine down; deploy again to cut it away",
	search: { partialAliases: ["drag", "drop"] },
	limitFamily: "parachutes",
	requirements: BlockLimits.achievements(["FALLEN_STAR"], 'Unlocked by the achievement "Fallen Star"'),

	logic: { definition, ctor: Logic, events },
	ponder,
} as const satisfies BlockBuilder;
