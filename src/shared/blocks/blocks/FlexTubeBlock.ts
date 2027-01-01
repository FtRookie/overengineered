import { AssetService, CollectionService, RunService, Workspace } from "@rbxts/services";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import { TagUtils } from "shared/utils/TagUtils";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	input: {},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type FlexTubeModel = BlockModel & {
	RopeSide: BasePart & {
		RopeConstraint: RopeConstraint;
		Attachment0: Attachment;
	};
	Side: BasePart & {
		Attachment1: Attachment;
	};
	// what is painted and selected; each client hides it for the tube it draws, or bends it by its bones
	Tube: MeshPart;
};

// at scale 1: the asset's distance between its two hooks, on its two faces, and the width of its cell
const restLength = 2;
const restDiameter = 2;
const lengthOf = (block: FlexTubeModel) => restLength * (BlockManager.manager.scale.get(block)?.Y ?? 1);

const lookOf = (block: FlexTubeModel) => {
	const scale = BlockManager.manager.scale.get(block) ?? Vector3.one;
	return { length: lengthOf(block), diameter: restDiameter * math.min(scale.X, scale.Z) };
};
type Look = ReturnType<typeof lookOf>;

const paintedProperties = ["Color", "Material", "Transparency"] as const;
const copyPaint = (from: BasePart, to: BasePart) => {
	to.Color = from.Color;
	to.Material = from.Material;
	to.Transparency = from.Transparency;
};

// fixme: tuning values, set to taste
const maxEditableTubes = 64; // per client; past it, the model's own Tube bent by its bones
const curveSamples = 16;
const shapeInterval = 1 / 15;
const shapeResendInterval = 1;
const shapeSmoothing = 15; // per second

// on the FabricTube mesh, the links at each end from its face up to the first fold: the rim, which does not fold
const rimLinks = 2;

/** The tube as modelled: rings of vertices along its length, with radii in outer radii */
interface Segment {
	readonly rings: readonly number[]; // fraction along the tube, ascending
	readonly radii: readonly number[]; // per ring, of its outermost vertex
	readonly ringOf: readonly number[]; // per vertex
	readonly ys: readonly number[];
	readonly zs: readonly number[];
	readonly triangles: readonly number[]; // vertex indices, three per triangle
}

// every Flex Tube is the same mesh
let segment: Segment | undefined;
const loadSegment = (meshId: string): Segment | undefined => {
	if (segment) return segment;

	let mesh: EditableMesh | undefined;
	try {
		mesh = AssetService.CreateEditableMeshAsync(Content.fromUri(meshId));
		const ids = mesh.GetVertices();
		const index = new Map<number, number>();
		const positions: Vector3[] = [];
		let low = math.huge;
		let high = -math.huge;
		let radius = 0;
		for (const id of ids) {
			const position = mesh.GetPosition(id);
			index.set(id, positions.size());
			positions.push(position);
			low = math.min(low, position.X);
			high = math.max(high, position.X);
			radius = math.max(radius, math.sqrt(position.Y ** 2 + position.Z ** 2));
		}

		const ringIndex = new Map<number, number>();
		const fractions: number[] = [];
		const keys: number[] = [];
		for (const position of positions) {
			const key = math.round(((position.X - low) / (high - low)) * 1000);
			keys.push(key);
			if (!ringIndex.has(key)) {
				ringIndex.set(key, 0);
				fractions.push(key);
			}
		}
		fractions.sort();
		fractions.forEach((key, i) => ringIndex.set(key, i));

		const ringOf = keys.map((key) => ringIndex.get(key)!);
		const radii = fractions.map(() => 0);
		positions.forEach((p, i) => {
			radii[ringOf[i]] = math.max(radii[ringOf[i]], math.sqrt(p.Y ** 2 + p.Z ** 2) / radius);
		});

		const triangles: number[] = [];
		for (const face of mesh.GetFaces() as number[]) {
			const corners = (mesh.GetFaceVertices(face) as number[]).map((id) => index.get(id)!);
			for (let i = 1; i + 1 < corners.size(); i++) triangles.push(corners[0], corners[i], corners[i + 1]);
		}

		segment = {
			rings: fractions.map((key) => key / 1000),
			radii,
			ringOf,
			ys: positions.map((p) => p.Y / radius),
			zs: positions.map((p) => p.Z / radius),
			triangles,
		};
	} catch {
		// a device out of memory for it may have some at the next tube
	}
	mesh?.Destroy();

	return segment;
};

/*
 * The folds are hinged at every ring: a link between two rings keeps its length and turns, so a fold's axial reach
 * shortens as it bulges and is longest lying straight. Links that keep their radius and the rims do not turn.
 */
const isFold = (shape: Segment, link: number) =>
	link >= rimLinks && link < shape.rings.size() - 1 - rimLinks && shape.radii[link + 1] !== shape.radii[link];

/** The tube's axial length when every fold reaches `stretch` times as far as modelled, up to lying straight */
const spanAt = (shape: Segment, look: Look, stretch: number) => {
	const radius = look.diameter / 2;
	let total = 0;
	for (let i = 0; i < shape.rings.size() - 1; i++) {
		const along = (shape.rings[i + 1] - shape.rings[i]) * look.length;
		if (!isFold(shape, i)) {
			total += along;
			continue;
		}

		const across = (shape.radii[i + 1] - shape.radii[i]) * radius;
		total += math.min(math.sqrt(along * along + across * across), stretch * along);
	}
	return total;
};

/** The stretch at which every fold lies straight */
const straightStretch = (shape: Segment, look: Look) => {
	const radius = look.diameter / 2;
	let most = 1;
	for (let i = 0; i < shape.rings.size() - 1; i++) {
		if (!isFold(shape, i)) continue;

		const along = (shape.rings[i + 1] - shape.rings[i]) * look.length;
		const across = (shape.radii[i + 1] - shape.radii[i]) * radius;
		most = math.max(most, math.sqrt(along * along + across * across) / along);
	}
	return most;
};

const longestSpan = (shape: Segment, look: Look) => spanAt(shape, look, straightStretch(shape, look));

const ringAlong: number[] = [];
const ringScale: number[] = [];
const ringRadius: number[] = [];

/** The rings where the rim at each end meets the folds */
const foldStart = () => rimLinks;
const foldEnd = (shape: Segment) => shape.rings.size() - 1 - rimLinks;

/**
 * Folds the part of the tube between its rims to an axial length of `span`, into {@link ringAlong}, from the first of
 * those rings, and {@link ringScale}
 */
const fold = (shape: Segment, look: Look, span: number) => {
	const first = foldStart();
	const last = foldEnd(shape);
	const rims =
		(shape.rings[first] - shape.rings[0] + shape.rings[shape.rings.size() - 1] - shape.rings[last]) * look.length;
	let low = 0;
	let high = straightStretch(shape, look);
	for (let k = 0; k < 16; k++) {
		const middle = (low + high) / 2;
		if (spanAt(shape, look, middle) < span + rims) low = middle;
		else high = middle;
	}
	const stretch = (low + high) / 2;

	const radius = look.diameter / 2;
	let along = 0;
	let across = shape.radii[first] * radius;
	ringAlong[first] = 0;
	ringRadius[first] = across;
	for (let i = first; i < last; i++) {
		const reach = (shape.rings[i + 1] - shape.rings[i]) * look.length;
		const rise = (shape.radii[i + 1] - shape.radii[i]) * radius;
		if (isFold(shape, i)) {
			const link = math.sqrt(reach * reach + rise * rise);
			const turned = math.min(link, stretch * reach);
			along += turned;
			across += math.sign(rise) * math.sqrt(math.max(link * link - turned * turned, 0));
		} else {
			along += reach;
			across += rise;
		}
		ringAlong[i + 1] = along;
		ringRadius[i + 1] = across;
	}

	// the far rim keeps its radius, so what the folds leave over is spread along them; past lying straight or folded
	// flat, the folds stretch or squash
	const miss = across - shape.radii[last] * radius;
	const fit = along > 1e-6 ? span / along : 0;
	for (let i = first; i <= last; i++) {
		const corrected = ringRadius[i] - (along > 1e-6 ? miss * (ringAlong[i] / along) : 0);
		ringScale[i] = corrected / (shape.radii[i] * radius);
		ringAlong[i] *= fit;
	}
};

const anyPerpendicular = (v: Vector3) => {
	const other = math.abs(v.Y) < 0.9 ? Vector3.yAxis : Vector3.xAxis;
	return v.Cross(other).Unit;
};

const bezier = (p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, k: number) => {
	const u = 1 - k;
	return p0
		.mul(u * u * u)
		.add(p1.mul(3 * u * u * k))
		.add(p2.mul(3 * u * k * k))
		.add(p3.mul(k * k * k));
};

interface Visual {
	readonly model: FlexTubeModel;
	part?: MeshPart;
	mesh?: EditableMesh;
	vertices: number[];
	// in place of a drawn tube: the model's own Tube, bent by its bones
	skinned?: { readonly tube: MeshPart; readonly bones: readonly Bone[] };
	look: Look;
	lastA?: CFrame;
	lastB?: CFrame;
	dirty: boolean;
	destroyed: boolean;
	// from the owner, B's hook in A's: received, and as shown while it eases towards that
	received?: CFrame;
	shown?: CFrame;
	sent?: CFrame; // by the owner, B's hook in A's
	sinceSent: number;
	readonly connections: RBXScriptConnection[];
}

const visuals = new Map<FlexTubeModel, Visual>();
/** The tubes whose logic runs on this client, which sends their shape */
const owned = new Set<FlexTubeModel>();
let editableTubes = 0;
let folder: Folder | undefined;

const releaseMesh = (visual: Visual) => {
	if (visual.mesh) {
		editableTubes--;
		visual.mesh.Destroy();
		visual.mesh = undefined;
	}
	visual.part?.Destroy();
	visual.part = undefined;
	visual.vertices = [];
};

// yields
const buildMesh = (visual: Visual) => {
	// the tag on RopeSide can arrive before the rest of the model
	const tube = visual.model.WaitForChild("Tube", 10) as FlexTubeModel["Tube"] | undefined;
	if (!tube) return;

	const shape = loadSegment(tube.MeshId);
	if (!shape || editableTubes >= maxEditableTubes) {
		useBones(visual, tube);
		return;
	}

	editableTubes++;
	let mesh: EditableMesh | undefined;
	try {
		mesh = AssetService.CreateEditableMesh();
		if (!mesh) throw "out of memory";

		// laid out as modelled, so the part's size holds the mesh at one stud per unit whatever the look becomes
		const length = visual.look.length;
		const radius = visual.look.diameter / 2;
		const vertices: number[] = [];
		for (let i = 0; i < shape.ys.size(); i++) {
			const along = (shape.rings[shape.ringOf[i]] - 0.5) * length;
			vertices.push(mesh.AddVertex(new Vector3(along, shape.ys[i] * radius, shape.zs[i] * radius)));
		}
		for (let i = 0; i < shape.triangles.size(); i += 3) {
			mesh.AddTriangle(
				vertices[shape.triangles[i]],
				vertices[shape.triangles[i + 1]],
				vertices[shape.triangles[i + 2]],
			);
		}

		const part = AssetService.CreateMeshPartAsync(Content.fromObject(mesh), {
			CollisionFidelity: Enum.CollisionFidelity.Box,
		});
		part.Size = new Vector3(length, radius * 2, radius * 2);
		if (visual.destroyed || !tube.Parent) {
			part.Destroy();
			mesh.Destroy();
			editableTubes--;
			return;
		}

		part.Name = "FlexTube";
		part.Anchored = true;
		part.CanCollide = false;
		part.CanQuery = false;
		part.CanTouch = false;
		copyPaint(tube, part);
		if (!folder) {
			folder = new Instance("Folder");
			folder.Name = "FlexTubes";
			folder.Parent = Workspace;
		}
		part.Parent = folder;
		tube.LocalTransparencyModifier = 1;

		visual.mesh = mesh;
		visual.vertices = vertices;
		visual.part = part;
		visual.dirty = true;
		for (const property of paintedProperties) {
			visual.connections.push(tube.GetPropertyChangedSignal(property).Connect(() => copyPaint(tube, part)));
		}
	} catch {
		mesh?.Destroy();
		editableTubes--;
		useBones(visual, tube);
	}
};

const useBones = (visual: Visual, tube: MeshPart) => {
	if (visual.destroyed || !tube.Parent) return;

	visual.skinned = { tube, bones: tube.GetChildren().filter((child): child is Bone => child.IsA("Bone")) };
	visual.dirty = true;
};

const ringPositions: Vector3[] = [];
const ringNormals: Vector3[] = [];
const ringBinormals: Vector3[] = [];
const points: Vector3[] = [];
const normals: Vector3[] = [];
const distances: number[] = [];

const flat = (v: Vector3, axis: Vector3) => {
	const across = v.sub(axis.mul(v.Dot(axis)));
	return across.Magnitude > 1e-6 ? across.Unit : anyPerpendicular(axis);
};

/**
 * The curve leaving `from` along `outFrom` and arriving at `to` along `outTo` reversed, sampled into {@link points}, with
 * their distance along it in {@link distances} and normals starting across `side` in {@link normals}; returns its length
 */
const trace = (from: Vector3, outFrom: Vector3, to: Vector3, outTo: Vector3, side: Vector3) => {
	const reach = to.sub(from).Magnitude / 3;
	const p1 = from.add(outFrom.mul(reach));
	const p2 = to.add(outTo.mul(reach));

	// rotation-minimising frames by double reflection, so the tube does not twist along a bend
	let total = 0;
	for (let i = 0; i <= curveSamples; i++) {
		const point = bezier(from, p1, p2, to, i / curveSamples);
		if (i > 0) total += point.sub(points[i - 1]).Magnitude;
		points[i] = point;
		distances[i] = total;
	}
	const tangentAt = (i: number) => {
		const before = points[math.max(i - 1, 0)];
		const after = points[math.min(i + 1, curveSamples)];
		const d = after.sub(before);
		return d.Magnitude > 1e-6 ? d.Unit : outFrom;
	};
	let tangent = tangentAt(0);
	normals[0] = flat(side, tangent);
	for (let i = 0; i < curveSamples; i++) {
		const following = tangentAt(i + 1);
		const v1 = points[i + 1].sub(points[i]);
		const c1 = v1.Dot(v1);
		if (c1 < 1e-12) {
			normals[i + 1] = normals[i];
			tangent = following;
			continue;
		}
		const reflectedNormal = normals[i].sub(v1.mul((2 / c1) * v1.Dot(normals[i])));
		const reflectedTangent = tangent.sub(v1.mul((2 / c1) * v1.Dot(tangent)));
		const v2 = following.sub(reflectedTangent);
		const c2 = v2.Dot(v2);
		normals[i + 1] = c2 < 1e-12 ? reflectedNormal : reflectedNormal.sub(v2.mul((2 / c2) * v2.Dot(reflectedNormal)));
		tangent = following;
	}
	return total;
};

/** `a` and `b` are the hooks, each turned as its end part: the tube leaves A along its up and B against its up */
const draw = (visual: Visual, shape: Segment, mesh: EditableMesh, hookA: CFrame, hookB: CFrame) => {
	const part = visual.part!;
	const a = hookA.Position;
	const b = hookB.Position;
	const outA = hookA.UpVector;
	const sideA = hookA.RightVector;
	const outB = hookB.UpVector.mul(-1);
	const center = a.add(b).div(2);
	const radius = visual.look.diameter / 2;

	// the rims stand straight out of their faces, and the folds bend between them
	const first = foldStart();
	const last = foldEnd(shape);
	const rings = shape.rings.size();
	const length = visual.look.length;
	const foldA = a.add(outA.mul((shape.rings[first] - shape.rings[0]) * length));
	const foldB = b.add(outB.mul((shape.rings[rings - 1] - shape.rings[last]) * length));
	const total = trace(foldA, outA, foldB, outB, sideA);

	fold(shape, visual.look, total);

	// rigid on their faces, each turned as the folds meet it so they do not twist
	const normalA = flat(normals[0], outA);
	const normalB = flat(normals[curveSamples], outB);
	for (let r = 0; r < rings; r++) {
		if (r > first && r < last) continue;

		const atA = r <= first;
		const out = atA ? outA : outB;
		const normal = atA ? normalA : normalB;
		const position = atA
			? a.add(outA.mul((shape.rings[r] - shape.rings[0]) * length))
			: b.add(outB.mul((shape.rings[rings - 1] - shape.rings[r]) * length));
		// the folds run from A to B, so B's rim faces back along its own direction
		const binormal = (atA ? out : out.mul(-1)).Cross(normal);
		ringPositions[r] = position.sub(center);
		ringNormals[r] = normal.mul(radius);
		ringBinormals[r] = binormal.mul(radius);
	}

	let sample = 0;
	for (let r = first + 1; r < last; r++) {
		const target = ringAlong[r];
		while (sample < curveSamples - 1 && distances[sample + 1] < target) sample++;

		const span = distances[sample + 1] - distances[sample];
		const u = span > 1e-9 ? math.clamp((target - distances[sample]) / span, 0, 1) : 0;
		const position = points[sample].Lerp(points[sample + 1], u);
		const along = points[sample + 1].sub(points[sample]);
		const normal = normals[sample].Lerp(normals[sample + 1], u).Unit;
		const binormal = along.Magnitude > 1e-9 ? along.Unit.Cross(normal) : anyPerpendicular(normal);
		const ring = radius * ringScale[r];
		ringPositions[r] = position.sub(center);
		ringNormals[r] = normal.mul(ring);
		ringBinormals[r] = binormal.mul(ring);
	}

	for (let i = 0; i < shape.ys.size(); i++) {
		const r = shape.ringOf[i];
		mesh.SetPosition(
			visual.vertices[i],
			ringPositions[r].add(ringNormals[r].mul(shape.ys[i])).add(ringBinormals[r].mul(shape.zs[i])),
		);
	}
	part.CFrame = new CFrame(center);
};

const hookOf = (part: BasePart, hook: Attachment) => part.CFrame.Rotation.add(hook.WorldPosition);

/** The tube's frame `distance` along it from A when it lies straight: along the tube, turned as the curve starts */
const restFrame = (hookA: CFrame, distance: number) =>
	CFrame.fromMatrix(
		hookA.Position.add(hookA.UpVector.mul(distance)),
		hookA.UpVector,
		flat(hookA.RightVector, hookA.UpVector),
	);

/** The curve's frame `distance` along what {@link trace} last sampled, set as {@link restFrame} is */
const frameAt = (distance: number, fallback: Vector3) => {
	let sample = 0;
	while (sample < curveSamples - 1 && distances[sample + 1] < distance) sample++;

	const span = distances[sample + 1] - distances[sample];
	const u = span > 1e-9 ? math.clamp((distance - distances[sample]) / span, 0, 1) : 0;
	const along = points[sample + 1].sub(points[sample]);
	const tangent = along.Magnitude > 1e-9 ? along.Unit : fallback;
	const normal = flat(normals[sample].Lerp(normals[sample + 1], u), tangent);
	return CFrame.fromMatrix(points[sample].Lerp(points[sample + 1], u), tangent, normal);
};

/**
 * Bends the skinned Tube along the curve the drawn tube would take, each bone as far along it as it rests along the
 * tube; the bone at A stays as it rests, so the base keeps flush with its face
 */
const drawBones = (bones: readonly Bone[], tube: MeshPart, hookA: CFrame, hookB: CFrame) => {
	const outA = hookA.UpVector;
	const total = trace(hookA.Position, outA, hookB.Position, hookB.UpVector.mul(-1), hookA.RightVector);
	const length = tube.Size.X;

	for (const bone of bones) {
		const along = math.clamp(bone.Position.X / length + 0.5, 0, 1);
		if (along * length < 0.01) {
			bone.Transform = CFrame.identity;
			continue;
		}

		const rest = tube.CFrame.mul(bone.CFrame);
		const offset = restFrame(hookA, along * length)
			.Inverse()
			.mul(rest);
		bone.Transform = rest.Inverse().mul(frameAt(along * total, outA).mul(offset));
	}
};

const resetBones = (bones: readonly Bone[]) => {
	for (const bone of bones) bone.Transform = CFrame.identity;
};

const moved = (last: CFrame | undefined, now: CFrame) =>
	!last ||
	last.Position.sub(now.Position).Magnitude > 1e-3 ||
	last.LookVector.Dot(now.LookVector) < 0.99999 ||
	last.UpVector.Dot(now.UpVector) < 0.99999;

// connected only while a tube is drawn
let stepping: RBXScriptConnection | undefined;
const step = (dt: number) => {
	for (const [model, visual] of visuals) {
		const part = visual.part;
		const mesh = visual.mesh;
		const skinned = visual.skinned;
		if (!(part && mesh) && !skinned?.tube.Parent) continue;

		const start = model.FindFirstChild("RopeSide") as FlexTubeModel["RopeSide"] | undefined;
		const finish = model.FindFirstChild("Side") as FlexTubeModel["Side"] | undefined;
		const startHook = start?.FindFirstChild("Attachment0") as Attachment | undefined;
		const finishHook = finish?.FindFirstChild("Attachment1") as Attachment | undefined;
		if (!start || !finish || !startHook || !finishHook) continue;

		const a = hookOf(start, startHook);
		let b = hookOf(finish, finishHook);
		if (owned.has(model)) {
			visual.sinceSent += dt;
			if (visual.sinceSent >= shapeInterval) {
				const relative = a.ToObjectSpace(b);
				// an unchanged shape too, now and then: the remote is unreliable
				if (visual.sinceSent >= shapeResendInterval || moved(visual.sent, relative)) {
					visual.sinceSent = 0;
					visual.sent = relative;
					events.shape.send({ block: model, relative });
				}
			}
		} else if (visual.received) {
			const shown = (visual.shown ?? visual.received).Lerp(visual.received, 1 - math.exp(-dt * shapeSmoothing));
			visual.shown = shown;
			b = a.mul(shown);
		}

		if (!visual.dirty && !moved(visual.lastA, a) && !moved(visual.lastB, b)) continue;
		visual.dirty = false;
		visual.lastA = a;
		visual.lastB = b;

		const shape = segment;
		if (part && mesh) {
			if (shape) draw(visual, shape, mesh, a, b);
		} else if (skinned) {
			drawBones(skinned.bones, skinned.tube, a, b);
		}
	}
};

const untrack = (model: FlexTubeModel) => {
	const visual = visuals.get(model);
	if (!visual) return;

	visual.destroyed = true;
	for (const connection of visual.connections) connection.Disconnect();
	releaseMesh(visual);
	if (visual.skinned) resetBones(visual.skinned.bones);
	visuals.delete(model);
	owned.delete(model);
	if (visuals.size() > 0) return;

	stepping?.Disconnect();
	stepping = undefined;
};

const track = (instance: Instance) => {
	if (!instance.IsDescendantOf(Workspace)) return;

	const model = instance.Parent as FlexTubeModel | undefined;
	if (!model || !model.IsA("Model") || visuals.has(model)) return;

	const visual: Visual = {
		model,
		vertices: [],
		look: lookOf(model),
		dirty: true,
		destroyed: false,
		sinceSent: 0,
		connections: [],
	};
	visuals.set(model, visual);
	visual.connections.push(
		instance.AncestryChanged.Connect(() => {
			if (!instance.IsDescendantOf(Workspace)) untrack(model);
		}),
		model.AttributeChanged.Connect(() => {
			visual.look = lookOf(model);
			visual.dirty = true;
		}),
	);

	stepping ??= RunService.PostSimulation.Connect(step);
	task.spawn(() => buildMesh(visual)); // the mesh APIs yield
};

if (RunService.IsClient()) {
	CollectionService.GetInstanceAddedSignal(TagUtils.allTags.FLEX_TUBE).Connect(track);
	CollectionService.GetInstanceRemovedSignal(TagUtils.allTags.FLEX_TUBE).Connect((instance) => {
		const model = instance.Parent;
		if (model?.IsA("Model")) untrack(model as FlexTubeModel);
	});
	for (const instance of CollectionService.GetTagged(TagUtils.allTags.FLEX_TUBE)) track(instance);
}

const isUnit = (v: Vector3) => v.Magnitude >= 0.9 && v.Magnitude <= 1.1;
/** B's hook within reach of A's, with a true rotation; NaN fails every comparison */
// fixme: picked, not measured. Diameters a wide tube gains once its folds lie straight, more than the mesh can give
const foldReach = 4;
export const isValidFlexTubeShape = (block: FlexTubeModel, relative: CFrame): boolean =>
	relative.Position.Magnitude <= lengthOf(block) * 1.5 + 1 + lookOf(block).diameter * foldReach &&
	isUnit(relative.RightVector) &&
	isUnit(relative.UpVector) &&
	isUnit(relative.LookVector);

const shapeEventType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<FlexTubeModel>(),
	relative: t.cframe,
});

const receiveShape = ({ block, relative }: t.Infer<typeof shapeEventType>) => {
	if (owned.has(block)) return; // the owner's own send, fired locally too
	if (!isValidFlexTubeShape(block, relative)) return;

	const visual = visuals.get(block);
	if (visual) visual.received = relative;
};

const events = {
	shape: new BlockSynchronizer("b_flextube_shape", shapeEventType, receiveShape, "UnreliableRemoteEvent"),
} as const;

export type { Logic as FlexTubeBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, FlexTubeModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);
		owned.add(this.instance);

		// disabled in the asset, which holds the length at scale 1: physics starts before this does. The shape is
		// loaded by the tube's drawing in build mode; without it, the tube cannot stretch past its length as built
		const rope = this.instance.RopeSide.RopeConstraint;
		const shape = segment;
		rope.Length = shape ? longestSpan(shape, lookOf(this.instance)) : lengthOf(this.instance);
		rope.Enabled = true;
	}
}

export const FlexTubeBlock = {
	...BlockCreation.defaults,
	id: "flextube",
	displayName: "Flex Tube",
	description: "A fabric tube between two faces, which folds up as they come together",
	search: { partialAliases: ["tube", "pipe", "hose", "bellows", "accordion"] },
	limitFamily: "rope",

	logic: { definition, ctor: Logic, events },
} as const satisfies BlockBuilder;
