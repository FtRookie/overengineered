import { Players } from "@rbxts/services";
import { GameMaterials } from "engine/shared/data/Materials";
import { BB } from "engine/shared/fixes/BB";
import { PlayerRank } from "engine/shared/PlayerRank";
import { BlockManager } from "shared/building/BlockManager";
import { ShapeGeometry } from "shared/utils/ShapeGeometry";
import { VectorUtils } from "shared/utils/VectorUtils";
import type { SharedPlot } from "shared/building/SharedPlot";

/** Methods for for getting information about blocks in a building */
export namespace BuildingManager {
	export const AllowedMaterials = GameMaterials.pickable;

	/** Shared for client and server validation */
	export const MinScale = 1 / 128;
	export const MaxScale = 512;

	/**
	 * The parts that stand for several blocks of the player's own ride, see MergedShapes; empty on the server. The
	 * blocks are without their parts meanwhile, and `weight` has their mass where they had it
	 */
	export const merged = new Map<
		BasePart,
		{
			readonly blocks: readonly BlockModel[];
			readonly weight: BasePart;
			readonly hub: BasePart; // a block that stayed, which holds this part to the build
			readonly release: () => void; // puts the blocks back at once, for the rest of the ride
		}
	>();

	export function getAssemblyBlocks(block: BlockModel): BlockModel[] {
		// a block being destroyed has lost its parts
		const part = block.PrimaryPart;
		if (!part) return [];

		return part
			.GetConnectedParts(true)
			.map((b) => BlockManager.tryGetBlockModelByPart(b)!)
			.distinct();
	}
	export function getMachineBlocks(block: BlockModel): BlockModel[] {
		const find = (result: Set<BlockModel>, visited: Set<Instance>, instance: BlockModel | BasePart) => {
			for (const part of [instance, ...instance.GetDescendants()]) {
				if (!part.IsA("BasePart")) continue;

				const assemblyConnected = part.GetConnectedParts(false);
				for (const cpart of assemblyConnected) {
					if (cpart.Name === "HumanoidRootPart") continue;
					if (visited.has(cpart)) continue;

					visited.add(cpart);

					const inside = merged.get(cpart);
					if (inside) {
						for (const block of inside.blocks) result.add(block);
						find(result, visited, cpart);
						continue;
					}
					if (cpart.Parent?.Name === "MergedShapes") continue; // a union's weight

					const connected = BlockManager.getBlockDataByPart(cpart)?.instance;
					if (!connected) {
						throw `CPart ${part.Name} is not a block`;
					}

					result.add(connected);
					find(result, visited, connected);
				}
			}
		};

		const result = new Set<BlockModel>();
		find(result, new Set(), block);

		return [...result];
	}

	/** Returns the block or nothing that is set on (or near) the given vector
	 * @param vector The vector to check
	 * @deprecated slow & stupid
	 */
	export function getBlockByPosition(plot: SharedPlot, vector: Vector3): BlockModel | undefined {
		const blocks = plot.getBlocks();
		for (let i = 0; i < blocks.size(); i++) {
			const block = blocks[i];
			if (
				VectorUtils.roundVectorToNearestHalf(block.GetPivot().Position) ===
				VectorUtils.roundVectorToNearestHalf(vector)
			) {
				return block;
			}
		}

		return undefined;
	}

	export function blockCanBePlacedAt(
		plot: SharedPlot,
		block: { readonly model: Model },
		pivot: CFrame,
		scale: Vector3,
	): boolean {
		return serverBlockCanBePlacedAt(plot, block, pivot, scale, Players.LocalPlayer.UserId);
	}

	/** Admins may place outside the plot's bounds, on a plot they may build on */
	export function serverBlockCanBePlacedAt(
		plot: SharedPlot,
		block: { readonly model: Model },
		pivot: CFrame,
		scale: Vector3,
		playerId: number,
	): boolean {
		if (!plot.isBuildingAllowed(playerId)) {
			return false;
		}
		if (PlayerRank.isAdminById(playerId)) return true;

		if (
			!plot.bounds.isBBInside(
				BB.fromModel(block.model)
					.withCenter(pivot)
					.withSize((s) => s.mul(scale)),
			)
		) {
			return false;
		}

		return true;
	}

	type MirroredBlock = {
		readonly id: BlockId;
		readonly pos: CFrame;
		readonly scale: Vector3;
		// Comes back as it has to be on the reflection
		readonly customData?: PlacedBlockData["customData"];
	};
	export function getMirroredBlocks(
		center: CFrame,
		origBlock: MirroredBlock,
		mode: MirrorMode,
		blockList: BlockList,
		filterSamePositions = false,
	): readonly MirroredBlock[] {
		const reflect = (block: MirroredBlock, mode: "x" | "y" | "z", mirrorCFrame: CFrame): MirroredBlock => {
			let outScale = block.scale;

			function rotate(cframe: CFrame): CFrame {
				function normalRotation(cframe: CFrame) {
					const [X, Y, Z, R00, R01, R02, R10, R11, R12, R20, R21, R22] = mirrorCFrame
						.ToObjectSpace(cframe)
						.GetComponents();

					const reflection = new CFrame(X, Y, -Z, -R00, R01, R02, -R10, R11, R12, R20, -R21, -R22);
					const reflectedCFrame = mirrorCFrame.ToWorldSpace(reflection);
					return reflectedCFrame.Rotation;
				}

				const block = blockList.blocks[origBlock.id];
				if (!block) return cframe;
				const rad = math.rad;

				const method = block.mirror.behaviour;
				switch (method) {
					case "offset90":
						return normalRotation(cframe.mul(CFrame.fromEulerAnglesYXZ(0, math.pi / 2, 0)));
					case "offset180":
						return normalRotation(cframe.mul(CFrame.fromEulerAnglesYXZ(0, math.pi, 0)));
					case "offset270":
						return normalRotation(cframe.mul(CFrame.fromEulerAnglesYXZ(0, math.pi * 1.5, 0)));
					case "normal":
						return normalRotation(cframe);
					case "flipY":
						return normalRotation(cframe.mul(CFrame.fromEulerAnglesYXZ(0, 0, math.pi)));
					case "wedgeWing": {
						const [x, y, z, x0, x1, x2, y0, y1, y2, z0, z1, z2] = cframe.GetComponents();
						if (mode === "x") {
							return new CFrame(x, y, z, x0, -x1, x2, y0, -y1, y2, -z0, z1, -z2);
						} else if (mode === "y") {
							return new CFrame(x, y, z, x0, -x1, x2, -y0, y1, -y2, z0, -z1, z2);
						} else if (mode === "z") {
							return new CFrame(x, y, z, -x0, x1, -x2, y0, -y1, y2, z0, -z1, z2);
						}

						throw "Unknown mode";
					}
					case "tetra": {
						outScale = CFrame.fromOrientation(0, 0, rad(90)).mul(outScale).apply(math.abs);
						return normalRotation(cframe.mul(CFrame.fromEulerAnglesYXZ(0, 0, rad(270))));
					}
					case "innertetra": {
						outScale = CFrame.fromOrientation(0, 0, rad(90)).mul(outScale).apply(math.abs);
						return normalRotation(cframe.mul(CFrame.fromEulerAnglesYXZ(0, 0, rad(90))));
					}
					case "cornerwedge": {
						outScale = CFrame.fromOrientation(0, rad(90), 0).mul(outScale).apply(math.abs);
						return normalRotation(cframe.mul(CFrame.fromEulerAnglesYXZ(0, rad(-90), 0)));
					}
					case "hcylquart": {
						outScale = CFrame.fromOrientation(0, rad(90), 0).mul(outScale).apply(math.abs);
						return normalRotation(cframe.mul(CFrame.fromEulerAnglesYXZ(0, rad(90), 0)));
					}
					case "hcylvertical": {
						outScale = CFrame.fromOrientation(rad(90), 0, 0).mul(outScale).apply(math.abs);
						const rot =
							mode === "x"
								? CFrame.fromEulerAnglesYXZ(rad(90), rad(180), rad(180))
								: mode === "y"
									? CFrame.fromEulerAnglesYXZ(rad(90), 0, rad(180))
									: mode === "z"
										? CFrame.fromEulerAnglesYXZ(rad(90), 0, rad(180))
										: CFrame.identity;

						return normalRotation(cframe.mul(CFrame.fromEulerAnglesYXZ(rad(90), 0, rad(180))));
					}
				}
			}

			const rotated = rotate(block.pos);
			const pos = mirrorCFrame.PointToObjectSpace(block.pos.Position);

			return {
				id: (blockList.blocks[block.id]?.mirror.replacementId as BlockId | undefined) ?? block.id,
				pos: new CFrame(mirrorCFrame.ToWorldSpace(new CFrame(pos.X, pos.Y, -pos.Z)).Position).mul(
					rotated.Rotation,
				),
				scale: outScale,
				customData:
					block.customData &&
					ShapeGeometry.reflectCustomData(
						block.customData,
						blockList.blocks[origBlock.id]?.mirror.behaviour ?? "normal",
					),
			};
		};

		const origPos = VectorUtils.roundVector3(origBlock.pos.Position);
		const ret = new Map<Vector3, MirroredBlock>([[origPos, origBlock]]);
		for (const [axe, plane] of mirrorPlanes(center, mode)) {
			for (const [, frame] of [...ret]) {
				const reflected = reflect(frame, axe, plane);
				ret.set(
					filterSamePositions ? VectorUtils.roundVector3(reflected.pos.Position) : reflected.pos.Position,
					reflected,
				);
			}
		}
		if (ret.size() !== 1) {
			ret.delete(origPos);
		}

		return ret.values();
	}

	/** The enabled mirror planes in the order y, x, z; each reflects across its frame's XY plane, negating Z */
	export function mirrorPlanes(center: CFrame, mode: MirrorMode): readonly (readonly ["x" | "y" | "z", CFrame])[] {
		const planes: (readonly ["x" | "y" | "z", CFrame])[] = [];
		if (mode.y !== undefined) {
			planes.push([
				"y",
				center.ToWorldSpace(CFrame.fromAxisAngle(Vector3.xAxis, math.pi / 2).add(new Vector3(0, mode.y, 0))),
			]);
		}
		if (mode.x !== undefined) {
			planes.push(["x", center.ToWorldSpace(CFrame.identity.add(new Vector3(0, 0, mode.x)))]);
		}
		if (mode.z !== undefined) {
			planes.push([
				"z",
				center.ToWorldSpace(CFrame.fromAxisAngle(Vector3.yAxis, math.pi / 2).add(new Vector3(mode.z, 0, 0))),
			]);
		}

		return planes;
	}
	/** `point` reflected across a {@link mirrorPlanes} plane */
	export function reflectPoint(plane: CFrame, point: Vector3): Vector3 {
		const inPlane = plane.PointToObjectSpace(point);
		return plane.PointToWorldSpace(new Vector3(inPlane.X, inPlane.Y, -inPlane.Z));
	}
	/** `vector` reflected across a {@link mirrorPlanes} plane */
	export function reflectVector(plane: CFrame, vector: Vector3): Vector3 {
		const inPlane = plane.VectorToObjectSpace(vector);
		return plane.VectorToWorldSpace(new Vector3(inPlane.X, inPlane.Y, -inPlane.Z));
	}

	/**
	 * One reflection per non-empty combination of the enabled planes, always in the same order, so the results for
	 * a block before and after a move pair up by index. Each combination is reflected one plane at a time in
	 * {@link getMirroredBlocks}'s order (y, x, z).
	 */
	export function getMirroredBlockCombinations(
		center: CFrame,
		origBlock: MirroredBlock,
		mode: MirrorMode,
		blockList: BlockList,
	): readonly MirroredBlock[] {
		const planes = (["y", "x", "z"] as const).filter((plane) => mode[plane] !== undefined);
		const result: MirroredBlock[] = [];

		for (let combination = 1; combination < 1 << planes.size(); combination++) {
			let block = origBlock;
			for (let i = 0; i < planes.size(); i++) {
				if ((combination & (1 << i)) === 0) continue;

				const plane = planes[i];
				block = getMirroredBlocks(center, block, { [plane]: mode[plane] }, blockList)[0];
			}

			result.push(block);
		}

		return result;
	}

	type MirrorTwin = {
		readonly block: BlockModel;
		readonly source: BlockModel;
		// Index into getMirroredBlockCombinations of the source
		readonly combination: number;
	};
	type MirrorSource = {
		readonly instance: BlockModel;
		// Where the block stood; a block being edited has already moved locally
		readonly pivot: CFrame;
		readonly scale: Vector3 | undefined;
	};
	/**
	 * The placed blocks that mirror `sources` across the enabled planes: a block of the reflected id standing where a
	 * reflection lands. A block among the sources, one that is its own reflection, or one `canUse` refuses is not a twin.
	 */
	export function getMirrorTwins(
		plot: SharedPlot,
		sources: readonly MirrorSource[],
		mode: MirrorMode,
		blockList: BlockList,
		canUse: (block: BlockModel) => boolean,
	): readonly MirrorTwin[] {
		if (mode.x === undefined && mode.y === undefined && mode.z === undefined) return [];

		const key = (position: Vector3) => VectorUtils.roundVector3To(position, 0.01);
		const placed = new Map<Vector3, BlockModel[]>();
		for (const block of plot.getBlocks()) {
			if (!canUse(block)) continue;
			placed.getOrSet(key(block.GetPivot().Position), () => []).push(block);
		}

		const center = plot.instance.BuildingArea.GetPivot();
		const taken = new Set<BlockModel>(sources.map((s) => s.instance));
		const twins: MirrorTwin[] = [];
		for (const { instance: source, pivot, scale } of sources) {
			const reflections = getMirroredBlockCombinations(
				center,
				{ id: BlockManager.manager.id.get(source), pos: pivot, scale: scale ?? Vector3.one },
				mode,
				blockList,
			);

			for (let combination = 0; combination < reflections.size(); combination++) {
				const reflection = reflections[combination];
				const twin = placed
					.get(key(reflection.pos.Position))
					?.find((b) => !taken.has(b) && BlockManager.manager.id.get(b) === reflection.id);
				if (!twin) continue;

				taken.add(twin);
				twins.push({ block: twin, source, combination });
			}
		}

		return twins;
	}

	/** `blocks` and, where they stand, their mirror twins */
	export function withMirrorTwins(
		plot: SharedPlot,
		blocks: readonly BlockModel[],
		mode: MirrorMode,
		blockList: BlockList,
		canUse: (block: BlockModel) => boolean,
	): BlockModel[] {
		const sources = blocks.map((b) => ({
			instance: b,
			pivot: b.GetPivot(),
			scale: BlockManager.manager.scale.get(b),
		}));
		return [...blocks, ...getMirrorTwins(plot, sources, mode, blockList, canUse).map((t) => t.block)];
	}
}
