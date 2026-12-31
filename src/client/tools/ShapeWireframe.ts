import { RunService, Workspace } from "@rbxts/services";
import { PlacedShapes } from "client/tools/ShapeEditor";
import { Interface } from "engine/client/gui/Interface";
import { Component } from "engine/shared/component/Component";
import { PartGeometry } from "shared/utils/PartGeometry";
import { ShapeGeometry } from "shared/utils/ShapeGeometry";
import { VectorUtils } from "shared/utils/VectorUtils";
import type { PlacedShape } from "client/tools/ShapeEditor";
import type { ShapeTool } from "client/tools/ShapeTool";
import type { ReadonlyObservableValue } from "engine/shared/event/ObservableValue";
import type { SharedPlot } from "shared/building/SharedPlot";

/** What a block's shape was read from: it is read again only once some of this is different */
type Source = {
	readonly block: BlockModel;
	readonly part: BasePart | undefined;
	readonly cframe: CFrame | undefined;
	readonly size: Vector3 | undefined;
	readonly data: unknown;
};
type Entry = { readonly shape: PlacedShape | undefined; readonly sources: readonly Source[] };

const lineThickness = 2; // pixels
/** Radius, of the size of a point the tool places */
const dotShare = 0.8;
/** Seconds of each frame that reading a build may take */
const readBudget = 0.006;
/** Seconds after a change during which the build is looked over again, as its parts replicate one by one */
const settleTime = 1;
const settleInterval = 0.2;

const sourceOf = (block: BlockModel): Source => {
	const part = block.GetChildren().find(PartGeometry.isShapePart);
	return { block, part, cframe: part?.CFrame, size: part?.Size, data: block.GetAttribute("customData") };
};
const isCurrent = ({ block, part, cframe, size, data }: Source) =>
	block.Parent !== undefined &&
	part?.CFrame === cframe &&
	part?.Size === size &&
	block.GetAttribute("customData") === data;

/** Draws the points and edges of every placed shape over the build */
export class ShapeWireframe extends Component {
	private readonly folder: Folder;
	private readonly lines: WireframeHandleAdornment;
	private readonly dots: SphereHandleAdornment[] = [];
	private readonly entries = new Map<BlockModel, Entry>();
	/** The parts made invisible, and what they were before */
	private readonly hidden = new Map<BasePart, number>();
	private reading?: thread;
	private settledAt = 0;

	constructor(
		private readonly tool: ShapeTool,
		private readonly plot: ReadonlyObservableValue<SharedPlot>,
		shown: ReadonlyObservableValue<boolean>,
		private readonly look: ReadonlyObservableValue<PolygonToolVisualsConfig>,
	) {
		super();

		this.folder = new Instance("Folder");
		this.folder.Name = "ShapeWireframe";
		this.lines = new Instance("WireframeHandleAdornment");
		this.lines.Adornee = Workspace.Terrain;
		this.lines.AlwaysOnTop = true;
		this.lines.ZIndex = 1;
		this.lines.Thickness = lineThickness;
		this.lines.Parent = this.folder;
		this.onDestroy(() => this.folder.Destroy());

		this.event.subscribeObservable(shown, (shown) => (shown ? this.update() : this.hide()), true);
		this.onDisable(() => this.hide());
		this.event.subscribeObservable(look, () => {
			if (!shown.get()) return;
			this.hide();
			this.update();
		});

		let changed: SignalConnection | undefined;
		this.event.subscribeObservable(
			plot,
			(plot) => {
				changed?.Disconnect();
				changed = plot.changed.Connect(() => {
					if (shown.get()) this.update();
				});
				if (shown.get()) this.update();
			},
			true,
		);
		this.onDisable(() => changed?.Disconnect());
	}

	private hide() {
		if (this.reading) task.cancel(this.reading);
		this.reading = undefined;
		this.folder.Parent = undefined;
		this.entries.clear();
		for (const [part, transparency] of this.hidden) part.LocalTransparencyModifier = transparency;
		this.hidden.clear();
		this.lines.Clear();
		for (const dot of this.dots) dot.Destroy();
		this.dots.clear();
	}

	/** Reads what changed on the plot and draws it, again until the change has settled */
	private update() {
		this.settledAt = os.clock() + settleTime;
		if (this.reading) return;

		// under the workspace, blocks would cover it in spite of AlwaysOnTop
		this.folder.Parent = Interface.getPlayerGui();
		this.reading = task.spawn(() => {
			while (true as boolean) {
				if (this.read()) this.draw();
				if (os.clock() >= this.settledAt) break;
				task.wait(settleInterval);
			}
			this.reading = undefined;
		});
	}

	/** Returns whether any shape is different */
	private read(): boolean {
		const { entries } = this;
		const plot = this.plot.get();
		const blocks = new Set(plot.getBlocks());
		let changed = false;
		let started = os.clock();
		const breathe = () => {
			if (os.clock() - started < readBudget) return;
			RunService.PreRender.Wait();
			started = os.clock();
		};

		for (const [block] of entries) {
			if (blocks.has(block)) continue;
			entries.delete(block);
			changed = true;
		}
		for (const [part] of this.hidden) {
			if (changed && !part.IsDescendantOf(Workspace)) this.hidden.delete(part);
		}
		// all of them first, as finding the points of a big build takes seconds
		if (this.look.get().wireframeHidesShapes) {
			for (const block of blocks) {
				breathe();
				if (block.Parent === undefined || entries.has(block)) continue;
				if (PlacedShapes.isShape(this.tool, block)) this.hideBlock(block);
			}
		}
		for (const block of blocks) {
			breathe();
			if (block.Parent === undefined || entries.get(block)?.sources.all(isCurrent)) continue;

			const shape = PlacedShapes.of(this.tool, plot, block);
			const members = shape?.blocks ?? [block];
			const entry: Entry = { shape, sources: members.map(sourceOf) };
			for (const member of members) entries.set(member, entry);
			if (!shape) continue;

			changed = true;
			if (this.look.get().wireframeHidesShapes) for (const member of members) this.hideBlock(member);
		}
		return changed;
	}

	private hideBlock(block: BlockModel) {
		for (const part of block.GetDescendants()) {
			if (!part.IsA("BasePart") || this.hidden.has(part)) continue;

			this.hidden.set(part, part.LocalTransparencyModifier);
			part.LocalTransparencyModifier = 1;
		}
	}

	private draw() {
		const {
			point: { color },
			pointSize: size,
		} = this.look.get();
		const points = new Set<Vector3>();
		const edges = new Map<Vector3, Set<Vector3>>();
		const ends: Vector3[] = [];
		const drawn = new Set<PlacedShape>();
		for (const [, { shape }] of this.entries) {
			if (!shape || drawn.has(shape)) continue;
			drawn.add(shape);

			for (const edge of ShapeGeometry.edgesOf(shape)) {
				let from = VectorUtils.roundVector3To(edge[0], 0.01);
				let to = VectorUtils.roundVector3To(edge[1], 0.01);
				points.add(from);
				points.add(to);

				// neighbours share edges, each from its own end
				if (from.X > to.X || (from.X === to.X && (from.Y > to.Y || (from.Y === to.Y && from.Z > to.Z)))) {
					[from, to] = [to, from];
				}
				const others = edges.getOrSet(from, () => new Set());
				if (others.has(to)) continue;

				others.add(to);
				ends.push(from);
				ends.push(to);
			}
		}

		this.lines.Clear();
		this.lines.Color3 = color;
		if (!ends.isEmpty()) this.lines.AddLines(ends);

		let shown = 0;
		for (const point of points) {
			let dot = this.dots[shown];
			if (!dot) {
				dot = this.dots[shown] = new Instance("SphereHandleAdornment");
				dot.Adornee = Workspace.Terrain;
				dot.AlwaysOnTop = true;
				dot.ZIndex = 2;
				dot.Parent = this.folder;
			}
			dot.Radius = size * dotShare;
			dot.Color3 = color;
			dot.CFrame = new CFrame(point);
			shown++;
		}
		for (let i = this.dots.size() - 1; i >= shown; i--) this.dots.remove(i)!.Destroy();
	}
}
