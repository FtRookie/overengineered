import { AssetService, ReplicatedStorage, Workspace } from "@rbxts/services";
import { Element } from "engine/shared/Element";
import { GameDefinitions } from "shared/data/GameDefinitions";

export type GroveTree = {
	readonly model: string;
	readonly position: Vector3; // where the trunk meets the ground
	readonly yaw: number;
	readonly scale: number;
};

/** A stored tree: position as three float32, yaw as a byte, species index as a byte, scale in thousandths as a uint16 */
const treeBytes = 16;

const Grow = {
	tries: 30,
	heightJitter: 0.4,
	/** Ray start above the region's ground level, and its length */
	rayUp: 600,
	rayLength: 1600,
	/** Clear ground needed round each trunk, as a share of the crown radius, and never less than this */
	trunkShare: 0.35,
	trunkMin: 4,
	/** Crown clearance from railways and roads, over the crown estimated from the model's bounding box */
	crownMargin: 1.3,
	/** A tree this tall gives shade, from this share of its crown radius to that one */
	shadeTree: 60,
	shadeFrom: 0.35,
	shadeTo: 1.8,
	/** How much smaller a plant is at the top of its climate */
	coldShrink: 0.5,
} as const;

type Climate = {
	// altitude in studs: it gets rarer and smaller from `ThinsFrom` up, and there is none from `MaxHeight`
	readonly maxHeight: number;
	readonly thinsFrom: number;
	// studs kept from snow and from sand
	readonly snowClearance: number;
	readonly sandClearance: number;
	readonly shaded: boolean; // grows only beside a tall tree
};
type Template = {
	readonly model: Model;
	readonly placed: Model; // as it is placed: without its picture, its parts anchored and touching nothing
	readonly height: number;
	readonly crownRatio: number;
	readonly pivotRotation: CFrame;
	// the bounding box's centre relative to the pivot, and its size, at the model's own scale
	readonly boxOffset: Vector3;
	readonly boxSize: Vector3;
	readonly standInColor: Color3;
	// the model's `GrowsOn` attribute: it is only grown where the island's visible surface is of this material, the
	// last part of the surface's name; elsewhere the model named by `Substitution` grows there at the same height, if
	// set
	readonly growsOn?: string;
	readonly substitution?: string;
	readonly trunk?: { readonly offset: Vector3; readonly size: Vector3; readonly color: Color3 };
	// the model's `NearOnly` attribute: too small to be drawn as anything but the full model. It is undergrowth, grown
	// once every tree stands
	readonly nearOnly: boolean;
	readonly climate?: Climate; // from the model's attributes of the same names; undefined without a `MaxHeight`
	// the colour of the model's leaves, set when its `VariedColor` attribute is: each plant then gets one of `shades`
	readonly leafColor?: Color3;
	// the model's `Sprite` child: a picture of the whole model from its front, filling its bounding box, for the flat
	// trees. A SurfaceAppearance, as a script cannot give one its picture, only clone it; its Color was measured to
	// bring the picture to the full model's brightness
	readonly sprite?: {
		readonly surface: SurfaceAppearance;
		readonly image: string;
		readonly offset: Vector3;
		readonly size: Vector3;
	};
};
const spriteName = "Sprite";
/** Few, as parts are drawn together only while their surfaces are equal */
const shades = [
	new Color3(1, 1, 1),
	new Color3(0.84, 0.94, 0.8),
	new Color3(1, 0.93, 0.76),
	new Color3(0.8, 0.84, 0.76),
] as const;
/** `color` in the tree's own shade: its yaw is one of 256 steps, whose remainder is as good as random and never changes */
const shaded = ({ R, G, B }: Color3, tree: GroveTree) => {
	const shade = shades[math.round((tree.yaw / (math.pi * 2)) * 256) % shades.size()];
	return new Color3(R * shade.R, G * shade.G, B * shade.B);
};
/** By day a beam draws a picture about twice as bright as the crossed planes do (measured) */
const beamTint = Color3.fromRGB(195, 195, 210);
const defaultStandInColor = Color3.fromRGB(58, 84, 46);
const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(
	(i) => new Vector3(i % 2 === 0 ? -1 : 1, i % 4 < 2 ? -1 : 1, i < 4 ? -1 : 1),
);

/** With `StandInTrunkColor` and `StandInTrunkWidth` on the model, the crown box spans only the parts without a `StandInPart` attribute ("Trunk" or "Skip"), and a trunk box rises at the pivot from the model's bottom to the crown's middle */
const splitStandIn = (model: Model, pivot: CFrame, boxOffset: Vector3, size: Vector3) => {
	const color = model.GetAttribute("StandInTrunkColor");
	const width = model.GetAttribute("StandInTrunkWidth");
	if (!typeIs(color, "Color3") || !typeIs(width, "number")) return;

	let lo = Vector3.one.mul(math.huge);
	let hi = Vector3.one.mul(-math.huge);
	for (const part of model.GetDescendants()) {
		if (!part.IsA("BasePart") || part.GetAttribute("StandInPart") !== undefined) continue;

		const half = part.Size.div(2);
		for (const corner of corners) {
			const p = pivot.PointToObjectSpace(part.CFrame.PointToWorldSpace(half.mul(corner)));
			lo = lo.Min(p);
			hi = hi.Max(p);
		}
	}
	if (lo.X > hi.X) return;

	const crownOffset = lo.add(hi).div(2);
	const bottom = boxOffset.Y - size.Y / 2;
	return {
		boxOffset: crownOffset,
		boxSize: hi.sub(lo),
		trunk: {
			offset: new Vector3(0, (bottom + crownOffset.Y) / 2, 0),
			size: new Vector3(width, crownOffset.Y - bottom, width),
			color,
		},
	};
};
const leafSurfaces = (model: Model) =>
	model
		.GetDescendants()
		.filter(
			(d): d is SurfaceAppearance =>
				d.IsA("SurfaceAppearance") &&
				d.Parent!.IsA("BasePart") &&
				d.Parent.GetAttribute("StandInPart") !== "Trunk",
		);
const climateOf = (model: Model): Climate | undefined => {
	const studs = (name: string) => {
		const value = model.GetAttribute(name);
		return typeIs(value, "number") ? value : undefined;
	};
	const maxHeight = studs("MaxHeight");
	if (maxHeight === undefined) return;

	return {
		maxHeight,
		thinsFrom: math.min(studs("ThinsFrom") ?? maxHeight, maxHeight),
		snowClearance: studs("SnowClearance") ?? 0,
		sandClearance: studs("SandClearance") ?? 0,
		shaded: model.GetAttribute("Shaded") === true,
	};
};
const templates = new Map<string, Template>();
const template = (name: string): Template | undefined => {
	const cached = templates.get(name);
	if (cached) return cached;

	const model = ReplicatedStorage.FindFirstChild("TerrainModels")?.FindFirstChild(name);
	if (!model?.IsA("Model")) return;

	const [box, size] = model.GetBoundingBox();
	const pivot = model.GetPivot();
	const color = model.GetAttribute("StandInColor");
	const growsOn = model.GetAttribute("GrowsOn");
	const substitution = model.GetAttribute("Substitution");
	const boxOffset = pivot.PointToObjectSpace(box.Position);
	const surface = model.FindFirstChild(spriteName);
	const image = surface?.IsA("SurfaceAppearance") ? surface.ColorMapContent.Uri : undefined;
	const varied = model.GetAttribute("VariedColor") === true;
	const placed = model.Clone();
	placed.FindFirstChild(spriteName)?.Destroy();
	for (const part of placed.GetDescendants()) {
		if (!part.IsA("BasePart")) continue;
		part.Anchored = true;
		part.CanCollide = false;
		part.CanQuery = false;
		part.CanTouch = false;
	}
	const made: Template = {
		model,
		placed,
		height: size.Y,
		crownRatio: math.max(size.X, size.Z) / size.Y / 2,
		pivotRotation: pivot.sub(pivot.Position),
		boxOffset,
		boxSize: size,
		standInColor: typeIs(color, "Color3") ? color : defaultStandInColor,
		growsOn: typeIs(growsOn, "string") ? growsOn : undefined,
		substitution: typeIs(substitution, "string") ? substitution : undefined,
		nearOnly: model.GetAttribute("NearOnly") === true,
		climate: climateOf(model),
		leafColor: varied ? leafSurfaces(model)[0]?.Color : undefined,
		...splitStandIn(model, pivot, boxOffset, size),
		sprite:
			surface?.IsA("SurfaceAppearance") && image !== undefined
				? { surface, image, offset: boxOffset, size }
				: undefined,
	};
	templates.set(name, made);
	return made;
};

/** Each box face as `corners` indexes, counter-clockwise seen from outside, and its normal; a stand-in has no bottom */
const boxFaces = [
	{ quad: [4, 5, 7, 6], normal: Vector3.zAxis },
	{ quad: [0, 2, 3, 1], normal: Vector3.zAxis.mul(-1) },
	{ quad: [0, 4, 6, 2], normal: Vector3.xAxis.mul(-1) },
	{ quad: [1, 3, 7, 5], normal: Vector3.xAxis },
	{ quad: [2, 6, 7, 3], normal: Vector3.yAxis },
] as const;
/** An EditableMesh holds at most 20,000 triangles, and a box is 10 */
const maxMeshBoxes = 1900;
/** A part is at most 2,048 studs across */
const maxMeshSpan = 2000;

type StandInBox = { readonly frame: CFrame; readonly size: Vector3; readonly color: Color3 };
type StandInMesh = {
	readonly mesh: EditableMesh;
	readonly origin: Vector3;
	readonly boxes: StandInBox[];
	lo: Vector3;
	hi: Vector3;
};

/** `points` are the box's `corners`, relative to the mesh's origin */
const addBoxFaces = (mesh: EditableMesh, frame: CFrame, points: readonly Vector3[], color: Color3) => {
	const vertices = points.map((p) => mesh.AddVertex(p));
	const colorId = mesh.AddColor(color, 1);
	for (const { quad, normal } of boxFaces) {
		const normalId = mesh.AddNormal(frame.VectorToWorldSpace(normal));
		const [a, b, c, d] = [vertices[quad[0]], vertices[quad[1]], vertices[quad[2]], vertices[quad[3]]];
		for (const face of [mesh.AddTriangle(a, b, c), mesh.AddTriangle(a, c, d)]) {
			mesh.SetFaceNormals(face, [normalId, normalId, normalId]);
			mesh.SetFaceColors(face, [colorId, colorId, colorId]);
		}
	}
};

const boxPart = (box: StandInBox, parent: Instance) =>
	Element.create("Part", {
		Size: box.size,
		CFrame: box.frame,
		Color: box.color,
		Anchored: true,
		CanCollide: false,
		CanQuery: false,
		CanTouch: false,
		CastShadow: false,
		Parent: parent,
	});

const meshPart = (mesh: EditableMesh) => {
	// fixed content frees the client's editable-mesh memory; without it the part keeps the mesh alive until it goes
	const [result, content] = AssetService.CreateDataModelContentAsync(Content.fromObject(mesh)) as unknown as LuaTuple<
		[Enum.CreateContentResult, Content]
	>;
	const fixed = result === Enum.CreateContentResult.Success;
	const part = AssetService.CreateMeshPartAsync(fixed ? content : Content.fromObject(mesh), {
		CollisionFidelity: Enum.CollisionFidelity.Box,
		RenderFidelity: Enum.RenderFidelity.Precise,
	});
	if (fixed) mesh.Destroy();
	else part.Destroying.Once(() => mesh.Destroy());
	return part;
};

/** Seconds of vertex moves per frame */
const recentreBudget = 0.002;
/** Yields; the mesh as a part standing where it was drawn round `origin`, not yet in the world */
const scenePart = (mesh: EditableMesh, origin: Vector3) => {
	// a part made from a mesh that is not centred on its bounding box is drawn shifted from where GetCenter puts it
	const center = mesh.GetCenter();
	let deadline = os.clock() + recentreBudget;
	for (const v of mesh.GetVertices()) {
		if (os.clock() > deadline) {
			task.wait();
			deadline = os.clock() + recentreBudget;
		}
		mesh.SetPosition(v, mesh.GetPosition(v).sub(center));
	}
	const [ok, part] = pcall(meshPart, mesh);
	if (!ok) {
		mesh.Destroy();
		$warn(`Stand-in mesh failed: ${part}`);
		return;
	}

	// the part's colour multiplies the vertex colours, and a new part is grey
	part.Color = Color3.fromRGB(255, 255, 255);
	part.Anchored = true;
	part.CanCollide = false;
	part.CanQuery = false;
	part.CanTouch = false;
	part.CastShadow = false;
	part.CFrame = new CFrame(origin.add(center));
	return part;
};

type CrossedMesh = { readonly mesh: EditableMesh; readonly origin: Vector3; readonly trees: GroveTree[] };
/** Two upright planes through the middle of the box, across its width and its depth, with the whole picture on each */
const addCrossedPlanes = (mesh: EditableMesh, frame: CFrame, size: Vector3) => {
	const half = size.div(2);
	// lit like the ground under it, so that neither plane goes dark as the sun turns
	const normal = mesh.AddNormal(Vector3.yAxis);
	const uvs = [new Vector2(0, 1), new Vector2(1, 1), new Vector2(1, 0), new Vector2(0, 0)].map((uv) =>
		mesh.AddUV(uv),
	);
	for (const side of [new Vector3(half.X, 0, 0), new Vector3(0, 0, half.Z)]) {
		const up = new Vector3(0, half.Y, 0);
		const points = [side.add(up).mul(-1), side.sub(up), side.add(up), up.sub(side)];
		const [a, b, c, d] = points.map((p) => mesh.AddVertex(frame.PointToWorldSpace(p)));
		const corners = [a, b, c, d];
		// both sides are faces of their own: the back of a double-sided one is lit from below, which is nearly black
		for (const [i, j, k] of [
			[0, 1, 2],
			[0, 2, 3],
			[2, 1, 0],
			[3, 2, 0],
		]) {
			const face = mesh.AddTriangle(corners[i], corners[j], corners[k]);
			mesh.SetFaceUVs(face, [uvs[i], uvs[j], uvs[k]]);
			mesh.SetFaceNormals(face, [normal, normal, normal]);
		}
	}
};

/** Studs the two pictures of a tree lying down are kept off the ground, and off each other */
const lyingLift = 0.4;
const lyingGap = 0.1;
/** A picture's upright panel, one stud each way, for {@link FoliageGrove.falling} to clone */
let panel: MeshPart | undefined;
const makePanel = () => {
	const mesh = AssetService.CreateEditableMesh() as EditableMesh | undefined;
	if (!mesh) {
		$warn("No editable-mesh memory for falling trees");
		return;
	}

	const uvs = [new Vector2(0, 1), new Vector2(1, 1), new Vector2(1, 0), new Vector2(0, 0)].map((uv) =>
		mesh.AddUV(uv),
	);
	for (const side of [1, -1]) {
		// halfway between up and outwards: lit alike standing and lying, where the panel's own up is level
		const normal = mesh.AddNormal(new Vector3(0, 1, side).Unit);
		const vertices = [
			[-0.5, -0.5],
			[0.5, -0.5],
			[0.5, 0.5],
			[-0.5, 0.5],
		].map(([x, y]) => mesh.AddVertex(new Vector3(x, y, side / 2)));
		for (const [i, j, k] of side === 1
			? [
					[0, 1, 2],
					[0, 2, 3],
				]
			: [
					[2, 1, 0],
					[3, 2, 0],
				]) {
			const face = mesh.AddTriangle(vertices[i], vertices[j], vertices[k]);
			mesh.SetFaceUVs(face, [uvs[i], uvs[j], uvs[k]]);
			mesh.SetFaceNormals(face, [normal, normal, normal]);
		}
	}
	return scenePart(mesh, Vector3.zero);
};

/** Studs of Gaussian spread round each region when baking, unless the regions' `BlendRadius` says otherwise */
const defaultBlend = 120;

const maxLean = math.rad(4);

/** The tree's pivot frame, leaning towards its yaw; the lean comes from the position, so the stored format holds no lean */
const treeFrame = (tree: GroveTree, t: Template) => {
	const frac = math.abs(math.sin(tree.position.X * 12.9898 + tree.position.Z * 78.233) * 43758.5453) % 1;
	return new CFrame(tree.position)
		.mul(CFrame.Angles(0, tree.yaw, 0))
		.mul(CFrame.Angles(maxLean * frac * frac, 0, 0))
		.mul(t.pivotRotation);
};

/** Reads `Count_<model>` and `Height_<model>` pairs off a region, tallest species first */
const speciesOf = (region: BasePart) => {
	const list: { name: string; count: number; height: number }[] = [];
	for (const [key, value] of pairs(region.GetAttributes())) {
		const [name] = string.match(key, "^Count_(.+)$");
		if (name === undefined || !typeIs(value, "number")) continue;

		const height = region.GetAttribute(`Height_${name}`);
		if (!typeIs(height, "number")) continue;

		list.push({ name: name as string, count: value, height });
	}
	list.sort((a, b) => a.height > b.height);
	return list;
};

export namespace FoliageGrove {
	/** Draws a chunk's trees more cheaply than their models */
	export type FarTrees = {
		add(trees: readonly GroveTree[]): void;
		/** Yields; parts are made into `parent` only while `alive` holds */
		finish(parent: Instance, alive: () => boolean): void;
		/** Frees what a chunk unloaded before `finish` had made */
		discard(): void;
	};

	/** Whether any species has a picture to draw flat trees with */
	export function hasSprites(species: readonly string[]): boolean {
		return species.any((name) => template(name)?.sprite !== undefined);
	}

	/** Measures every tree model the regions use, before growing or placing any of their trees */
	export function prepare(regions: Instance) {
		for (const region of regions.GetChildren()) {
			if (!region.IsA("BasePart")) continue;
			for (const species of speciesOf(region)) template(species.name);
		}
	}

	/** Trees already grown, by 64-stud cell, so trees of neighbouring regions keep their spacing from each other */
	export type Spacing = {
		readonly cells: Map<string, { x: number; z: number; crown: number; tall: boolean }[]>;
		maxCrown: number;
	};
	export function spacing(): Spacing {
		return { cells: new Map(), maxCrown: 0 };
	}

	/**
	 * Where a region's trees stand on this map; the same region, seed and map always give the same trees. With `blend`,
	 * each tree is shifted from its spot in the region by a Gaussian offset of that many studs, so the regions' trees
	 * thin out past their edges and neighbouring regions fade into each other. `undergrowth` grows the `NearOnly` models
	 * instead of the trees
	 */
	export function grow(
		region: BasePart,
		worldSeed: number,
		ground: Instance[],
		solid: Instance[],
		corridors: Instance[],
		surfaces: Instance[],
		taken: Spacing = spacing(),
		blend = 0,
		undergrowth = false,
	): GroveTree[] {
		const seed = region.GetAttribute("Seed");
		const random = new Random(worldSeed * 100003 + (typeIs(seed, "number") ? seed : 0) + (undergrowth ? 50021 : 0));

		const rayParams = new RaycastParams();
		rayParams.IncludeInstances = [...ground, ...solid];
		const solidParams = new OverlapParams();
		solidParams.IncludeInstances = solid;
		solidParams.ExcludeInstances = ground;
		const corridorParams = new OverlapParams();
		corridorParams.IncludeInstances = corridors;
		const surfaceParams = new RaycastParams();
		surfaceParams.IncludeInstances = surfaces;
		const surfaceAt = (position: Vector3) => {
			const top = Workspace.Raycast(
				position.add(new Vector3(0, Grow.rayUp, 0)),
				new Vector3(0, -Grow.rayLength, 0),
				surfaceParams,
			);
			return top && string.match(top.Instance.Name, "_(%a+)$")[0];
		};
		// the bounds queries see a merged road's whole bounding box, hundreds of studs of it empty
		const probe = Element.create("Part", { Anchored: true, CanCollide: false, Parent: Workspace });
		const touches = (shape: Enum.PartType, position: Vector3, size: Vector3, params: OverlapParams) => {
			probe.Shape = shape;
			probe.Size = size;
			probe.CFrame = new CFrame(position);
			return !Workspace.GetPartsInPart(probe, params).isEmpty();
		};
		const groundParts = new Set(ground);
		const containers = ground.filter((g) => !g.IsA("BasePart"));
		const isGround = (hit: Instance) => groundParts.has(hit) || containers.some((c) => hit.IsDescendantOf(c));

		const half = region.Size.div(2);
		const trees: GroveTree[] = [];
		const cellSize = 64;
		const cellOf = (x: number, z: number) => `${math.floor(x / cellSize)},${math.floor(z / cellSize)}`;
		const isNear = (position: Vector3, material: string, radius: number) => {
			if (radius <= 0) return false;
			for (let i = 0; i < 16; i++) {
				const angle = (i * math.pi) / 8;
				const reach = i % 2 === 0 ? radius : radius / 2;
				if (surfaceAt(position.add(new Vector3(math.cos(angle), 0, math.sin(angle)).mul(reach))) === material)
					return true;
			}
			return false;
		};
		/** `shaded` plants may stand under a tall tree's crown, and have to stand by one */
		const clearOf = (x: number, z: number, crown: number, shaded = false) => {
			let inShade = !shaded;
			const reach = math.ceil((crown + taken.maxCrown) / cellSize);
			const cx = math.floor(x / cellSize);
			const cz = math.floor(z / cellSize);
			for (let dx = -reach; dx <= reach; dx++) {
				for (let dz = -reach; dz <= reach; dz++) {
					for (const p of taken.cells.get(`${cx + dx},${cz + dz}`) ?? []) {
						const ox = p.x - x;
						const oz = p.z - z;
						const distance = math.sqrt(ox * ox + oz * oz);
						if (shaded && p.tall) {
							if (distance < p.crown * Grow.shadeFrom + crown) return false;
							if (distance < p.crown * Grow.shadeTo + crown) inShade = true;
						} else if (distance < p.crown + crown) return false;
					}
				}
			}
			return inShade;
		};

		for (const species of speciesOf(region)) {
			const t = template(species.name);
			if (!t || t.nearOnly !== undergrowth) continue;

			for (let n = 0; n < species.count; n++) {
				const fullHeight = species.height * random.NextNumber(1 - Grow.heightJitter, 1 + Grow.heightJitter);
				const crown = fullHeight * t.crownRatio;
				const yaw = random.NextNumber(0, math.pi * 2);

				for (let attempt = 0; attempt < Grow.tries; attempt++) {
					let ox = random.NextNumber(-half.X, half.X);
					let oz = random.NextNumber(-half.Z, half.Z);
					if (blend > 0) {
						// Box-Muller: a normally distributed distance in a uniform direction
						const r = blend * math.sqrt(-2 * math.log(math.max(random.NextNumber(), 1e-9)));
						const angle = random.NextNumber(0, math.pi * 2);
						ox += r * math.cos(angle);
						oz += r * math.sin(angle);
					}
					const at = region.CFrame.PointToWorldSpace(new Vector3(ox, 0, oz));
					if (!clearOf(at.X, at.Z, crown, t.climate?.shaded)) continue;

					const hit = Workspace.Raycast(
						at.add(new Vector3(0, Grow.rayUp, 0)),
						new Vector3(0, -Grow.rayLength, 0),
						rayParams,
					);
					// standing on a road, a rail or any other map part is not ground
					if (!hit || !isGround(hit.Instance)) continue;
					let height = fullHeight;
					if (t.climate) {
						const { maxHeight, thinsFrom, snowClearance, sandClearance } = t.climate;
						const altitude = hit.Position.Y - GameDefinitions.HEIGHT_OFFSET;
						if (altitude >= maxHeight) continue;

						const cold = math.max(0, (altitude - thinsFrom) / math.max(1, maxHeight - thinsFrom));
						if (random.NextNumber() < cold) continue;
						if (isNear(hit.Position, "Snow", snowClearance)) continue;
						if (isNear(hit.Position, "Sand", sandClearance)) continue;
						height *= 1 - cold * Grow.coldShrink;
					}
					let grown = species.name;
					let grownHeight = t.height;
					if (t.growsOn !== undefined && surfaceAt(hit.Position) !== t.growsOn) {
						const instead = t.substitution !== undefined ? template(t.substitution) : undefined;
						if (!instead) continue;

						grown = t.substitution!;
						grownHeight = instead.height;
					}

					const trunk = math.max(Grow.trunkMin, crown * Grow.trunkShare);
					const trunkAt = hit.Position.add(new Vector3(0, trunk, 0));
					if (
						!Workspace.GetPartBoundsInRadius(trunkAt, trunk, solidParams).isEmpty() &&
						touches(Enum.PartType.Ball, trunkAt, Vector3.one.mul(trunk * 2), solidParams)
					)
						continue;

					// the whole crown, from just above the ground to the top, stays off railways and roads
					const reach = crown * 2 * Grow.crownMargin;
					const crownAt = hit.Position.add(new Vector3(0, 1 + height / 2, 0));
					const crownSize = new Vector3(reach, height, reach);
					if (
						!Workspace.GetPartBoundsInBox(new CFrame(crownAt), crownSize, corridorParams).isEmpty() &&
						touches(Enum.PartType.Block, crownAt, crownSize, corridorParams)
					)
						continue;

					const key = cellOf(at.X, at.Z);
					const cell = taken.cells.get(key) ?? [];
					cell.push({ x: at.X, z: at.Z, crown, tall: height >= Grow.shadeTree });
					taken.cells.set(key, cell);
					taken.maxCrown = math.max(taken.maxCrown, crown);
					trees.push({ model: grown, position: hit.Position, yaw, scale: height / grownHeight });
					break;
				}
			}
		}
		probe.Destroy();
		return trees;
	}

	/** Builds the trees serially; each model's pivot sits where its trunk meets the ground */
	export function place(trees: readonly GroveTree[], parent: Instance, reuse?: (model: string) => Model | undefined) {
		for (const tree of trees) {
			const t = template(tree.model);
			if (!t) continue;

			const model = reuse?.(tree.model) ?? t.placed.Clone();
			model.ScaleTo(t.model.GetScale() * tree.scale);
			model.PivotTo(treeFrame(tree, t));
			if (t.leafColor) {
				const color = shaded(t.leafColor, tree);
				for (const surface of leafSurfaces(model)) surface.Color = color;
			}
			model.Parent = parent;
		}
	}

	/**
	 * A box per tree filling the box the placed model would, coloured by the model's `StandInColor`, and a trunk box
	 * when the model has one; the boxes are merged into as few meshes as the EditableMesh limits allow, and made into
	 * parts by `finish`. Boxes the client has no mesh memory for become plain parts
	 */
	export function standIns(): FarTrees {
		const meshes: StandInMesh[] = [];
		const loose: StandInBox[] = [];
		let current: StandInMesh | undefined;

		const addBox = (frame: CFrame, size: Vector3, color: Color3) => {
			const box: StandInBox = { frame, size, color };
			const half = size.div(2);
			const points = corners.map((c) => frame.PointToWorldSpace(c.mul(half)));
			let lo = points[0];
			let hi = points[0];
			for (const p of points) {
				lo = lo.Min(p);
				hi = hi.Max(p);
			}

			if (current) {
				const span = hi.Max(current.hi).sub(lo.Min(current.lo));
				if (current.boxes.size() >= maxMeshBoxes || math.max(span.X, span.Y, span.Z) > maxMeshSpan)
					current = undefined;
			}
			if (!current) {
				const [created, mesh] = pcall(() => AssetService.CreateEditableMesh() as EditableMesh | undefined);
				if (!created || !mesh) {
					loose.push(box);
					return;
				}

				current = { mesh, origin: frame.Position, boxes: [], lo, hi };
				meshes.push(current);
			}

			const target = current;
			const [added] = pcall(() =>
				addBoxFaces(
					target.mesh,
					frame,
					points.map((p) => p.sub(target.origin)),
					color,
				),
			);
			if (!added) {
				// out of editable-mesh memory partway through a box: the whole mesh goes back to parts
				target.mesh.Destroy();
				meshes.remove(meshes.indexOf(target));
				for (const b of target.boxes) loose.push(b);
				loose.push(box);
				current = undefined;
				return;
			}

			target.boxes.push(box);
			target.lo = target.lo.Min(lo);
			target.hi = target.hi.Max(hi);
		};

		return {
			add(trees: readonly GroveTree[]) {
				for (const tree of trees) {
					const t = template(tree.model);
					if (!t || t.nearOnly) continue;

					// the boxes are oriented like the pivot, and ScaleTo scales about the pivot
					const pivot = treeFrame(tree, t);
					const s = tree.scale;
					addBox(pivot.mul(new CFrame(t.boxOffset.mul(s))), t.boxSize.mul(s), t.standInColor);
					if (t.trunk)
						addBox(pivot.mul(new CFrame(t.trunk.offset.mul(s))), t.trunk.size.mul(s), t.trunk.color);
				}
			},
			finish(parent: Instance, alive: () => boolean) {
				for (const box of loose) boxPart(box, parent);

				for (const { mesh, origin, boxes } of meshes) {
					if (!alive()) {
						mesh.Destroy();
						continue;
					}

					const part = scenePart(mesh, origin);
					if (!part) {
						for (const box of boxes) boxPart(box, parent);
						continue;
					}
					if (!alive()) {
						part.Destroy();
						continue;
					}

					part.Parent = parent;
				}
			},
			discard() {
				for (const { mesh } of meshes) mesh.Destroy();
			},
		};
	}

	/** Two crossed pictures per tree, one mesh per species; a species without a picture, or without mesh memory, keeps its boxes */
	export function crossed(): FarTrees {
		const boxes = standIns();
		const meshes = new Map<Template, CrossedMesh>();
		const failed = new Set<Template>();

		return {
			add(trees) {
				for (const tree of trees) {
					const t = template(tree.model);
					if (!t?.sprite || failed.has(t)) {
						boxes.add([tree]);
						continue;
					}

					let entry = meshes.get(t);
					if (!entry) {
						const [created, mesh] = pcall(
							() => AssetService.CreateEditableMesh() as EditableMesh | undefined,
						);
						if (!created || !mesh) {
							failed.add(t);
							boxes.add([tree]);
							continue;
						}

						entry = { mesh, origin: tree.position, trees: [] };
						meshes.set(t, entry);
					}

					const { mesh, origin, trees: added } = entry;
					added.push(tree);
					const { offset, size } = t.sprite;
					const middle = treeFrame(tree, t)
						.mul(new CFrame(offset.mul(tree.scale)))
						.sub(origin);
					const [ok] = pcall(() => addCrossedPlanes(mesh, middle, size.mul(tree.scale)));
					if (ok) continue;

					// out of editable-mesh memory partway through a tree
					mesh.Destroy();
					meshes.delete(t);
					failed.add(t);
					boxes.add(added);
				}
			},
			finish(parent, alive) {
				for (const [t, { mesh, origin, trees }] of meshes) {
					if (!alive()) {
						mesh.Destroy();
						continue;
					}

					const part = scenePart(mesh, origin);
					if (!part) {
						boxes.add(trees);
						continue;
					}
					if (!alive()) {
						part.Destroy();
						continue;
					}

					t.sprite!.surface.Clone().Parent = part;
					part.Parent = parent;
				}
				boxes.finish(parent, alive);
			},
			discard() {
				boxes.discard();
				for (const [, { mesh }] of meshes) mesh.Destroy();
			},
		};
	}

	/** Makes what {@link falling} needs; yields the first time */
	export function prepareFalling() {
		panel ??= makePanel();
	}

	/** The tree's height, and how thick its trunk is; undefined if it has no picture to fall as */
	export function trunkOf(tree: GroveTree): { readonly height: number; readonly width: number } | undefined {
		const t = template(tree.model);
		if (!t?.sprite) return;
		return { height: t.height * tree.scale, width: (t.trunk?.size.X ?? 0) * tree.scale };
	}

	/** Whether this model is the one `place` made for the tree */
	export function isModelOf(model: Instance, tree: GroveTree): model is Model {
		return (
			model.IsA("Model") &&
			model.Name === tree.model &&
			model.GetPivot().Position.sub(tree.position).Magnitude < 0.1
		);
	}

	export type FallingTree = {
		readonly root: Folder;
		/** `fallen` from 0, standing, to 1, on the ground; `folded` from 0, the pictures crossed, to 1, in one plane */
		pose(fallen: number, folded: number): void;
	};
	/**
	 * The tree as its two crossed pictures, to be laid along `along`, a unit vector on a slope facing `normal`. Undefined
	 * for a species without a picture, or before {@link prepareFalling} is done
	 */
	export function falling(tree: GroveTree, along: Vector3, normal: Vector3): FallingTree | undefined {
		const t = template(tree.model);
		if (!t?.sprite || !panel) return;

		const { offset, size, surface } = t.sprite;
		const middle = treeFrame(tree, t).mul(new CFrame(offset.mul(tree.scale)));
		// both frames stand at the foot, X across the fall and Y up the trunk
		const across = Vector3.yAxis.Cross(along).Unit;
		const up = middle.YVector;
		const right = across.sub(up.mul(across.Dot(up))).Unit;
		const standing = CFrame.fromMatrix(tree.position, right, up);
		const lying = CFrame.fromMatrix(tree.position, along.Cross(normal.mul(-1)).Unit, along);

		const center = standing.PointToObjectSpace(middle.Position);
		const color = t.leafColor ? shaded(surface.Color, tree) : surface.Color;
		const root = Element.create("Folder", { Name: tree.model });
		const panels = [
			{ side: middle.XVector, width: size.X },
			{ side: middle.ZVector, width: size.Z },
		].map(({ side, width }, i) => {
			const part = panel!.Clone();
			part.Size = new Vector3(width * tree.scale, size.Y * tree.scale, 0.05);
			const picture = surface.Clone();
			picture.Color = color;
			picture.Parent = part;
			part.Parent = root;

			// each picture folds the short way, and may end up mirrored
			const facing = standing.VectorToObjectSpace(side);
			let turn = math.atan2(-facing.Z, facing.X);
			if (turn > math.pi / 2) turn -= math.pi;
			else if (turn < -math.pi / 2) turn += math.pi;
			return { part, turn, lift: lyingLift + lyingGap * i };
		});

		return {
			root,
			pose(fallen, folded) {
				const frame = standing.Lerp(lying, fallen);
				const apart = 1 - folded;
				for (const { part, turn, lift } of panels) {
					part.CFrame = frame
						.mul(new CFrame(center.X * apart, center.Y, center.Z * apart - lift * folded))
						.mul(CFrame.Angles(0, turn * apart, 0));
				}
			},
		};
	}

	/** One picture per tree, turned to the camera by the engine and kept upright; a species without a picture keeps its boxes */
	export function facing(): FarTrees {
		const boxes = standIns();
		let holder: Part | undefined;

		return {
			add(trees) {
				for (const tree of trees) {
					const t = template(tree.model);
					if (!t?.sprite) {
						boxes.add([tree]);
						continue;
					}

					holder ??= Element.create("Part", {
						Size: Vector3.one,
						CFrame: new CFrame(tree.position),
						Transparency: 1,
						Anchored: true,
						CanCollide: false,
						CanQuery: false,
						CanTouch: false,
						CastShadow: false,
					});
					const { offset, size, image, surface } = t.sprite;
					const tint = surface.Color;
					const middle = treeFrame(tree, t)
						.mul(new CFrame(offset.mul(tree.scale)))
						.sub(holder.Position);
					const half = (size.Y * tree.scale) / 2;
					const width = size.X * tree.scale;
					// a beam draws its picture from the first attachment down
					const top = Element.create("Attachment", {
						Position: middle.PointToWorldSpace(new Vector3(0, half, 0)),
						Parent: holder,
					});
					const bottom = Element.create("Attachment", {
						Position: middle.PointToWorldSpace(new Vector3(0, -half, 0)),
						Parent: holder,
					});
					Element.create("Beam", {
						Attachment0: top,
						Attachment1: bottom,
						Width0: width,
						Width1: width,
						FaceCamera: true,
						Segments: 1,
						Texture: image,
						Color: new ColorSequence(
							new Color3(tint.R * beamTint.R, tint.G * beamTint.G, tint.B * beamTint.B),
						),
						TextureMode: Enum.TextureMode.Stretch,
						TextureLength: 1,
						TextureSpeed: 0,
						Transparency: new NumberSequence(0),
						LightInfluence: 1,
						Parent: holder,
					});
				}
			},
			finish(parent, alive) {
				if (holder) holder.Parent = parent;
				boxes.finish(parent, alive);
			},
			discard() {
				boxes.discard();
				holder?.Destroy();
			},
		};
	}

	/** What counts as ground, what a trunk may not touch, and what a crown may not overhang, in this map */
	export function worldFilters() {
		const solid: Instance[] = [];
		const corridors: Instance[] = [];
		const map = Workspace.FindFirstChild("Map");
		if (map) solid.push(map);
		const railways = map?.FindFirstChild("BLOCKOUT_FEATURES");
		if (railways) corridors.push(railways);
		const roads = Workspace.FindFirstChild("Roads");
		if (roads) {
			solid.push(roads);
			corridors.push(roads);
		}
		return { ground: [...groundOf(), ...lawnsOf(map)], solid, corridors, surfaces: surfacesOf() };
	}

	/** The baked island's visible surface pieces, named for their material */
	function surfacesOf(): Instance[] {
		const surfaces: Instance[] = [];
		for (const part of Workspace.FindFirstChild("IslandMesh")?.GetDescendants() ?? []) {
			if (part.IsA("MeshPart") && part.Name.find("TerrainCollider")[0] !== 1) surfaces.push(part);
		}
		return surfaces;
	}

	/** The airport's lawns, parts laid over its paving */
	function lawnsOf(map: Instance | undefined): Instance[] {
		const landside = map?.FindFirstChild("Airport")?.FindFirstChild("Landside");
		return (landside?.GetChildren() ?? []).filter((p) => p.IsA("BasePart") && p.Material === Enum.Material.Grass);
	}

	/** The triangle island when it is in the workspace, otherwise the baked island's collision pieces (its surface pieces collide roughly) */
	function groundOf(): Instance[] {
		const triangles = Workspace.FindFirstChild("IslandTopology");
		if (triangles) return [triangles];

		const ground: Instance[] = [];
		for (const part of Workspace.FindFirstChild("IslandMesh")?.GetDescendants() ?? []) {
			if (part.IsA("MeshPart") && part.Name.find("TerrainCollider")[0] === 1) ground.push(part);
		}
		return ground;
	}

	/** The tree model names a region's stored species indices refer to, kept on the regions' container */
	export function speciesList(regions: Instance): readonly string[] {
		const list = regions.GetAttribute("Species");
		return typeIs(list, "string") ? list.split(",") : [];
	}

	export function encode(trees: readonly GroveTree[], species: string[]): string {
		const data = buffer.create(trees.size() * treeBytes);
		trees.forEach((tree, i) => {
			let index = species.indexOf(tree.model);
			if (index === -1) index = species.push(tree.model) - 1;

			const at = i * treeBytes;
			buffer.writef32(data, at, tree.position.X);
			buffer.writef32(data, at + 4, tree.position.Y);
			buffer.writef32(data, at + 8, tree.position.Z);
			buffer.writeu8(data, at + 12, math.round((tree.yaw / (math.pi * 2)) * 256) % 256);
			buffer.writeu8(data, at + 13, index);
			buffer.writeu16(data, at + 14, math.clamp(math.round(tree.scale * 1000), 0, 65535));
		});
		return buffer.tostring(data);
	}

	/** The raw trees `bake` stored on a region, `treeBytes` per tree */
	export function storedData(region: BasePart): buffer | undefined {
		const encoded = region.GetAttribute("Trees");
		return typeIs(encoded, "string") ? buffer.fromstring(encoded) : undefined;
	}

	export const storedTreeBytes = treeBytes;

	/** The stored tree at byte offset `at` of `storedData`; undefined if its species is not in the list */
	export function storedAt(data: buffer, at: number, species: readonly string[]): GroveTree | undefined {
		const model = species[buffer.readu8(data, at + 13)];
		if (model === undefined) return;

		return {
			model,
			position: new Vector3(buffer.readf32(data, at), buffer.readf32(data, at + 4), buffer.readf32(data, at + 8)),
			yaw: (buffer.readu8(data, at + 12) / 256) * math.pi * 2,
			scale: buffer.readu16(data, at + 14) / 1000,
		};
	}

	/** The trees `bake` stored on a region */
	export function stored(region: BasePart, species: readonly string[]): GroveTree[] {
		const data = storedData(region);
		if (!data) return [];

		const trees: GroveTree[] = [];
		for (let at = 0; at + treeBytes <= buffer.len(data); at += treeBytes) {
			const tree = storedAt(data, at, species);
			if (tree) trees.push(tree);
		}
		return trees;
	}

	const findRegions = () =>
		Workspace.FindFirstChild("Map")
			?.FindFirstChild("Unloadables")
			?.GetChildren()
			.find((u) => u.GetAttribute("WorldSeed") !== undefined);

	/**
	 * Grows every region against the whole map and stores its trees on it, for clients to place without reading a map
	 * that streaming may not have sent them. Returns the number of trees.
	 *
	 * The regions are the `Grove` blocks in `Workspace.Map.Unloadables.Trees`: `Count_<model>` is how many trees of a
	 * model from `ReplicatedStorage.TerrainModels` to grow, `Height_<model>` their average height in studs, and `Seed`
	 * picks the layout. A model's `VariedColor` attribute shades its plants differently, and `NearOnly` leaves them out of
	 * the distance. The `Trees` attribute is the packed result, not for editing by hand.
	 *
	 * After changing the map or a region, run this in Studio's command bar in Edit mode, then save the place:
	 * ```lua
	 * print(require(game.StarterPlayer.StarterPlayerScripts.TS.terrain.FoliageGrove:Clone()).FoliageGrove.bake())
	 * ```
	 */
	export function bake() {
		const regions = findRegions();
		if (!regions) return 0;

		const worldSeed = regions.GetAttribute("WorldSeed");
		const blend = regions.GetAttribute("BlendRadius");
		const { ground, solid, corridors, surfaces } = worldFilters();
		prepare(regions);
		const species: string[] = [];
		const taken = spacing();

		const seed = typeIs(worldSeed, "number") ? worldSeed : 0;
		const spread = typeIs(blend, "number") ? blend : defaultBlend;
		const grown = new Map<BasePart, GroveTree[]>();
		let count = 0;
		for (const undergrowth of [false, true]) {
			for (const region of regions.GetChildren()) {
				if (!region.IsA("BasePart")) continue;

				const plants = grown.getOrSet(region, () => []);
				for (const plant of grow(region, seed, ground, solid, corridors, surfaces, taken, spread, undergrowth))
					plants.push(plant);
				task.wait();
			}
		}
		for (const [region, plants] of grown) {
			region.SetAttribute("Trees", encode(plants, species));
			count += plants.size();
		}
		regions.SetAttribute("Species", species.join(","));
		return count;
	}

	/**
	 * Places the stored trees into an unsaved preview folder, or only those within `radius` of the camera; `clearPreview`
	 * removes them. In Studio's command bar:
	 * ```lua
	 * require(game.StarterPlayer.StarterPlayerScripts.TS.terrain.FoliageGrove:Clone()).FoliageGrove.preview(2000)
	 * require(game.StarterPlayer.StarterPlayerScripts.TS.terrain.FoliageGrove:Clone()).FoliageGrove.clearPreview()
	 * ```
	 */
	export function preview(radius?: number) {
		clearPreview();
		const regions = findRegions();
		if (!regions) return 0;

		prepare(regions);
		const species = speciesList(regions);
		const camera = Workspace.CurrentCamera?.CFrame.Position;
		const folder = Element.create("Folder", { Name: "FoliagePreview", Archivable: false, Parent: Workspace });

		let count = 0;
		for (const region of regions.GetChildren()) {
			if (!region.IsA("BasePart")) continue;
			if (radius !== undefined && camera && region.Position.sub(camera).Magnitude > radius) continue;

			const trees = stored(region, species);
			place(trees, folder);
			count += trees.size();
			task.wait();
		}
		return count;
	}

	export function clearPreview() {
		Workspace.FindFirstChild("FoliagePreview")?.Destroy();
	}
}
