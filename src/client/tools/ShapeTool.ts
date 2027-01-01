import { Players, ReplicatedStorage, RunService, Workspace } from "@rbxts/services";
import { SoundController } from "client/controller/SoundController";
import { castCursor, getCursorRay, hitFaceNormal } from "client/CursorService";
import { BlockSelectionControl } from "client/gui/buildmode/BlockSelection";
import { MaterialColorEditControl } from "client/gui/buildmode/MaterialColorEditControl";
import { createToolToggle } from "client/gui/controls/ToggleControl";
import { LogControl } from "client/gui/static/LogControl";
import { BlockGhoster } from "client/tools/additional/BlockGhoster";
import { FloatingText } from "client/tools/additional/FloatingText";
import { MoveGrid } from "client/tools/additional/Grid";
import { followHandlePress } from "client/tools/additional/HandlePress";
import { initHandleCursor } from "client/tools/additional/HandlePress";
import { LoftEnds } from "client/tools/LoftEnds";
import { PlacedShapes, PointsWindow, ShapeEditor } from "client/tools/ShapeEditor";
import { ShapeWireframe } from "client/tools/ShapeWireframe";
import { ToolBase } from "client/tools/ToolBase";
import { Action } from "engine/client/Action";
import { ClientComponentChild } from "engine/client/component/ClientComponentChild";
import { Interface } from "engine/client/gui/Interface";
import { InputController } from "engine/client/InputController";
import { Keybinds } from "engine/client/Keybinds";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { Component } from "engine/shared/component/Component";
import { ComponentChild } from "engine/shared/component/ComponentChild";
import { ComponentInstance } from "engine/shared/component/ComponentInstance";
import { GameMaterials } from "engine/shared/data/Materials";
import { Element } from "engine/shared/Element";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { Signal } from "engine/shared/event/Signal";
import { BB } from "engine/shared/fixes/BB";
import { Instances } from "engine/shared/fixes/Instances";
import { Objects } from "engine/shared/fixes/Objects";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { PlayerRank } from "engine/shared/PlayerRank";
import { BlockManager } from "shared/building/BlockManager";
import { BuildingManager } from "shared/building/BuildingManager";
import { SharedBuilding } from "shared/building/SharedBuilding";
import { Colors } from "shared/Colors";
import { PerspectiveService } from "shared/PerspectiveService";
import { PartGeometry } from "shared/utils/PartGeometry";
import { PolygonGeometry } from "shared/utils/PolygonGeometry";
import { ShapeGeometry } from "shared/utils/ShapeGeometry";
import { VectorUtils } from "shared/utils/VectorUtils";
import type { CursorHit } from "client/CursorService";
import type { BlockSelectionControlDefinition } from "client/gui/buildmode/BlockSelection";
import type { MainScreenLayout } from "client/gui/MainScreenLayout";
import type { WindowPositionController } from "client/gui/WindowPositions";
import type { ActionController } from "client/modes/build/ActionController";
import type { BuildingMode } from "client/modes/build/BuildingMode";
import type { ClientBuilding } from "client/modes/build/ClientBuilding";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { Theme } from "client/Theme";
import type { LoftEnd } from "client/tools/LoftEnds";
import type { PlacedShape } from "client/tools/ShapeEditor";
import type { KeybindDefinition } from "engine/client/Keybinds";
import type { GameMaterialId } from "engine/shared/data/Materials";
import type { ReadonlyObservableValue } from "engine/shared/event/ObservableValue";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { SharedPlot } from "shared/building/SharedPlot";
import type { PlatePiece, ShapePoints, ShapeAlignment, TriangleSplit, ShapeMark } from "shared/utils/ShapeGeometry";

const allowedColor = Colors.blue;
const forbiddenColor = Colors.red;

const isAdmin = () => PlayerRank.isAdminById(Players.LocalPlayer.UserId);

const alignmentCycle: readonly ShapeAlignment[] = ["top", "center", "bottom"];

const shapeKeybinds = {
	pick: Keybinds.registerDefinition("polygon_pick", ["Shape Tool", "Pick block"], [["P"]]),
	addPoint: Keybinds.registerDefinition("polygon_addPoint", ["Shape Tool", "Add point"], [["ButtonX"]]),
	undoPoint: Keybinds.registerDefinition("polygon_undoPoint", ["Shape Tool", "Undo point"], [["ButtonY"]]),
	winding: Keybinds.registerDefinition("polygon_winding", ["Shape Tool", "Manual winding"], [["DPadLeft"]]),
	flip: Keybinds.registerDefinition("polygon_flip", ["Shape Tool", "Flip normal"], [["DPadRight"]]),
	alignment: Keybinds.registerDefinition("polygon_alignment", ["Shape Tool", "Cycle alignment"], [["DPadDown"]]),
	alignTop: Keybinds.registerDefinition("polygon_alignTop", ["Shape Tool", "Align top"], []),
	alignCenter: Keybinds.registerDefinition("polygon_alignCenter", ["Shape Tool", "Align center"], []),
	alignBottom: Keybinds.registerDefinition("polygon_alignBottom", ["Shape Tool", "Align bottom"], []),
	confirm: Keybinds.registerDefinition("polygon_confirm", ["Shape Tool", "Confirm"], []),
	cancel: Keybinds.registerDefinition("polygon_cancel", ["Shape Tool", "Cancel"], []),
	edit: Keybinds.registerDefinition("polygon_edit", ["Shape Tool", "Edit"], []),
	extend: Keybinds.registerDefinition("polygon_extend", ["Shape Tool", "Extend edge"], [["E"]]),
	fill: Keybinds.registerDefinition("polygon_fill", ["Shape Tool", "Fill"], []),
	flatten: Keybinds.registerDefinition("polygon_flatten", ["Shape Tool", "Flatten"], []),
	project: Keybinds.registerDefinition("polygon_project", ["Shape Tool", "Project onto surface"], []),
	lockX: Keybinds.registerDefinition("polygon_lockX", ["Shape Tool", "Lock X"], []),
	lockY: Keybinds.registerDefinition("polygon_lockY", ["Shape Tool", "Lock Y (height)"], []),
	lockZ: Keybinds.registerDefinition("polygon_lockZ", ["Shape Tool", "Lock Z"], []),
	select: Keybinds.registerDefinition("polygon_select", ["Shape Tool", "Equip"], []),
};

const fromModelBB = (block: Model, additionalRotation?: CFrame): BB => {
	const colbox = block.PrimaryPart;
	if (colbox) {
		return BB.fromPart(colbox).withCenter((c) => c.mul(additionalRotation ?? CFrame.identity));
	}

	return BB.fromBBs(
		block
			.GetChildren()
			.mapFiltered((c) =>
				c.IsA("Folder") ? undefined : c.IsA("Model") || c.IsA("BasePart") ? BB.from(c) : undefined,
			),
		block.GetPivot(),
	).withCenter((c) => c.mul(additionalRotation ?? CFrame.identity));
};

/** Seconds within which a right button let go again was a click */
const rightClickTime = 0.25;

// GapFill's vertex snap distance: depth from the camera / 80
const cornerSnapDepthRatio = 1 / 80;
/** Studs within which the corners of touching blocks are one corner */
const sameCornerDistance = 0.05;

const isWithinSnapDistance = (camera: Camera, point: Vector3, pos: Vector3): boolean => {
	const depth = point.sub(camera.CFrame.Position).Dot(camera.CFrame.LookVector);
	return pos.sub(point).Magnitude < depth * cornerSnapDepthRatio;
};

/** How the shapes are drawn: their thickness, and which side of it their points are on */
type Plate = { readonly thickness: number; readonly alignment: ShapeAlignment };

/** The point a plate drawn as `plate` had at this corner, which is off the corner by as much as the plate is thick */
const drawnPointAt = (part: BasePart, corner: Vector3, eye: Vector3, { thickness, alignment }: Plate): Vector3 => {
	const thin = [Vector3.xAxis, Vector3.yAxis, Vector3.zAxis].filter(
		(axis) => math.abs(part.Size.Dot(axis) - thickness) < 0.01,
	);
	// a line is thin along two axes and has its points in the middle of both; a cube has no thin side
	if (thin.isEmpty() || thin.size() === 3 || (thin.size() === 2 && alignment !== "center")) return corner;

	let point = part.CFrame.PointToObjectSpace(corner);
	const localEye = part.CFrame.PointToObjectSpace(eye);
	for (const axis of thin) {
		const side = localEye.Dot(axis) < 0 ? 1 : -1;
		const along = (side * alignOffset(alignment) * thickness) / 2;
		point = point.add(axis.mul(along - point.Dot(axis)));
	}
	return part.CFrame.PointToWorldSpace(point);
};

const snapToCorner = (target: BasePart, hitPos: Vector3, plate: Plate): Vector3 | undefined => {
	const camera = PerspectiveService.camera();
	if (!camera) return;

	const best = PartGeometry.nearestSnapPoint(target, hitPos);
	if (!best) return;

	if (!isWithinSnapDistance(camera, best.position, hitPos)) return;

	const eye = camera.CFrame.Position;
	const point = drawnPointAt(best.part, best.position, eye, plate);
	const distance = hitPos.sub(best.position).Magnitude;
	// close corners share the space between them, each keeping half of it
	for (const part of Workspace.GetPartBoundsInRadius(best.position, distance * 2)) {
		if (!PartGeometry.isShapePart(part) || !BlockManager.isBlockPart(part)) continue;

		for (const corner of PartGeometry.snapPoints(part)) {
			if (corner.sub(best.position).Magnitude > distance * 2) continue;
			if (drawnPointAt(part, corner, eye, plate).sub(point).Magnitude > sameCornerDistance) return;
		}
	}
	return point;
};

type CenterlineSnap = { readonly position: Vector3; readonly line?: readonly [Vector3, Vector3] };

/** Snaps to the hovered face's center and edge midpoints, the given midpoints, or the face's two centerlines */
const snapToCenterline = (
	hit: CursorHit,
	normal: Vector3,
	gridPos: Vector3,
	midpoints: readonly Vector3[],
): CenterlineSnap | undefined => {
	const camera = PerspectiveService.camera();
	if (!camera) return;

	const near = (point: Vector3) => isWithinSnapDistance(camera, point, hit.position);
	// measured to the cursor ray, since a drawn edge's midpoint can float off every surface
	const eye = camera.CFrame.Position;
	const look = hit.position.sub(eye).Unit;
	const closestOnRay = (point: Vector3) => eye.add(look.mul(point.sub(eye).Dot(look)));
	const nearest = (points: readonly Vector3[]) => {
		let best: Vector3 | undefined;
		let bestDist = math.huge;
		for (const point of points) {
			const onRay = closestOnRay(point);
			const dist = point.sub(onRay).Magnitude;
			if (dist >= bestDist || !isWithinSnapDistance(camera, point, onRay)) continue;

			best = point;
			bestDist = dist;
		}
		return best;
	};

	const target = hit.part;
	const cf = target.CFrame;
	const half = target.Size.div(2);
	const n = cf.VectorToObjectSpace(normal);
	const center = n.mul(half);

	// a face that is not one of the bounding box's sides (a wedge's slope) has no box centerlines
	const onBoxFace = !target.IsA("Terrain") && math.abs(cf.PointToObjectSpace(hit.position).sub(center).Dot(n)) < 0.05;
	if (!onBoxFace) {
		const point = nearest(midpoints);
		return point && { position: point };
	}

	const axes = [Vector3.xAxis, Vector3.yAxis, Vector3.zAxis].filter((axis) => math.abs(axis.Dot(n)) < 0.5);
	const faceCenter = cf.PointToWorldSpace(center);
	const edgeMidpoints = axes.flatmap((axis) => {
		const offset = axis.mul(half.Dot(axis));
		return [cf.PointToWorldSpace(center.add(offset)), cf.PointToWorldSpace(center.sub(offset))];
	});

	const point = nearest([faceCenter, ...edgeMidpoints, ...midpoints]);
	if (point) return { position: point };

	let best: CenterlineSnap | undefined;
	let bestDist = math.huge;
	for (const axis of axes) {
		const direction = cf.VectorToWorldSpace(axis);
		const extent = half.Dot(axis);

		const onLine = (p: Vector3) =>
			faceCenter.add(direction.mul(math.clamp(p.sub(faceCenter).Dot(direction), -extent, extent)));
		const hitOnLine = onLine(hit.position);
		const dist = hitOnLine.sub(hit.position).Magnitude;
		if (dist >= bestDist || !near(hitOnLine)) continue;

		best = {
			position: onLine(gridPos),
			line: [faceCenter.sub(direction.mul(extent)), faceCenter.add(direction.mul(extent))],
		};
		bestDist = dist;
	}

	return best;
};

/**
 * Snaps to an edge of what is under the cursor: square to `from` when the cursor is near there, else every `step` along
 * it from its end
 */
const snapToEdge = (
	hit: CursorHit,
	edges: readonly (readonly [Vector3, Vector3])[],
	from: Vector3 | undefined,
	step: number,
): CenterlineSnap | undefined => {
	const camera = PerspectiveService.camera();
	if (!camera) return;

	let line: readonly [Vector3, Vector3] | undefined;
	let position = hit.position;
	let nearest = math.huge;
	for (const edge of edges) {
		const point = ShapeGeometry.closestOnSegment(hit.position, edge);
		const distance = point.sub(hit.position).Magnitude;
		if (distance >= nearest || !isWithinSnapDistance(camera, point, hit.position)) continue;

		[line, position, nearest] = [edge, point, distance];
	}
	if (!line) return;

	const square = from && ShapeGeometry.closestOnSegment(from, line);
	if (square && isWithinSnapDistance(camera, square, hit.position)) return { position: square, line };
	if (step <= 0) return { position, line };

	const along = line[1].sub(line[0]);
	const distance = math.round(position.sub(line[0]).Magnitude / step) * step;
	return { position: line[0].add(along.Unit.mul(math.min(distance, along.Magnitude))), line };
};

const getMouseTargetBlockPositionV3 = (
	block: BlockModel,
	rotation: CFrame,
	scale: Vector3,
	gridEnabled: boolean,
	step: number,
	plate: Plate,
	info?: CursorHit,
): Vector3 | undefined => {
	const snapFaceCorner = (target: BasePart, hitWorld: Vector3, faceWorld: Vector3, step: number) => {
		const cf = target.CFrame;
		const hitLocal = cf.PointToObjectSpace(hitWorld);
		const faceLocal = cf.VectorToObjectSpace(faceWorld);

		const absNormal = faceLocal.Abs();

		const size = target.Size;
		const half = size.div(2);

		const snap = (v: number, min: number) => {
			const t = (v - min) / step;
			return min + math.round(t) * step;
		};

		let localPos: Vector3;

		if (absNormal.X > absNormal.Y && absNormal.X > absNormal.Z) {
			localPos = new Vector3(
				math.sign(faceLocal.X) * half.X,
				snap(hitLocal.Y, -half.Y),
				snap(hitLocal.Z, -half.Z),
			);
		} else if (absNormal.Y > absNormal.Z) {
			localPos = new Vector3(
				snap(hitLocal.X, -half.X),
				math.sign(faceLocal.Y) * half.Y,
				snap(hitLocal.Z, -half.Z),
			);
		} else {
			localPos = new Vector3(
				snap(hitLocal.X, -half.X),
				snap(hitLocal.Y, -half.Y),
				math.sign(faceLocal.Z) * half.Z,
			);
		}

		return cf.PointToWorldSpace(localPos);
	};
	const addTargetSize = (target: BasePart, normal: Vector3, pos: Vector3) => {
		let position: Vector3;
		let size: Vector3;

		const block = BlockManager.tryGetBlockModelByPart(target);
		if (block) {
			position = block.GetPivot().Position;
			size = fromModelBB(block).getRotatedSize();
		} else {
			position = target.Position;
			size = BB.fromPart(target).getRotatedSize();
		}

		return pos.sub(pos.sub(position).mul(VectorUtils.apply(normal, math.abs))).add(size.div(2).mul(normal));
	};
	const offsetBlockPivotToCenter = (selectedModel: BlockModel, pos: Vector3) => {
		const pivot = selectedModel.GetPivot().Position;
		const center = aabb.center.Position;
		const offset = rotation.mul(center.sub(pivot));

		return pos.sub(offset);
	};
	const addBlockSize = (normal: Vector3, pos: Vector3) => {
		return pos.add(aabb.getRotatedSize().mul(rotation.mul(scale).apply(math.abs)).mul(normal).div(2));
	};

	const hit = info ?? castCursor("world");
	if (!hit) return;

	const target = hit.part;
	const globalMouseHitPos = hit.position;
	const normal = hitFaceNormal(hit);

	const aabb = fromModelBB(block, rotation);
	let targetPosition = globalMouseHitPos;
	targetPosition = addTargetSize(target, normal, targetPosition);
	targetPosition = offsetBlockPivotToCenter(block, targetPosition);
	targetPosition = addBlockSize(normal, targetPosition);

	if (gridEnabled) {
		targetPosition = snapFaceCorner(target, targetPosition, normal, step);
	}

	const snapped = snapToCorner(target, globalMouseHitPos, plate);
	if (snapped) return snapped;

	// the grid can put it on a corner too
	const eye = PerspectiveService.cameraPosition();
	const corner = PartGeometry.nearestSnapPoint(target, targetPosition);
	if (eye && corner && corner.position.sub(targetPosition).Magnitude < sameCornerDistance) {
		return drawnPointAt(corner.part, corner.position, eye, plate);
	}
	return targetPosition;
};

const partsToModel = (parts: BasePart[]) => {
	const model = new Instance("Model");
	for (const part of parts) {
		part.Parent = model;
	}
	return model;
};

const processPlaceResponse = (response: Response) => {
	if (response?.success) {
		SoundController.getUISounds().Build.BlockPlace.PlaybackSpeed = SoundController.randomSoundSpeed();
		SoundController.getUISounds().Build.BlockPlace.Play();

		task.wait();
	} else {
		if (response) {
			LogControl.instance.addLine(response.message, Colors.red);
		}

		SoundController.getUISounds().Build.BlockPlaceError.Play();
	}
};

namespace Scene {
	@injectable
	class TouchButtons extends Component {
		constructor(@inject tool: ShapeTool, @inject mainScreen: MainScreenLayout) {
			super();

			const isTouch = new ObservableValue(false);
			this.event.onPrepare((inputType) => isTouch.set(inputType === "Touch"));

			// in Edit mode it would pick whatever lies behind the button
			const notEditing = this.event.addObservable(tool.editing.fReadonlyCreateBased((editing) => !editing));
			this.parent(mainScreen.right.push("+")) //
				.subscribeVisibilityFrom({ main: this.enabledState, isTouch, notEditing })
				.addButtonAction(() => tool.addPoint(tool.targetPointPosition));
			const hasPoints = new ObservableValue(false);
			this.parent(mainScreen.right.push("Undo Point")) //
				.subscribeVisibilityFrom({ main: this.enabledState, isTouch, hasPoints })
				.addButtonAction(() => tool.undoLastPoint());
			// the build tool's rotate colour
			this.parent(mainScreen.right.push("Rotate"))
				.subscribeVisibilityFrom({ main: this.enabledState, isTouch, hasPoints })
				.subscribeToAction(tool.rotateAction)
				.with((c) => (c.instance.BackgroundColor3 = Color3.fromRGB(81, 162, 0)));
			const possibleShape = new ObservableValue(false);
			this.parent(mainScreen.right.push("Confirm")) //
				.subscribeVisibilityFrom({ main: this.enabledState, isTouch, possibleShape })
				.addButtonAction(() => tool.placeTheShape());

			tool.pointsChange.Connect(() => {
				const pointCount = tool.placedPoints.get().size();
				hasPoints.set(pointCount !== 0);
				possibleShape.set(pointCount >= tool.shape.get().minPoints);
			});
		}
	}

	@injectable
	export class ShapeToolScene extends Component {
		readonly tool;

		constructor(@inject tool: ShapeTool, @inject mainScreen: MainScreenLayout, @inject di: DIContainer) {
			super();
			this.tool = tool;

			this.parent(di.resolveForeignClass(TouchButtons));
			this.parent(new PointsWindow(tool.editor, tool.targetPlot, di.resolve<WindowPositionController>()));

			{
				const blockList = di.resolve<BlockList>();
				const inventory = this.parentGui(
					mainScreen.registerLeft<BlockSelectionControlDefinition>("CuratedInventory"),
				);
				// all in one list at the top, without the build menu's categories, since the roster is small; the menu
				// matches its selection by object, so these copies are the ones handed back to it
				const menuBlocks = new Map<BlockId, Block>();
				for (const curated of curatedBlocks) {
					const block = blockList.blocks[curated.id]!;
					menuBlocks.set(curated.id, {
						...block,
						displayName: curated.displayName ?? block.displayName,
						category: [],
					});
				}
				const menu = this.parent(
					di.resolveForeignClass(BlockSelectionControl, [
						inventory.instance,
						curatedBlocks.map((c) => menuBlocks.get(c.id)!),
					]),
				);

				const showSelected = () => {
					const block = menuBlocks.get(tool.selectedBlock.get().id)!;
					const category = menu.selectedCategory.get();
					if (category[category.size() - 1] !== block.category[block.category.size() - 1]) {
						menu.selectedCategory.set(block.category);
					}

					menu.selectedBlock.set(block);
				};
				this.event.subscribeObservable(tool.selectedBlock, showSelected, true);

				menu.pipette.onStart.Connect(() => tool.controller.disable());
				menu.pipette.onEnd.Connect(() => {
					// to not place a point
					task.wait();
					tool.controller.enable();
				});
				this.event.subscribeObservable(menu.selectedBlock, (block) => {
					const curated = block && curatedBlocks.find((c) => c.id === block.id);
					// the tool always builds with something, so a cleared selection shows the current block again
					if (!curated) return showSelected();

					tool.selectedBlock.set(curated);
				});
			}

			{
				const newToggle = (name: string, value: ObservableValue<boolean>) => {
					const { control, toggle } = createToolToggle(name, value);
					toggle.value.subscribe((v) => this.tool.updateView());

					return control;
				};

				// two rows: one of all five reaches under the second row of the top right buttons
				const topLayer = this.parentGui(mainScreen.top.push());
				topLayer.parentGui(newToggle("Manual Winding", tool.manualWinding));
				topLayer.parentGui(newToggle("Flip Normal", tool.flippedNormal));
				const secondLayer = this.parentGui(mainScreen.top.push());
				const precision = secondLayer.parentGui(newToggle("Precision mode", tool.precisionMode));
				secondLayer.parentGui(newToggle("Seal Folds", tool.sealFolds));
				secondLayer.parentGui(newToggle("Wireframe", tool.wireframe));
				const adding = secondLayer.parentGui(newToggle("Pick Several", tool.editor.adding));
				this.event.subscribeObservable(
					tool.editing,
					(editing) => {
						precision.setVisibleAndEnabled(!editing);
						adding.setVisibleAndEnabled(editing);
					},
					true,
				);
			}
		}
	}
}

namespace PlaceController {
	abstract class Controller extends Component {
		protected readonly tool: ShapeTool;
		constructor(state: ShapeTool, di: DIContainer) {
			super();
			this.tool = state;

			this.onDisable(() => state.hideEverything());

			this.event.subscribe(RunService.PreRender, () => {
				if (Interface.isCursorOnVisibleGui()) return;
				state.updateTargetPoint();
			});
		}
	}
	@injectable
	class Desktop extends Controller {
		constructor(@inject state: ShapeTool, @inject di: DIContainer) {
			super(state, di);

			this.event.subInput((ih) => {
				ih.onMouse1Up(() => {
					if (Interface.isCursorOnVisibleGui()) return;
					this.tool.addPoint(this.tool.targetPointPosition);
				}, false);

				ih.onMouse3Down(() => this.pick(), false);

				let rightDownAt: number | undefined;
				ih.onMouse2Down(() => (rightDownAt = os.clock()), false);
				ih.onMouse2Up(() => {
					// held, it turned the camera
					const clicked = rightDownAt !== undefined && os.clock() - rightDownAt < rightClickTime;
					rightDownAt = undefined;
					if (!clicked || this.tool.editing.get() || Interface.isCursorOnVisibleGui()) return;

					this.tool.addPoint(this.tool.targetPointPosition, true);
				}, false);
			});
			const keybinds = di.resolve<Keybinds>();
			const on = (definition: KeybindDefinition, func: () => void) =>
				this.event.subscribeRegistration(() =>
					keybinds.fromDefinition(definition).onDown(() => {
						func();
						return "Pass";
					}),
				);
			on(shapeKeybinds.addPoint, () => this.tool.addPoint(this.tool.targetPointPosition));
			on(shapeKeybinds.undoPoint, () => {
				if (!this.tool.editing.get()) this.tool.undoLastPoint();
			});
			on(shapeKeybinds.winding, () => this.tool.manualWinding.toggle());
			on(shapeKeybinds.flip, () => this.tool.flippedNormal.toggle());
			// D-pad Up rotates, as in the build tool, so alignment cycles on one button
			on(shapeKeybinds.alignment, () => {
				const align = this.tool.alignment;
				align.set(alignmentCycle[(alignmentCycle.indexOf(align.get()) + 1) % alignmentCycle.size()]);
			});
			this.event.subscribeRegistration(() =>
				keybinds.fromDefinition(shapeKeybinds.pick).onDown(() => {
					// ignore freecam's shift+p shortcut
					if (!InputController.isShiftPressed()) this.pick();
					return "Pass";
				}),
			);
		}

		protected pick() {
			this.tool.pickBlock();
			this.tool.hideEverything();
		}
	}
	@injectable
	export class Touch extends Controller {
		// what the last tap in the world hit, if anything, and its ray
		target: { readonly hit: CursorHit | undefined; readonly ray: Ray } | undefined;

		constructor(@inject state: ShapeTool, @inject di: DIContainer) {
			super(state, di);

			this.event.subInput((ih) => {
				ih.onTouchTap(() => {
					if (Interface.isCursorOnVisibleGui()) return;

					this.target = { hit: castCursor("world"), ray: getCursorRay() };
					if (this.tool.editing.get()) this.tool.editor.click();
				}, false);
			});
		}
	}
	@injectable
	class Gamepad extends Desktop {
		constructor(@inject state: ShapeTool, @inject di: DIContainer) {
			super(state, di);
			initHandleCursor(this, di.resolve<Keybinds>(), () => state.editing.get());
		}

		protected override pick() {
			this.tool.pickBlock();
			this.tool.updateTargetPoint();
		}
	}

	export function create(tool: ShapeTool, di: DIContainer) {
		di = di.beginScope((di) => di.registerSingletonValue(tool));

		return ClientComponentChild.createOnceBasedOnInputType<Controller>({
			Desktop: () => di.resolveForeignClass(Desktop),
			Touch: () => di.resolveForeignClass(Touch),
			Gamepad: () => di.resolveForeignClass(Gamepad),
		});
	}
}

// the points are highlighted apart from the shape so they can have their own color
const pointParent = Element.create(
	"Model",
	{ Name: "PolygonPoints", Parent: Workspace },
	{ highlight: BlockGhoster.createHighlight({ FillColor: allowedColor }) },
);
// from the player's settings, kept by ShapeTool
let pointSize = 0.25;
let pointColor = allowedColor;
let handleTransparency = 0;

// helper for creating a target
const makeTargetBall = (target: Vector3 | undefined, name = "shapedot") => {
	// fixme: should be a Studio asset
	const part = new Instance("Part");
	part.Shape = Enum.PartType.Ball;
	part.Size = Vector3.one.mul(pointSize);
	part.Anchored = true;
	part.CanCollide = false;
	part.CanQuery = false;
	part.CanTouch = false;

	const partModel = partsToModel([part]);
	partModel.PrimaryPart = part;
	partModel.Parent = pointParent;
	pointParent.highlight.Adornee = undefined;
	pointParent.highlight.Adornee = pointParent;
	partModel.Name = name;
	if (target) partModel.PivotTo(new CFrame(target));
	return partModel;
};

const MoveHandlesHelper = ReplicatedStorage.Assets.Helpers.EditHandles.Move;
type HandleDef = typeof MoveHandlesHelper;
type ModelHandleDef = Omit<HandleDef, keyof Instance> & Model;

const forEachHandle = (handles: HandleDef | ModelHandleDef, func: (handle: Handles) => void) => {
	func(handles.XHandles);
	func(handles.YHandles);
	func(handles.ZHandles);
};

const updateBallSize = (thisPos: Vector3, thisDot: Model, otherPositions: Vector3[]) => {
	const defaultSize = pointSize;
	const minSize = 0.05;

	// Find closest distance
	let closestDist = math.huge;
	for (const otherPos of otherPositions) {
		if (otherPos === thisPos) continue;

		const dist = thisPos.sub(otherPos).Magnitude;
		if (dist < closestDist) closestDist = dist;
	}

	let size = defaultSize;
	if (closestDist < defaultSize) {
		size = math.max(closestDist, minSize);
	}

	// PrimaryPart will always exist if the part exists
	thisDot.PrimaryPart!.Size = Vector3.one.mul(size);
};

const formatVecForFloatingText = (vec: Vector3, positive: boolean = true): string => {
	const format = (num: number): string => {
		const str = Strings.prettyNumber(num, 0.01);
		if (num > 0 && positive) return `+${str}`;

		return `${str}`;
	};

	return `${format(vec.X)}, ${format(vec.Y)}, ${format(vec.Z)}`;
};

class HandleMovementController extends Component {
	constructor(
		handle: Handles,
		grab: () => void,
		update: (delta: Vector3, face: Enum.NormalId) => void,
		release: () => void,
	) {
		super();

		const findRayPlaneIntersection = (
			rayOrigin: Vector3,
			rayDirection: Vector3,
			planeOrigin: Vector3,
			planeNormal: Vector3,
		): Vector3 | undefined => {
			const denominator = rayDirection.Dot(planeNormal);
			if (math.abs(denominator) < 1e-6) {
				return undefined;
			}

			const rayToPlane = planeOrigin.sub(rayOrigin);
			const t = rayToPlane.Dot(planeNormal) / denominator;
			if (t < 0) {
				return undefined;
			}

			return rayOrigin.add(rayDirection.mul(t));
		};
		const calculateCursorDeltaVecOnPlane = (arrowPosition: Vector3, arrowDirection: Vector3): (() => Vector3) => {
			const startingMouseRay = getCursorRay();
			const mouseRay = startingMouseRay;

			const startingPosition = findRayPlaneIntersection(
				mouseRay.Origin,
				mouseRay.Direction,
				arrowPosition,
				mouseRay.Direction,
			);
			if (!startingPosition) return () => Vector3.zero;

			return () => {
				const mouseRay = getCursorRay();

				const point = findRayPlaneIntersection(
					mouseRay.Origin,
					mouseRay.Direction,
					startingPosition,
					startingMouseRay.Direction,
				);
				if (!point) return Vector3.zero;

				const diff = point.sub(startingPosition);
				const rotatedDiff = CFrame.lookAt(Vector3.zero, arrowDirection).PointToObjectSpace(diff);

				return arrowDirection.mul(-rotatedDiff.Z);
			};
		};

		let f: Enum.NormalId | undefined;
		let cu: (() => Vector3) | undefined;
		const upd = () => {
			if (!cu || !f) return;
			update(cu(), f);
		};
		this.event.subscribe(RunService.PostSimulation, upd);

		handle.MouseButton1Down.Connect((face) => {
			if (!handle.Adornee) return;

			grab();
			f = face;
			cu = calculateCursorDeltaVecOnPlane(
				handle.Adornee.Position,
				handle.Adornee.CFrame.VectorToWorldSpace(Vector3.FromNormalId(face)),
			);
		});
		followHandlePress(this.event, handle, () => {
			cu = undefined;
			f = undefined;
			release();
		});
	}
}

// #region ShapePoint
// #endregion

@injectable
export class ShapePoint extends Component {
	private readonly floatingText;
	private handlesEnabled = false;
	private dotHandle: Model;
	private handles: HandleDef;
	position: Vector3;

	private readonly plot: SharedPlot;

	constructor(
		initialPos: Vector3,
		grid: ReadonlyObservableValue<MoveGrid>,
		pointChange: () => void,
		dragged: { readonly grabbed: () => void; readonly released: () => void } | undefined,
		@inject plot: SharedPlot,
	) {
		super();

		this.position = initialPos;
		this.plot = plot;

		const dotPart = makeTargetBall(this.position);
		this.dotHandle = dotPart;

		const handles = MoveHandlesHelper.Clone();
		handles.Parent = Interface.getPlayerGui();
		ComponentInstance.init(this, handles);
		this.handles = handles;

		this.floatingText = this.parent(FloatingText.create(dotPart));
		this.event.subscribeObservable(
			this.event.readonlyObservableFromInstanceParam(dotPart.PrimaryPart!, "Position"),
			() => this.updateFloatingText(),
		);

		let dragStartPos = this.position;
		const update = (delta: Vector3) => {
			delta = grid.get().constrain(new CFrame(dragStartPos), delta);

			const position = dragStartPos.add(delta);
			// called every frame of a drag, and what follows redraws every shape on the point
			if (position === this.position) return;

			this.position = position;
			this.dotHandle.PivotTo(new CFrame(this.position));
			pointChange();

			this.updateFloatingText();
		};
		this.updateFloatingText();

		let currentMovement: Vector3 | undefined;
		const updateFromCurrentMovement = () => {
			if (!currentMovement) return;
			update(currentMovement);
		};

		this.event.subscribeObservable(grid, updateFromCurrentMovement);

		let letGo: (() => void) | undefined;
		const grabCamera = () => {
			LocalPlayer.getPlayerModule().GetControls().Disable();
			letGo ??= PerspectiveService.holdCamera();
		};
		const releaseCamera = () => {
			LocalPlayer.getPlayerModule().GetControls().Enable();
			letGo?.();
			letGo = undefined;
		};
		this.onDisable(releaseCamera);

		forEachHandle(handles, (axis) => {
			axis.Visible = false;
			axis.Transparency = handleTransparency;
			axis.Adornee = dotPart.PrimaryPart!;

			this.event.subscribeObservable(
				this.event.readonlyObservableFromInstanceParam(axis, "Visible"),
				(visible) => {
					if (!visible) releaseCamera();
				},
			);
			// disable camera on drag
			this.event.subscribeRegistration(() => {
				if (InputController.inputType.get() !== "Touch") {
					return;
				}

				return [axis.MouseButton1Down.Connect(grabCamera), axis.MouseButton1Up.Connect(releaseCamera)];
			});
			this.event.subInput((ih) => {
				ih.onInputEnded((b) => {
					if (b.UserInputType !== Enum.UserInputType.Touch) return;
					releaseCamera();
				});
			});

			// movement controller
			this.parent(
				new HandleMovementController(
					axis,
					() => dragged?.grabbed(),
					(delta, face) => {
						if (!currentMovement) dragStartPos = this.position;

						currentMovement = delta;
						updateFromCurrentMovement();
					},
					() => {
						currentMovement = undefined;

						this.position = BB.fromModel(this.dotHandle).center.Position;
						dragStartPos = this.position;
						pointChange();
						dragged?.released();
					},
				),
			);
		});

		// Handle cleanup
		this.onDestroy(() => {
			dotPart.Destroy();
		});
	}

	private updateFloatingText() {
		const plot = this.plot;

		const pp = this.dotHandle.PrimaryPart!; // its not that funny... heh
		this.floatingText.instance.text.Visible = false;
		this.floatingText.subtext?.set(formatVecForFloatingText(plot.origin.PointToObjectSpace(pp.Position), false));
		const inst = this.floatingText.instance;
		inst.text.Visible = this.handlesEnabled;
		if (inst.subtext) inst.subtext.Visible = this.handlesEnabled;
	}
	setHandlesEnabled(enabled: boolean) {
		// Skip if already right state
		if (this.handlesEnabled === enabled) return;

		forEachHandle(this.handles, (axis) => {
			axis.Visible = enabled;
		});
		this.handlesEnabled = enabled;
		this.updateFloatingText();
	}
	setHandleTransparency(transparency: number) {
		forEachHandle(this.handles, (axis) => {
			axis.Transparency = transparency;
		});
	}
	updateDotSize(otherPositions: Vector3[]) {
		if (!this.dotHandle) return;

		updateBallSize(this.position, this.dotHandle, otherPositions);
	}
}

const alignOffset = ShapeGeometry.alignOffset;

const epsilon = 1e-8;

type ShapePieceKind = "wedge" | "block";

type PieceFit = "wedge" | "line";

interface CuratedBlock {
	readonly id: BlockId;
	readonly fits: PieceFit;
	readonly displayName?: string;
	// placed instead of the wedges for the rectangular parts of a polygon
	readonly rectangle?: BlockId;
	// turns the shape part so its long axis runs along the line; pieces lie along Z
	readonly lineTurn?: CFrame;
	// stretched along the line at its own thickness; the line's length also goes in its settings
	readonly configured?: (length: number, thickness: number, color: Color3) => PlacedBlockConfig;
	// a configured block longer than this stops short, starting from the first point
	readonly maxLength?: number;
	// copies laid end to end at their own thickness, stretched just enough to end on the points
	readonly tiled?: boolean;
	// tiled, but each copy scaled to the line's thickness and about as long as it is thick
	readonly segmented?: boolean;
	// sized by its collision box, for blocks whose first visible part is only a piece of them
	readonly wholeBlock?: boolean;
}

// rope and cylinder run along their Y axis
const yAlongLine = CFrame.Angles(math.pi / 2, 0, 0);
// the shaft's union runs along its X axis
const xAlongLine = CFrame.Angles(0, math.pi / 2, 0);

// clamped to RopeBlocks' input ranges, which only the settings menu enforces
const ropeMaxLength = 50;
const ropeConfig = (length: number, thickness: number, color: Color3): PlacedBlockConfig =>
	({
		length: { type: "number", config: math.clamp(length, 0, ropeMaxLength) },
		thickness: { type: "number", config: math.clamp(thickness, 0.01, 10) },
		color: { type: "color", config: color },
	}) as PlacedBlockConfig;

const curatedBlocks: readonly CuratedBlock[] = [
	{ id: "wedge1x1", fits: "wedge", rectangle: "block" },
	{ id: "wedgewing1x1", fits: "wedge", displayName: "Wing", rectangle: "wing1x1" },
	{ id: "block", fits: "line" },
	{ id: "cylinder1x1", fits: "line", lineTurn: yAlongLine },
	{ id: "rope", fits: "line", lineTurn: yAlongLine, configured: ropeConfig, maxLength: ropeMaxLength },
	{ id: "baselessrope", fits: "line", lineTurn: yAlongLine, configured: ropeConfig, maxLength: ropeMaxLength },
	// raycast through the meshes: the tube and truss 2 are open along Y; trusses 1 and 3 are alike on every axis
	{ id: "hollowcylinder", fits: "line", lineTurn: yAlongLine },
	{ id: "rigidtube", fits: "line", lineTurn: yAlongLine, segmented: true },
	{ id: "flextube", fits: "line", lineTurn: yAlongLine, segmented: true },
	{ id: "scalabletruss1", fits: "line", lineTurn: yAlongLine },
	{ id: "scalabletruss2", fits: "line", lineTurn: yAlongLine },
	{ id: "scalabletruss3", fits: "line", lineTurn: yAlongLine },
	{ id: "chain", fits: "line", lineTurn: yAlongLine, tiled: true },
	{ id: "shaft", fits: "line", lineTurn: xAlongLine },
	// the suspension's plates face along Y; both joints' weld faces along Z
	{ id: "suspensionblock", fits: "line", lineTurn: yAlongLine, wholeBlock: true },
	{ id: "driveshaft", fits: "line", displayName: "Universal Joint", wholeBlock: true },
	{ id: "ballinsocket", fits: "line", displayName: "Ball Joint", wholeBlock: true },
];
const defaultCuratedBlocks: { readonly [k in PieceFit]: CuratedBlock } = {
	wedge: curatedBlocks[0],
	line: curatedBlocks[2],
};

const shapePartOf = (model: BlockModel): BasePart =>
	(model.GetChildren().find(PartGeometry.isShapePart) as BasePart | undefined) ?? model.PrimaryPart!;

interface ShapePiece {
	readonly kind: ShapePieceKind;
	readonly cframe: CFrame;
	readonly size: Vector3;
	readonly whole?: boolean;
}

interface ShapeResult {
	readonly pieces: readonly ShapePiece[];
	readonly normal: CFrame;
	readonly normalScale: number;
	readonly warning?: string;
}

interface ShapeDefinition {
	readonly displayName: string;
	readonly keybind: KeybindDefinition;
	readonly fits: PieceFit;
	readonly minPoints: number;
	// undefined for shapes finished by hand
	readonly maxPoints?: number;
	readonly build: (tool: ShapeTool, points: readonly Vector3[]) => ShapeResult | undefined;
}

const wedgePieces = (wedges: readonly PlatePiece[]): ShapePiece[] =>
	wedges.map((w) => ({ kind: "wedge", cframe: w.cframe, size: w.size, whole: w.whole }));

const triangleShape: ShapeDefinition = {
	displayName: "Triangle",
	keybind: Keybinds.registerDefinition("polygon_shape_triangle", ["Shape Tool", "Triangle"], []),
	fits: "wedge",
	minPoints: 3,
	maxPoints: 3,
	build: (tool, [p1, p2, p3]) => {
		const data = tool.getBestTriangleWedges(p1, p2, p3);
		if (!data) return;

		return {
			pieces: wedgePieces(data.wedges),
			normal: data.normal,
			normalScale: p1.sub(p3).Cross(p2.sub(p3)).Magnitude / 8,
		};
	},
};

const lineShape: ShapeDefinition = {
	displayName: "Line",
	keybind: Keybinds.registerDefinition("polygon_shape_line", ["Shape Tool", "Line"], []),
	fits: "line",
	minPoints: 2,
	maxPoints: 2,
	build: (tool, [p1, p2]) => tool.getLine(p1, p2),
};

const polygonShape: ShapeDefinition = {
	displayName: "Polygon",
	keybind: Keybinds.registerDefinition("polygon_shape_polygon", ["Shape Tool", "Polygon"], []),
	fits: "wedge",
	minPoints: 3,
	build: (tool, points) => tool.getPolygon(points),
};

const shapes: readonly ShapeDefinition[] = [triangleShape, lineShape, polygonShape];

const shapeForPointCount = (count: number): ShapeDefinition | undefined => {
	if (count === 2) return lineShape;
	if (count === 3) return triangleShape;
	if (count > 3) return polygonShape;
};

const flattenWarnDistance = 0.01;
// |cos| of a corner angle below this counts as a right angle (about 0.006°)
const rightAngleTolerance = 1e-4;
const isRightCorner = (points: readonly Vector3[], i: number): boolean => {
	const count = points.size();
	const p = points[i];
	const prev = points[(i + count - 1) % count];
	const nextPoint = points[(i + 1) % count];
	return math.abs(p.sub(prev).Unit.Dot(nextPoint.sub(p).Unit)) < rightAngleTolerance;
};

const rotateKey = Keybinds.registerDefinition("polygon_rotate", ["Shape Tool", "Rotate"], [["R"], ["DPadUp"]]);

// #region Tool
// #endregion

/** A tool for creating triangles, lines and polygons */
@injectable
export class ShapeTool extends ToolBase {
	readonly selectedMaterial = new ObservableValue<GameMaterialId>(GameMaterials.plastic);
	readonly selectedColor = new ObservableValue<Color4>({ color: Colors.white, alpha: 1 });

	readonly alignment = new ObservableValue<ShapeAlignment>("center");
	readonly flippedNormal = new ObservableValue<boolean>(false);
	readonly manualWinding = new ObservableValue<boolean>(false); // if the normal is based on the shape's winding, or always faces the user
	readonly precisionMode = new ObservableValue<boolean>(false); // lets the user move the points
	/** Puts a cylinder along every edge where two plates meet at an angle, closing the gap on its outside */
	readonly sealFolds = new ObservableValue<boolean>(false);
	/** Picks and moves the points of placed shapes instead of placing new ones */
	readonly editing = new ObservableValue<boolean>(false);
	/** Shows the points and edges of every placed shape */
	readonly wireframe = new ObservableValue<boolean>(false);
	/** The plot axes along which a new or moved point stays level with the one before */
	private readonly locks = {
		x: new ObservableValue(false),
		y: new ObservableValue(false),
		z: new ObservableValue(false),
	};
	readonly editor: ShapeEditor;
	/** Placing triangle after triangle, each on an edge of the last, until cancelled */
	private extending = false;
	/** Whether the last point was placed to go on from the shape it completes */
	private goingOn = false;
	/** Whether the shape being drawn goes on from one that was, rather than from an extended edge: it ends with a plain click */
	private wentOn = false;
	private lastTriangle?: readonly [Vector3, Vector3, Vector3];

	private readonly moveGrid = new ObservableValue(MoveGrid.def);
	private readonly shapeThickness = new ObservableValue<number>(0.5);

	readonly shape = new ObservableValue<ShapeDefinition>(triangleShape);
	readonly selectedBlock = new ObservableValue<CuratedBlock>(defaultCuratedBlocks.wedge);
	private orientation = 0; // index into the shape's possible orientations, best first; reset by each new shape
	readonly rotateAction;
	readonly placedPoints = new ObservableValue<ShapePoint[]>([]);
	private finishedShape?: ShapeDefinition; // closed by clicking the first point in precision mode, waiting for Confirm
	private targetPoint: Model | undefined = undefined;
	private hoveredRim?: LoftEnd;
	private readonly rimMark = this.createRimMark();
	targetPointPosition: Vector3 | undefined = undefined;

	private currentViewMode = 0;
	private shapeView: Model | undefined = undefined; // preview of the shape being placed
	private readonly normalIndicator: Part;
	// fixme: should be a Studio asset
	private readonly centerlineGuide = Element.create("Part", {
		Name: "centerline",
		Material: Enum.Material.SmoothPlastic,
		Transparency: 0.6,
		CanCollide: false,
		CanQuery: false,
		CanTouch: false,
		Anchored: true,
	});
	private guideShown?: {
		readonly from: Vector3;
		readonly to: Vector3;
		readonly size: number;
		readonly color: Color3;
	};

	readonly pointsChange = new Signal();

	readonly controller;
	private readonly plot;
	private readonly building;
	readonly currentMode = this.parent(new ComponentChild(true));

	constructor(
		@inject readonly mode: BuildingMode,
		@inject private readonly blockList: BlockList,
		@inject private readonly actionController: ActionController,
		@inject readonly mainScreen: MainScreenLayout,
		@inject readonly di: DIContainer,
		@inject keybinds: Keybinds,
		@inject theme: Theme,
		@inject private readonly playerData: PlayerDataStorage,
	) {
		super(mode);

		// the shape preview shares its highlight with the other tools, so its transparency is only swapped in here
		const ghostFillTransparency = BlockGhoster.parent.highlight.FillTransparency;
		let fillTransparency = ghostFillTransparency;
		this.onEnable(() => (BlockGhoster.parent.highlight.FillTransparency = fillTransparency));
		this.onDisable(() => (BlockGhoster.parent.highlight.FillTransparency = ghostFillTransparency));
		this.event.subscribeObservable(
			playerData.config,
			(config) => {
				const look = config.visuals.polygon;
				pointSize = look.pointSize;
				pointColor = look.point.color;
				pointParent.highlight.FillColor = pointColor;
				pointParent.highlight.FillTransparency = 1 - look.point.alpha;

				handleTransparency = look.handleTransparency;
				for (const point of this.placedPoints.get()) point.setHandleTransparency(handleTransparency);

				fillTransparency = look.fillTransparency;
				if (this.isEnabled()) BlockGhoster.parent.highlight.FillTransparency = fillTransparency;

				if (this.targetPoint && this.targetPointPosition) {
					const positions = this.placedPoints.get().map((p) => p.position);
					updateBallSize(this.targetPointPosition, this.targetPoint, [
						...positions,
						this.targetPointPosition,
					]);
				}
				this.updateView();
			},
			true,
		);

		this.rotateAction = this.parent(
			new Action(() => {
				this.orientation++;
				this.updateView();
			}),
		);
		this.rotateAction.initKeybind(keybinds.fromDefinition(rotateKey));

		// fixme: should be a Studio asset (normal part and its Highlight)
		const normalPart = Element.create("Part", {
			Size: new Vector3(0.1, 0.1, 3),
			Color: Colors.black,
			Material: Enum.Material.SmoothPlastic,
			CanCollide: false,
			CanQuery: false,
			CanTouch: false,
			Transparency: 0,
			Anchored: true,
		});
		Element.create("Highlight", {
			FillColor: Color3.fromRGB(166, 48, 48),
			FillTransparency: 0,
			OutlineTransparency: 1,
			DepthMode: Enum.HighlightDepthMode.Occluded,
			Adornee: normalPart,
			Parent: normalPart,
		});
		this.normalIndicator = normalPart;
		this.onDestroy(() => {
			this.rimMark.holder.Destroy();
		});
		this.onDisable(() => this.showGuide(undefined));

		this.building = di.resolve<ClientBuilding>();
		this.plot = this.targetPlot;
		this.editor = this.parent(new ShapeEditor(this, this.plot, this.building, this.actionController));
		this.editing.subscribe(() => this.hideEverything());
		this.parent(
			new ShapeWireframe(
				this,
				this.plot,
				this.wireframe,
				playerData.config.createBased((c) => c.visuals.polygon),
			),
		);

		this.parent(di.resolveForeignClass(Scene.ShapeToolScene));
		this.controller = this.parent(new Component());
		this.controller.onEnable(() => this.currentMode.set(PlaceController.create(this, di)));
		this.controller.onDisable(() => this.currentMode.set(undefined));
		this.controller.onEnabledStateChange((enabled) => {
			const gridUI = Instances.waitForChild<Frame>(
				Interface.getPlayerGui(),
				"Grid Floating",
				"Grid",
				"Content",
				"ShapeThickness",
			);
			gridUI.Visible = enabled;
		});

		this.event.subscribeObservable(this.mode.moveGrid, (grid) => this.moveGrid.set(MoveGrid.normal(grid)), true);
		this.event.subscribeObservable(this.mode.shapeThickness, (thickness) => {
			this.shapeThickness.set(thickness);
			this.updateView();
		});
		this.event.subscribeObservable(this.mirrorMode, () => this.updateView());
		// re-bind on CurrentCamera change, since a freecam switch reassigns it
		let cameraCFrameSub: SignalConnection | undefined;
		this.onDisable(() => cameraCFrameSub?.Disconnect());
		this.event.subscribeObservable(
			this.event.readonlyObservableFromInstanceParam(Workspace, "CurrentCamera"),
			(camera) => {
				cameraCFrameSub?.Disconnect();
				cameraCFrameSub = camera?.GetPropertyChangedSignal("CFrame").Connect(() => this.updateView());
			},
			true,
		);

		this.currentMode.childSet.Connect((mode) => {
			if (!this.isEnabled() || !this.controller.isEnabled()) return;
			if (mode) return;

			this.currentMode.set(PlaceController.create(this, di));
		});

		const actions = {
			setAlignmentTop: this.parent(new Action(() => this.setAlignment("top"))),
			setAlignmentCenter: this.parent(new Action(() => this.setAlignment("center"))),
			setAlignmentBottom: this.parent(new Action(() => this.setAlignment("bottom"))),
		};

		const noController = new ObservableValue(true);
		this.onEnabledStateChange((enabled) => {
			noController.set(enabled);
			if (enabled) {
				this.moveGrid.set(MoveGrid.normal(this.mode.moveGrid.get()));
				this.shapeThickness.set(this.mode.shapeThickness.get());
			} else {
				this.hideEverything();
			}
		});

		actions.setAlignmentTop.subCanExecuteFrom({ noController });
		actions.setAlignmentCenter.subCanExecuteFrom({ noController });
		actions.setAlignmentBottom.subCanExecuteFrom({ noController });
		actions.setAlignmentTop.initKeybind(keybinds.fromDefinition(shapeKeybinds.alignTop));
		actions.setAlignmentCenter.initKeybind(keybinds.fromDefinition(shapeKeybinds.alignCenter));
		actions.setAlignmentBottom.initKeybind(keybinds.fromDefinition(shapeKeybinds.alignBottom));

		{
			const cancel = this.parent(
				new Action(() => {
					// extending started from Edit, so ending it goes back there
					const extending = this.extending && !this.wentOn;
					this.hideEverything();
					if (extending) this.editing.set(true);
				}),
			);
			const confirm = this.parent(new Action(() => this.placeTheShape()));
			cancel.initKeybind(keybinds.fromDefinition(shapeKeybinds.cancel));
			confirm.initKeybind(keybinds.fromDefinition(shapeKeybinds.confirm));

			const layer = this.parentGui(mainScreen.bottom.push());

			layer
				.addButton("Cancel", undefined, "buttonNegative") //
				.subscribeToAction(cancel);
			layer
				.addButton("Undo Point", undefined) //
				.addButtonAction(() => this.undoLastPoint());
			const confirmButton = layer
				.addButton("Confirm", undefined, "buttonPositive") //
				.subscribeToAction(confirm);

			const check = () => {
				const controller = noController.get();
				const pointCount = this.placedPoints.get().size();
				const complete = pointCount >= (this.finishedShape ?? this.shape.get()).minPoints;
				confirmButton.setVisibleAndEnabled(complete);
				layer.setVisibleAndEnabled(controller && pointCount !== 0);
				confirm.canExecute.and("complete", controller && complete);
				cancel.canExecute.and("hasPoints", controller && pointCount !== 0);
			};
			noController.subscribe((nc) => check());
			this.pointsChange.Connect(check);
			this.precisionMode.changed.Connect(check);
		}

		{
			const layer = this.parentGui(mainScreen.bottom.push());
			const show = () => layer.setVisibleAndEnabled(noController.get() && this.editing.get());
			noController.subscribe(show);
			this.event.subscribeObservable(this.editing, show, true);

			const add = (name: string, keybind: KeybindDefinition, func: () => void) => {
				const action = this.parent(new Action(func));
				action.subCanExecuteFrom({ noController, editing: this.editing });
				action.initKeybind(keybinds.fromDefinition(keybind));
				return layer.addButton(name).initializeSimpleTransform("BackgroundColor3").subscribeToAction(action);
			};
			add("Extend", shapeKeybinds.extend, () => this.editor.extend());
			add("Fill", shapeKeybinds.fill, () => this.editor.fill());
			add("Flatten", shapeKeybinds.flatten, () => this.editor.flatten());
			const project = add("Project", shapeKeybinds.project, () => {
				if (!this.editor.selected.get().isEmpty()) this.editor.projecting.toggle();
			});
			this.event.subscribeObservable(
				this.editor.projecting,
				(on) => project.overlayValue("BackgroundColor3", theme.get(on ? "buttonActive" : "buttonNormal")),
				true,
			);
		}

		{
			const layer = this.parentGui(mainScreen.bottom.push());
			const show = () => layer.setVisibleAndEnabled(noController.get() && !this.editing.get());
			noController.subscribe(show);
			this.event.subscribeObservable(this.editing, show, true);

			const buttons = {
				top: layer
					.addButton("Align Top")
					.initializeSimpleTransform("BackgroundColor3")
					.subscribeToAction(actions.setAlignmentTop),
				center: layer
					.addButton("Align Center")
					.initializeSimpleTransform("BackgroundColor3")
					.subscribeToAction(actions.setAlignmentCenter),
				bottom: layer
					.addButton("Align Bottom")
					.initializeSimpleTransform("BackgroundColor3")
					.subscribeToAction(actions.setAlignmentBottom),
			};
			this.event.subscribeObservable(
				this.alignment,
				(alignment) => {
					for (const [key, button] of pairs(buttons)) {
						button.overlayValue(
							"BackgroundColor3",
							theme.get(alignment === key ? "buttonActive" : "buttonNormal"),
						);
					}
				},
				true,
			);
		}

		{
			const layer = this.parentGui(mainScreen.bottom.push());
			noController.subscribe((nc) => layer.setVisibleAndEnabled(nc));

			const buttons = shapes.map((shape) => {
				const selectShape = this.parent(
					new Action(() => {
						this.editing.set(false);
						this.shape.set(shape);
					}),
				);
				selectShape.subCanExecuteFrom({ noController });
				selectShape.initKeybind(keybinds.fromDefinition(shape.keybind));

				return layer
					.addButton(shape.displayName)
					.initializeSimpleTransform("BackgroundColor3")
					.subscribeToAction(selectShape);
			});
			const editAction = this.parent(new Action(() => this.editing.toggle()));
			editAction.subCanExecuteFrom({ noController });
			editAction.initKeybind(keybinds.fromDefinition(shapeKeybinds.edit));
			const editButton = layer
				.addButton("Edit")
				.initializeSimpleTransform("BackgroundColor3")
				.subscribeToAction(editAction);

			// in this row, as one more would push the material button up beside the block list on a 4:3 screen
			for (const [name, lock, keybind] of [
				["Lock X", this.locks.x, shapeKeybinds.lockX],
				["Lock Y", this.locks.y, shapeKeybinds.lockY],
				["Lock Z", this.locks.z, shapeKeybinds.lockZ],
			] as const) {
				const action = this.parent(new Action(() => lock.toggle()));
				action.subCanExecuteFrom({ noController });
				action.initKeybind(keybinds.fromDefinition(keybind));
				const button = layer
					.addButton(name)
					.initializeSimpleTransform("BackgroundColor3")
					.subscribeToAction(action);
				this.event.subscribeObservable(
					lock,
					(on) => button.overlayValue("BackgroundColor3", theme.get(on ? "buttonActive" : "buttonNormal")),
					true,
				);
			}

			const showMode = () => {
				const editing = this.editing.get();
				const color = (active: boolean) => theme.get(active ? "buttonActive" : "buttonNormal");
				for (let i = 0; i < shapes.size(); i++) {
					buttons[i].overlayValue("BackgroundColor3", color(!editing && shapes[i] === this.shape.get()));
				}
				editButton.overlayValue("BackgroundColor3", color(editing));
			};
			this.event.subscribeObservable(this.shape, showMode);
			this.event.subscribeObservable(this.editing, showMode, true);

			// unfinished points belong to the previous shape
			this.shape.subscribe(() => this.hideEverything());

			// the shape and the block have to agree: changing one moves the other to something that fits
			this.shape.subscribe((shape) => {
				if (this.selectedBlock.get().fits === shape.fits) return;
				this.selectedBlock.set(defaultCuratedBlocks[shape.fits]);
			});
			this.selectedBlock.subscribe((block) => {
				if (this.shape.get().fits === block.fits) return;
				this.shape.set(block.fits === "line" ? lineShape : triangleShape);
			});
		}

		{
			const layer = this.parentGui(mainScreen.bottom.push());
			noController.subscribe((nc) => layer.setVisibleAndEnabled(nc));

			const materialColorEditor = layer.parent(MaterialColorEditControl.autoCreate(true));
			materialColorEditor.autoSubscribe(this.selectedMaterial, this.selectedColor);

			this.selectedMaterial.subscribe((mat) => this.updateView());
			this.selectedColor.subscribe((color) => this.updateView());
		}
	}

	private setAlignment(alignment: ShapeAlignment) {
		this.alignment.set(alignment);
		this.updateView();
	}
	private isNearPoint(pos: Vector3, point: Vector3): boolean {
		const camera = PerspectiveService.camera();
		if (!camera) return pos.FuzzyEq(point, epsilon);

		return isWithinSnapDistance(camera, point, pos);
	}
	private isComplete(pointCount: number): boolean {
		if (this.finishedShape) return true;

		const max = this.shape.get().maxPoints;
		return max !== undefined && pointCount >= max;
	}
	private updatePlaceColor(shapePoints: readonly Vector3[], shape: ShapeDefinition) {
		const plot = this.plot.get();

		if (shapePoints.size() < shape.minPoints) {
			// not a shape yet - only the points themselves
			const canBePlaced = isAdmin() || shapePoints.all((p) => plot.bounds.isPointInside(p));
			BlockGhoster.setColor(canBePlaced ? allowedColor : forbiddenColor);
			pointParent.highlight.FillColor = canBePlaced ? pointColor : forbiddenColor;
			return;
		}

		if (!this.shapeView) return;
		// block by block, as the server checks them
		const ghosts = this.shapeView.GetChildren() as Model[];
		const canBePlaced = ghosts.all((ghost) =>
			BuildingManager.blockCanBePlacedAt(plot, { model: ghost }, ghost.GetPivot(), Vector3.one),
		);

		BlockGhoster.setColor(canBePlaced ? allowedColor : forbiddenColor);
		pointParent.highlight.FillColor = canBePlaced ? pointColor : forbiddenColor;
	}
	getBestTriangleWedges(v1: Vector3, v2: Vector3, v3: Vector3): TriangleSplit | undefined {
		const plot = this.plot.get();

		if (!v1 || !v2 || !v3) {
			$warn("Attempt to get invalid triangle");
			return;
		}

		const inBounds = (data: TriangleSplit) =>
			isAdmin() || data.wedges.all((w) => plot.bounds.isBBInside(new BB(w.cframe, w.size)));

		// get possible triangles and pick the best one
		const possible = ShapeGeometry.splitTriangle(
			v1,
			v2,
			v3,
			this.shapeThickness.get(),
			this.alignment.get(),
			this.manualWinding.get(),
			PerspectiveService.cameraPosition()!,
			this.flippedNormal.get(),
		);
		const chosen = ShapeGeometry.bestSplit(possible.filter(inBounds)) ?? possible[0];

		// cycling starts from the best option and then runs through the rest in order
		if (this.orientation === 0 || !chosen) return chosen;
		const ordered = [chosen, ...possible.filter((option) => option !== chosen)];
		return ordered[this.orientation % ordered.size()];
	}
	getLine(p1: Vector3, p2: Vector3): ShapeResult | undefined {
		const along = p2.sub(p1);
		const length = along.Magnitude;
		if (length < epsilon) return;

		const dir = along.div(length);
		const center = p1.add(p2).div(2);

		let facing = Vector3.yAxis.sub(dir.mul(dir.Y));
		if (facing.Magnitude < epsilon) {
			const toCamera = PerspectiveService.cameraPosition()!.sub(center);
			facing = toCamera.sub(dir.mul(toCamera.Dot(dir)));
			if (facing.Magnitude < epsilon) facing = Vector3.xAxis.sub(dir.mul(dir.X));
		}
		facing = facing.Unit;
		if (this.flippedNormal.get()) facing = facing.mul(-1);

		const thickness = this.shapeThickness.get();
		const offset = (thickness / 2) * alignOffset(this.alignment.get());
		const cframe = CFrame.fromMatrix(center.add(facing.mul(offset)), facing.Cross(dir), facing, dir).mul(
			CFrame.Angles(0, 0, (math.pi / 2) * (this.orientation % 2)),
		);

		return {
			pieces: [{ kind: "block", cframe, size: new Vector3(thickness, thickness, length) }],
			normal: CFrame.lookAt(center, center.add(facing), dir),
			normalScale: length / 8,
		};
	}
	private getRightQuad(
		flat: readonly Vector3[],
		centroid: Vector3,
		normalScale: number,
		warning: string | undefined,
	): ShapeResult | undefined {
		for (let i = 0; i < 4; i++) {
			if (!isRightCorner(flat, i) || !isRightCorner(flat, (i + 1) % 4)) continue;

			const [a, b, c, d] = [flat[i], flat[(i + 1) % 4], flat[(i + 2) % 4], flat[(i + 3) % 4]];
			const sideA = d.sub(a).Magnitude;
			const sideB = c.sub(b).Magnitude;
			const across = d.sub(a).Unit;
			const height = math.min(sideA, sideB);

			// listed in the outline's own order, so a manual winding faces the same way as the whole shape
			let leftover: [Vector3, Vector3, Vector3] | undefined;
			if (sideA - sideB > epsilon) leftover = [a.add(across.mul(height)), c, d];
			else if (sideB - sideA > epsilon) leftover = [d, b.add(across.mul(height)), c];

			// the facing, flip and alignment follow the triangle rules; a rectangle borrows its first three corners
			const data = leftover
				? this.getBestTriangleWedges(leftover[0], leftover[1], leftover[2])
				: this.getBestTriangleWedges(a, b, c);
			if (!data) return;

			const facing = data.normal.LookVector;
			const right = b.sub(a).Unit;
			const thickness = this.shapeThickness.get();
			const offset = (thickness / 2) * alignOffset(this.alignment.get());
			const center = a
				.add(b)
				.div(2)
				.add(across.mul(height / 2))
				.add(facing.mul(offset));

			const pieces: ShapePiece[] = [
				{
					kind: "block",
					cframe: CFrame.fromMatrix(center, right, facing, right.Cross(facing)),
					size: new Vector3(b.sub(a).Magnitude, thickness, height),
				},
			];
			if (leftover) for (const piece of wedgePieces(data.wedges)) pieces.push(piece);

			return { pieces, normal: data.normal.Rotation.add(centroid), normalScale, warning };
		}
	}
	private getRightAnglePanels(
		flat: readonly Vector3[],
		centroid: Vector3,
		planeNormal: Vector3,
		normalScale: number,
		warning: string | undefined,
	): ShapeResult | undefined {
		for (let i = 0; i < flat.size(); i++) {
			if (!isRightCorner(flat, i)) return;
		}

		// laid out along the outline's own edges, so every edge runs along an axis; u × v is the plane normal, which
		// keeps the outline's winding and so the ear clipper's triangles wound the way the outline was drawn
		const u = flat[1].sub(flat[0]).Unit;
		const v = planeNormal.Cross(u);
		const coords = flat.map((p) => {
			const fromCentroid = p.sub(centroid);
			return new Vector2(fromCentroid.Dot(u), fromCentroid.Dot(v));
		});

		const rectangles = PolygonGeometry.rectangles(coords);
		const triangles = PolygonGeometry.earClip(coords);
		if (!rectangles || !triangles) return;

		// the facing, flip and alignment follow the triangle rules, taken from one triangle of the outline
		const [i0, i1, i2] = triangles[0];
		const data = this.getBestTriangleWedges(flat[i0], flat[i1], flat[i2]);
		if (!data) return;

		const facing = data.normal.LookVector;
		const thickness = this.shapeThickness.get();
		const offset = (thickness / 2) * alignOffset(this.alignment.get());
		const pieces = rectangles.map((rectangle): ShapePiece => {
			const middle = rectangle.min.add(rectangle.max).div(2);
			const size = rectangle.max.sub(rectangle.min);
			const center = centroid.add(u.mul(middle.X)).add(v.mul(middle.Y)).add(facing.mul(offset));

			return {
				kind: "block",
				cframe: CFrame.fromMatrix(center, u, facing, u.Cross(facing)),
				size: new Vector3(size.X, thickness, size.Y),
			};
		});

		return { pieces, normal: data.normal.Rotation.add(centroid), normalScale, warning };
	}
	getPolygon(points: readonly Vector3[]): ShapeResult | undefined {
		// corners in a straight line with their neighbours can never be cut off as an ear
		const corners = points.filter((p, i) => {
			const prev = points[(i + points.size() - 1) % points.size()];
			const nextPoint = points[(i + 1) % points.size()];
			return p.sub(prev).Cross(nextPoint.sub(p)).Magnitude > epsilon;
		});
		if (corners.size() < 3) return;

		// Newell's method: a normal that stays stable for non-planar and concave outlines
		let newell = Vector3.zero;
		let centroid = Vector3.zero;
		for (let i = 0; i < corners.size(); i++) {
			const a = corners[i];
			const b = corners[(i + 1) % corners.size()];
			newell = newell.add(
				new Vector3((a.Y - b.Y) * (a.Z + b.Z), (a.Z - b.Z) * (a.X + b.X), (a.X - b.X) * (a.Y + b.Y)),
			);
			centroid = centroid.add(a);
		}
		centroid = centroid.div(corners.size());
		if (newell.Magnitude < epsilon) return;

		const planeNormal = newell.Unit;
		let maxOffset = 0;
		const flat = corners.map((p) => {
			const distance = p.sub(centroid).Dot(planeNormal);
			maxOffset = math.max(maxOffset, math.abs(distance));
			return p.sub(planeNormal.mul(distance));
		});
		const warning =
			maxOffset > flattenWarnDistance
				? `Points were flattened by up to ${Strings.prettyNumber(maxOffset, 0.01)} studs`
				: undefined;

		const reference = math.abs(planeNormal.Y) < 0.99 ? Vector3.yAxis : Vector3.xAxis;
		const u = reference.Cross(planeNormal).Unit;
		const v = planeNormal.Cross(u);
		const coords = flat.map((p) => {
			const fromCentroid = p.sub(centroid);
			return new Vector2(fromCentroid.Dot(u), fromCentroid.Dot(v));
		});
		if (PolygonGeometry.crossesItself(coords)) return;

		if (flat.size() === 4) {
			const quad = this.getRightQuad(flat, centroid, newell.Magnitude / 8, warning);
			if (quad) return quad;
		} else {
			const panels = this.getRightAnglePanels(flat, centroid, planeNormal, newell.Magnitude / 8, warning);
			if (panels) return panels;
		}

		const triangles = PolygonGeometry.earClip(coords);
		if (!triangles) return;

		const pieces: ShapePiece[] = [];
		let normal: CFrame | undefined;
		for (const [i0, i1, i2] of triangles) {
			const data = this.getBestTriangleWedges(flat[i0], flat[i1], flat[i2]);
			if (!data) continue;

			normal ??= data.normal.Rotation.add(centroid);
			for (const piece of wedgePieces(data.wedges)) pieces.push(piece);
		}
		if (!normal) return;

		return { pieces, normal, normalScale: newell.Magnitude / 8, warning };
	}
	updateView() {
		if (this.editing.get()) return;
		if (!this.targetPointPosition) return;

		const points = this.placedPoints.get();
		const complete = this.isComplete(points.size());

		const positions = points.map((p) => p.position);
		for (const point of points) point.updateDotSize(positions);

		// over the first point a click finishes what is drawn, so that is what is shown
		const finishing =
			!complete && points.size() >= 2 && this.isNearPoint(this.targetPointPosition, points[0].position);
		const shape = this.finishedShape ?? ((finishing && shapeForPointCount(points.size())) || this.shape.get());
		// a point is placed at the cursor, so until the cursor moves it would be counted twice
		const onLastPoint = !positions.isEmpty() && this.targetPointPosition.FuzzyEq(positions[positions.size() - 1]);
		const shapePoints = complete || finishing || onLastPoint ? positions : [...positions, this.targetPointPosition];

		if (shapePoints.size() < shape.minPoints) {
			if (points.size() === 1 && !onLastPoint) {
				this.updateLinePreview(points[0].position, this.targetPointPosition);
			}
		} else {
			const result = shape.build(this, shapePoints);
			const pieces = result?.pieces;
			const normal = result?.normal;

			if (result && normal) {
				const dir = normal.LookVector;
				this.normalIndicator.Size = new Vector3(0.1, 0.1, 3).mul(math.clamp(result.normalScale, 0.3, 1.5));
				this.normalIndicator.CFrame = normal.add(dir.mul(this.normalIndicator.Size.Z / 2));
				this.normalIndicator.Parent = Workspace; // NOTE: moving to the `Ghosts` folder (`BlockGhoster.parent`) will push out to `Workspace` anyway
			} else {
				if (this.normalIndicator.Parent) this.normalIndicator.Parent = undefined;
			}

			if (!pieces) {
				// no pieces -> no shape
				if (this.shapeView) {
					this.shapeView.Destroy();
					this.shapeView = undefined;
				}
				this.updatePlaceColor(shapePoints, shape);
				return;
			}

			this.renderGhosts(this.shapeRequests(shape, result));

			if (complete) {
				if (this.precisionMode.get()) {
					// enable handles
					for (const point of points) {
						point.setHandlesEnabled(true);
					}
				} else {
					// disable handles
					for (const point of points) {
						point.setHandlesEnabled(false);
					}

					// placeTheShape tears everything down, so the rest of this pass would run on stale state
					this.placeTheShape();
					return;
				}
			}
		}

		if (!complete) {
			for (const point of points) {
				point.setHandlesEnabled(false);
			}
		}

		this.updatePlaceColor(shapePoints, shape);
	}
	/** Ghosts of the blocks that would be placed, made from the same requests as the placement */
	private renderGhosts(requests: readonly PlaceBlockRequest[]) {
		let model = this.shapeView;
		let partsChanged = false;
		// ensure model exists (and in correct state)
		if (!model || this.currentViewMode !== 3) {
			if (model) model.Destroy();

			model = new Instance("Model");
			model.Name = "shapeghost";
			this.shapeView = model;
			this.currentViewMode = 3;
			partsChanged = true;
		}
		const ghosts = model.GetChildren() as BlockModel[];

		for (let i = 0; i < requests.size(); i++) {
			const request = requests[i];
			const template = this.blockList.blocks[request.id]!.model;

			let ghost: BlockModel | undefined = ghosts[i];
			if (ghost && ghost.Name !== request.id) {
				ghost.Destroy();
				ghost = undefined;
			}
			if (!ghost) {
				partsChanged = true;
				ghost = template.Clone();
				ghost.Name = request.id;
				ghost.Parent = model;
				ghosts[i] = ghost;
			}

			SharedBuilding.scale(ghost, template, request.scale);
			ghost.PivotTo(request.location);
		}
		// remove ghosts left over from a shape with more blocks
		for (let i = requests.size(); i < ghosts.size(); i++) {
			ghosts[i].Destroy();
			partsChanged = true;
		}
		if (partsChanged) BlockGhoster.ghostModel(model);
	}
	showGhosts(requests: readonly PlaceBlockRequest[], valid: boolean) {
		this.renderGhosts(requests);
		BlockGhoster.setColor(valid ? allowedColor : forbiddenColor);
	}
	hideGhosts() {
		this.shapeView?.Destroy();
		this.shapeView = undefined;
		this.currentViewMode = 0;
	}
	private updateLinePreview(p1: Vector3, p2: Vector3) {
		const center = p1.add(p2).div(2);
		const dist = p1.sub(p2).Magnitude;

		let model = this.shapeView;

		// destroy model if not correct type
		if (this.currentViewMode !== 2) {
			model?.Destroy();
			model = undefined;
		}

		if (this.normalIndicator.Parent) this.normalIndicator.Parent = undefined;

		let line = model?.GetChildren()[0] as Part | undefined;
		if (!line) {
			// fixme: should be a Studio asset
			line = new Instance("Part");
			line.Anchored = true;
			line.Material = Enum.Material.SmoothPlastic;
			line.Color = Color3.fromRGB(248, 248, 248);
		}
		const thickness = this.shapeThickness.get();
		const offset = (thickness / 2) * alignOffset(this.alignment.get()) * (this.flippedNormal.get() ? -1 : 1);
		const lineThickness = math.max(0.01, math.min(0.5, dist / 2));
		line.Size = new Vector3(thickness, lineThickness, dist);
		line.CFrame = CFrame.lookAt(center, p2)
			.mul(CFrame.Angles(0, 0, math.pi / 2))
			.add(Vector3.yAxis.mul(offset));

		if (!model) {
			model = partsToModel([line]);
			model.Name = "shapeghost";
			BlockGhoster.ghostModel(model);
			this.currentViewMode = 2;
			this.shapeView = model;
		}
	}
	showGuide(line: readonly [Vector3, Vector3] | undefined) {
		const guide = this.centerlineGuide;
		if (!line) {
			if (guide.Parent) guide.Parent = undefined;
			return;
		}

		const [from, to] = line;
		const shown = this.guideShown;
		if (
			guide.Parent &&
			shown &&
			shown.from === from &&
			shown.to === to &&
			shown.size === pointSize &&
			shown.color === pointColor
		) {
			return;
		}
		this.guideShown = { from, to, size: pointSize, color: pointColor };

		const width = pointSize / 4;
		guide.Color = pointColor;
		guide.Size = new Vector3(width, width, from.sub(to).Magnitude);
		guide.CFrame = CFrame.lookAt(from.Lerp(to, 0.5), to);
		guide.Parent = Workspace;
	}
	updateTargetPoint() {
		if (this.editing.get()) return this.editor.update();

		// no target needed once the shape is complete
		const points = this.placedPoints.get();
		if (this.isComplete(points.size())) {
			this.targetPoint?.Destroy();
			this.targetPoint = undefined;
			this.showGuide(undefined);
			return;
		}

		if (!this.targetPoint) {
			this.targetPoint = makeTargetBall(undefined, "shapetarget");
		}

		const controller = this.currentMode.get();
		const touched = controller instanceof PlaceController.Touch ? controller.target : undefined;
		if (controller instanceof PlaceController.Touch && !touched) return;

		if (!this.targetPoint) {
			$warn("Target point does not exist!");
			return;
		}
		const hit = touched ? touched.hit : castCursor("world");
		const plate: Plate = { thickness: this.shapeThickness.get(), alignment: this.alignment.get() };
		const gridPos =
			hit &&
			getMouseTargetBlockPositionV3(
				this.targetPoint as BlockModel,
				new CFrame(),
				Vector3.one.mul(0.25),
				this.mode.gridEnabled.get(),
				this.mode.moveGrid.get(),
				plate,
				hit,
			);
		const positions = points.map((p) => p.position);
		const drawnMidpoints: Vector3[] = [];
		for (let i = 1; i < positions.size(); i++) drawnMidpoints.push(positions[i].Lerp(positions[i - 1], 0.5));
		const rim =
			hit && this.shape.get() === lineShape ? LoftEnds.rimAt(this.blockList, hit.part, hit.position) : undefined;
		this.setHoveredRim(rim);

		const corner = !rim && hit ? snapToCorner(hit.part, hit.position, plate) : undefined;
		let snap: CenterlineSnap | undefined;
		if (!rim && !corner && hit && gridPos) {
			snap = snapToCenterline(hit, hitFaceNormal(hit), gridPos, drawnMidpoints);
			if (!snap) {
				const placed = hit.block && PlacedShapes.of(this, this.plot.get(), hit.block);
				const edges = placed ? ShapeGeometry.edgesOf(placed) : PartGeometry.edges(hit.part);
				const step = this.mode.gridEnabled.get() ? this.mode.moveGrid.get() : 0;
				snap = snapToEdge(hit, edges, positions[positions.size() - 1], step);
			}
		}
		this.showGuide(snap?.line);

		const snapped = rim?.cframe.Position ?? corner ?? snap?.position;
		const pos =
			this.atLock(snapped, positions[positions.size() - 1], touched?.ray ?? getCursorRay()) ?? snapped ?? gridPos;
		if (pos) {
			if (this.extending) this.extendNearest(pos);
			this.targetPointPosition = pos;
			this.targetPoint.PivotTo(new CFrame(pos));

			const pointData = [
				...points.map((p) => p.position),
				...(this.targetPointPosition ? [this.targetPointPosition] : []),
			];
			updateBallSize(this.targetPointPosition, this.targetPoint, pointData);
			this.updateView();
		}
		this.pointsChange.Fire();
	}
	/** The plot's own axes that are locked */
	lockedAxes(): Vector3[] {
		const rotation = this.plot.get().origin.Rotation;
		const axes: Vector3[] = [];
		if (this.locks.x.get()) axes.push(rotation.RightVector);
		if (this.locks.y.get()) axes.push(rotation.UpVector);
		if (this.locks.z.get()) axes.push(rotation.LookVector);
		return axes;
	}
	withoutLocked(amount: Vector3): Vector3 {
		return this.lockedAxes().reduce((left, axis) => left.sub(axis.mul(left.Dot(axis))), amount);
	}
	/**
	 * The point under the cursor level with `anchor` along the locked axes, which no surface has to be behind. One that
	 * snapped to something is moved level with it instead. Undefined when nothing is locked
	 */
	private atLock(snapped: Vector3 | undefined, anchor: Vector3 | undefined, ray: Ray): Vector3 | undefined {
		const axes = this.lockedAxes();
		if (axes.isEmpty() || !anchor) return;
		if (snapped) return anchor.add(this.withoutLocked(snapped.sub(anchor)));
		if (axes.size() === 3) return anchor;

		const { Origin: eye, Direction: look } = ray;
		// level along one axis is a plane; along two it is a line, met where the plane through it facing the eye is
		let normal = axes[0];
		if (axes.size() === 2) {
			const line = axes[0].Cross(axes[1]);
			normal = look.sub(line.mul(look.Dot(line)));
			if (normal.Magnitude < 1e-3) return;
			normal = normal.Unit;
		}
		const slope = look.Dot(normal);
		if (math.abs(slope) < 1e-3) return;

		const distance = anchor.sub(eye).Dot(normal) / slope;
		if (distance < 0 || distance > 1000) return;

		const amount = this.withoutLocked(eye.add(look.mul(distance)).sub(anchor));
		const step = this.mode.gridEnabled.get() ? this.mode.moveGrid.get() : 0;
		return anchor.add(MoveGrid.normal(step).constrain(this.plot.get().origin.Rotation, amount));
	}

	/** Two points of a new triangle on an edge, the third left to place */
	private startOnEdge(from: Vector3, to: Vector3) {
		this.startFrom([from, to]);
	}
	private startFrom(positions: readonly Vector3[]) {
		for (const point of this.placedPoints.get()) point.destroy();
		this.placedPoints.set([]);
		for (const position of positions) this.placedPoints.get().push(this.createPoint(position));

		this.extending = true;
		this.pointsChange.Fire();
		this.updateView();
	}
	private createPoint(position: Vector3): ShapePoint {
		const point = this.di.resolveForeignClass(ShapePoint, [
			position,
			this.moveGrid,
			() => this.updateView(),
			undefined,
		]);
		point.enable();
		return point;
	}
	/** Moves the next triangle to whichever new edge of the last one the cursor is nearer to */
	private extendNearest(cursor: Vector3) {
		const last = this.lastTriangle;
		const points = this.placedPoints.get();
		if (!last || points.size() !== 2) return;

		const [a, b, c] = last;
		const away = (edge: readonly [Vector3, Vector3]) =>
			ShapeGeometry.closestOnSegment(cursor, edge).sub(cursor).Magnitude;
		const nearest = away([a, c]) < away([b, c]) ? a : b;
		if (ShapeGeometry.isSamePoint(points[0].position, nearest)) return;
		this.startOnEdge(nearest, c);
	}
	/** Goes on from an edge of a placed shape, with its block, look, thickness and side */
	extendFrom(from: Vector3, to: Vector3, shape: PlacedShape | undefined) {
		this.editing.set(false);
		this.shape.set(triangleShape);
		if (shape && shape.kind !== "line") {
			const [block] = shape.blocks;
			const id = BlockManager.manager.id.get(block);
			const curated = curatedBlocks.find((c) => c.id === id || c.rectangle === id);
			if (curated) this.selectedBlock.set(curated);
			this.selectedMaterial.set(BlockManager.manager.material.get(block));
			this.selectedColor.set(BlockManager.manager.color.get(block));
			this.mode.shapeThickness.set(shape.thickness);

			const eye = PerspectiveService.cameraPosition();
			const towardsEye = eye !== undefined && eye.sub(from).Dot(shape.normal) > 0;
			this.alignment.set(shape.centered ? "center" : towardsEye ? "bottom" : "top");
		}
		this.startOnEdge(from, to);
	}

	/** One reflection per non-empty combination of the enabled mirror planes, as the planes to reflect across in turn */
	mirrorCombinations(): readonly (readonly CFrame[])[] {
		const center = this.plot.get().instance.BuildingArea.GetPivot();
		const planes = BuildingManager.mirrorPlanes(center, this.mirrorMode.get()).map(([, plane]) => plane);

		const result: CFrame[][] = [];
		for (let combination = 1; combination < 1 << planes.size(); combination++) {
			result.push(planes.filter((_, i) => (combination & (1 << i)) !== 0));
		}
		return result;
	}
	isTriangleBlock(id: BlockId): boolean {
		return curatedBlocks.any((c) => c.id === id && c.fits === "wedge");
	}
	/** The bar a line's block is, along its own Z */
	linePieceOf(id: BlockId, block: BlockModel): PlatePiece | undefined {
		const curated = curatedBlocks.find((c) => c.id === id && c.fits === "line");
		if (!curated) return;

		const part = curated.wholeBlock ? block.PrimaryPart : shapePartOf(block);
		if (!part) return;

		const turn = curated.lineTurn ?? CFrame.identity;
		return { cframe: part.CFrame.mul(turn.Inverse()), size: turn.Rotation.mul(part.Size).Abs() };
	}
	createDot(position: Vector3, scale: number): Model {
		const dot = makeTargetBall(position);
		dot.PrimaryPart!.Size = Vector3.one.mul(pointSize * scale);
		return dot;
	}
	createHandle(
		position: Vector3,
		on: { readonly grabbed: () => void; readonly changed: () => void; readonly released: () => void },
	): ShapePoint {
		const point = this.di.resolveForeignClass(ShapePoint, [position, this.moveGrid, on.changed, on]);
		point.enable();
		point.setHandlesEnabled(true);
		return point;
	}
	fits(plot: SharedPlot, { id, location, scale }: PlaceBlockRequest): boolean {
		const { model } = this.blockList.blocks[id]!;
		return BuildingManager.blockCanBePlacedAt(plot, { model }, location, scale ?? Vector3.one);
	}
	/**
	 * What builds the shape out of the same kind of block as `source`, looking like it; `lineBlock` is what a line is
	 * made of. Undefined when the points make nothing
	 */
	requestsFor(
		shape: ShapePoints,
		source: BlockModel | undefined,
		lineBlock?: BlockId,
	): PlaceBlockRequest[] | undefined {
		const built = ShapeGeometry.build(shape);
		if (!built) return;

		const data = source && BlockManager.getBlockDataByBlockModel(source);
		const id = data?.id ?? this.selectedBlock.get().id;
		const plates = curatedBlocks.find((c) => c.fits === "wedge" && (c.id === id || c.rectangle === id));
		const { id: wedge, rectangle } = plates ?? defaultCuratedBlocks.wedge;
		const blockOf = (kind: ShapeMark["kind"]): CuratedBlock => {
			if (kind === "triangle") return { id: wedge, fits: "wedge" };
			if (kind === "quad") return { id: rectangle ?? "block", fits: "wedge" };
			return (
				curatedBlocks.find((c) => c.fits === "line" && c.id === (lineBlock ?? id)) ?? defaultCuratedBlocks.line
			);
		};

		const requests = built
			.flatmap(({ kind, mark, ...piece }) =>
				this.toPlaceRequests({ kind: "block", ...piece }, blockOf(kind)).map((request) => ({ request, mark })),
			)
			.filter(({ request }) => (request.scale ?? Vector3.one).findMin() >= BuildingManager.MinScale);
		if (requests.isEmpty()) return;

		return requests.map(({ request, mark }) => {
			// what is left of a triangle whose other wedge is too thin to place
			if (built.size() === 2 && requests.size() === 1 && mark?.kind !== "quad") {
				mark = { kind: "triangle", side: mark?.side, whole: true };
			}
			const merged = { ...(data?.customData ?? {}), [ShapeGeometry.markKey]: mark };
			const customData = Objects.size(merged) === 0 ? undefined : merged;
			if (!data) return { ...request, customData };

			const { color, material, group, collidable, unpainted } = data;
			return { ...request, color, material, group, collidable, unpainted, customData };
		});
	}
	/** Cylinders for the edges the shapes share with a plate at an angle to them, when folds are to be sealed */
	sealsFor(shapes: readonly ShapePoints[], source: BlockModel | undefined): PlaceBlockRequest[] {
		if (!this.sealFolds.get()) return [];

		const plot = this.plot.get();
		const sealed: Vector3[] = [];
		const result: PlaceBlockRequest[] = [];
		for (const shape of shapes) {
			// off-centre plates meet on the side their points are on, and it is the other side that opens
			if (!shape.centered) continue;

			for (const edge of ShapeGeometry.edgesOf(shape)) {
				const middle = edge[0].add(edge[1]).div(2);
				if (sealed.any((p) => ShapeGeometry.isSamePoint(p, middle))) continue;

				const onEdge = [...shapes, ...PlacedShapes.at(this, plot, [edge[0]])].filter(
					(other) =>
						other !== shape &&
						edge.all((corner) => other.points.any((p) => ShapeGeometry.isSamePoint(p, corner))),
				);
				if (onEdge.any((other) => other.kind === "line")) continue;
				if (!onEdge.any((other) => math.abs(other.normal.Dot(shape.normal)) < 0.9998)) continue;

				sealed.push(middle);
				const line: ShapePoints = { ...shape, kind: "line", points: edge };
				for (const request of this.requestsFor(line, source, "cylinder1x1") ?? []) result.push(request);
			}
		}
		return result;
	}
	/** `goOn` starts the next shape from this one's end, if this point completes it */
	addPoint(pos: Vector3 | undefined, goOn = false) {
		if (this.editing.get()) return this.editor.click();
		if (!pos) return;
		this.goingOn = goOn;

		const existing = this.placedPoints.get();
		if (this.isComplete(existing.size())) return;
		if (existing.isEmpty()) this.orientation = 0;

		const finishing = existing.size() >= 2 && this.isNearPoint(pos, existing[0].position);
		const drawnShape = finishing ? shapeForPointCount(existing.size()) : undefined;
		if (drawnShape && this.precisionMode.get()) {
			this.finishedShape = drawnShape;
			this.pointsChange.Fire();
			this.updateView();
			return;
		}
		if (drawnShape) {
			this.placeTheShape(drawnShape);
			return;
		}

		// check point in same position as an existing point
		for (const point of existing) {
			if (pos.FuzzyEq(point.position, 1e-8)) {
				LogControl.instance.addLine("Point already exists here", Colors.red);
				SoundController.getUISounds().Build.BlockPlaceError.Play();
				return;
			}
		}

		const plot = this.plot.get();
		if (!isAdmin() && !plot.bounds.isPointInside(pos)) {
			LogControl.instance.addLine("Can't be placed here", Colors.red);
			SoundController.getUISounds().Build.BlockPlaceError.Play();
			this.hideEverything();
			return;
		}

		const points = this.placedPoints.get();
		points.push(this.createPoint(pos));
		if (!this.isComplete(points.size())) {
			SoundController.getUISounds().Build.BlockPlace.PlaybackSpeed = SoundController.randomSoundSpeed();
			SoundController.getUISounds().Build.BlockPlace.Play();
		}

		const pointData = [
			...points.map((p) => p.position),
			...(this.targetPointPosition ? [this.targetPointPosition] : []),
		];
		if (this.targetPointPosition && this.targetPoint)
			updateBallSize(this.targetPointPosition, this.targetPoint, pointData);
		this.pointsChange.Fire();
		this.updateView();
	}
	private toPlaceRequests(piece: ShapePiece, block: CuratedBlock): PlaceBlockRequest[] {
		const model = this.blockList.blocks[block.id]!.model;
		const turn = block.lineTurn ?? CFrame.identity;
		const color = this.selectedColor.get();
		const material = this.selectedMaterial.get();

		if (block.configured) {
			const length = math.min(piece.size.Z, block.maxLength ?? math.huge);
			// stretched along its long axis (Y) to span the line, at its own thickness
			const scale = new Vector3(1, length / model.PrimaryPart!.Size.Y, 1);
			// the first point sits at -Z
			const location = piece.cframe.mul(new CFrame(0, 0, (length - piece.size.Z) / 2)).mul(turn);
			const config = block.configured(length, piece.size.X, color.color);

			return [{ id: block.id, color, material, scale, location, uuid: undefined, config }];
		}

		if (block.tiled || block.segmented) {
			const length = piece.size.Z;
			const box = model.PrimaryPart!.Size;
			const across = block.segmented ? piece.size.X / box.X : 1;
			const count = math.max(1, math.round(length / (box.Y * across)));
			const segment = length / count;
			const scale = new Vector3(across, segment / box.Y, across);

			const requests: PlaceBlockRequest[] = [];
			for (let i = 0; i < count; i++) {
				const location = piece.cframe.mul(new CFrame(0, 0, -length / 2 + segment * (i + 0.5))).mul(turn);
				requests.push({ id: block.id, color, material, scale, location, uuid: undefined, config: undefined });
			}
			return requests;
		}

		const part = block.wholeBlock ? model.PrimaryPart! : shapePartOf(model);
		const offset = model.GetPivot().ToObjectSpace(part.CFrame);
		const partSize = turn.Rotation.Inverse().mul(piece.size).Abs();

		return [
			{
				id: block.id,
				color,
				material,
				scale: offset.Rotation.mul(partSize.div(part.Size)).Abs(),
				location: piece.cframe.mul(turn).mul(offset.Inverse()),
				uuid: undefined,
				config: undefined,
			},
		];
	}
	private blockFor(shape: ShapeDefinition): CuratedBlock {
		// a shape finished by clicking the first point again may not be one the selected block can build
		const selected = this.selectedBlock.get();
		return selected.fits === shape.fits ? selected : defaultCuratedBlocks[shape.fits];
	}
	/** What the block has to remember for its points to be edited later; nothing on blocks laid end to end */
	private markFor(shape: ShapeDefinition, piece: ShapePiece, block: CuratedBlock, normal: CFrame) {
		if (block.configured || block.tiled || block.segmented) return;

		const kind = shape === lineShape ? "line" : piece.kind === "wedge" ? "triangle" : "quad";
		const offset = alignOffset(this.alignment.get());
		const mark = ShapeGeometry.markOf(kind, piece, offset === 0 ? undefined : normal.LookVector.mul(offset));
		return mark && { [ShapeGeometry.markKey]: mark };
	}
	private shapeRequests(shape: ShapeDefinition, { pieces, normal }: ShapeResult): PlaceBlockRequest[] {
		const block = this.blockFor(shape);
		const rectangleBlock: CuratedBlock | undefined =
			block.rectangle !== undefined ? { id: block.rectangle, fits: block.fits } : undefined;

		const requests = pieces
			.flatmap((piece) => {
				const used = piece.kind === "block" ? (rectangleBlock ?? block) : block;
				const customData = this.markFor(shape, piece, used, normal);
				return this.toPlaceRequests(piece, used).map((request) => ({ ...request, customData }));
			})
			// a NaN position can neither key the mirror set nor be placed
			.filter(({ location: { X, Y, Z } }) => X === X && Y === Y && Z === Z)
			// the server refuses the whole shape for one sliver
			.filter(({ scale }) => (scale ?? Vector3.one).findMin() >= BuildingManager.MinScale);
		return this.withMirrors(requests);
	}
	private withMirrors(requests: readonly PlaceBlockRequest[]): PlaceBlockRequest[] {
		const mode = this.mirrorMode.get();
		if (mode.x === undefined && mode.y === undefined && mode.z === undefined) return [...requests];

		const center = this.plot.get().instance.BuildingArea.GetPivot();
		const result = [...requests];
		// a piece lying on a mirror plane reflects onto itself, so it is placed once
		const taken = new Set(requests.map((r) => VectorUtils.roundVector3To(r.location.Position, 0.001)));
		for (const request of requests) {
			const mirrored = BuildingManager.getMirroredBlocks(
				center,
				{
					id: request.id,
					pos: request.location,
					scale: request.scale ?? Vector3.one,
					customData: request.customData,
				},
				mode,
				this.blockList,
			);
			for (const mirror of mirrored) {
				const key = VectorUtils.roundVector3To(mirror.pos.Position, 0.001);
				if (taken.has(key)) continue;

				taken.add(key);
				result.push({
					...request,
					id: mirror.id,
					location: mirror.pos,
					scale: mirror.scale,
					customData: mirror.customData,
				});
			}
		}

		return result;
	}
	// the points stay so the shape can be fixed
	private refuseShape(message: string) {
		LogControl.instance.addLine(message, Colors.red);
		SoundController.getUISounds().Build.BlockPlaceError.Play();

		// a shape that places itself on its last point would try again on every redraw, so that point is taken back
		// in precision mode the shape waits for Confirm, and its points are the ones the player is fixing
		if (!this.precisionMode.get() && this.isComplete(this.placedPoints.get().size())) this.undoLastPoint();
	}
	private createShape(points: Vector3[], shape: ShapeDefinition) {
		if (points.size() < shape.minPoints) {
			return this.refuseShape(`${shape.displayName} does not have ${shape.minPoints} points!`);
		}
		for (let i = 0; i < points.size(); i++) {
			for (let j = i + 1; j < points.size(); j++) {
				if (!points[i].FuzzyEq(points[j], epsilon)) continue;
				return this.refuseShape(`${shape.displayName} contains duplicated points`);
			}
		}

		const plot = this.plot.get();
		const result = shape.build(this, points);
		const pieces = result?.pieces;
		if (!pieces) return this.refuseShape(`${shape.displayName} cannot be formed from these points`);

		const pointsInside = points.all((p) => plot.bounds.isPointInside(p));
		const piecesInside = pieces.all((w) => plot.bounds.isBBInside(new BB(w.cframe, w.size)));
		if (!isAdmin() && (!pointsInside || !piecesInside))
			return this.refuseShape(`${shape.displayName} cannot be formed here`);

		const blocks = this.shapeRequests(shape, result);
		if (blocks.isEmpty()) return this.refuseShape(`${shape.displayName} is too small to place`);

		const seals = this.sealsFor(
			[
				{
					kind: "triangle",
					points,
					normal: result.normal.LookVector,
					centered: this.alignment.get() === "center",
					thickness: this.shapeThickness.get(),
				},
			],
			undefined,
		);
		for (const seal of this.withMirrors(shape === lineShape ? [] : seals)) blocks.push(seal);

		// placing yields, so the points are cleared before it rather than redrawn mid-request
		const wentOn = this.goingOn;
		const goesOn = wentOn || (this.extending && !this.wentOn);
		this.hideEverything();
		if (result?.warning) LogControl.instance.addLine(result.warning, Colors.yellow);

		const maxLength = this.blockFor(shape).maxLength;
		if (maxLength !== undefined && pieces.any((piece) => piece.size.Z > maxLength)) {
			LogControl.instance.addLine(`Stopped at the ${maxLength} stud limit`, Colors.yellow);
		}

		this.actionController.combine(`Place ${shape.displayName}`, () => {
			const response = this.building.placeOperation.execute({ plot, blocks });
			processPlaceResponse(response);
			if (
				!goesOn ||
				shape !== this.shape.get() ||
				!response.success ||
				this.editing.get() ||
				!this.placedPoints.get().isEmpty()
			)
				return;

			this.wentOn = wentOn;
			if (shape === triangleShape) {
				this.lastTriangle = [points[0], points[1], points[2]];
				this.startOnEdge(points[1], points[2]);
			} else if (shape === lineShape) {
				this.startFrom([points[points.size() - 1]]);
			}
		});
	}
	placeTheShape(shape = this.finishedShape ?? this.shape.get()) {
		const points = this.placedPoints.get();
		if (points.size() < shape.minPoints) {
			const message = `${shape.displayName} does not have ${shape.minPoints} points!`;
			LogControl.instance.addLine(message, Colors.red);
			$warn(message);
			return;
		}

		this.createShape(
			points.map((p) => p.position),
			shape,
		);
	}
	undoLastPoint() {
		SoundController.getUISounds().Build.BlockDelete.PlaybackSpeed = SoundController.randomSoundSpeed();
		SoundController.getUISounds().Build.BlockDelete.Play();

		// finishing added no point, so undoing it only reopens the shape
		if (this.finishedShape) {
			this.finishedShape = undefined;
			this.pointsChange.Fire();
			this.updateView();
			return;
		}

		const points = this.placedPoints.get();
		points.pop()?.destroy();

		if (points.size() === 0) {
			// no more points
			this.hideEverything();
			return;
		}

		const pointData = [
			...points.map((p) => p.position),
			...(this.targetPointPosition ? [this.targetPointPosition] : []),
		];
		if (this.targetPointPosition && this.targetPoint)
			updateBallSize(this.targetPointPosition, this.targetPoint, pointData);
		this.updateView();
	}
	hideEverything() {
		this.extending = false;
		this.goingOn = false;
		this.wentOn = false;
		this.lastTriangle = undefined;
		this.editor.clear();
		for (const point of this.placedPoints.get()) point.destroy();
		this.placedPoints.set([]);
		this.finishedShape = undefined;
		this.currentViewMode = 0;
		if (this.shapeView) {
			this.shapeView.Destroy();
			this.shapeView = undefined;
		}
		if (this.targetPoint) {
			this.targetPoint.Destroy();
			this.targetPoint = undefined;
		}
		if (this.normalIndicator.Parent) this.normalIndicator.Parent = undefined; // hide the normal instead of deleting it
		this.showGuide(undefined);

		this.setHoveredRim(undefined);

		this.pointsChange.Fire();
	}
	// fixme: should be a Studio asset
	private createRimMark() {
		const holder = Element.create("Part", {
			Name: "rim",
			Transparency: 1,
			Anchored: true,
			CanCollide: false,
			CanQuery: false,
			CanTouch: false,
			Size: Vector3.one,
		});
		return {
			holder,
			ring: Element.create("CylinderHandleAdornment", {
				Adornee: holder,
				// a hollow CylinderHandleAdornment with AlwaysOnTop is not drawn at all
				AlwaysOnTop: false,
				Transparency: 0.3,
				Visible: false,
				Parent: holder,
			}),
		};
	}
	/** Rings the rim the Line would put its point in the middle of */
	private setHoveredRim(rim: LoftEnd | undefined) {
		const previous = this.hoveredRim;
		if (previous?.part === rim?.part && previous?.cframe === rim?.cframe) return;

		this.hoveredRim = rim;
		const { holder, ring } = this.rimMark;
		ring.Visible = rim !== undefined;
		if (!rim) return;

		holder.CFrame = rim.cframe;
		holder.Parent = Workspace;
		const width = 0.08;
		const radius = math.max(rim.size.X, rim.size.Y) / 2;
		// the adornment's cylinder runs along its Z, the rim's axis is its Y
		ring.CFrame = CFrame.Angles(math.pi / 2, 0, 0);
		ring.Radius = radius + width;
		ring.InnerRadius = math.max(0, radius - width);
		ring.Height = width;
		ring.Color3 = pointColor;
	}
	pickBlock() {
		const target = castCursor("world")?.part;
		if (!target) return;

		let model = target as BlockModel | BasePart;
		while (!model.IsA("Model")) {
			model = model.Parent as BlockModel | BasePart;
			if (!model) return;
		}

		const id = BlockManager.manager.id.get(model);
		if (id === undefined) return;

		const block = this.blockList.blocks[id];
		if (!block) return;

		this.selectedMaterial.set(BlockManager.manager.material.get(model));
		this.selectedColor.set(BlockManager.manager.color.get(model));
	}

	supportsMirror() {
		return true;
	}

	getDisplayName(): string {
		return "Shape";
	}
	getSelectKeybind(): KeybindDefinition {
		return shapeKeybinds.select;
	}
	getImageID(): string {
		return "rbxassetid://101997657909058";
	}
}
