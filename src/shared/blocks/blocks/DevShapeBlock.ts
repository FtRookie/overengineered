import { MathUtils } from "engine/shared/fixes/MathUtils";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockLimits } from "shared/blocks/BlockLimits";
import { PolygonGeometry } from "shared/utils/PolygonGeometry";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { BlockLogicFullBothDefinitions, BlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: ["shape", "top", "curvature", "segments"],
	input: {
		shape: {
			displayName: "Shape",
			types: {
				enum: {
					config: "frustum",
					elementOrder: ["frustum", "wedge"],
					elements: {
						frustum: { displayName: "Frustum", tooltip: "A cone, cut flat at Top" },
						wedge: { displayName: "Wedge", tooltip: "A wedge whose slope bends by Curvature" },
					},
				},
			},
			connectorHidden: true,
		},
		top: {
			displayName: "Top",
			tooltip: "Frustum only: the top's width against the base's, 0 for a point",
			types: { number: { config: 0, clamp: { showAsSlider: true, min: 0, max: 1, step: 0.01 } } },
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
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);
	}
}

export type DevShapeParams = {
	readonly shape: "frustum" | "wedge";
	readonly top: number;
	readonly curvature: number;
	readonly segments: number;
};
export type DevShapeGeometry = {
	readonly vertices: readonly Vector3[];
	/** 0-based indices into `vertices`, wound so the normal from the right-hand rule points out of the shape */
	readonly triangles: readonly (readonly [number, number, number])[];
};

export namespace DevShape {
	/** The block's settings with defaults filled in and every number clamped and rounded to its slider step */
	export function params(config: PlacedBlockConfig | undefined): DevShapeParams {
		const c = config as BlockCreation.DefinitionToConfig<typeof definition> | undefined;
		const read = (key: "top" | "curvature" | "segments"): number => {
			const { config: fallback, clamp } = definition.input[key].types.number;
			const value: unknown = BlockCreation.defaultIfWiredUnset(c?.[key], fallback);
			if (!typeIs(value, "number") || value !== value) return fallback;

			return MathUtils.clamp(value, clamp.min, clamp.max, clamp.step);
		};

		const shape = BlockCreation.defaultIfWiredUnset(c?.shape, definition.input.shape.types.enum.config);
		return {
			shape: shape === "wedge" ? "wedge" : "frustum",
			top: read("top"),
			curvature: read("curvature"),
			segments: read("segments"),
		};
	}

	/** Equal exactly when {@link geometry} builds the same mesh, so a baked mesh can be shared */
	export function key(p: DevShapeParams): string {
		if (p.shape === "frustum") return `frustum:${p.top}:${p.segments}`;
		return `wedge:${p.curvature}:${p.curvature === 0 ? 1 : p.segments}`;
	}

	/** Whether the shape has a hollow, which a convex hull collider would fill in */
	export function concave(p: DevShapeParams): boolean {
		return p.shape === "wedge" && p.curvature < 0;
	}

	/** The shape filling the box from -0.5 to 0.5 on every axis; each flat face has its own vertices, for hard edges */
	export function geometry(p: DevShapeParams): DevShapeGeometry {
		const vertices: Vector3[] = [];
		const triangles: [number, number, number][] = [];

		const vertex = (position: Vector3) => {
			vertices.push(position);
			return vertices.size() - 1;
		};
		const triangle = (a: number, b: number, c: number, outward: Vector3) => {
			const normal = vertices[b].sub(vertices[a]).Cross(vertices[c].sub(vertices[a]));
			triangles.push(normal.Dot(outward) >= 0 ? [a, b, c] : [a, c, b]);
		};
		const quad = (a: number, b: number, c: number, d: number, outward: Vector3) => {
			triangle(a, b, c, outward);
			triangle(a, c, d, outward);
		};

		if (p.shape === "frustum") {
			const n = p.segments;
			const angle = (i: number) => ((i % n) / n) * math.pi * 2;
			const ring = (y: number, radius: number) => {
				const ids: number[] = [];
				for (let i = 0; i < n; i++) {
					ids.push(vertex(new Vector3(math.cos(angle(i)) * radius, y, math.sin(angle(i)) * radius)));
				}
				return ids;
			};
			const cap = (y: number, radius: number, outward: Vector3) => {
				const center = vertex(new Vector3(0, y, 0));
				const ids = ring(y, radius);
				for (let i = 0; i < n; i++) triangle(center, ids[i], ids[(i + 1) % n], outward);
			};

			cap(-0.5, 0.5, Vector3.yAxis.mul(-1));
			if (p.top > 0) cap(0.5, 0.5 * p.top, Vector3.yAxis);

			const bottom = ring(-0.5, 0.5);
			const top = p.top > 0 ? ring(0.5, 0.5 * p.top) : undefined;
			const apex = top ? undefined : vertex(new Vector3(0, 0.5, 0));
			for (let i = 0; i < n; i++) {
				const j = (i + 1) % n;
				const middle = (angle(i) + (j === 0 ? math.pi * 2 : angle(j))) / 2;
				const outward = new Vector3(math.cos(middle), 0, math.sin(middle));
				if (top) quad(bottom[i], bottom[j], top[j], top[i], outward);
				else triangle(bottom[i], bottom[j], apex!, outward);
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
	description: "A cone, frustum or curved wedge whose mesh the server builds from its settings, developer use only",
	search: { partialAliases: ["dev"] },
	requirements: BlockLimits.developersOnly,
	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
