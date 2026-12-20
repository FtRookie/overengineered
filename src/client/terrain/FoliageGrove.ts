import { ReplicatedStorage, Workspace } from "@rbxts/services";
import { Element } from "engine/shared/Element";

export type GroveTree = {
	readonly model: string;
	/** Where the trunk meets the ground */
	readonly position: Vector3;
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
} as const;

type Template = {
	readonly model: Model;
	readonly height: number;
	readonly crownRatio: number;
	readonly pivotRotation: CFrame;
	/** The bounding box's centre relative to the pivot, and its size, at the model's own scale */
	readonly boxOffset: Vector3;
	readonly boxSize: Vector3;
	readonly standInColor: Color3;
};
const defaultStandInColor = Color3.fromRGB(58, 84, 46);
const templates = new Map<string, Template>();
const template = (name: string): Template | undefined => {
	const cached = templates.get(name);
	if (cached) return cached;

	const model = ReplicatedStorage.FindFirstChild("TerrainModels")?.FindFirstChild(name);
	if (!model?.IsA("Model")) return;

	const [box, size] = model.GetBoundingBox();
	const pivot = model.GetPivot();
	const color = model.GetAttribute("StandInColor");
	const made = {
		model,
		height: size.Y,
		crownRatio: math.max(size.X, size.Z) / size.Y / 2,
		pivotRotation: pivot.sub(pivot.Position),
		boxOffset: pivot.PointToObjectSpace(box.Position),
		boxSize: size,
		standInColor: typeIs(color, "Color3") ? color : defaultStandInColor,
	};
	templates.set(name, made);
	return made;
};

const maxLean = math.rad(12);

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
	/** Measures every tree model the regions use, before growing or placing any of their trees */
	export function prepare(regions: Instance) {
		for (const region of regions.GetChildren()) {
			if (!region.IsA("BasePart")) continue;
			for (const species of speciesOf(region)) template(species.name);
		}
	}

	/** Where a region's trees stand on this map; the same region, seed and map always give the same trees */
	export function grow(
		region: BasePart,
		worldSeed: number,
		ground: Instance[],
		solid: Instance[],
		corridors: Instance[],
	): GroveTree[] {
		const seed = region.GetAttribute("Seed");
		const random = new Random(worldSeed * 100003 + (typeIs(seed, "number") ? seed : 0));

		const rayParams = new RaycastParams();
		rayParams.IncludeInstances = [...ground, ...solid];
		const solidParams = new OverlapParams();
		solidParams.IncludeInstances = solid;
		const corridorParams = new OverlapParams();
		corridorParams.IncludeInstances = corridors;
		const groundParts = new Set(ground);
		const containers = ground.filter((g) => !g.IsA("BasePart"));
		const isGround = (hit: Instance) => groundParts.has(hit) || containers.some((c) => hit.IsDescendantOf(c));

		const half = region.Size.div(2);
		const placed: { x: number; z: number; crown: number }[] = [];
		const trees: GroveTree[] = [];

		for (const species of speciesOf(region)) {
			const t = template(species.name);
			if (!t) continue;

			for (let n = 0; n < species.count; n++) {
				const height = species.height * random.NextNumber(1 - Grow.heightJitter, 1 + Grow.heightJitter);
				const crown = height * t.crownRatio;
				const yaw = random.NextNumber(0, math.pi * 2);

				for (let attempt = 0; attempt < Grow.tries; attempt++) {
					const offset = new Vector3(
						random.NextNumber(-half.X, half.X),
						0,
						random.NextNumber(-half.Z, half.Z),
					);
					const at = region.CFrame.PointToWorldSpace(offset);

					let clear = true;
					for (const p of placed) {
						const dx = p.x - at.X;
						const dz = p.z - at.Z;
						if (dx * dx + dz * dz < (p.crown + crown) * (p.crown + crown)) {
							clear = false;
							break;
						}
					}
					if (!clear) continue;

					const hit = Workspace.Raycast(
						at.add(new Vector3(0, Grow.rayUp, 0)),
						new Vector3(0, -Grow.rayLength, 0),
						rayParams,
					);
					// standing on a road, a rail or any other map part is not ground
					if (!hit || !isGround(hit.Instance)) continue;

					const trunk = math.max(Grow.trunkMin, crown * Grow.trunkShare);
					const nearby = Workspace.GetPartBoundsInRadius(
						hit.Position.add(new Vector3(0, trunk, 0)),
						trunk,
						solidParams,
					);
					if (!nearby.isEmpty()) continue;

					// the whole crown, from just above the ground to the top, stays off railways and roads
					const reach = crown * 2 * Grow.crownMargin;
					const overhang = Workspace.GetPartBoundsInBox(
						new CFrame(hit.Position.add(new Vector3(0, 1 + height / 2, 0))),
						new Vector3(reach, height, reach),
						corridorParams,
					);
					if (!overhang.isEmpty()) continue;

					placed.push({ x: at.X, z: at.Z, crown });
					trees.push({ model: species.name, position: hit.Position, yaw, scale: height / t.height });
					break;
				}
			}
		}
		return trees;
	}

	/** Builds the trees serially; each model's pivot sits where its trunk meets the ground */
	export function place(trees: readonly GroveTree[], parent: Instance) {
		for (const tree of trees) {
			const t = template(tree.model);
			if (!t) continue;

			const clone = t.model.Clone();
			clone.ScaleTo(t.model.GetScale() * tree.scale);
			clone.PivotTo(treeFrame(tree, t));
			for (const part of clone.GetDescendants()) {
				if (!part.IsA("BasePart")) continue;
				part.Anchored = true;
				part.CanCollide = false;
				part.CanQuery = false;
				part.CanTouch = false;
			}
			clone.Parent = parent;
		}
	}

	/** One box per tree, filling the box the placed model would; the model's `StandInColor` attribute colours it */
	export function placeStandIns(trees: readonly GroveTree[], parent: Instance) {
		for (const tree of trees) {
			const t = template(tree.model);
			if (!t) continue;

			// the box is oriented like the pivot, and ScaleTo scales about the pivot
			const pivot = treeFrame(tree, t);
			Element.create("Part", {
				Size: t.boxSize.mul(tree.scale),
				CFrame: pivot.mul(new CFrame(t.boxOffset.mul(tree.scale))),
				Color: t.standInColor,
				Anchored: true,
				CanCollide: false,
				CanQuery: false,
				CanTouch: false,
				CastShadow: false,
				Parent: parent,
			});
		}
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
		return { ground: groundOf(), solid, corridors };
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

	/** The trees `bake` stored on a region */
	export function stored(region: BasePart, species: readonly string[]): GroveTree[] {
		const encoded = region.GetAttribute("Trees");
		if (!typeIs(encoded, "string")) return [];

		const data = buffer.fromstring(encoded);
		const trees: GroveTree[] = [];
		for (let at = 0; at + treeBytes <= buffer.len(data); at += treeBytes) {
			const model = species[buffer.readu8(data, at + 13)];
			if (model === undefined) continue;

			trees.push({
				model,
				position: new Vector3(
					buffer.readf32(data, at),
					buffer.readf32(data, at + 4),
					buffer.readf32(data, at + 8),
				),
				yaw: (buffer.readu8(data, at + 12) / 256) * math.pi * 2,
				scale: buffer.readu16(data, at + 14) / 1000,
			});
		}
		return trees;
	}

	const findRegions = () =>
		Workspace.FindFirstChild("Map")
			?.FindFirstChild("Unloadables")
			?.GetChildren()
			.find((u) => u.GetAttribute("WorldSeed") !== undefined);

	/**
	 * Studio command bar: grows every region against the whole map and stores its trees on it, for clients to place
	 * without reading a map that streaming may not have sent them. Run again after changing the map or a region
	 */
	export function bake() {
		const regions = findRegions();
		if (!regions) return 0;

		const worldSeed = regions.GetAttribute("WorldSeed");
		const { ground, solid, corridors } = worldFilters();
		prepare(regions);
		const species: string[] = [];

		let count = 0;
		for (const region of regions.GetChildren()) {
			if (!region.IsA("BasePart")) continue;

			const trees = grow(region, typeIs(worldSeed, "number") ? worldSeed : 0, ground, solid, corridors);
			region.SetAttribute("Trees", encode(trees, species));
			count += trees.size();
			task.wait();
		}
		regions.SetAttribute("Species", species.join(","));
		return count;
	}

	/** Studio command bar: places the stored trees into an unsaved preview folder, or only those within `radius` of the camera */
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
