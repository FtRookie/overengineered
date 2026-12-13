import { AssetService } from "@rbxts/services";
import { MathUtils } from "engine/shared/fixes/MathUtils";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockLimits } from "shared/blocks/BlockLimits";
import { BlockManager } from "shared/building/BlockManager";
import { PolygonGeometry } from "shared/utils/PolygonGeometry";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { BlockLogicFullBothDefinitions, BlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const endType = {
	enum: {
		config: "round",
		elementOrder: ["round", "square"],
		elements: {
			round: { displayName: "Round", tooltip: "A circle, or an ellipse when its width and depth differ" },
			square: { displayName: "Square", tooltip: "A rectangle" },
		},
	},
} as const;

const definition = {
	inputOrder: ["shape", "endA", "sizeA", "endB", "sizeB", "offset", "tilt", "curvature", "segments", "points"],
	input: {
		shape: {
			displayName: "Shape",
			types: {
				enum: {
					config: "loft",
					elementOrder: ["loft", "wedge", "hull"],
					elements: {
						loft: { displayName: "Loft", tooltip: "Straight sides from End A to End B" },
						wedge: { displayName: "Wedge", tooltip: "A wedge whose slope bends by Curvature" },
						hull: { displayName: "Hull", tooltip: "The convex solid around Points" },
					},
				},
			},
			connectorHidden: true,
		},
		endA: { displayName: "End A", types: endType, connectorHidden: true },
		sizeA: {
			displayName: "End A Size",
			tooltip: "Width (X) and depth (Z) in studs; Y is not used",
			types: { vector3: { config: new Vector3(2, 0, 2) } },
			connectorHidden: true,
		},
		endB: { displayName: "End B", types: endType, connectorHidden: true },
		sizeB: {
			displayName: "End B Size",
			tooltip: "Width (X) and depth (Z) in studs, 0 for a point; Y is not used",
			types: { vector3: { config: new Vector3(1, 0, 1) } },
			connectorHidden: true,
		},
		offset: {
			displayName: "End B Offset",
			tooltip: "Where End B's middle is from End A's, in studs; Y runs out of End A",
			types: { vector3: { config: new Vector3(0, 2, 0) } },
			connectorHidden: true,
		},
		tilt: {
			displayName: "End B Tilt",
			tooltip: "End B's turn against End A, in degrees about X, Y and Z",
			types: { vector3: { config: Vector3.zero } },
			connectorHidden: true,
		},
		curvature: {
			displayName: "Curvature",
			tooltip: "Wedge only: 1 bulges the slope out to a quarter circle, -1 hollows it in, 0 is flat",
			types: { number: { config: 0.5, clamp: { showAsSlider: true, min: -1, max: 1, step: 0.01 } } },
			connectorHidden: true,
		},
		segments: {
			displayName: "Segments",
			tooltip: "How many flat pieces make up each curve",
			types: { number: { config: 24, clamp: { showAsSlider: true, min: 3, max: 64, step: 1 } } },
			connectorHidden: true,
		},
		points: {
			displayName: "Points",
			tooltip: "Hull only: up to 32 corners in studs, as x,y,z separated by ;",
			types: { string: { config: "" } },
			connectorHidden: true,
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);
	}
}

export type DevShapeEnd = {
	readonly round: boolean;
	/** X is the width and Z the depth, in studs */
	readonly size: Vector3;
};
export type DevShapeParams = {
	readonly shape: "loft" | "wedge" | "hull";
	readonly a: DevShapeEnd;
	readonly b: DevShapeEnd;
	readonly offset: Vector3;
	/** degrees */
	readonly tilt: Vector3;
	readonly curvature: number;
	readonly segments: number;
	/** The hull's corners, in studs */
	readonly points: readonly Vector3[];
};
export type DevShapeGeometry = {
	readonly vertices: readonly Vector3[];
	/** 0-based indices into `vertices`, wound so the normal from the right-hand rule points out of the shape */
	readonly triangles: readonly (readonly [number, number, number])[];
};

const maxSize = 64;

/** The angles, from 0 to 2π, at which a square end has a corner */
const corners = (side: DevShapeEnd): number[] => {
	if (side.round) return [];

	const a = math.atan2(side.size.Z, side.size.X);
	return [a, math.pi - a, math.pi + a, 2 * math.pi - a];
};

/**
 * The point of an end's outline at the angle, in the end's own plane as Vector2(x, z). A round end is a polygon of
 * `segments` sides with a corner at angle 0, as the cylinder blocks' meshes are, so a point between its corners lies
 * on a cylinder's edge rather than just outside it
 */
const outline = (side: DevShapeEnd, angle: number, segments: number): Vector2 => {
	const [w, d] = [side.size.X / 2, side.size.Z / 2];
	const [c, s] = [math.cos(angle), math.sin(angle)];
	if (side.round) {
		const step = (2 * math.pi) / segments;
		const reach = math.cos(step / 2) / math.cos(angle - (math.floor(angle / step) + 0.5) * step);
		return new Vector2(c * w * reach, s * d * reach);
	}

	const reach = math.min(
		math.abs(c) > 1e-9 ? w / math.abs(c) : math.huge,
		math.abs(s) > 1e-9 ? d / math.abs(s) : math.huge,
	);
	return new Vector2(c * reach, s * reach);
};

/** At most this many of a hull's points are read; the rest are left out */
const maxHullPoints = 32;
const hullTolerance = 1e-4;

type HullFace = { readonly normal: Vector3; readonly outline: readonly Vector3[] };

/** The points' convex outline in the plane of `normal`, counterclockwise seen from the side `normal` points to */
const faceOutline = (points: readonly Vector3[], normal: Vector3): Vector3[] => {
	const u = (math.abs(normal.Y) < 0.9 ? Vector3.yAxis : Vector3.xAxis).Cross(normal).Unit;
	const v = normal.Cross(u);
	const flat = points
		.map((point) => ({ point, x: point.Dot(u), y: point.Dot(v) }))
		.sort((l, r) => (l.x !== r.x ? l.x < r.x : l.y < r.y));

	// Andrew's monotone chain; points in a straight line with their neighbours are dropped
	type Flat = (typeof flat)[number];
	const turn = (o: Flat, a: Flat, b: Flat) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
	const chain = (ordered: readonly Flat[]) => {
		const result: Flat[] = [];
		for (const p of ordered) {
			while (
				result.size() >= 2 &&
				turn(result[result.size() - 2], result[result.size() - 1], p) <= hullTolerance
			) {
				result.pop();
			}
			result.push(p);
		}
		result.pop();
		return result;
	};

	return [...chain(flat), ...chain(flat.map((_, i) => flat[flat.size() - 1 - i]))].map((p) => p.point);
};

/**
 * The faces of the convex hull around the points, or undefined when they enclose no volume (fewer than four apart,
 * or all in one plane). Any three points whose plane has every point on one side lie on a face; all the points on
 * that plane are outlined together, so a face through many points comes out once
 */
const hullFaces = (points: readonly Vector3[]): HullFace[] | undefined => {
	const unique: Vector3[] = [];
	for (const p of points) {
		if (!unique.any((q) => q.sub(p).Magnitude < hullTolerance)) unique.push(p);
	}
	const n = unique.size();
	if (n < 4) return;

	const faces: HullFace[] = [];
	const seen = new Set<string>();
	for (let i = 0; i < n; i++) {
		for (let j = i + 1; j < n; j++) {
			for (let k = j + 1; k < n; k++) {
				const cross = unique[j].sub(unique[i]).Cross(unique[k].sub(unique[i]));
				if (cross.Magnitude < hullTolerance) continue;

				const distances = unique.map((p) => p.sub(unique[i]).Dot(cross.Unit));
				const above = distances.some((d) => d > hullTolerance);
				const below = distances.some((d) => d < -hullTolerance);
				if (!above && !below) return;
				if (above && below) continue;

				const on: Vector3[] = [];
				let face = "";
				for (let m = 0; m < n; m++) {
					if (math.abs(distances[m]) > hullTolerance) continue;
					on.push(unique[m]);
					face += `${m},`;
				}
				if (seen.has(face)) continue;
				seen.add(face);

				const normal = above ? cross.Unit.mul(-1) : cross.Unit;
				faces.push({ normal, outline: faceOutline(on, normal) });
			}
		}
	}

	return faces;
};

export namespace DevShape {
	/** Whether the points enclose a volume, so a hull can be built around them */
	export function enclosesVolume(points: readonly Vector3[]): boolean {
		return hullFaces(points) !== undefined;
	}

	/** `points` written as a hull's Points setting, to 0.01 stud */
	export function writePoints(points: readonly Vector3[]): string {
		// adding 0 turns -0 into 0
		const value = (v: number) => tostring(math.round(v * 100) / 100 + 0);
		return points.map((p) => `${value(p.X)},${value(p.Y)},${value(p.Z)}`).join(";");
	}

	/** The block's settings with defaults filled in and every number clamped and rounded */
	export function params(config: PlacedBlockConfig | undefined): DevShapeParams {
		const c = config as BlockCreation.DefinitionToConfig<typeof definition> | undefined;
		const number = (value: unknown, fallback: number, min: number, max: number, step: number): number => {
			if (!typeIs(value, "number") || value !== value) return fallback;
			return MathUtils.clamp(value, min, max, step);
		};
		const read = (key: "curvature" | "segments"): number => {
			const { config: fallback, clamp } = definition.input[key].types.number;
			const value: unknown = BlockCreation.defaultIfWiredUnset(c?.[key], fallback);
			return number(value, fallback, clamp.min, clamp.max, clamp.step);
		};
		const vector = (key: "sizeA" | "sizeB" | "offset" | "tilt", min: number, max: number, step: number) => {
			const fallback = definition.input[key].types.vector3.config;
			const value: unknown = BlockCreation.defaultIfWiredUnset(c?.[key], fallback);
			if (!typeIs(value, "Vector3")) return fallback;

			const axis = (v: number, f: number) => number(v, f, min, max, step);
			return new Vector3(axis(value.X, fallback.X), axis(value.Y, fallback.Y), axis(value.Z, fallback.Z));
		};
		const side = (key: "endA" | "endB", size: Vector3): DevShapeEnd => ({
			round: BlockCreation.defaultIfWiredUnset(c?.[key], endType.enum.config) !== "square",
			size: new Vector3(size.X, 0, size.Z),
		});

		const points: Vector3[] = [];
		const written: unknown = BlockCreation.defaultIfWiredUnset(
			c?.points,
			definition.input.points.types.string.config,
		);
		for (const entry of typeIs(written, "string") ? written.split(";") : []) {
			if (points.size() >= maxHullPoints) break;

			const [x, y, z] = entry.split(",").map((part) => tonumber(part) ?? 0 / 0);
			const axis = (v: number | undefined) => number(v, 0, -maxSize, maxSize, 0.01);
			if (x !== x || y !== y || z !== z) continue;
			points.push(new Vector3(axis(x), axis(y), axis(z)));
		}

		// a hull around points that enclose nothing falls back to the default shape
		const shape = BlockCreation.defaultIfWiredUnset(c?.shape, definition.input.shape.types.enum.config);
		return {
			shape: shape === "wedge" ? "wedge" : shape === "hull" && hullFaces(points) ? "hull" : "loft",
			a: side("endA", vector("sizeA", 0, maxSize, 0.01)),
			b: side("endB", vector("sizeB", 0, maxSize, 0.01)),
			offset: vector("offset", -maxSize, maxSize, 0.01),
			tilt: vector("tilt", -180, 180, 0.1),
			curvature: read("curvature"),
			segments: read("segments"),
			points,
		};
	}

	/** Equal exactly when {@link geometry} builds the same mesh, so a baked mesh can be shared */
	export function key(p: DevShapeParams): string {
		if (p.shape === "wedge") return `wedge:${p.curvature}:${p.curvature === 0 ? 1 : p.segments}`;
		if (p.shape === "hull") return `hull:${writePoints(p.points)}`;

		const side = (e: DevShapeEnd) => `${e.round ? "o" : "s"}${e.size.X},${e.size.Z}`;
		const v = (v: Vector3) => `${v.X},${v.Y},${v.Z}`;
		const segments = p.a.round || p.b.round ? p.segments : 0;
		return `loft:${side(p.a)}:${side(p.b)}:${v(p.offset)}:${v(p.tilt)}:${segments}`;
	}

	/** The box around the geometry's vertices */
	export function bounds(geometry: DevShapeGeometry): { readonly min: Vector3; readonly max: Vector3 } {
		let [min, max] = [Vector3.one.mul(math.huge), Vector3.one.mul(-math.huge)];
		for (const vertex of geometry.vertices) {
			min = min.Min(vertex);
			max = max.Max(vertex);
		}

		return { min, max };
	}

	/**
	 * Plates over a loft's two ends, around the centre of a block whose box is `size`, as thin as automatic regions
	 * and inset as far; a round end gets the square inside its circle. A wedge has none of its own
	 */
	export function endRegions(
		p: DevShapeParams,
		size: Vector3,
	): readonly { readonly cframe: CFrame; readonly size: Vector3 }[] | undefined {
		if (p.shape !== "loft") return;

		const { min, max } = bounds(geometry(p));
		const center = min.add(max).div(2);
		const stretch = size.div(max.sub(min).Max(Vector3.one.mul(0.05)));
		const frameB = new CFrame(p.offset).mul(
			CFrame.Angles(math.rad(p.tilt.X), math.rad(p.tilt.Y), math.rad(p.tilt.Z)),
		);

		const regions: { cframe: CFrame; size: Vector3 }[] = [];
		for (const [side, frame] of [
			[p.a, CFrame.identity],
			[p.b, frameB],
		] as const) {
			const inside = side.round ? math.sqrt(0.5) : 1;
			const [width, depth] = [side.size.X * stretch.X * inside - 0.05, side.size.Z * stretch.Z * inside - 0.05];
			if (width <= 0 || depth <= 0) continue;

			regions.push({
				cframe: new CFrame(frame.Position.sub(center).mul(stretch)).mul(frame.Rotation),
				size: new Vector3(width, 0.05, depth),
			});
		}

		return regions;
	}

	/** A MeshPart holding the shape's mesh, for ApplyMesh to copy from. Yields; throws when the engine refuses */
	export function bake(p: DevShapeParams): MeshPart {
		const geometry = DevShape.geometry(p);
		const mesh = AssetService.CreateEditableMesh();
		try {
			const { min, max } = bounds(geometry);
			const center = min.add(max).div(2);
			const ids = geometry.vertices.map((position) => mesh.AddVertex(position.sub(center)));
			for (const [a, b, c] of geometry.triangles) mesh.AddTriangle(ids[a], ids[b], ids[c]);

			const [result, content] = AssetService.CreateDataModelContentAsync(Content.fromObject(mesh)) as LuaTuple<
				[Enum.CreateContentResult, Content]
			>;
			if (result !== Enum.CreateContentResult.Success) throw `CreateDataModelContentAsync: ${result}`;

			return AssetService.CreateMeshPartAsync(content, {
				CollisionFidelity: concave(p)
					? Enum.CollisionFidelity.PreciseConvexDecomposition
					: Enum.CollisionFidelity.Hull,
			});
		} finally {
			mesh.Destroy();
		}
	}

	/** Whether the shape may have a hollow, which a convex hull collider would fill in */
	export function concave(p: DevShapeParams): boolean {
		if (p.shape === "wedge") return p.curvature < 0;
		if (p.shape === "hull") return false;
		return p.tilt !== Vector3.zero;
	}

	/**
	 * The shape, which the mesh stretches to fill the block's box: a loft in studs, a wedge from -0.5 to 0.5 on every
	 * axis. Each flat face has its own vertices, for hard edges
	 */
	export function geometry(p: DevShapeParams): DevShapeGeometry {
		const vertices: Vector3[] = [];
		const triangles: [number, number, number][] = [];

		const vertex = (position: Vector3) => {
			vertices.push(position);
			return vertices.size() - 1;
		};
		const triangle = (a: number, b: number, c: number, outward: Vector3) => {
			const normal = vertices[b].sub(vertices[a]).Cross(vertices[c].sub(vertices[a]));
			if (normal.Magnitude < 1e-9) return;

			triangles.push(normal.Dot(outward) >= 0 ? [a, b, c] : [a, c, b]);
		};
		// split along the shorter diagonal, which a reflection keeps, so a mirrored shape is folded the same way
		const quad = (a: number, b: number, c: number, d: number, outward: Vector3) => {
			const ac = vertices[c].sub(vertices[a]).Magnitude;
			const bd = vertices[d].sub(vertices[b]).Magnitude;
			if (ac <= bd + 1e-6) {
				triangle(a, b, c, outward);
				triangle(a, c, d, outward);
			} else {
				triangle(a, b, d, outward);
				triangle(b, c, d, outward);
			}
		};

		if (p.shape === "hull") {
			for (const face of hullFaces(p.points) ?? []) {
				const ids = face.outline.map((point) => vertex(point));
				for (let i = 1; i < ids.size() - 1; i++) triangle(ids[0], ids[i], ids[i + 1], face.normal);
			}

			return { vertices, triangles };
		}

		if (p.shape === "loft") {
			// one shared list of angles for both ends, so their outlines have the same points and pair up; the corners
			// of a square end are in it exactly, and the sides turn sharply there
			const hard = [...corners(p.a), ...corners(p.b)];
			const sampled: number[] = [...hard];
			if (p.a.round || p.b.round) {
				for (let i = 0; i < p.segments; i++) sampled.push((i / p.segments) * 2 * math.pi);
			}

			const angles: number[] = [];
			for (const angle of sampled.map((a) => a % (2 * math.pi)).sort((l, r) => l < r)) {
				if (angles.isEmpty() || angle - angles[angles.size() - 1] > 1e-6) angles.push(angle);
			}
			if (angles.size() > 1 && angles[0] + 2 * math.pi - angles[angles.size() - 1] <= 1e-6) angles.pop();
			const isHard = angles.map((angle) => hard.any((h) => math.abs((h % (2 * math.pi)) - angle) <= 1e-6));
			const n = angles.size();

			const frameB = new CFrame(p.offset).mul(
				CFrame.Angles(math.rad(p.tilt.X), math.rad(p.tilt.Y), math.rad(p.tilt.Z)),
			);
			const at = (frame: CFrame, point: Vector2) => frame.PointToWorldSpace(new Vector3(point.X, 0, point.Y));
			const ends = [
				{ side: p.a, frame: CFrame.identity, outward: Vector3.yAxis.mul(-1) },
				{ side: p.b, frame: frameB, outward: frameB.UpVector },
			];

			for (const { side, frame, outward } of ends) {
				if (side.size.X * side.size.Z < 1e-6) continue;

				const center = vertex(frame.Position);
				const ids = angles.map((angle) => vertex(at(frame, outline(side, angle, p.segments))));
				for (let i = 0; i < n; i++) triangle(center, ids[i], ids[(i + 1) % n], outward);
			}

			// at a hard angle the faces on either side get their own copy of the point, so it is not smoothed over
			const columns = ends.map(({ side, frame }) =>
				angles.map((angle, i) => {
					const leaving = vertex(at(frame, outline(side, angle, p.segments)));
					return { leaving, arriving: isHard[i] ? vertex(vertices[leaving]) : leaving };
				}),
			);
			const axis = p.offset.div(2);
			for (let i = 0; i < n; i++) {
				const j = (i + 1) % n;
				const [a, b] = columns;
				const ids = [a[i].leaving, a[j].arriving, b[j].arriving, b[i].leaving] as const;
				const middle = ids.reduce((sum, id) => sum.add(vertices[id]), Vector3.zero).div(4);
				quad(ids[0], ids[1], ids[2], ids[3], middle.sub(axis));
			}

			return { vertices, triangles };
		}

		// the profile in the YZ plane, as Vector2(z, y): the slope from the bottom front to the top back, then the
		// bottom back corner; the slope blends from the straight line toward a quarter circle by |curvature|
		const n = p.curvature === 0 ? 1 : p.segments;
		const blend = math.abs(p.curvature);
		const slope: Vector2[] = [];
		for (let i = 0; i <= n; i++) {
			const t = i / n;
			const a = (t * math.pi) / 2;
			const arc =
				p.curvature >= 0
					? new Vector2(0.5 - math.cos(a), -0.5 + math.sin(a))
					: new Vector2(-0.5 + math.sin(a), 0.5 - math.cos(a));
			slope.push(new Vector2(-0.5 + t, -0.5 + t).Lerp(arc, blend));
		}
		const profile = [...slope, new Vector2(0.5, -0.5)];
		const at = (point: Vector2, x: number) => new Vector3(x, point.Y, point.X);

		for (const x of [-0.5, 0.5]) {
			const ids = profile.map((point) => vertex(at(point, x)));
			for (const [a, b, c] of PolygonGeometry.earClip(profile) ?? []) {
				triangle(ids[a], ids[b], ids[c], new Vector3(x, 0, 0));
			}
		}

		const corner = (z: number, y: number, x: number) => vertex(new Vector3(x, y, z));
		quad(
			corner(-0.5, -0.5, -0.5),
			corner(0.5, -0.5, -0.5),
			corner(0.5, -0.5, 0.5),
			corner(-0.5, -0.5, 0.5),
			Vector3.yAxis.mul(-1),
		);
		quad(
			corner(0.5, -0.5, -0.5),
			corner(0.5, 0.5, -0.5),
			corner(0.5, 0.5, 0.5),
			corner(0.5, -0.5, 0.5),
			Vector3.zAxis,
		);

		const left = slope.map((point) => vertex(at(point, -0.5)));
		const right = slope.map((point) => vertex(at(point, 0.5)));
		for (let i = 0; i < n; i++) {
			const d = slope[i + 1].sub(slope[i]);
			quad(left[i], left[i + 1], right[i + 1], right[i], new Vector3(0, d.X, -d.Y));
		}

		return { vertices, triangles };
	}
}

export const DevShapeBlock = {
	...BlockCreation.defaults,
	id: "devshapeblock",
	displayName: "Shape Block",
	description:
		"A loft between two square or round ends, a curved wedge, or the convex solid around a set of points, whose mesh the server builds from its settings, developer use only",
	search: { partialAliases: ["dev"] },
	requirements: BlockLimits.developersOnly,
	weldRegionsOf: (block) =>
		DevShape.endRegions(DevShape.params(BlockManager.manager.config.get(block)), block.PrimaryPart!.Size),
	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
