import { MathUtils } from "engine/shared/fixes/MathUtils";
import { Objects } from "engine/shared/fixes/Objects";
import { BlocksSerializer } from "shared/building/BlocksSerializer";
import { VectorUtils } from "shared/utils/VectorUtils";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { LatestSerializedBlock, LatestSerializedBlocks } from "shared/building/BlocksSerializer";
import type { BuildingDiffChange as ChangeListEntry } from "shared/building/BuildingDiffer";
import type { ReadonlyPlot } from "shared/building/ReadonlyPlot";

type DiffBlock = LatestSerializedBlock;

type Added = {
	readonly id: BlockId;
	readonly uuid: BlockUuid;
	readonly location: CFrame;
	readonly scale?: Vector3;
};
type Removed = BlockUuid;
type ConfigChanged = PartialThrough<PlacedBlockConfig>;
type Moved = {
	readonly uuid: BlockUuid;
	readonly to: Vector3;
};
type Rotated = {
	readonly uuid: BlockUuid;
	readonly to: CFrame;
};
type Scaled = {
	readonly uuid: BlockUuid;
	readonly to: Vector3;
};

export type BuildingDiffChange = {
	readonly version: number;
	readonly added?: readonly Added[];
	readonly removed?: readonly Removed[];
	readonly configChanged?: { readonly [k in BlockUuid]: ConfigChanged };
	readonly moved?: readonly Moved[];
	readonly rotated?: readonly Rotated[];
	readonly scaled?: readonly Scaled[];
};
const arrKeys = ["added", "removed", "moved", "rotated", "scaled"] as const satisfies (keyof BuildingDiffChange)[];
const objKeys = ["configChanged"] as const satisfies (keyof BuildingDiffChange)[];

/** Plot-relative height of the ground: the top of the 1-stud-thick BuildingArea, whose pivot is the plot's origin */
const groundHeight = 0.5;

export namespace BuildingDiffer {
	let before: LatestSerializedBlocks | undefined;

	function toTsCode(obj: unknown): string {
		const mapObjectProperties = (obj: object) =>
			`${asMap(obj)
				.map((k, v) => `${k}: ${toTsCode(v)}`)
				.join(",\n")}`;
		const radToDeg = (angle: number) => {
			// special case for -0
			if (angle === 0) return "0";

			return `math.rad(${math.round(math.deg(angle))})`;
		};

		// print uuid first
		if (typeIs(obj, "table") && "uuid" in obj) {
			return `{ uuid: ${toTsCode(obj.uuid)}, ${mapObjectProperties({ ...obj, uuid: undefined })} }`;
		}

		if (typeIs(obj, "string")) return `"${obj}"`;
		if (typeIs(obj, "number")) return tostring(obj);
		if (typeIs(obj, "boolean")) return tostring(obj);
		if (typeIs(obj, "table")) {
			if (1 in obj) {
				return `[ ${asMap(obj)
					.map((k, v) => toTsCode(v))
					.join(",\n")} ]`;
			}

			return `{ ${mapObjectProperties(obj)} }`;
		}
		if (typeIs(obj, "CFrame")) {
			const [xa, ya, za] = obj.ToOrientation();
			if (xa === 0 && ya === 0 && za === 0) {
				return `new CFrame(${obj.X}, ${obj.Y}, ${obj.Z})`;
			}

			const components = obj.GetComponents();
			return `new CFrame(${components.join()})`;
		}
		if (typeIs(obj, "Vector3")) {
			return `new Vector3(${obj.X}, ${obj.Y}, ${obj.Z})`;
		}
		if (typeIs(obj, "Vector2")) {
			return `new Vector2(${obj.X}, ${obj.Y})`;
		}

		return tostring(obj);
	}

	// blocks recorded at an angle the build tool cannot turn to are placed at the nearest right angle, then turned into
	// place in a second change
	export function splitTilted(change: BuildingDiffChange): {
		readonly place: BuildingDiffChange;
		readonly rotate?: BuildingDiffChange;
	} {
		const rotated: Rotated[] = [];
		const added = (change.added ?? []).map((block): Added => {
			const location = block.location;
			const right = VectorUtils.roundVector3(location.RightVector);
			const up = VectorUtils.roundVector3(location.UpVector);
			// past 45° an axis rounds to a diagonal, which is no right angle either
			if (right.Magnitude !== 1 || up.Magnitude !== 1 || right.Dot(up) !== 0) return block;

			const flat = CFrame.fromMatrix(location.Position, right, up);
			const [, angle] = flat.ToObjectSpace(location).ToAxisAngle();
			if (angle < 0.001) return block;

			rotated.push({ uuid: block.uuid, to: location.Rotation });
			return { ...block, location: flat };
		});
		if (rotated.isEmpty()) return { place: change };

		return { place: { ...change, added }, rotate: { version: change.version, rotated } };
	}

	// with nothing built yet, the ground is the only thing to place against: when no block a change adds rests on it,
	// each one above it is placed on the ground, then lifted into place in a second change
	export function splitFloating(
		change: BuildingDiffChange,
		blockList: BlockList,
		existing: readonly unknown[],
	): { readonly place: BuildingDiffChange; readonly lift?: BuildingDiffChange } {
		if (!existing.isEmpty()) return { place: change };

		const drops = (change.added ?? []).map((block) => {
			const model = blockList.blocks[block.id]?.model;
			if (!model) return 0;

			const half = BlocksSerializer.visualSize(model)
				.mul(block.scale ?? Vector3.one)
				.div(2);
			const at = block.location;
			const below =
				math.abs(at.RightVector.Y) * half.X +
				math.abs(at.UpVector.Y) * half.Y +
				math.abs(at.LookVector.Y) * half.Z;

			return MathUtils.round(at.Y - below - groundHeight, 0.01);
		});
		if (drops.isEmpty() || drops.includes(0)) return { place: change };

		const lifted: Moved[] = [];
		const added = (change.added ?? []).map((block, i): Added => {
			if (drops[i] <= 0) return block;

			lifted.push({ uuid: block.uuid, to: block.location.Position });
			return { ...block, location: block.location.sub(new Vector3(0, drops[i], 0)) };
		});
		if (lifted.isEmpty()) return { place: change };

		return { place: { ...change, added }, lift: { version: change.version, moved: lifted } };
	}

	// a recording that adds hidden or scaled blocks, brought up to date by the save migrations; any that come out
	// scaled (deprecated 1xN blocks) are placed as their unscaled base in one corner of their footprint, then stretched
	// in a second change: the Edit tool keeps the opposite face still while a face is dragged. The corner is the one
	// nearest the surface of the `existing` blocks, so there is something to place it against; of corners equally near,
	// the one nearest the plot-relative `anchor` (the negative one without it). The middle of an edge or of the whole
	// footprint takes dragging two faces, so it is used only when it is nearer than every corner
	export function splitScaled(
		change: BuildingDiffChange,
		blockList: BlockList,
		anchor?: Vector3,
		existing: readonly { readonly id: BlockId; readonly location: CFrame; readonly scale: Vector3 }[] = [],
	): { readonly place: BuildingDiffChange; readonly stretch?: BuildingDiffChange } {
		const gap = (point: Vector3) => {
			let nearest = math.huge;
			for (const block of existing) {
				const model = blockList.blocks[block.id]?.model;
				if (!model) continue;

				const half = BlocksSerializer.visualSize(model).mul(block.scale).div(2);
				const relative = block.location.PointToObjectSpace(point);
				const outside = relative.Abs().sub(half).Max(Vector3.zero);
				nearest = math.min(nearest, MathUtils.round(outside.Magnitude, 0.01));
			}

			return nearest;
		};

		// placeable unscaled blocks stay as recorded, even ones the migrations would rescale
		const needsSplit = (block: Added) =>
			blockList.blocks[block.id]?.hidden === true || (block.scale !== undefined && block.scale !== Vector3.one);
		if (!change.added?.any(needsSplit)) return { place: change };

		const upgraded = BlocksSerializer.upgradeSave(
			{ version: change.version, blocks: change.added ?? [] } as never,
			blockList,
		) as LatestSerializedBlocks;

		const added: Added[] = [];
		const moved: Moved[] = [];
		const scaled: Scaled[] = [];
		for (const block of upgraded.blocks) {
			const size = BlocksSerializer.visualSize(blockList.blocks[block.id]!.model);
			const grow = (block.scale ?? Vector3.one).sub(Vector3.one);

			// only axes that grow by half a stud or more: the 1xN wing prefabs also differ from their base by a few
			// hundredths of a stud in thickness, which no drag can reproduce
			const kept = grow.mul(size).apply((studs) => (math.abs(studs) >= 0.5 ? 1 : 0));
			if (kept === Vector3.zero) {
				added.push({ id: block.id, uuid: block.uuid, location: block.location });
				continue;
			}

			const scale = Vector3.one.add(grow.mul(kept));
			const half = scale.sub(Vector3.one).mul(size).div(2);
			const signs = (k: number) => (k === 0 ? [0] : [-1, 0, 1]);
			const middles = (v: Vector3) => kept.sub(v.Abs()).Dot(Vector3.one);
			const offsets = signs(kept.X).flatmap((x) =>
				signs(kept.Y).flatmap((y) => signs(kept.Z).map((z) => new Vector3(x, y, z))),
			);
			const corners = offsets.map((offset) => block.location.mul(new CFrame(half.mul(offset))));
			const gaps = corners.map((c) => gap(c.Position));
			const order = corners.map((_, i) => i);
			order.sort((l, r) => {
				if (gaps[l] !== gaps[r]) return gaps[l] < gaps[r];
				if (middles(offsets[l]) !== middles(offsets[r])) return middles(offsets[l]) < middles(offsets[r]);
				if (!anchor) return l < r;

				return corners[l].Position.sub(anchor).Magnitude < corners[r].Position.sub(anchor).Magnitude;
			});
			const start = corners[order[0]];
			added.push({ id: block.id, uuid: block.uuid, location: start });
			moved.push({ uuid: block.uuid, to: block.location.Position });
			scaled.push({ uuid: block.uuid, to: scale });
		}

		const place: BuildingDiffChange = { ...change, version: upgraded.version, added };
		if (scaled.isEmpty()) return { place };

		return { place, stretch: { version: upgraded.version, moved, scaled } };
	}

	// the first tutorial system's recordings, as one change
	export function fromChangeList(changes: readonly ChangeListEntry[], version: number): BuildingDiffChange {
		type changes = {
			-readonly [k in keyof BuildingDiffChange]?: Writable<BuildingDiffChange[k]>;
		} & {
			readonly version: number;
		};

		const ret: changes = { version };
		for (const change of changes) {
			if (change.type === "added") {
				(ret.added ??= []).push({ ...change.block, uuid: change.block.uuid as BlockUuid });
			} else if (change.type === "removed") {
				(ret.removed ??= []).push(change.uuid as BlockUuid);
			} else if (change.type === "moved") {
				(ret.moved ??= []).push({ uuid: change.uuid as BlockUuid, to: change.to });
			} else if (change.type === "rotated") {
				(ret.rotated ??= []).push({ uuid: change.uuid as BlockUuid, to: change.toRotation });
			} else if (change.type === "configChanged") {
				if (change.value === undefined) continue;

				const configs = (ret.configChanged ??= {});
				const config = (configs[change.uuid as BlockUuid] ??= {}) as Writable<ConfigChanged>;
				config[change.key] = change.value;
			}
		}

		return ret;
	}

	export function setBefore(plot: ReadonlyPlot): void {
		before = BlocksSerializer.serializeToObject(plot);
	}
	export function serializeDiffToTsCode(plot: ReadonlyPlot): string {
		const serialized = BlocksSerializer.serializeToObject(plot);
		const ret = diff(before?.blocks ?? [], serialized.blocks, serialized.version);

		return toTsCode(ret);
	}
	export function serializePlotToTsCode(plot: ReadonlyPlot): string {
		return toTsCode(BlocksSerializer.serializeToObject(plot));
	}

	export function diff(
		before: readonly DiffBlock[],
		after: readonly DiffBlock[],
		version: number,
	): BuildingDiffChange {
		const beforeMap = before.mapToMap((block) => $tuple(block.uuid, block));
		const afterMap = after.mapToMap((block) => $tuple(block.uuid, block));

		type changes = {
			-readonly [k in keyof BuildingDiffChange]?: Writable<BuildingDiffChange[k]>;
		} & {
			readonly version: number;
		};

		const changes: changes = { version };
		for (const [uuid, before] of beforeMap) {
			const after = afterMap.get(uuid);
			if (!after) {
				(changes.removed ??= []).push(before.uuid);
				continue;
			}

			{
				const posbefore = before.location;
				const posafter = after.location;

				if (posbefore !== posafter) {
					if (posbefore.Position !== posafter.Position) {
						(changes.moved ??= []).push({ uuid, to: posafter.Position });
					}

					if (posbefore.Rotation !== posafter.Rotation) {
						(changes.rotated ??= []).push({ uuid, to: posafter.Rotation });
					}
				}
			}

			{
				const scalebefore = before.scale ?? Vector3.one;
				const scaleafter = after.scale ?? Vector3.one;
				if (scalebefore !== scaleafter) {
					(changes.scaled ??= []).push({ uuid, to: scaleafter });
				}
			}

			{
				const cfgbefore = before.config ?? {};
				const cfgafter = after.config ?? {};

				if (!Objects.deepEquals(cfgbefore, cfgafter)) {
					(changes.configChanged ??= {})[uuid] = cfgafter;
				}
			}
		}

		for (const [uuid, after] of afterMap) {
			const before = beforeMap.get(uuid);
			if (!before) {
				const block: Added = { id: after.id, location: after.location, uuid: after.uuid, scale: after.scale };
				(changes.added ??= []).push(block);

				const diff2 = diff([block], [after], version);
				for (const k of arrKeys) {
					if (!diff2[k]) continue;

					for (const item of diff2[k]) {
						(changes[k] ??= []).push(item as never);
					}
				}
				for (const k of objKeys) {
					if (!diff2[k]) continue;

					for (const [kk, v] of pairs(diff2[k])) {
						(changes[k] ??= {})[kk] = v;
					}
				}

				continue;
			}
		}

		return changes;
	}
}
