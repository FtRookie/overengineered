import { BlockGhoster } from "client/tools/additional/BlockGhoster";
import { Component } from "engine/shared/component/Component";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { BuildingManager } from "shared/building/BuildingManager";
import { SharedBuilding } from "shared/building/SharedBuilding";

@injectable
export class BlockMirrorer extends Component {
	readonly blocks = new ObservableValue<
		readonly {
			readonly id: BlockId;
			readonly model: Model;
			readonly scale?: Vector3;
		}[]
	>([]);
	private readonly tracking = new Map<Model, Partial<Record<BlockId, Model[]>>>();
	/** What each ghost was last scaled to */
	private readonly scales = new WeakMap<Model, Vector3>();

	constructor(@inject private readonly blockList: BlockList) {
		super();
		this.onDisable(() => this.destroyMirrors());
	}

	getCount() {
		let count = 0;
		for (const [, track] of this.tracking) {
			count += asMap(track).size();
		}

		return count;
	}

	getMirroredModels(): Readonly<Record<BlockId, readonly Model[]>> {
		const ret: Partial<Record<BlockId, Model[]>> = {};
		for (const [, track] of this.tracking) {
			for (const [id, models] of pairs(track)) {
				ret[id] ??= [];

				for (const model of models) {
					ret[id]!.push(model);
				}
			}
		}

		return ret as Record<BlockId, readonly Model[]>;
	}

	updatePositions(plot: PlotModel, mode: MirrorMode) {
		const blocks = this.blocks.get();
		const current = new Set<Model>();
		for (const block of blocks) {
			current.add(block.model);
		}

		for (const [tracked, mirrored] of [...this.tracking]) {
			if (current.has(tracked)) continue;

			for (const [, mirrors] of pairs(mirrored)) {
				for (const mirror of mirrors) {
					mirror.Destroy();
				}
			}

			this.tracking.delete(tracked);
		}

		const center = plot.BuildingArea.GetPivot();
		for (const block of blocks) {
			const pivot = block.model.GetPivot();
			const mirrored = BuildingManager.getMirroredBlocks(
				center,
				{ id: block.id, pos: pivot, scale: block.scale ?? Vector3.one },
				mode,
				this.blockList,
			).filter((m) => m.pos.Position !== pivot.Position);

			let tracked = this.tracking.get(block.model);
			if (mirrored.size() === 0) {
				if (tracked) {
					for (const [, mirrors] of pairs(tracked)) {
						for (const mirror of mirrors) {
							mirror.Destroy();
						}
					}

					this.tracking.delete(block.model);
				}

				continue;
			}

			if (!tracked) {
				this.tracking.set(block.model, (tracked = {}));
			}

			const types: Partial<Record<BlockId, number>> = {};
			for (const mirror of mirrored) {
				const id = mirror.id;

				types[id] ??= 0;
				const track = (tracked[id] ??= []);
				if (track.size() <= types[id]!) {
					const instance = this.blockList.blocks[mirror.id]?.model.Clone();
					if (!instance) continue;

					BlockGhoster.ghostModel(instance);
					track.push(instance);
				}

				const ghost = track[types[id]!];
				if ((this.scales.get(ghost) ?? Vector3.one) !== mirror.scale) {
					SharedBuilding.scale(ghost as BlockModel, this.blockList.blocks[id]!.model, mirror.scale);
					this.scales.set(ghost, mirror.scale);
				}
				if (ghost.GetPivot() !== mirror.pos) ghost.PivotTo(mirror.pos);
				types[id]!++;
			}

			for (const mirror of mirrored) {
				const track = (tracked[mirror.id] ??= []);
				const size = track.size();
				for (let i = types[mirror.id] ?? 0; i < size; i++) {
					track.pop()?.Destroy();
				}
			}
		}
	}
	destroyMirrors() {
		if (this.tracking.size() === 0) {
			return;
		}

		for (const [, models] of this.tracking) {
			for (const [, mirrors] of pairs(models)) {
				for (const mirror of mirrors) {
					mirror.Destroy();
				}
			}
		}

		this.tracking.clear();
	}
}
