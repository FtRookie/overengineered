import { Workspace } from "@rbxts/services";
import { SoundController } from "client/controller/SoundController";
import { castCursor, isOutOfReach } from "client/CursorService";
import { FloatingWindow } from "client/gui/FloatingWindow";
import { LogControl } from "client/gui/static/LogControl";
import { Interface } from "engine/client/gui/Interface";
import { InputController } from "engine/client/InputController";
import { Component } from "engine/shared/component/Component";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { BlockManager } from "shared/building/BlockManager";
import { BuildingManager } from "shared/building/BuildingManager";
import { Colors } from "shared/Colors";
import { PerspectiveService } from "shared/PerspectiveService";
import { PartGeometry } from "shared/utils/PartGeometry";
import { PolygonGeometry } from "shared/utils/PolygonGeometry";
import { ShapeGeometry } from "shared/utils/ShapeGeometry";
import type { FloatingWindowDefinition } from "client/gui/FloatingWindow";
import type { WindowPositionController } from "client/gui/WindowPositions";
import type { ActionController } from "client/modes/build/ActionController";
import type { ClientBuilding } from "client/modes/build/ClientBuilding";
import type { ShapePoint, ShapeTool } from "client/tools/ShapeTool";
import type { SharedPlot } from "shared/building/SharedPlot";
import type { PlatePiece, ShapePoints } from "shared/utils/ShapeGeometry";

/** The blocks between some points: one, or the two wedges of a triangle */
export type PlacedShape = ShapePoints & { readonly blocks: readonly BlockModel[] };

type Move = { readonly from: Vector3; readonly to: Vector3 };
type Plan = {
	readonly edits: readonly { readonly block: BlockModel; readonly request: PlaceBlockRequest }[];
	readonly added: readonly PlaceBlockRequest[];
	readonly removed: readonly BlockModel[];
	readonly valid: boolean;
};
type Hover = { readonly points: readonly Vector3[]; readonly shape: PlacedShape };

/** How much nearer than a snap to a corner the cursor has to be to pick a point or an edge */
const pickReach = 1 / 40;
/** About 17 pixels on a phone, where nothing shows what a tap is going to pick */
const touchPickReach = 1 / 16;
/** As a share of an edge, so that the middle of a small shape still picks all of it */
const maxPickReach = 1 / 5;

const refuse = (message: string) => {
	LogControl.instance.addLine(message, Colors.red);
	SoundController.getUISounds().Build.BlockPlaceError.Play();
};
const has = (points: readonly Vector3[], point: Vector3) => points.any((p) => ShapeGeometry.isSamePoint(p, point));

/** Reads placed blocks as shapes between points */
export namespace PlacedShapes {
	const params = new OverlapParams();

	const blocksAt = (plot: SharedPlot, position: Vector3, radius: number): Set<BlockModel> => {
		params.IncludeInstances = [plot.instance];
		const result = new Set<BlockModel>();
		for (const part of Workspace.GetPartBoundsInRadius(position, radius, params)) {
			const block = BlockManager.tryGetBlockModelByPart(part);
			if (block && !isOutOfReach(block)) result.add(block);
		}
		return result;
	};
	const markOf = (block: BlockModel) => ShapeGeometry.readMark(BlockManager.manager.customData.get(block));

	/** Whether {@link of} reads the block as a shape, without working out its points */
	export function isShape(tool: ShapeTool, block: BlockModel): boolean {
		const id = BlockManager.manager.id.get(block);
		const kind = markOf(block)?.kind;
		if (kind === "line") return tool.linePieceOf(id, block) !== undefined;
		return (kind === "quad" || tool.isTriangleBlock(id)) && block.GetChildren().any(PartGeometry.isShapePart);
	}

	/** The block as a shape, with the other wedge of its triangle; undefined for a block that is not one */
	export function of(tool: ShapeTool, plot: SharedPlot, block: BlockModel): PlacedShape | undefined {
		const id = BlockManager.manager.id.get(block);
		const mark = markOf(block);

		if (mark?.kind === "line") {
			const piece = tool.linePieceOf(id, block);
			return piece && { ...ShapeGeometry.pointsOfLine(piece, mark.side), blocks: [block] };
		}
		if (mark?.kind === "quad") {
			const part = block.GetChildren().find(PartGeometry.isShapePart);
			return part && { ...ShapeGeometry.pointsOfQuad(pieceOf(part), mark.side), blocks: [block] };
		}
		if (!tool.isTriangleBlock(id)) return;

		const part = block.GetChildren().find(PartGeometry.isShapePart);
		if (!part) return;

		const piece = pieceOf(part);
		const alone = ShapeGeometry.pointsOfWedge(piece, mark?.side);
		if (mark?.whole) return { ...alone, blocks: [block] };

		// the two wedges meet along the edge from the top down to the right angle
		const middleOf = ({ cframe, size }: PlatePiece) => cframe.PointToWorldSpace(new Vector3(0, 0, size.Z / 2));
		const middle = middleOf(piece);
		// each side of a plate can be the one its points are on
		const reach = piece.size.X + 0.1;
		params.IncludeInstances = [plot.instance];
		for (const near of Workspace.GetPartBoundsInRadius(middle, 0.1, params)) {
			// before anything else is read of it: dozens of triangles can meet at one corner
			if (near === part || middleOf(pieceOf(near)).sub(middle).Magnitude > reach) continue;

			const other = BlockManager.tryGetBlockModelByPart(near);
			if (!other || other === block || BlockManager.manager.id.get(other) !== id || isOutOfReach(other)) continue;

			const otherMark = markOf(other);
			const otherPart = other.GetChildren().find(PartGeometry.isShapePart);
			if (!otherPart || otherMark?.whole) continue;

			const pair = ShapeGeometry.pointsOfPair(piece, mark?.side, pieceOf(otherPart), otherMark?.side);
			if (pair) return { ...pair, blocks: [block, other] };
		}
		return { ...alone, blocks: [block] };
	}
	const pieceOf = (part: BasePart): PlatePiece => ({ cframe: part.CFrame, size: part.Size });

	/** Every shape with a point at one of `points` */
	export function at(tool: ShapeTool, plot: SharedPlot, points: readonly Vector3[]): PlacedShape[] {
		const seen = new Set<BlockModel>();
		const result: PlacedShape[] = [];
		for (const point of points) {
			for (const block of blocksAt(plot, point, 0.1)) {
				if (seen.has(block)) continue;

				const shape = of(tool, plot, block);
				if (!shape || !has(shape.points, point)) continue;

				for (const member of shape.blocks) seen.add(member);
				result.push(shape);
			}
		}
		return result;
	}
}

type PointsWindowRow = Frame & { readonly TextBox: TextBox };
type PointsWindowDefinition = FloatingWindowDefinition & {
	readonly Header: TextLabel;
	readonly Content: Frame & { readonly X: PointsWindowRow; readonly Y: PointsWindowRow; readonly Z: PointsWindowRow };
};
/** Where the picked points are on the plot, to read and to type */
export class PointsWindow extends Component {
	constructor(editor: ShapeEditor, plot: { get(): SharedPlot }, positions: WindowPositionController) {
		super();

		const template = Interface.getInterface<{ Floating: { Points: PointsWindowDefinition } }>().Floating.Points;
		const gui = template.Clone();
		const window = this.parent(FloatingWindow.create(gui));
		positions.attach(this.event, gui.Header, gui, "Points");

		const { X, Y, Z } = gui.Content;
		const show = () => {
			const selected = editor.selected.get();
			window.setVisibleAndEnabled(this.isEnabled() && !selected.isEmpty());
			if (selected.isEmpty()) return;

			gui.Header.Text = selected.size() === 1 ? "Point" : `Middle of ${selected.size()} points`;
			const at = plot.get().origin.PointToObjectSpace(editor.middle());
			X.TextBox.Text = Strings.prettyNumber(at.X, 0.001);
			Y.TextBox.Text = Strings.prettyNumber(at.Y, 0.001);
			Z.TextBox.Text = Strings.prettyNumber(at.Z, 0.001);
		};
		this.event.subscribeObservable(editor.selected, show, true);
		this.onEnable(show);

		for (const [row, axis] of [
			[X, Vector3.xAxis],
			[Y, Vector3.yAxis],
			[Z, Vector3.zAxis],
		] as const) {
			this.event.subscribe(row.TextBox.FocusLost, () => {
				if (editor.selected.get().isEmpty()) return;

				const typed = tonumber(row.TextBox.Text);
				if (typed === undefined || typed !== typed || math.abs(typed) === math.huge) return show();

				const { origin } = plot.get();
				const at = origin.PointToObjectSpace(editor.middle());
				if (math.abs(at.Dot(axis) - typed) < 0.001) return show();
				editor.moveTo(origin.PointToWorldSpace(at.add(axis.mul(typed - at.Dot(axis)))));
			});
		}
	}
}

/** The Shape tool's Edit mode: moves the points of placed shapes, and builds new ones from them */
export class ShapeEditor extends Component {
	readonly selected = new ObservableValue<readonly Vector3[]>([]); // points, in the order they were picked
	readonly adding = new ObservableValue(false); // clicks add to the picked points, for devices without Shift
	readonly projecting = new ObservableValue(false); // the next click picks the surface the points are projected onto

	private hover?: Hover;
	private handle?: ShapePoint;
	private grabbed = false;
	private busy = false;
	private dragged?: readonly PlacedShape[]; // read once as the drag starts
	private readonly dots: Model[] = [];
	private readonly hidden = new Map<BasePart, number>();

	constructor(
		private readonly tool: ShapeTool,
		private readonly plot: { get(): SharedPlot },
		private readonly building: ClientBuilding,
		private readonly actions: ActionController,
	) {
		super();

		this.selected.subscribe(() => this.refreshHandle());
		this.onDestroy(() => this.clear());
		// an undone step can take the picked points with it
		this.event.subscribe(actions.onUndo, () => this.dropMissing());
		this.event.subscribe(actions.onRedo, () => this.dropMissing());
	}

	clear() {
		this.projecting.set(false);
		this.hover = undefined;
		this.selected.set([]);
		this.endPreview();
		this.showDots();
		this.tool.showGuide(undefined);
	}
	private dropMissing() {
		const plot = this.plot.get();
		const kept = this.selected.get().filter((p) => !PlacedShapes.at(this.tool, plot, [p]).isEmpty());
		if (kept.size() !== this.selected.get().size()) this.selected.set(kept);
	}

	/** What is under the cursor: a point of the shape there, else one of its edges, else all of it */
	update() {
		if (this.grabbed || this.busy) return;

		const found = this.projecting.get() ? undefined : this.findHover();
		const same =
			found?.points.size() === this.hover?.points.size() &&
			(!found || found.points.all((p) => has(this.hover!.points, p)));
		if (same) return;

		this.hover = found;
		this.tool.showGuide(found?.points.size() === 2 ? [found.points[0], found.points[1]] : undefined);
		this.showDots();
	}
	private findHover(): Hover | undefined {
		const hit = castCursor("plot");
		const camera = PerspectiveService.camera();
		if (!hit?.block || !camera) return;

		const shape = PlacedShapes.of(this.tool, this.plot.get(), hit.block);
		if (!shape) return;

		const depth = hit.position.sub(camera.CFrame.Position).Dot(camera.CFrame.LookVector);
		// the points can be under the surface by the whole plate
		let picking = depth * pickReach;
		if (InputController.inputType.get() === "Touch") {
			const edges = ShapeGeometry.edgesOf(shape).map(([from, to]) => from.sub(to).Magnitude);
			picking = math.max(picking, math.min(depth * touchPickReach, math.min(math.huge, ...edges) * maxPickReach));
		}
		const reach = picking + shape.thickness;
		const flat = (point: Vector3) => {
			const away = point.sub(hit.position);
			return shape.kind === "line" ? away : away.sub(shape.normal.mul(away.Dot(shape.normal)));
		};
		const near = <T>(items: readonly T[], distance: (item: T) => number): T | undefined => {
			let best: T | undefined;
			let bestDistance = picking;
			for (const item of items) {
				const away = distance(item);
				if (away >= bestDistance) continue;

				best = item;
				bestDistance = away;
			}
			return best;
		};

		const point = near(shape.points, (p) =>
			p.sub(hit.position).Magnitude < reach ? flat(p).Magnitude : math.huge,
		);
		if (point) return { points: [point], shape };

		const edge = near(
			ShapeGeometry.edgesOf(shape),
			(e) => flat(ShapeGeometry.closestOnSegment(hit.position, e)).Magnitude,
		);
		return { points: edge ?? shape.points, shape };
	}

	click() {
		if (this.grabbed || this.busy) return;
		if (this.projecting.get()) return this.projectOntoCursor();

		this.update();
		const add = this.adding.get() || InputController.isShiftPressed();
		const picked = this.hover?.points ?? [];
		const selected = this.selected.get();
		if (!add) {
			this.selected.set(picked);
			return;
		}

		const allPicked = picked.all((p) => has(selected, p));
		this.selected.set(
			allPicked
				? selected.filter((p) => !has(picked, p))
				: [...selected, ...picked.filter((p) => !has(selected, p))],
		);
	}

	private showDots() {
		for (const dot of this.dots) dot.Destroy();
		this.dots.clear();

		const selected = this.selected.get();
		for (const point of selected) this.dots.push(this.tool.createDot(point, 1.5));
		for (const point of this.hover?.shape.points ?? []) {
			if (has(selected, point)) continue;
			this.dots.push(this.tool.createDot(point, has(this.hover!.points, point) ? 1.5 : 0.75));
		}
	}

	middle(): Vector3 {
		const selected = this.selected.get();
		return selected.reduce((sum, p) => sum.add(p), Vector3.zero).div(selected.size());
	}
	private refreshHandle() {
		this.handle?.destroy();
		this.handle = undefined;
		this.showDots();
		if (this.selected.get().isEmpty()) return;

		const start = this.middle();
		const amount = () => this.tool.withoutLocked(handle.position.sub(start));
		const handle = this.tool.createHandle(start, {
			grabbed: () => {
				this.grabbed = true;
				this.dragged = this.shapesFor(this.movesBy(Vector3.zero));
			},
			changed: () => {
				if (this.grabbed) this.preview(this.movesBy(amount()));
			},
			released: () => {
				const moves = this.movesBy(amount());
				// the press that let go of the handle is still to reach the tool as a click
				task.delay(0.05, () => (this.grabbed = false));
				this.move(moves);
			},
		});
		this.handle = handle;
	}
	private movesBy(amount: Vector3): Move[] {
		return this.selected.get().map((from) => ({ from, to: from.add(amount) }));
	}

	/** The moves and their reflections across the enabled mirror planes */
	private mirrored(moves: readonly Move[]): Move[] {
		const result = [...moves];
		for (const planes of this.tool.mirrorCombinations()) {
			const reflect = (point: Vector3) =>
				planes.reduce((p, plane) => BuildingManager.reflectPoint(plane, p), point);
			for (const { from, to } of moves) {
				const reflected = reflect(from);
				if (result.any((m) => ShapeGeometry.isSamePoint(m.from, reflected))) continue;
				result.push({ from: reflected, to: reflect(to) });
			}
		}
		return result;
	}
	private shapesFor(moves: readonly Move[]): PlacedShape[] {
		return PlacedShapes.at(
			this.tool,
			this.plot.get(),
			this.mirrored(moves).map((m) => m.from),
		);
	}
	private plan(moves: readonly Move[], shapes: readonly PlacedShape[]): Plan {
		const all = this.mirrored(moves);
		const plot = this.plot.get();
		const edits: { readonly block: BlockModel; readonly request: PlaceBlockRequest }[] = [];
		const added: PlaceBlockRequest[] = [];
		const removed: BlockModel[] = [];
		let valid = true;

		for (const shape of shapes) {
			const points = shape.points.map((p) => all.find((m) => ShapeGeometry.isSamePoint(m.from, p))?.to ?? p);
			const requests = this.tool.requestsFor({ ...shape, points }, shape.blocks[0]);
			if (!requests) {
				valid = false;
				continue;
			}
			valid &&= requests.all((request) => this.tool.fits(plot, request));

			// a block keeps its wires, welds and settings for as long as there is a piece for it to be
			const left = [...requests];
			for (const block of shape.blocks) {
				const id = BlockManager.manager.id.get(block);
				const at = block.GetPivot().Position;
				let nearest: number | undefined;
				for (let i = 0; i < left.size(); i++) {
					if (left[i].id !== id) continue;

					const away = left[i].location.Position.sub(at).Magnitude;
					if (nearest === undefined || away < left[nearest].location.Position.sub(at).Magnitude) nearest = i;
				}

				if (nearest === undefined) removed.push(block);
				else edits.push({ block, request: left.remove(nearest)! });
			}
			for (const request of left) added.push(request);
		}

		return { edits, added, removed, valid };
	}

	private preview(moves: readonly Move[]) {
		const shapes = this.dragged ?? [];
		const plan = this.plan(moves, shapes);
		this.tool.showGhosts([...plan.edits.map((e) => e.request), ...plan.added], plan.valid);

		// ignore if this drag hid them already
		if (!this.hidden.isEmpty()) return;
		for (const shape of shapes) {
			for (const block of shape.blocks) {
				for (const part of block.GetDescendants()) {
					if (!part.IsA("BasePart")) continue;

					this.hidden.set(part, part.LocalTransparencyModifier);
					part.LocalTransparencyModifier = 1;
				}
			}
		}
	}
	private endPreview() {
		this.dragged = undefined;
		this.tool.hideGhosts();
		for (const [part, transparency] of this.hidden) part.LocalTransparencyModifier = transparency;
		this.hidden.clear();
	}

	/** Moves the picked points, reshaping everything built on them, as one undo step */
	move(moves: readonly Move[]) {
		const moved = moves.any(({ from, to }) => from.sub(to).Magnitude > 1e-3);
		const shapes = this.dragged ?? this.shapesFor(moves);
		if (!moved || shapes.isEmpty()) {
			this.endPreview();
			// the shapes can be gone since they were picked
			if (shapes.isEmpty()) this.selected.set([]);
			else this.refreshHandle();
			return;
		}

		const plan = this.plan(moves, shapes);
		if (!plan.valid) {
			this.endPreview();
			this.refreshHandle();
			return refuse("The shape does not fit there");
		}

		this.busy = true;
		task.spawn(() => {
			try {
				const done = this.actions.combine("Move points", () => this.apply(plan));
				if (done) this.selected.set(moves.map((m) => m.to));
				else this.refreshHandle();
			} finally {
				this.endPreview();
				this.busy = false;
			}
		});
	}
	/** New pieces go first: the server can refuse them, and until then nothing has changed */
	private apply({ edits, added, removed }: Plan): boolean {
		const plot = this.plot.get();
		const failed = (response: Response) => {
			if (response.success) return false;

			refuse(response.message);
			return true;
		};

		let placed: readonly BlockModel[] = [];
		if (!added.isEmpty()) {
			const response = this.building.placeOperation.execute({ plot, blocks: added });
			if (failed(response) || !response.success) return false;
			placed = response.models;
		}

		if (!edits.isEmpty()) {
			const response = this.building.editOperation.execute({
				plot,
				blocks: edits.map(({ block, request }) => ({
					instance: block,
					origPosition: block.GetPivot(),
					newPosition: request.location,
					origScale: BlockManager.manager.scale.get(block) ?? Vector3.one,
					newScale: request.scale,
				})),
			});
			if (failed(response)) {
				if (!placed.isEmpty()) this.building.deleteOperation.execute({ plot, blocks: placed });
				return false;
			}

			const datas = edits
				.filter(({ block, request }) => {
					const [old, current] = [
						ShapeGeometry.readMark(BlockManager.manager.customData.get(block)),
						ShapeGeometry.readMark(request.customData),
					];
					return old?.kind !== current?.kind || old?.side !== current?.side || old?.whole !== current?.whole;
				})
				.map(({ block, request }) => ({ block, data: request.customData }));
			if (!datas.isEmpty()) this.building.updateCustomData({ plot, datas });
		}

		if (!removed.isEmpty()) this.building.deleteOperation.execute({ plot, blocks: removed });
		return true;
	}

	/** Puts the picked points' middle at a place on the plot */
	moveTo(position: Vector3) {
		if (this.selected.get().isEmpty() || this.busy) return;
		this.move(this.movesBy(position.sub(this.middle())));
	}

	/** Onto a level of the locked axis when there is one, else onto the plane closest to the points */
	flatten() {
		const selected = this.selected.get();
		if (selected.isEmpty() || this.busy) return;

		const middle = this.middle();
		const locked = this.tool.lockedAxes();
		if (!locked.isEmpty()) {
			this.move(
				selected.map((from) => {
					const off = from.sub(middle);
					return { from, to: locked.reduce((p, axis) => p.sub(axis.mul(off.Dot(axis))), from) };
				}),
			);
			return;
		}

		if (selected.size() < 4) return refuse("Pick 4 or more points, or lock an axis to flatten along");
		const normal = ShapeGeometry.fitPlane(selected);
		if (!normal) return refuse("These points are all in one line");
		this.projectOnto(middle, normal);
	}
	private projectOntoCursor() {
		const hit = castCursor("world");
		if (!hit) return;

		this.projecting.set(false);
		// the mouse only tells which side of the part's box it is on, which is not the slope of a wedge
		const camera = PerspectiveService.cameraPosition();
		const params = new RaycastParams();
		params.IncludeInstances = [hit.part];
		const surface = camera && Workspace.Raycast(camera, hit.position.sub(camera).mul(1.01), params);
		this.projectOnto(surface?.Position ?? hit.position, surface?.Normal ?? hit.normal);
	}
	private projectOnto(origin: Vector3, normal: Vector3) {
		this.move(
			this.selected.get().map((from) => ({ from, to: from.sub(normal.mul(from.sub(origin).Dot(normal))) })),
		);
	}

	/** Goes on to place triangles on the picked edge, or the one under the cursor */
	extend() {
		if (this.busy) return;

		const selected = this.selected.get();
		const points = selected.size() === 2 ? selected : this.hover?.points;
		if (points?.size() !== 2) return refuse("Pick an edge to extend");

		const shape = PlacedShapes.at(this.tool, this.plot.get(), [points[0]]).find((s) => has(s.points, points[1]));
		this.tool.extendFrom(points[0], points[1], shape);
	}

	/** Covers the picked points with triangles that keep to them, or a rectangle when they make one */
	fill() {
		if (this.busy) return;

		const points = this.outline();
		if (points.size() < 3) return refuse("Pick 3 or more points to fill between");

		const plot = this.plot.get();
		const source = PlacedShapes.at(this.tool, plot, [points[0]])[0];
		if (!source) return;

		const shapes = this.cover(points, source);
		if (!shapes) return refuse("These points cannot be filled");

		const all = [...shapes];
		const middleOf = (shape: ShapePoints) =>
			shape.points.reduce((sum, p) => sum.add(p), Vector3.zero).div(shape.points.size());
		for (const planes of this.tool.mirrorCombinations()) {
			for (const shape of shapes) {
				const reflected: ShapePoints = {
					...shape,
					points: shape.points.map((p) =>
						planes.reduce((q, plane) => BuildingManager.reflectPoint(plane, q), p),
					),
					normal: planes.reduce((n, plane) => BuildingManager.reflectVector(plane, n), shape.normal),
				};
				if (all.any((s) => ShapeGeometry.isSamePoint(middleOf(s), middleOf(reflected)))) continue;
				all.push(reflected);
			}
		}

		const requests = all.flatmap((shape) => this.tool.requestsFor(shape, source.blocks[0]) ?? []);
		for (const seal of this.tool.sealsFor(all, source.blocks[0])) requests.push(seal);
		if (requests.isEmpty() || !requests.all((request) => this.tool.fits(plot, request))) {
			return refuse("The shape does not fit there");
		}

		this.busy = true;
		task.spawn(() => {
			try {
				const response = this.actions.combine("Fill", () =>
					this.building.placeOperation.execute({ plot, blocks: requests }),
				);
				if (!response.success) return refuse(response.message);

				SoundController.getUISounds().Build.BlockPlace.PlaybackSpeed = SoundController.randomSoundSpeed();
				SoundController.getUISounds().Build.BlockPlace.Play();
				this.selected.set([]);
			} finally {
				this.busy = false;
			}
		});
	}
	/** The picked points around their outline: along the edges between them when those close it, else as picked */
	private outline(): readonly Vector3[] {
		const selected = this.selected.get();
		const neighbours = selected.map(() => new Set<number>());
		const indexOf = (point: Vector3) => selected.findIndex((p) => ShapeGeometry.isSamePoint(p, point));
		for (const shape of PlacedShapes.at(this.tool, this.plot.get(), selected)) {
			for (const [from, to] of ShapeGeometry.edgesOf(shape)) {
				const [a, b] = [indexOf(from), indexOf(to)];
				if (a === -1 || b === -1) continue;

				neighbours[a].add(b);
				neighbours[b].add(a);
			}
		}
		if (!neighbours.all((n) => n.size() === 2)) return selected;

		const order = [0];
		while (order.size() < selected.size()) {
			const [first, second] = [...neighbours[order[order.size() - 1]]];
			const following = order.includes(first) ? second : first;
			if (order.includes(following)) return selected;
			order.push(following);
		}
		return order.map((i) => selected[i]);
	}
	private cover(points: readonly Vector3[], source: PlacedShape): ShapePoints[] | undefined {
		const [first, second, third] = points;
		const plane =
			points.size() > 3 ? ShapeGeometry.fitPlane(points) : second.sub(first).Cross(third.sub(first)).Unit;
		if (!plane || plane !== plane) return;

		const normal = plane.Dot(source.normal) < 0 ? plane.mul(-1) : plane;
		const common = { normal, centered: source.centered, thickness: source.thickness };
		if (points.size() === 3) return [{ kind: "triangle", points, ...common }];
		if (points.size() === 4) return [{ kind: "quad", points, ...common }];

		const across = (math.abs(normal.Y) < 0.9 ? Vector3.yAxis : Vector3.xAxis).Cross(normal).Unit;
		const up = normal.Cross(across);
		const coords = points.map((p) => new Vector2(p.Dot(across), p.Dot(up)));
		if (PolygonGeometry.crossesItself(coords)) return;

		return PolygonGeometry.earClip(coords)?.map((corners): ShapePoints => ({
			kind: "triangle",
			points: corners.map((i) => points[i]),
			...common,
		}));
	}
}
