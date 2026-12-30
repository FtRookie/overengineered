import type { BlockMirrorBehaviour } from "shared/blocks/BlockCreation";

/** Which side of a plate its points are on, as seen from where it faces */
export type ShapeAlignment = "top" | "center" | "bottom";

/** A box, or a wedge as Roblox draws it: X is its thickness, and its slope rises from -Z to +Z */
export interface PlatePiece {
	readonly cframe: CFrame;
	readonly size: Vector3;
	/** The wedge is a triangle by itself, rather than one half of a wider one */
	readonly whole?: boolean;
}
export interface TriangleSplit {
	readonly wedges: readonly PlatePiece[];
	readonly normal: CFrame;
}

/**
 * What the Shape tool saves with a block, under {@link ShapeGeometry.markKey} in its custom data: only what its
 * position and size cannot tell. A wedge without one is read as a triangle with its points in the middle
 */
export type ShapeMark = {
	readonly kind: "triangle" | "quad" | "line";
	/** Which way the plate lies from its points, along its own thickness axis; in the middle without */
	readonly side?: 1 | -1;
	readonly whole?: true;
};

/** Points joined by a plate: three, four in order around it, or a line's two ends */
export type ShapePoints = {
	readonly kind: ShapeMark["kind"];
	readonly points: readonly Vector3[];
	/** Across the plate, towards it from its points when it is not centred on them */
	readonly normal: Vector3;
	readonly centered: boolean;
	readonly thickness: number;
};

const epsilon = 1e-8;
const epsilonSq = epsilon * epsilon;
/** Studs within which two corners are one */
const samePoint = 0.05;
/** |cos| of a corner under which it counts as a right angle */
const rightAngle = 1e-4;

/** The flat pieces a shape is built from, and the points a placed one was built between */
export namespace ShapeGeometry {
	export const markKey = "shape";

	/** The way a plate moves off its points along where it faces, in halves of its thickness */
	export const alignOffset = (alignment: ShapeAlignment) => {
		if (alignment === "top") return -1;
		if (alignment === "bottom") return 1;
		return 0;
	};

	/** Every way to build the triangle: as two wedges meeting under a corner, or as one if it has a right angle */
	export function splitTriangle(
		v1: Vector3,
		v2: Vector3,
		v3: Vector3,
		thickness: number,
		alignment: ShapeAlignment,
		manualWinding: boolean,
		cameraPos: Vector3,
		flippedNormal: boolean,
	): TriangleSplit[] {
		if (v1.FuzzyEq(v2, epsilon) || v2.FuzzyEq(v3, epsilon) || v3.FuzzyEq(v1, epsilon)) return [];

		const originalNormal = v2.sub(v1).Cross(v3.sub(v1));
		if (originalNormal.Dot(originalNormal) <= epsilonSq) return [];

		const centroid = v1.add(v2).add(v3).div(3);
		const offset = (thickness / 2) * alignOffset(alignment);

		const permutations = [
			[v1, v2, v3],
			[v2, v3, v1],
			[v3, v1, v2],
		];

		const results: TriangleSplit[] = [];

		for (const [p1, p2, p3] of permutations) {
			const [ab, ac, bc] = [p2.sub(p1), p3.sub(p1), p3.sub(p2)];
			const [abd, acd, bcd] = [ab.Dot(ab), ac.Dot(ac), bc.Dot(bc)];

			if (abd <= epsilonSq || acd <= epsilonSq || bcd <= epsilonSq) continue;

			if (ab.Dot(bc) > epsilon || ac.Dot(bc) < -epsilon) continue;

			const normal = ab.Cross(ac);
			if (normal.Dot(normal) <= epsilonSq) continue;

			const right = ac.Cross(ab).Unit;
			if (right.Magnitude < epsilon) continue;

			const up = bc.Cross(right).Unit;
			if (up.Magnitude < epsilon) continue;

			const back = bc.Unit;
			const height = math.abs(ab.Dot(up));
			if (height < epsilon) continue;

			const winding = originalNormal.Dot(normal) < 0 ? -1 : 1;
			let faceNormal = normal.Unit;

			if (manualWinding) {
				faceNormal = faceNormal.mul(winding);
			} else {
				const toCamera = cameraPos.sub(centroid);
				if (toCamera.Dot(faceNormal) < 0) faceNormal = faceNormal.mul(-1);
			}

			if (flippedNormal) faceNormal = faceNormal.mul(-1);

			// right triangle optimization
			if (math.abs(ab.Unit.Dot(ac.Unit)) < 1e-4) {
				const useAbForUp = faceNormal.Dot(normal) < 0;
				const wedgeUp = useAbForUp ? ab.Unit : ac.Unit;

				results.push({
					wedges: [
						{
							size: new Vector3(
								thickness,
								useAbForUp ? ab.Magnitude : ac.Magnitude,
								useAbForUp ? ac.Magnitude : ab.Magnitude,
							),
							cframe: CFrame.fromMatrix(
								p2.add(p3).div(2),
								faceNormal,
								wedgeUp,
								faceNormal.Cross(wedgeUp),
							).add(faceNormal.mul(offset)),
							whole: true,
						},
					],
					normal: CFrame.lookAt(centroid, centroid.add(faceNormal), wedgeUp),
				});
			}

			results.push({
				wedges: [
					{
						size: new Vector3(thickness, height, math.abs(ab.Dot(back))),
						cframe: CFrame.fromMatrix(p1.add(p2).div(2), right, up, back).add(faceNormal.mul(offset)),
					},
					{
						size: new Vector3(thickness, height, math.abs(ac.Dot(back))),
						cframe: CFrame.fromMatrix(p1.add(p3).div(2), right.mul(-1), up, back.mul(-1)).add(
							faceNormal.mul(offset),
						),
					},
				],
				normal: CFrame.lookAt(centroid, centroid.add(faceNormal), up),
			});
		}

		return results;
	}

	/** Fewer pieces first, then the evenest ones */
	export function bestSplit(splits: readonly TriangleSplit[]): TriangleSplit | undefined {
		let best: TriangleSplit | undefined;
		let bestScore = math.huge;
		for (const split of splits) {
			const score = scoreOf(split);
			if (score >= bestScore) continue;

			best = split;
			bestScore = score;
		}
		return best;
	}
	function scoreOf({ wedges }: TriangleSplit): number {
		const count = wedges.size();
		if (count <= 1) return 0;

		const mean = wedges.reduce((sum, { size }) => sum.add(size), Vector3.zero).div(count);
		const total = wedges.reduce((sum, { size }) => {
			const max = size.findMax();
			const penalty = max > 0 ? math.pow(1 - size.findMin() / max, 2) * 5 : 0;
			return sum + size.sub(mean).Magnitude + penalty;
		}, 0);
		return total / count;
	}

	/** The mark for a piece whose plate lies towards `offset` from its points; undefined when it would say nothing */
	export function markOf(
		kind: ShapeMark["kind"],
		piece: PlatePiece,
		offset: Vector3 | undefined,
	): ShapeMark | undefined {
		const across = kind === "triangle" ? piece.cframe.RightVector : piece.cframe.UpVector;
		const side = offset && (across.Dot(offset) > 0 ? 1 : -1);
		const whole = piece.whole ? true : undefined;
		if (kind === "triangle" && side === undefined && !whole) return;

		return { kind, side, whole };
	}
	/** Reads a mark out of a block's custom data, which a client sent: anything unexpected is no mark */
	export function readMark(customData: unknown): ShapeMark | undefined {
		if (!typeIs(customData, "table")) return;

		const mark = (customData as { readonly [markKey]?: unknown })[markKey];
		if (!typeIs(mark, "table")) return;

		const { kind, side, whole } = mark as { [k in keyof ShapeMark]?: unknown };
		if (kind !== "triangle" && kind !== "quad" && kind !== "line") return;
		return { kind, side: side === 1 || side === -1 ? side : undefined, whole: whole === true ? true : undefined };
	}
	/** A mirrored block turns its reflected frame right-handed again by flipping one axis, which can be the thickness */
	export function reflectCustomData<T>(customData: T, behaviour: BlockMirrorBehaviour): T {
		const mark = readMark(customData);
		if (mark?.side === undefined) return customData;
		if (mark.kind !== "triangle" && behaviour !== "wedgeWing") return customData;

		return { ...customData, [markKey]: { ...mark, side: -mark.side } };
	}

	/** The corners of a wedge, on the plane its points are on: the thin end, the top, and the right angle below it */
	const cornersOf = ({ cframe, size }: PlatePiece, side: number) => {
		const half = size.div(2);
		const at = (y: number, z: number) =>
			cframe.PointToWorldSpace(new Vector3(-side * half.X, y * half.Y, z * half.Z));
		return { tip: at(-1, -1), apex: at(1, 1), foot: at(-1, 1) };
	};
	/** A wedge by itself */
	export function pointsOfWedge(piece: PlatePiece, side: ShapeMark["side"]): ShapePoints {
		const { tip, apex, foot } = cornersOf(piece, side ?? 0);
		return {
			kind: "triangle",
			points: [apex, tip, foot],
			normal: piece.cframe.RightVector.mul(side ?? 1),
			centered: side === undefined,
			thickness: piece.size.X,
		};
	}
	/** The triangle two wedges make back to back, or undefined when they do not meet that way */
	export function pointsOfPair(
		a: PlatePiece,
		sideA: ShapeMark["side"],
		b: PlatePiece,
		sideB: ShapeMark["side"],
	): ShapePoints | undefined {
		if (math.abs(a.size.X - b.size.X) > 0.01) return;

		const [first, second] = [cornersOf(a, sideA ?? 0), cornersOf(b, sideB ?? 0)];
		if (first.apex.sub(second.apex).Magnitude > samePoint || first.foot.sub(second.foot).Magnitude > samePoint)
			return;

		const [toFirst, toSecond] = [first.tip.sub(first.foot).Unit, second.tip.sub(second.foot).Unit];
		if (toFirst.Dot(toSecond) > -0.9999) return;

		return { ...pointsOfWedge(a, sideA), points: [first.apex, first.tip, second.tip] };
	}
	/** A box laid flat: its Y is its thickness */
	export function pointsOfQuad({ cframe, size }: PlatePiece, side: ShapeMark["side"]): ShapePoints {
		const half = size.div(2);
		const at = (x: number, z: number) =>
			cframe.PointToWorldSpace(new Vector3(x * half.X, -(side ?? 0) * half.Y, z * half.Z));
		return {
			kind: "quad",
			points: [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)],
			normal: cframe.UpVector.mul(side ?? 1),
			centered: side === undefined,
			thickness: size.Y,
		};
	}
	/** A bar along its own Z */
	export function pointsOfLine({ cframe, size }: PlatePiece, side: ShapeMark["side"]): ShapePoints {
		const half = size.div(2);
		const at = (z: number) => cframe.PointToWorldSpace(new Vector3(0, -(side ?? 0) * half.Y, z * half.Z));
		return {
			kind: "line",
			points: [at(-1), at(1)],
			normal: cframe.UpVector.mul(side ?? 1),
			centered: side === undefined,
			thickness: size.Y,
		};
	}

	/** The normal of the plane closest to the points; undefined when they are all in one line */
	export function fitPlane(points: readonly Vector3[]): Vector3 | undefined {
		const middle = points.reduce((sum, point) => sum.add(point), Vector3.zero).div(points.size());
		let [xx, xy, xz, yy, yz, zz] = [0, 0, 0, 0, 0, 0];
		for (const point of points) {
			const { X, Y, Z } = point.sub(middle);
			xx += X * X;
			xy += X * Y;
			xz += X * Z;
			yy += Y * Y;
			yz += Y * Z;
			zz += Z * Z;
		}

		// the axis whose determinant is largest is the one the normal leans along most
		const [byX, byY, byZ] = [yy * zz - yz * yz, xx * zz - xz * xz, xx * yy - xy * xy];
		const largest = math.max(byX, byY, byZ);
		const spread = xx + yy + zz;
		if (largest <= spread * spread * 1e-9) return;

		if (largest === byX) return new Vector3(byX, xz * yz - xy * zz, xy * yz - xz * yy).Unit;
		if (largest === byY) return new Vector3(xz * yz - xy * zz, byY, xy * xz - yz * xx).Unit;
		return new Vector3(xy * yz - xz * yy, xy * xz - yz * xx, byZ).Unit;
	}
	/** The edges between a shape's points */
	export function edgesOf({ kind, points }: ShapePoints): readonly (readonly [Vector3, Vector3])[] {
		if (kind === "line") return [[points[0], points[1]]];
		return points.map((point, i) => [point, points[(i + 1) % points.size()]] as const);
	}
	export function closestOnSegment(point: Vector3, [from, to]: readonly [Vector3, Vector3]): Vector3 {
		const along = to.sub(from);
		const length = along.Dot(along);
		if (length < epsilonSq) return from;
		return from.add(along.mul(math.clamp(point.sub(from).Dot(along) / length, 0, 1)));
	}
	export function isSamePoint(a: Vector3, b: Vector3): boolean {
		return a.sub(b).Magnitude < samePoint;
	}

	export type Built = PlatePiece & { readonly kind: ShapeMark["kind"]; readonly mark: ShapeMark | undefined };
	/** The pieces that join the points as they are now, on the same side as before; undefined when they join nothing */
	export function build(shape: ShapePoints): Built[] | undefined {
		if (shape.kind === "line") return buildLine(shape);
		if (shape.kind === "triangle") return buildTriangle(shape, shape.points);

		return buildQuad(shape);
	}
	const finish = (kind: ShapeMark["kind"], piece: PlatePiece, shape: ShapePoints, normal: Vector3): Built => ({
		...piece,
		kind,
		mark: markOf(kind, piece, shape.centered ? undefined : normal),
	});
	const buildTriangle = (shape: ShapePoints, [a, b, c]: readonly Vector3[]): Built[] | undefined => {
		const centroid = a.add(b).add(c).div(3);
		const split = bestSplit(
			splitTriangle(
				a,
				b,
				c,
				shape.thickness,
				shape.centered ? "center" : "bottom",
				false,
				centroid.add(shape.normal.mul(1000)),
				false,
			),
		);
		return split?.wedges.map((wedge) => finish("triangle", wedge, shape, split.normal.LookVector));
	};
	const buildQuad = (shape: ShapePoints): Built[] | undefined => {
		const [a, b, c, d] = shape.points;
		const [right, back] = [b.sub(a), d.sub(a)];
		const square =
			math.min(right.Magnitude, back.Magnitude) > epsilon &&
			math.abs(right.Unit.Dot(back.Unit)) < rightAngle &&
			a.add(right).add(back).sub(c).Magnitude < 0.001;
		if (square) {
			const across = right.Unit.Cross(back.Unit);
			const normal = across.Dot(shape.normal) < 0 ? across.mul(-1) : across;
			const center = a
				.add(c)
				.div(2)
				.add(shape.centered ? Vector3.zero : normal.mul(shape.thickness / 2));
			const piece: PlatePiece = {
				cframe: CFrame.fromMatrix(center, right.Unit, normal, right.Unit.Cross(normal)),
				size: new Vector3(right.Magnitude, shape.thickness, back.Magnitude),
			};
			return [finish("quad", piece, shape, normal)];
		}

		// along the shorter diagonal, unless that one runs outside the outline
		const facing = (p: Vector3, q: Vector3, r: Vector3) => q.sub(p).Cross(r.sub(p));
		const byAC = [
			[a, b, c],
			[a, c, d],
		];
		const byBD = [
			[b, c, d],
			[b, d, a],
		];
		const folds = ([one, two]: readonly (readonly Vector3[])[]) =>
			facing(one[0], one[1], one[2]).Dot(facing(two[0], two[1], two[2])) < 0;
		const shorter = c.sub(a).Magnitude <= d.sub(b).Magnitude ? [byAC, byBD] : [byBD, byAC];
		const halves = folds(shorter[0]) && !folds(shorter[1]) ? shorter[1] : shorter[0];

		const result: Built[] = [];
		for (const half of halves) {
			const built = buildTriangle(shape, half);
			if (!built) return;
			for (const piece of built) result.push(piece);
		}
		return result;
	};
	const buildLine = (shape: ShapePoints): Built[] | undefined => {
		const [a, b] = shape.points;
		const along = b.sub(a);
		if (along.Magnitude < epsilon) return;

		const direction = along.Unit;
		let normal = shape.normal.sub(direction.mul(shape.normal.Dot(direction)));
		if (normal.Magnitude < 1e-3) {
			const other = math.abs(direction.Y) < 0.9 ? Vector3.yAxis : Vector3.xAxis;
			normal = other.sub(direction.mul(other.Dot(direction)));
		}
		normal = normal.Unit;

		const center = a
			.add(b)
			.div(2)
			.add(shape.centered ? Vector3.zero : normal.mul(shape.thickness / 2));
		const piece: PlatePiece = {
			cframe: CFrame.fromMatrix(center, normal.Cross(direction), normal, direction),
			size: new Vector3(shape.thickness, shape.thickness, along.Magnitude),
		};
		return [finish("line", piece, shape, normal)];
	};
}
