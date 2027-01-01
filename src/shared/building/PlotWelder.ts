import { RunService, ServerStorage, Workspace } from "@rbxts/services";
import { Component } from "engine/shared/component/Component";
import { ComponentInstance } from "engine/shared/component/ComponentInstance";
import { BB } from "engine/shared/fixes/BB";
import { BlockWeldInitializer } from "shared/blocks/BlockWeldInitializer";
import { BlockConfigStore } from "shared/building/BlockConfigStore";
import { BlockManager } from "shared/building/BlockManager";
import {
	BlocksSerializer,
	convertedFromKey,
	legacyWeldRegionsKey,
	weldRegionsV46Key,
} from "shared/building/BlocksSerializer";
import { SharedBuilding } from "shared/building/SharedBuilding";
import type { BuildingPlot } from "shared/building/BuildingPlot";

/** Folders under Placeable/Blocks holding plain geometric shapes; Block and Half Block sit in Blocks itself */
const basicShapes: ReadonlySet<string> = new Set(["Balls", "Beams", "Cones", "Cylinders", "Trusses", "Wedges"]);
/**
 * `deprecated id/current id` to how much the v36 conversion to its 1x1 base multiplied a block's scale by. Both ids,
 * as the client sends the deprecated one and every plot shares this
 */
const conversionRatios = new Map<string, Vector3>();

/**
 * Two parts with this many welds each are not welded to one another when `sharedWelds` other parts already join them: a
 * pile of N overlapping blocks otherwise makes N²/2 welds, and one of 2,000 stopped every server it was loaded on
 */
const denseWelds = 64;
const sharedWelds = 32;

/** Seconds a group move may weld before it lets a frame through; thousands of blocks at once hit the script timeout */
const MOVE_SLICE = 0.01;
/** Returns a function to call before each block, which waits a frame once the slice is used up */
const slicer = () => {
	let started = os.clock();
	return () => {
		if (os.clock() - started < MOVE_SLICE) return;
		task.wait();
		started = os.clock();
	};
};

/** Studs, and each number of a rotation: positions this far from the world's centre are only this exact */
const togetherPosition = 0.01;
const togetherRotation = 1e-3;
/** How far apart two scales may be, as a ratio: the client works the scale out from sizes */
const sameScale = 1e-4;

/** Blocks of one edit that move as one piece, each by the number of its piece */
type MovingTogether = {
	readonly blocks: ReadonlyMap<BlockModel, number>;
	readonly parts: ReadonlyMap<BasePart, number>;
};

type PartWelds = {
	readonly others: Map<BasePart, WeldConstraint>; // each part it is welded to, to the weld between them
	count: number;
};

/** {@link PlotWelder} that automatically subscribes to {@link BuildingPlot} block changing */
@injectable
export class AutoPlotWelder extends Component {
	constructor(plot: BuildingPlot, @inject blockList: BlockList) {
		super();

		const welder = this.parent(new PlotWelder(plot, blockList));

		this.event.subscribe(plot.placeOperation.executed, (arg, result) => welder.weldOnPlot(result.model));
		// this.event.subscribe(plot.multiPlaceOperation.executed, (arg, result) => {
		// 	for (const model of result.models) {
		// 		welder.weldOnPlot(model);
		// 	}
		// });
		this.event.subscribe(plot.deleteOperation.executed, (arg, result) => {
			if (arg === "all") {
				welder.deleteWelds();
			} else {
				for (const block of arg) {
					welder.unweld(block);
					welder.deleteWeld(block);
				}
			}
		});

		const moving = new WeakMap<EditBlocksRequest["blocks"], MovingTogether>();
		this.event.subscribe(plot.editOperation.executing, (arg) => {
			const breathe = slicer();
			const together = welder.findMovingTogether(arg, breathe);
			moving.set(arg, together);
			for (const edit of arg) {
				breathe();
				welder.unweldFromOtherBlocks(edit.instance, together);
			}
		});
		this.event.subscribe(plot.editOperation.executed, (arg) => {
			welder.moveCollisions(
				arg.map((edit) => edit.instance),
				moving.get(arg)!,
			);
		});
		this.event.subscribe(BlockConfigStore.changed, (folder, uuid) => {
			if (folder !== plot.instance || uuid === undefined) return;

			const block = plot.tryGetBlock(uuid);
			if (!block || !blockList.blocks[BlockManager.manager.id.get(block)]?.weldRegionsOf) return;

			// deleting a block clears its settings just before destroying it, and resetting them clears them too
			task.defer(() => {
				if (block.Parent) welder.reweld(block);
			});
		});
	}
}

@injectable
export class PlotWelder extends Component {
	readonly collidersParent: WorldModel;
	private readonly weldCache = new Map<BasePart, PartWelds>();
	// finding a block by uuid searches the whole plot, 50 µs in one of 5,000 blocks
	private readonly blockByRegions = new Map<Instance, BlockModel>();
	private readonly regionsByBlock = new Map<BlockModel, Model>();
	// blocks whose welds are all there: the others are solved in full, as an edit that failed halfway left some out
	private readonly settled = new Set<BlockModel>();
	private readonly crowded = new Set<BlockModel>(); // touch a neighbour they have no weld to, see denseWelds

	constructor(
		private readonly plot: BuildingPlot,
		@inject private readonly blockList: BlockList,
	) {
		super();

		this.collidersParent = new Instance("WorldModel");
		this.collidersParent.Name = "PlotCollision";
		this.collidersParent.Parent = RunService.IsClient() ? Workspace : ServerStorage;

		ComponentInstance.init(this, this.collidersParent);
	}

	deleteWelds() {
		this.collidersParent.ClearAllChildren();
	}
	deleteWeld(block: BlockModel) {
		this.regionsByBlock.get(block)?.Destroy();
	}

	/**
	 * The faces of the block's ColBox around its pivot, when its regions keep their borders as it is scaled up: the
	 * automatic face plates, and the hand-made regions of the basic shapes, which cover their faces the same way.
	 * Other hand-made regions are left proportional: a patch there is often sized to one part of the block (a
	 * wheel's hub), and grown to the face it would weld whatever touches the rest of it. A block with a
	 * `weldBorderAxis` keeps the borders along that axis only. `kept` is per block axis, X, Y, Z.
	 */
	static keptBorderFaces(
		block: Block,
	): { readonly lo: Vector3; readonly hi: Vector3; readonly kept: readonly boolean[] } | undefined {
		const automatic = block.weldRegions.GetAttribute("automatic") === true;
		const [top, shape] = [block.category[0], block.category[1]];
		const basicShape = top === "Blocks" && (shape === undefined || basicShapes.has(shape));
		const axis = block.weldBorderAxis;
		if (!automatic && !basicShape && !axis) return;

		const colbox = block.model.PrimaryPart;
		if (!colbox) return;

		const center = block.model.GetPivot().ToObjectSpace(colbox.CFrame).Position;
		const half = colbox.Size.div(2);
		const kept = automatic || basicShape ? [true, true, true] : [axis === "X", axis === "Y", axis === "Z"];
		return { lo: center.sub(half), hi: center.add(half), kept };
	}

	/**
	 * Where one edge of a region lands on a block scaled by `scale` along that axis: it keeps its distance to the
	 * nearest of the block's faces `faceLo`/`faceHi`, so a plate on a face keeps its thickness, an inset patch its
	 * border and a slab its overhang; only the face grows. Below scale 1 the distance shrinks with the block, where a
	 * fixed border would not fit.
	 */
	static keptBorderEdge(at: number, faceLo: number, faceHi: number, scale: number): number {
		const kept = math.min(scale, 1);
		return math.abs(at - faceLo) <= math.abs(at - faceHi)
			? faceLo * scale + (at - faceLo) * kept
			: faceHi * scale + (at - faceHi) * kept;
	}

	/**
	 * The block a deprecated variant was converted from (BlocksSerializer v36), and how much the conversion multiplied
	 * its scale by: its regions are the ones the block was built with, which the 1x1 base's, scaled, do not match (a
	 * cylinder1x2 is welded along its length, a cylinder1x1 only at its ends)
	 */
	private static convertedFrom(
		block: BlockModel,
		blockList: BlockList,
	): { readonly info: Block; readonly ratio: Vector3 } | undefined {
		const oldId = BlockManager.manager.customData.get(block)?.[convertedFromKey];
		if (!typeIs(oldId, "string")) return;

		const old = blockList.blocks[oldId];
		const id = BlockManager.manager.id.get(block);
		const base = blockList.blocks[id];
		if (!old || !base) return;

		const ratio = conversionRatios.getOrSet(`${oldId}/${id}`, () =>
			BlocksSerializer.visualSize(old.model).div(BlocksSerializer.visualSize(base.model)),
		);
		return { info: old, ratio };
	}

	/** The regions the block was built with: its deprecated variant's (v36), its asset's from before v47, or the current ones */
	private static originalRegions(block: BlockModel, info: Block, blockList: BlockList): Model {
		const converted = PlotWelder.convertedFrom(block, blockList);
		if (converted) return converted.info.weldRegions;

		const v46 = info.weldRegionsV46;
		if (v46 && BlockManager.manager.customData.get(block)?.[weldRegionsV46Key] === true) return v46;

		return info.weldRegions;
	}

	/**
	 * `colliders` is the block's copy of its regions; `placed` the block itself, whose saved data can ask for the
	 * proportional regions it was built with (BlocksSerializer v40)
	 */
	private static scaleWeldColliders(
		colliders: Model,
		originalModel: Model,
		placed: BlockModel,
		info: Block,
		blockList: BlockList,
	) {
		const converted = PlotWelder.convertedFrom(placed, blockList);
		const placedScale = BlockManager.manager.scale.get(placed) ?? Vector3.one;
		const scale = converted ? placedScale.div(converted.ratio) : placedScale;

		const origModelCenter = originalModel.GetPivot();
		const blockCenter = colliders.GetPivot();
		const legacy = BlockManager.manager.customData.get(placed)?.[legacyWeldRegionsKey] === true;
		const faces = legacy ? undefined : PlotWelder.keptBorderFaces(converted?.info ?? info);

		const update = (instance: Instance, origInstance: Instance) => {
			// assuming no duplicate instance names on a single layer

			for (const origChild of origInstance.GetChildren()) {
				const name = origChild.Name;
				const child = instance.WaitForChild(name);

				if (child.IsA("BasePart") && origChild.IsA("BasePart")) {
					const offset = origModelCenter.ToObjectSpace(origChild.CFrame);
					let size = origChild.Size.mul(origChild.CFrame.Rotation.Inverse().mul(scale).Abs());
					let center = offset.Position.mul(scale);

					if (faces) {
						const sizes = [size.X, size.Y, size.Z];
						const centers = [center.X, center.Y, center.Z];
						const at = [offset.Position.X, offset.Position.Y, offset.Position.Z];
						const lo = [faces.lo.X, faces.lo.Y, faces.lo.Z];
						const hi = [faces.hi.X, faces.hi.Y, faces.hi.Z];
						const scales = [scale.X, scale.Y, scale.Z];
						const halves = [origChild.Size.X / 2, origChild.Size.Y / 2, origChild.Size.Z / 2];

						// per local axis that points along one of the block's: a region tilted within its face (a wedge's
						// slope, a cone's side) keeps its thickness too. A slanted axis grows only by the smallest stretch
						// among the block axes it runs across: a rectangle cannot follow a face skewed by uneven scale, and
						// anything more reaches outside the block (a 45° plate stretched 4x along one side pokes out 1.2
						// studs) where it welds blocks that do not touch. The scale projected onto the region's axes, used
						// above, also shrinks a 45° slant to nothing under a stretch across it
						const axes = [
							offset.Rotation.RightVector,
							offset.Rotation.UpVector,
							offset.Rotation.LookVector,
						];
						for (let j = 0; j < 3; j++) {
							const direction = [axes[j].X, axes[j].Y, axes[j].Z];
							const i = direction.findIndex((v) => math.abs(math.abs(v) - 1) < 1e-4);
							if (i === -1) {
								let stretch = math.huge;
								for (let k = 0; k < 3; k++) {
									if (math.abs(direction[k]) > 1e-4) stretch = math.min(stretch, scales[k]);
								}
								sizes[j] = halves[j] * 2 * stretch;
								continue;
							}
							if (!faces.kept[i]) {
								sizes[j] = halves[j] * 2 * scales[i];
								centers[i] = at[i] * scales[i];
								continue;
							}

							const low = PlotWelder.keptBorderEdge(at[i] - halves[j], lo[i], hi[i], scales[i]);
							const high = PlotWelder.keptBorderEdge(at[i] + halves[j], lo[i], hi[i], scales[i]);
							sizes[j] = high - low;
							centers[i] = (low + high) / 2;
						}

						size = new Vector3(sizes[0], sizes[1], sizes[2]);
						center = new Vector3(centers[0], centers[1], centers[2]);
					}

					child.Size = size;
					child.Position = blockCenter.ToWorldSpace(new CFrame(center)).Position;
				}

				update(child, origChild);
			}
		};

		update(colliders, originalModel);
	}

	/**
	 * The placed block's weld regions where it stands, sized as they are welded: from its settings, from the regions it
	 * was built with, or from its definition's, scaled with the block. Unparented, named after the block's uuid
	 */
	static buildRegions(block: BlockModel, blockList: BlockList): Model | undefined {
		const id = BlockManager.manager.id.get(block);
		if (!id) return;

		const info = blockList.blocks[id];
		if (!info) return;

		const computed = info.weldRegionsOf?.(block);
		if (computed) {
			const collider = new Instance("Model");
			collider.Name = BlockManager.manager.uuid.get(block);
			collider.WorldPivot = block.GetPivot();
			computed.forEach((region, i) => {
				const part = new Instance("Part");
				part.Name = tostring(i);
				part.CFrame = block.GetPivot().mul(region.cframe);
				part.Size = region.size;
				BlockWeldInitializer.setColliderProperties(part);
				part.Parent = collider;
			});
			return collider;
		}

		const originalCollider = PlotWelder.originalRegions(block, info, blockList);
		if (!originalCollider) return;

		const collider = originalCollider.Clone();

		collider.Name = BlockManager.manager.uuid.get(block);
		collider.PivotTo(block.GetPivot());
		PlotWelder.scaleWeldColliders(collider, originalCollider, block, info, blockList);
		return collider;
	}

	weldOnPlot(block: BlockModel) {
		const collider = PlotWelder.buildRegions(block, this.blockList);
		if (!collider) return;

		this.addRegions(collider, block);
		this.weld(collider, block);
	}
	private addRegions(collider: Model, block: BlockModel) {
		this.blockByRegions.set(collider, block);
		this.regionsByBlock.set(block, collider);
		collider.Destroying.Connect(() => {
			this.blockByRegions.delete(collider);
			// ignore if the block has newer regions, as this can run after they are added
			if (this.regionsByBlock.get(block) !== collider) return;
			this.regionsByBlock.delete(block);
			this.settled.delete(block);
			this.crowded.delete(block);
		});
		collider.Parent = this.collidersParent;
	}

	/**
	 * `later` holds the regions still to be welded, which weld to this block themselves when their turn comes;
	 * `touching` the regions each of this block's touches, when they are already known
	 */
	private weld(
		colliders: Model,
		block: BlockModel,
		later?: ReadonlySet<Instance>,
		touching?: ReadonlyMap<Instance, readonly BasePart[]>,
	) {
		const getTarget = (collider: BasePart): BasePart | undefined => {
			const regions = collider.Parent!;
			const known = this.blockByRegions.get(regions);
			const targetBlock =
				known?.Parent === this.plot.instance ? known : this.plot.getBlock(regions.Name as BlockUuid);
			let part: BasePart | undefined;

			const targetstr = collider.GetAttribute("target") as string | undefined;
			if (targetstr !== undefined) {
				part = (targetBlock as unknown as Record<string, BasePart>)[targetstr];
			}

			return (
				part ??
				(targetBlock.GetChildren().find((c) => c.Name.lower() !== "colbox" && c.IsA("BasePart")) as
					BasePart | undefined) ??
				targetBlock.PrimaryPart
			);
		};

		const weldedTo = new Set<BasePart>();
		for (const collider of colliders.GetChildren()) {
			if (!collider.IsA("BasePart")) {
				$err("Found a non-BasePart in a collider!!!");
				continue;
			}

			const touchingWith = touching
				? touching.get(collider)
				: (colliders.Parent as WorldRoot).GetPartsInPart(collider);
			if (!touchingWith || touchingWith.size() === 0) continue;

			const targetPart = getTarget(collider);
			if (!targetPart) continue;

			for (const anotherCollider of touchingWith) {
				if (anotherCollider.IsDescendantOf(colliders)) continue;
				if (later?.has(anotherCollider.Parent!)) continue;

				const anotherTargetPart = getTarget(anotherCollider);
				if (!anotherTargetPart) continue;

				if (weldedTo.has(anotherTargetPart)) continue;
				if (this.isJoinedThroughOthers(targetPart, anotherTargetPart)) {
					this.crowded.add(block);
					const other = this.blockByRegions.get(anotherCollider.Parent!);
					if (other) this.crowded.add(other);
					continue;
				}
				weldedTo.add(anotherTargetPart);

				this.makeJoints(targetPart, anotherTargetPart);
			}
		}

		const weldData = BlockManager.manager.welds.get(block);
		if (weldData) {
			SharedBuilding.applyWelds(block, this.plot, weldData);
		}

		for (const welded of weldedTo) {
			const otherBlock = BlockManager.tryGetBlockModelByPart(welded);
			if (!otherBlock) continue;

			const weldData = BlockManager.manager.welds.get(otherBlock);
			if (weldData) {
				SharedBuilding.applyWelds(otherBlock, this.plot, weldData);
			}
		}

		this.settled.add(block);
	}

	/**
	 * Which blocks of an edit keep their place relative to one another, so the welds between them stay right. Call
	 * before anything moves. Leaves out blocks that change scale, whose welds may be incomplete, or with a loose part,
	 * which a weld would drag along
	 */
	findMovingTogether(edits: EditBlocksRequest["blocks"], breathe: () => void): MovingTogether {
		const blocks = new Map<BlockModel, number>();
		const parts = new Map<BasePart, number>();
		if (edits.size() < 2) return { blocks, parts };

		const seen = new Set<BlockModel>();
		const pieces: { readonly from: CFrame; readonly to: CFrame }[] = [];
		for (const { instance: block, position, scale } of edits) {
			breathe();
			// ignore edits naming a block twice, as only the last of the two places counts
			if (seen.has(block)) return { blocks: new Map(), parts: new Map() };
			seen.add(block);

			if (!this.settled.has(block) || this.crowded.has(block)) continue;
			if (this.blockList.blocks[BlockManager.manager.id.get(block)]?.weldRegionsOf) continue;

			const oldScale = BlockManager.manager.scale.get(block) ?? Vector3.one;
			if (scale && !scale.div(oldScale).FuzzyEq(Vector3.one, sameScale)) continue;

			const blockParts = block.GetDescendants().filter((d): d is BasePart => d.IsA("BasePart"));
			if (blockParts.any((part) => !part.Anchored)) continue;

			const from = block.GetPivot();
			const to = position ?? from;
			let piece = pieces.findIndex(
				(p) =>
					p.from.ToObjectSpace(from).FuzzyEq(p.to.ToObjectSpace(to), togetherRotation) &&
					p.from.PointToObjectSpace(from.Position).sub(p.to.PointToObjectSpace(to.Position)).Magnitude <
						togetherPosition,
			);
			if (piece === -1) {
				// ignore blocks that all go their own way, as comparing each to every other would take too long
				if (pieces.size() >= 8) continue;
				piece = pieces.size();
				pieces.push({ from, to });
			}

			blocks.set(block, piece);
			for (const part of blockParts) parts.set(part, piece);
		}

		return { blocks, parts };
	}

	/** Welds blocks again where they now stand: all their regions move first, so none is welded to a place just left. Yields */
	moveCollisions(blocks: readonly BlockModel[], together: MovingTogether) {
		const breathe = slicer();

		const later = new Set<Instance>();
		for (const block of blocks) {
			breathe();
			// ignore if it was deleted during a wait
			const child = this.regionsByBlock.get(block);
			if (!child) continue;

			this.unweldFromOtherBlocks(block, together);
			later.add(this.moveRegions(block, child));
		}

		const pieces = new Map<number, BlockModel[]>();
		for (const [block, piece] of together.blocks) {
			pieces.getOrSet(piece, () => []).push(block);
		}
		for (const [, piece] of pieces) {
			this.weldPiece(piece, later, breathe);
		}

		for (const block of blocks) {
			breathe();
			const child = this.regionsByBlock.get(block);
			// ignore if it was deleted or already welded again during a wait
			if (!child || !later.delete(child)) continue;

			this.weld(child, block, later);
		}
	}
	/** Welds blocks that moved together to whatever they touch outside of themselves, from the side with fewer regions */
	private weldPiece(blocks: readonly BlockModel[], later: Set<Instance>, breathe: () => void) {
		const own = new Map<Instance, BlockModel>();
		let ownCount = 0;
		for (const block of blocks) {
			const regions = this.regionsByBlock.get(block);
			if (!regions || !later.has(regions)) continue;

			own.set(regions, block);
			ownCount += regions.GetChildren().size();
		}
		if (own.isEmpty()) return;

		const params = new OverlapParams();
		params.ExcludeInstances = own.keys();
		const box = BB.fromModels(own.keys() as Model[]);
		const near = this.collidersParent
			.GetPartBoundsInBox(box.center, box.originalSize.add(Vector3.one), params)
			.filter((region) => !later.has(region.Parent!));

		let touching: Map<Instance, BasePart[]> | undefined;
		if (near.size() < ownCount) {
			touching = new Map();
			for (const region of near) {
				breathe();
				// ignore if it was deleted during a wait
				if (!region.IsDescendantOf(this.collidersParent)) continue;

				for (const found of this.collidersParent.GetPartsInPart(region)) {
					if (own.has(found.Parent!)) touching.getOrSet(found, () => []).push(region);
				}
			}
		}

		for (const [regions, block] of own) {
			breathe();
			// ignore if it was deleted or already welded again during a wait
			if (this.regionsByBlock.get(block) !== regions || !later.has(regions)) continue;

			// the piece stays in `later` until all of it is done, so it is not welded to itself
			this.weld(regions as Model, block, later, touching);
		}
		for (const [regions] of own) later.delete(regions);
	}
	private moveRegions(block: BlockModel, regions: Model): Model {
		const info = this.blockList.blocks[BlockManager.manager.id.get(block)]!;
		if (info.weldRegionsOf) {
			regions.Destroy();
			const rebuilt = PlotWelder.buildRegions(block, this.blockList)!;
			this.addRegions(rebuilt, block);
			return rebuilt;
		}

		regions.PivotTo(block.GetPivot());
		PlotWelder.scaleWeldColliders(
			regions,
			PlotWelder.originalRegions(block, info, this.blockList),
			block,
			info,
			this.blockList,
		);
		return regions;
	}

	/** Builds the block's regions again from scratch, for a block whose definition works them out from the block itself */
	reweld(block: BlockModel) {
		const child = this.regionsByBlock.get(block);
		if (!child) return;

		this.unweldFromOtherBlocks(block);
		child.Destroy();
		this.weldOnPlot(block);
	}

	private makeJoints(part0: BasePart, part1: BasePart) {
		const weld = new Instance("WeldConstraint");

		weld.Part0 = part0;
		weld.Part1 = part1;
		weld.Name = "AutoWeld";

		weld.Parent = part0;

		this.cacheWeld(part0, weld, part1);
		this.cacheWeld(part1, weld, part0);
		weld.Destroying.Connect(() => {
			this.uncacheWeld(part0, weld, part1);
			this.uncacheWeld(part1, weld, part0);
		});
	}
	private cacheWeld(part: BasePart, weld: WeldConstraint, other: BasePart) {
		const welds = this.weldCache.get(part);
		if (welds) {
			if (!welds.others.has(other)) welds.count++;
			welds.others.set(other, weld);
			return;
		}

		this.weldCache.set(part, { others: new Map([[other, weld]]), count: 1 });
		part.Destroying.Connect(() => this.weldCache.delete(part));
	}
	private uncacheWeld(part: BasePart, weld: WeldConstraint, other: BasePart) {
		const welds = this.weldCache.get(part);
		if (welds?.others.get(other) !== weld) return;

		welds.others.delete(other);
		welds.count--;
	}
	private isJoinedThroughOthers(part0: BasePart, part1: BasePart): boolean {
		const welds0 = this.weldCache.get(part0);
		const welds1 = this.weldCache.get(part1);
		if (!welds0 || !welds1 || welds0.count < denseWelds || welds1.count < denseWelds) return false;

		let shared = 0;
		for (const [other, weld0] of welds0.others) {
			const weld1 = welds1.others.get(other);
			// a destroyed weld stays listed until its Destroying signal, which can come later
			if (!weld1 || !weld0.Parent || !weld1.Parent || !weld0.Enabled || !weld1.Enabled) continue;

			shared++;
			if (shared >= sharedWelds) return true;
		}
		return false;
	}

	unweld(model: BlockModel): Set<BasePart> {
		const connected = new Set<BasePart>();

		const modelParts = model.GetChildren().filter((value) => value.IsA("BasePart") && value.CanCollide);
		for (let i = 0; i < modelParts.size(); i++) {
			const modelPart = modelParts[i] as BasePart;
			const welds = modelPart.GetJoints();
			welds.forEach((element) => {
				if (element.IsA("Constraint")) {
					if (element.Attachment0?.Parent?.IsA("BasePart")) {
						connected.add(element.Attachment0.Parent);
					}
					if (element.Attachment1?.Parent?.IsA("BasePart")) {
						connected.add(element.Attachment1.Parent);
					}
				} else {
					if (element.Part0) connected.add(element.Part0);
					if (element.Part1) connected.add(element.Part1);
				}

				element.Destroy();
			});
		}

		return connected;
	}

	private getWeldsToOtherBlocks(model: BlockModel, together?: MovingTogether): Set<WeldConstraint> {
		const piece = together?.blocks.get(model);
		const result = new Set<WeldConstraint>();

		const modelParts = model
			.GetChildren()
			.filter((value) => value.IsA("BasePart") && value.Name.lower() !== "colbox");
		for (let i = 0; i < modelParts.size(); i++) {
			const modelPart = modelParts[i] as BasePart;
			const welds = this.weldCache.get(modelPart);
			if (!welds) continue;

			for (const [other, weld] of welds.others) {
				if (piece !== undefined && together!.parts.get(other) === piece) continue;
				if ((weld.Part0?.IsDescendantOf(model) ?? true) && (weld.Part1?.IsDescendantOf(model) ?? true)) {
					continue;
				}

				result.add(weld);
			}
		}

		return result;
	}
	unweldFromOtherBlocks(model: BlockModel, together?: MovingTogether): void {
		this.settled.delete(model);
		if (!together?.blocks.has(model)) this.crowded.delete(model);

		for (const weld of this.getWeldsToOtherBlocks(model, together)) {
			weld.Destroy();
		}
	}
}
