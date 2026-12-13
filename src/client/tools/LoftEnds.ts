import { DevShape } from "shared/blocks/blocks/DevShapeBlock";
import { BlockManager } from "shared/building/BlockManager";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { DevShapeParams } from "shared/blocks/blocks/DevShapeBlock";

/**
 * A rim or face a loft can start or end at. `cframe` sits in its middle with Y pointing out of `part`, and `size`
 * is its width along that X and its depth along that Z. A rim has `sides` flat sides, the first corner on that X
 */
export type LoftEnd = {
	readonly part: BasePart;
	readonly cframe: CFrame;
	readonly round: boolean;
	readonly size: Vector2;
	readonly sides?: number;
};

export type LoftPlacement = {
	readonly config: PlacedBlockConfig;
	readonly params: DevShapeParams;
	readonly location: CFrame;
	readonly scale: Vector3;
};

const axes = [Vector3.xAxis, Vector3.yAxis, Vector3.zAxis] as const;
const maxReach = 64;

export namespace LoftEnds {
	/** The end of the block's `rims` cylinder nearest `position`, when `position` is close to one */
	export function rimAt(blockList: BlockList, part: BasePart, position: Vector3): LoftEnd | undefined {
		const block = BlockManager.tryGetBlockModelByPart(part);
		if (!block) return;

		const rims = blockList.blocks[BlockManager.manager.id.get(block)]?.rims;
		if (!rims) return;

		const cylinder = block.FindFirstChild(rims.part);
		if (!cylinder?.IsA("BasePart")) return;

		// within a quarter of its width of an end; on a cylinder shorter than that, the nearer end anywhere
		const half = cylinder.Size.Y / 2;
		const inCylinder = cylinder.CFrame.PointToObjectSpace(position);
		if (half - math.abs(inCylinder.Y) > math.min(half, math.max(cylinder.Size.X, cylinder.Size.Z) / 4)) return;

		const side = inCylinder.Y >= 0 ? 1 : -1;
		const center = cylinder.CFrame.PointToWorldSpace(new Vector3(0, half * side, 0));
		return {
			part: cylinder,
			cframe: CFrame.fromMatrix(center, cylinder.CFrame.RightVector, cylinder.CFrame.UpVector.mul(side)),
			round: true,
			size: new Vector2(cylinder.Size.X, cylinder.Size.Z),
			sides: rims.sides,
		};
	}

	/** The face of a block's box-shaped part that `normal` points out of */
	export function faceAt(part: BasePart, normal: Vector3): LoftEnd | undefined {
		if (!part.IsA("Part") || part.Shape !== Enum.PartType.Block) return;
		if (!BlockManager.tryGetBlockModelByPart(part)) return;

		const inPart = part.CFrame.VectorToObjectSpace(normal);
		const axis = axes.find((a) => math.abs(a.Dot(inPart)) > 0.999);
		if (!axis) return;

		const [u, v] = axes.filter((a) => a !== axis);
		const out = axis.mul(math.sign(axis.Dot(inPart)));
		const center = part.CFrame.PointToWorldSpace(out.mul(part.Size.div(2)));
		return {
			part,
			cframe: CFrame.fromMatrix(center, part.CFrame.VectorToWorldSpace(u), part.CFrame.VectorToWorldSpace(out)),
			round: false,
			size: new Vector2(u.Dot(part.Size), v.Dot(part.Size)),
		};
	}

	/**
	 * End B as the loft sees it: turned over, so its cap faces into its own part, and turned about its axis so its X
	 * runs as close to A's as it can. A round end turns freely, or a rim by whole sides, so the loft's corners stay on
	 * its cylinder's; a square one by quarter turns, swapping its width and depth on an odd one. Without that the
	 * outlines' points would pair up around the axis and twist the sides
	 */
	const alignedB = (a: LoftEnd, b: LoftEnd): { readonly frame: CFrame; readonly size: Vector2 } => {
		const frame = b.cframe.mul(CFrame.Angles(math.pi, 0, 0));
		const target = a.cframe.RightVector.sub(frame.UpVector.mul(a.cframe.RightVector.Dot(frame.UpVector)));
		if (target.Magnitude < 1e-6) return { frame, size: b.size };

		const step = b.sides !== undefined ? (2 * math.pi) / b.sides : undefined;
		const snapped = (angle: number) => (step !== undefined ? math.round(angle / step) * step : angle);
		const turns = b.round
			? [math.atan2(frame.RightVector.Cross(target).Dot(frame.UpVector), frame.RightVector.Dot(target))].flatmap(
					(angle) => [snapped(angle), snapped(-angle)],
				)
			: [0, 1, 2, 3].map((quarter) => (quarter * math.pi) / 2);

		let best = { frame, size: b.size, dot: -math.huge };
		for (const turn of turns) {
			const turned = frame.mul(CFrame.Angles(0, turn, 0));
			const dot = turned.RightVector.Dot(target);
			if (dot <= best.dot) continue;

			const odd = !b.round && math.round(turn / (math.pi / 2)) % 2 === 1;
			best = { frame: turned, size: odd ? new Vector2(b.size.Y, b.size.X) : b.size, dot };
		}

		return best;
	};

	/** The Shape Block that lofts from `a` to `b`, or undefined when it reaches past the block's settings */
	export function placement(a: LoftEnd, b: LoftEnd): LoftPlacement | undefined {
		const { frame, size } = alignedB(a, b);
		const relative = a.cframe.ToObjectSpace(frame);
		const offset = relative.Position;
		if (math.max(offset.Abs().X, offset.Abs().Y, offset.Abs().Z) > maxReach) return;
		if (math.max(a.size.X, a.size.Y, size.X, size.Y) > maxReach) return;

		const [rx, ry, rz] = relative.ToEulerAnglesXYZ();
		const sides = a.sides ?? b.sides;
		const vector = (config: Vector3) => ({ type: "vector3", config });
		const kind = (round: boolean) => ({ type: "enum", config: round ? "round" : "square" });
		const config = {
			shape: { type: "enum", config: "loft" },
			endA: kind(a.round),
			sizeA: vector(new Vector3(a.size.X, 0, a.size.Y)),
			endB: kind(b.round),
			sizeB: vector(new Vector3(size.X, 0, size.Y)),
			offset: vector(offset),
			tilt: vector(new Vector3(math.deg(rx), math.deg(ry), math.deg(rz))),
			...(sides !== undefined ? { segments: { type: "number", config: sides } } : {}),
		} as PlacedBlockConfig;

		// the mesh is stretched to fill the block, so the block is the box around the loft, built from the same rounded
		// settings the server builds the mesh from
		const params = DevShape.params(config);
		const { min, max } = DevShape.bounds(DevShape.geometry(params));
		const box = max.sub(min).Max(Vector3.one.mul(0.05));

		return { config, params, location: a.cframe.mul(new CFrame(min.add(max).div(2))), scale: box.div(2) };
	}
}
