import { BlockManager } from "shared/building/BlockManager";

const boxCorners: readonly Vector3[] = [-1, 1].flatmap((x) =>
	[-1, 1].flatmap((y) => [-1, 1].map((z) => new Vector3(x, y, z))),
);
const bottomCorners = boxCorners.filter((c) => c.Y < 0);
// measured in Studio: a wedge's slope rises toward +Z, a corner wedge's apex sits over the +X -Z corner
const wedgeCorners: readonly Vector3[] = [...bottomCorners, new Vector3(-1, 1, 1), new Vector3(1, 1, 1)];
const cornerWedgeCorners: readonly Vector3[] = [...bottomCorners, new Vector3(1, 1, -1)];

type CornerEdge = readonly [Vector3, Vector3];
const edgesBetween = (corners: readonly Vector3[], joined: (a: Vector3, b: Vector3) => boolean): CornerEdge[] =>
	corners
		.map((a, i) => corners.filter((b, j) => j > i && joined(a, b)).map((b): CornerEdge => [a, b]))
		.flatmap((edges) => edges);
const alongAxis = (a: Vector3, b: Vector3) => a.sub(b).Magnitude === 2;
const boxEdges = edgesBetween(boxCorners, alongAxis);
const wedgeEdges = edgesBetween(wedgeCorners, (a, b) => alongAxis(a, b) || (a.X === b.X && a.Y !== b.Y));
const cornerWedgeEdges = edgesBetween(cornerWedgeCorners, (a, b) => alongAxis(a, b) || a.Y !== b.Y);

// the parts of a block that make up its visible shape; invisible parts, collision boxes and folders (WeldRegions) are skipped
const forEachShapePart = (target: BasePart, func: (part: BasePart) => void) => {
	const block = BlockManager.tryGetBlockModelByPart(target);
	if (!block) {
		if (target.Transparency < 1) func(target);
		return;
	}

	for (const child of block.GetChildren()) {
		if (!PartGeometry.isShapePart(child)) continue;
		func(child);
	}
};

/** Exact vertex positions of primitive part shapes */
export namespace PartGeometry {
	/** A visible part of a block's shape: not invisible and not a collision box */
	export function isShapePart(instance: Instance): instance is BasePart {
		return instance.IsA("BasePart") && instance.Name.lower() !== "colbox" && instance.Transparency < 1;
	}

	/** Corners in units of half the part's size, or undefined for shapes without corners (balls, cylinders, meshes, unions) */
	export function localCorners(part: BasePart): readonly Vector3[] | undefined {
		if (part.IsA("WedgePart")) return wedgeCorners;
		if (part.IsA("CornerWedgePart")) return cornerWedgeCorners;
		if (!part.IsA("Part")) return;

		if (part.Shape === Enum.PartType.Block) return boxCorners;
		if (part.Shape === Enum.PartType.Wedge) return wedgeCorners;
		if (part.Shape === Enum.PartType.CornerWedge) return cornerWedgeCorners;
	}

	/** World-space edges of one part; none for a shape without corners */
	export function edges(part: BasePart): (readonly [Vector3, Vector3])[] {
		const corners = localCorners(part);
		if (!corners) return [];

		const edges = corners === boxCorners ? boxEdges : corners === wedgeCorners ? wedgeEdges : cornerWedgeEdges;
		const half = part.Size.div(2);
		const at = (corner: Vector3) => part.CFrame.PointToWorldSpace(corner.mul(half));
		return edges.map(([a, b]) => [at(a), at(b)] as const);
	}

	/** World-space corners of one part */
	export function snapPoints(part: BasePart): Vector3[] {
		const corners = localCorners(part);
		if (!corners) return [];

		const half = part.Size.div(2);
		const cframe = part.CFrame;
		return corners.map((c) => cframe.PointToWorldSpace(c.mul(half)));
	}

	/** World-space corners of the whole block the part belongs to, or of the part alone when it is not in a block */
	export function blockSnapPoints(part: BasePart): Vector3[] {
		const points: Vector3[] = [];
		forEachShapePart(part, (p) => {
			for (const point of snapPoints(p)) points.push(point);
		});

		return points;
	}

	/** The corner of the part's block nearest to `position`, without building the point list */
	export function nearestSnapPoint(
		part: BasePart,
		position: Vector3,
	): { readonly part: BasePart; readonly position: Vector3 } | undefined {
		let best: { readonly part: BasePart; readonly position: Vector3 } | undefined;
		let bestDist = math.huge;

		forEachShapePart(part, (p) => {
			const corners = localCorners(p);
			if (!corners) return;

			const half = p.Size.div(2);
			const cframe = p.CFrame;
			for (const corner of corners) {
				const world = cframe.PointToWorldSpace(corner.mul(half));
				const dist = world.sub(position).Magnitude;
				if (dist >= bestDist) continue;

				bestDist = dist;
				best = { part: p, position: world };
			}
		});

		return best;
	}
}
