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
import { LoftEnds } from "client/tools/LoftEnds";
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
import { Lock } from "engine/shared/fixes/Lock";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { PlayerRank } from "engine/shared/PlayerRank";
import { BlockLimits } from "shared/blocks/BlockLimits";
import { DevShape, DevShapeBlock } from "shared/blocks/blocks/DevShapeBlock";
import { BlockManager } from "shared/building/BlockManager";
import { BuildingManager } from "shared/building/BuildingManager";
import { SharedBuilding } from "shared/building/SharedBuilding";
import { Colors } from "shared/Colors";
import { PerspectiveService } from "shared/PerspectiveService";
import { PartGeometry } from "shared/utils/PartGeometry";
import { PolygonGeometry } from "shared/utils/PolygonGeometry";
import { VectorUtils } from "shared/utils/VectorUtils";
import type { CursorHit } from "client/CursorService";
import type { BlockSelectionControlDefinition } from "client/gui/buildmode/BlockSelection";
import type { MainScreenLayout } from "client/gui/MainScreenLayout";
import type { ActionController } from "client/modes/build/ActionController";
import type { BuildingMode } from "client/modes/build/BuildingMode";
import type { ClientBuilding } from "client/modes/build/ClientBuilding";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { Theme } from "client/Theme";
import type { LoftEnd, LoftPlacement } from "client/tools/LoftEnds";
import type { KeybindDefinition } from "engine/client/Keybinds";
import type { GameMaterialId } from "engine/shared/data/Materials";
import type { ReadonlyObservableValue } from "engine/shared/event/ObservableValue";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { SharedPlot } from "shared/building/SharedPlot";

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

			this.parent(mainScreen.right.push("+")) //
				.subscribeVisibilityFrom({ main: this.enabledState, isTouch })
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

				const topLayer = this.parentGui(mainScreen.top.push());
				topLayer.parentGui(newToggle("Manual Winding", tool.manualWinding));
				topLayer.parentGui(newToggle("Flip Normal", tool.flippedNormal));
				topLayer.parentGui(newToggle("Precision mode", tool.precisionMode));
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
			on(shapeKeybinds.undoPoint, () => this.tool.undoLastPoint());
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
		prevTarget: CursorHit | undefined;

		constructor(@inject state: ShapeTool, @inject di: DIContainer) {
			super(state, di);

			this.event.subInput((ih) => {
				ih.onTouchTap(() => {
					if (Interface.isCursorOnVisibleGui()) return;

					const hit = castCursor("world");
					if (hit) {
						this.prevTarget = hit;
					}
				}, false);
			});
		}
	}
	@injectable
	class Gamepad extends Desktop {
		constructor(@inject state: ShapeTool, @inject di: DIContainer) {
			super(state, di);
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
	constructor(handle: Handles, update: (delta: Vector3, face: Enum.NormalId) => void, release: () => void) {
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

			f = face;
			cu = calculateCursorDeltaVecOnPlane(
				handle.Adornee.Position,
				handle.Adornee.CFrame.VectorToWorldSpace(Vector3.FromNormalId(face)),
			);
		});
		handle.MouseButton1Up.Connect(() => {
			cu = undefined;
			f = undefined;
			release();
		});
	}
}

// #region ShapePoint
// #endregion

@injectable
class ShapePoint extends Component {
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

			this.position = dragStartPos.add(delta);
			this.dotHandle.PivotTo(new CFrame(this.position));
			pointChange();

			this.updateFloatingText();
		};
		update(Vector3.zero);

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

type ShapeAlignment = "top" | "center" | "bottom";

const alignOffset = (alignment: ShapeAlignment) => {
	if (alignment === "top") return -1;
	if (alignment === "bottom") return 1;
	return 0;
};

interface WedgeDetails {
	cframe: CFrame;
	size: Vector3;
}

interface TriangleDetails {
	wedges: [WedgeDetails, WedgeDetails] | [WedgeDetails];
	normal: CFrame;
}

const epsilon = 1e-8;
/** One preview mesh baked at a time, as the server bakes them */
const previewBaking = new Lock();
const epsilonSq = epsilon * epsilon;

const getTriangleWedges = (
	v1: Vector3,
	v2: Vector3,
	v3: Vector3,
	thickness: number,
	alignment: ShapeAlignment,
	manualWinding: boolean,
	cameraPos: Vector3,
	flippedNormal: boolean,
): TriangleDetails[] => {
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

	const results: TriangleDetails[] = [];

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
					} as WedgeDetails,
				],
				normal: CFrame.lookAt(centroid, centroid.add(faceNormal), wedgeUp),
			});
		}

		results.push({
			wedges: [
				{
					size: new Vector3(thickness, height, math.abs(ab.Dot(back))),
					cframe: CFrame.fromMatrix(p1.add(p2).div(2), right, up, back).add(faceNormal.mul(offset)),
				} as WedgeDetails,
				{
					size: new Vector3(thickness, height, math.abs(ac.Dot(back))),
					cframe: CFrame.fromMatrix(p1.add(p3).div(2), right.mul(-1), up, back.mul(-1)).add(
						faceNormal.mul(offset),
					),
				} as WedgeDetails,
			],
			normal: CFrame.lookAt(centroid, centroid.add(faceNormal), up),
		});
	}

	return results;
};

type ShapePieceKind = "wedge" | "block" | "volume";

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
	/** A volume's corners, around `cframe` */
	readonly points?: readonly Vector3[];
}

interface ShapeResult {
	readonly pieces: readonly ShapePiece[];
	/** Where the normal arrow is shown; a volume has none */
	readonly normal?: CFrame;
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

const wedgePieces = (wedges: readonly WedgeDetails[]): ShapePiece[] =>
	wedges.map((w) => ({ kind: "wedge", cframe: w.cframe, size: w.size }));

/** A volume around world `points`, its frame unturned in the middle of their box */
const volumePiece = (points: readonly Vector3[]): ShapePiece => {
	let [min, max] = [points[0], points[0]];
	for (const point of points) {
		min = min.Min(point);
		max = max.Max(point);
	}

	const center = min.add(max).div(2);
	return {
		kind: "volume",
		cframe: new CFrame(center),
		size: max.sub(min),
		points: points.map((point) => point.sub(center)),
	};
};

const reflectPoint = (planes: readonly CFrame[], point: Vector3): Vector3 => {
	for (const plane of planes) point = BuildingManager.reflectPoint(plane, point);
	return point;
};

/** A loft end reflected across `planes`; both outlines are symmetric about their X, so it keeps its size and sides */
const reflectEnd = (planes: readonly CFrame[], loftEnd: LoftEnd): LoftEnd => {
	let [x, y] = [loftEnd.cframe.RightVector, loftEnd.cframe.UpVector];
	for (const plane of planes) {
		x = BuildingManager.reflectVector(plane, x);
		y = BuildingManager.reflectVector(plane, y);
	}

	return { ...loftEnd, cframe: CFrame.fromMatrix(reflectPoint(planes, loftEnd.cframe.Position), x, y) };
};

/** The same corners in any order give the same key, so a volume that reflects onto itself is recognised */
const cornersKey = (points: readonly Vector3[]): string => {
	const keys = points.map((point) => tostring(VectorUtils.roundVector3To(point, 0.01)));
	keys.sort();
	return keys.join(";");
};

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
	displayName: "Shape",
	keybind: Keybinds.registerDefinition("polygon_shape_polygon", ["Shape Tool", "Shape"], []),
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

/** A tool for creating triangles, lines, flat shapes and, for developers, solids */
@injectable
export class ShapeTool extends ToolBase {
	readonly selectedMaterial = new ObservableValue<GameMaterialId>(GameMaterials.plastic);
	readonly selectedColor = new ObservableValue<Color4>({ color: Colors.white, alpha: 1 });

	readonly alignment = new ObservableValue<ShapeAlignment>("center");
	readonly flippedNormal = new ObservableValue<boolean>(false);
	readonly manualWinding = new ObservableValue<boolean>(false); // if the normal is based on the shape's winding, or always faces the user
	readonly precisionMode = new ObservableValue<boolean>(false); // lets the user move the points

	private readonly moveGrid = new ObservableValue(MoveGrid.def);
	private readonly shapeThickness = new ObservableValue<number>(0.5);

	readonly shape = new ObservableValue<ShapeDefinition>(triangleShape);
	readonly selectedBlock = new ObservableValue<CuratedBlock>(defaultCuratedBlocks.wedge);
	private orientation = 0; // index into the shape's possible orientations, best first; reset by each new shape
	readonly rotateAction;
	readonly placedPoints = new ObservableValue<ShapePoint[]>([]);
	private finishedShape?: ShapeDefinition; // closed by clicking the first point in precision mode, waiting for Confirm
	private targetPoint: Model | undefined = undefined;
	// a developer's loft in Polygon mode: the end picked first, the rim or face under the cursor, and the preview
	private loftStart?: LoftEnd;
	private hoveredEnd?: LoftEnd;
	private loftView?: Model;
	private loftAllowed?: boolean;
	private readonly endMarks = {
		hover: this.createEndMark(),
		start: this.createEndMark(),
	};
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
			this.endMarks.hover.holder.Destroy();
			this.endMarks.start.holder.Destroy();
		});
		this.onDisable(() => this.showGuide(undefined));

		this.building = di.resolve<ClientBuilding>();
		this.plot = this.targetPlot;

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
			const cancel = this.parent(new Action(() => this.hideEverything()));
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
				const pointCount = this.placedPoints.get().size() + (this.loftStart ? 1 : 0);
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
			noController.subscribe((nc) => layer.setVisibleAndEnabled(nc));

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
				const selectShape = this.parent(new Action(() => this.shape.set(shape)));
				selectShape.subCanExecuteFrom({ noController });
				selectShape.initKeybind(keybinds.fromDefinition(shape.keybind));

				return layer
					.addButton(shape.displayName)
					.initializeSimpleTransform("BackgroundColor3")
					.subscribeToAction(selectShape);
			});
			this.event.subscribeObservable(
				this.shape,
				(current) => {
					for (let i = 0; i < shapes.size(); i++) {
						buttons[i].overlayValue(
							"BackgroundColor3",
							theme.get(shapes[i] === current ? "buttonActive" : "buttonNormal"),
						);
					}
				},
				true,
			);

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
	getBestTriangleWedges(v1: Vector3, v2: Vector3, v3: Vector3): TriangleDetails | undefined {
		const plot = this.plot.get();

		if (!v1 || !v2 || !v3) {
			$warn("Attempt to get invalid triangle");
			return;
		}

		const inBounds = (data: TriangleDetails) =>
			isAdmin() || data.wedges.all((w) => plot.bounds.isBBInside(new BB(w.cframe, w.size)));
		const getScore = (sizes: Vector3[]) => {
			const count = sizes.size();
			if (count <= 1) return 0; // 1 wedge is the best in every case
			const mean = sizes.reduce((a, c) => a.add(c), Vector3.zero).div(count);
			const total = sizes.reduce((a, c) => {
				const max = c.findMax();
				const penalty = max > 0 ? math.pow(1 - c.findMin() / max, 2) * 5 : 0;
				return a + c.sub(mean).Magnitude + penalty;
			}, 0);
			return total / count;
		};

		// get possible triangles and pick the best one
		const possible = getTriangleWedges(
			v1,
			v2,
			v3,
			this.shapeThickness.get(),
			this.alignment.get(),
			this.manualWinding.get(),
			PerspectiveService.cameraPosition()!,
			this.flippedNormal.get(),
		);
		let chosen: TriangleDetails | undefined;
		let best: { score: number; data: TriangleDetails | undefined } = { score: math.huge, data: undefined };
		for (const option of possible) {
			if (inBounds(option)) {
				const score = getScore(option.wedges.map((w) => w.size));

				if (score === 0) {
					chosen = option; // 0 is already the best
					break;
				}
				if (score < best.score) best = { score, data: option };
			}
		}
		chosen ??= best.data ?? possible[0];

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
	/** A developer's solid: the convex hull around points that are not flat, placed as one Shape Block */
	private getVolume(points: readonly Vector3[]): ShapeResult | undefined {
		if (!this.canLoft() || !DevShape.enclosesVolume(points)) return;
		return { pieces: [volumePiece(points)], normalScale: 0 };
	}
	/** The enabled mirror planes, one list per combination of them, to reflect across in turn */
	private mirrorCombinations(): readonly (readonly CFrame[])[] {
		const center = this.plot.get().instance.BuildingArea.GetPivot();
		const planes = BuildingManager.mirrorPlanes(center, this.mirrorMode.get()).map(([, plane]) => plane);

		const result: CFrame[][] = [];
		for (let combination = 1; combination < 1 << planes.size(); combination++) {
			result.push(planes.filter((_, i) => (combination & (1 << i)) !== 0));
		}
		return result;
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
		if (newell.Magnitude < epsilon) return this.getVolume(points);

		const planeNormal = newell.Unit;
		let maxOffset = 0;
		const flat = corners.map((p) => {
			const distance = p.sub(centroid).Dot(planeNormal);
			maxOffset = math.max(maxOffset, math.abs(distance));
			return p.sub(planeNormal.mul(distance));
		});
		if (maxOffset > flattenWarnDistance) {
			const volume = this.getVolume(points);
			if (volume) return volume;
		}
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

			// ghosts of the blocks that would be placed, built from the same requests as the placement
			const requests = this.shapeRequests(shape, pieces);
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
				if (request.id === DevShapeBlock.id) this.previewMesh(ghost, request.config);
			}
			// remove ghosts left over from a shape with more blocks
			for (let i = requests.size(); i < ghosts.size(); i++) {
				ghosts[i].Destroy();
				partsChanged = true;
			}
			if (partsChanged) BlockGhoster.ghostModel(model);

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
	private showGuide(line: readonly [Vector3, Vector3] | undefined) {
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
		let info = undefined;
		if (controller instanceof PlaceController.Touch) {
			info = controller.prevTarget;
			if (!info) return;
		}

		if (!this.targetPoint) {
			$warn("Target point does not exist!");
			return;
		}
		const hit = info ?? castCursor("world");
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
		const loftEnd = hit && this.endAt(hit);
		this.setHoveredEnd(loftEnd);

		const snap =
			!loftEnd && hit && gridPos && !snapToCorner(hit.part, hit.position, plate)
				? snapToCenterline(hit, hitFaceNormal(hit), gridPos, drawnMidpoints)
				: undefined;
		this.showGuide(snap?.line);

		const pos = loftEnd?.cframe.Position ?? snap?.position ?? gridPos;
		if (pos) {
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
	addPoint(pos: Vector3 | undefined) {
		if (!pos) return;
		if (this.isPickingLoft()) return this.pickEnd();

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
		const point = this.di.resolveForeignClass(ShapePoint, [pos, this.moveGrid, () => this.updateView()]);
		point.enable();
		points.push(point);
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
	/** The Shape Block holding a volume, sized to the box around the rounded corners the server builds it from */
	private volumeRequest(piece: ShapePiece): PlaceBlockRequest {
		const config = {
			shape: { type: "enum", config: "hull" },
			points: { type: "string", config: DevShape.writePoints(piece.points ?? []) },
		} as PlacedBlockConfig;
		const { min, max } = DevShape.bounds(DevShape.geometry(DevShape.params(config)));
		const template = this.blockList.blocks[DevShapeBlock.id]!.model.PrimaryPart!.Size;

		return {
			id: DevShapeBlock.id,
			color: this.selectedColor.get(),
			material: this.selectedMaterial.get(),
			scale: max.sub(min).Max(Vector3.one.mul(0.05)).div(template),
			location: piece.cframe.mul(new CFrame(min.add(max).div(2))),
			uuid: undefined,
			config,
		};
	}
	private shapeRequests(shape: ShapeDefinition, pieces: readonly ShapePiece[]): PlaceBlockRequest[] {
		const volumes = pieces.filter((piece) => piece.kind === "volume");
		if (!volumes.isEmpty()) return this.mirroredVolumes(volumes).map((piece) => this.volumeRequest(piece));

		const block = this.blockFor(shape);
		const rectangleBlock: CuratedBlock | undefined =
			block.rectangle !== undefined ? { id: block.rectangle, fits: block.fits } : undefined;

		const requests = pieces
			.flatmap((piece) => this.toPlaceRequests(piece, piece.kind === "block" ? (rectangleBlock ?? block) : block))
			// a NaN position can neither key the mirror set nor be placed
			.filter(({ location: { X, Y, Z } }) => X === X && Y === Y && Z === Z)
			// the server refuses the whole shape for one sliver
			.filter(({ scale }) => (scale ?? Vector3.one).findMin() >= BuildingManager.MinScale);
		return this.withMirrors(requests);
	}
	/** The volumes and their reflections, reflected corner by corner; one that reflects onto itself is kept once */
	private mirroredVolumes(volumes: readonly ShapePiece[]): ShapePiece[] {
		const result = [...volumes];
		const taken = new Set<string>();
		const worldCorners = (piece: ShapePiece) =>
			(piece.points ?? []).map((point) => piece.cframe.PointToWorldSpace(point));
		for (const piece of volumes) taken.add(cornersKey(worldCorners(piece)));

		for (const planes of this.mirrorCombinations()) {
			for (const piece of volumes) {
				const corners = worldCorners(piece).map((point) => reflectPoint(planes, point));
				const key = cornersKey(corners);
				if (taken.has(key)) continue;

				taken.add(key);
				result.push(volumePiece(corners));
			}
		}

		return result;
	}
	/** The loft from `a` to `b` and its reflections; one that reflects onto itself is kept once */
	private loftPlacements(a: LoftEnd, b: LoftEnd): LoftPlacement[] | undefined {
		const placement = LoftEnds.placement(a, b);
		if (!placement) return;

		const result = [placement];
		const key = (p: LoftPlacement) =>
			`${VectorUtils.roundVector3To(p.location.Position, 0.01)}|${DevShape.key(p.params)}`;
		const taken = new Set([key(placement)]);
		for (const planes of this.mirrorCombinations()) {
			const mirrored = LoftEnds.placement(reflectEnd(planes, a), reflectEnd(planes, b));
			if (!mirrored || taken.has(key(mirrored))) continue;

			taken.add(key(mirrored));
			result.push(mirrored);
		}

		return result;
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
				{ id: request.id, pos: request.location, scale: request.scale ?? Vector3.one },
				mode,
				this.blockList,
			);
			for (const mirror of mirrored) {
				const key = VectorUtils.roundVector3To(mirror.pos.Position, 0.001);
				if (taken.has(key)) continue;

				taken.add(key);
				result.push({ ...request, id: mirror.id, location: mirror.pos, scale: mirror.scale });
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

		const blocks = this.shapeRequests(shape, pieces);
		if (blocks.isEmpty()) return this.refuseShape(`${shape.displayName} is too small to place`);

		// placing yields, so the points are cleared before it rather than redrawn mid-request
		this.hideEverything();
		if (result?.warning) LogControl.instance.addLine(result.warning, Colors.yellow);

		const maxLength = this.blockFor(shape).maxLength;
		if (maxLength !== undefined && pieces.any((piece) => piece.size.Z > maxLength)) {
			LogControl.instance.addLine(`Stopped at the ${maxLength} stud limit`, Colors.yellow);
		}

		this.actionController.combine(`Place ${shape.displayName}`, () => {
			const response = this.building.placeOperation.execute({ plot, blocks });
			processPlaceResponse(response);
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

		if (this.loftStart && this.placedPoints.get().isEmpty()) {
			this.hideEverything();
			return;
		}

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

		this.loftStart = undefined;
		this.hoveredEnd = undefined;
		this.showEnd(this.endMarks.start, undefined);
		this.showEnd(this.endMarks.hover, undefined);
		this.loftView?.Destroy();
		this.loftView = undefined;

		this.pointsChange.Fire();
	}
	// fixme: should be Studio assets (the rim ring and face plate)
	private createEndMark() {
		const holder = Element.create("Part", {
			Name: "loftend",
			Transparency: 1,
			Anchored: true,
			CanCollide: false,
			CanQuery: false,
			CanTouch: false,
			Size: Vector3.one,
		});
		// a hollow CylinderHandleAdornment with AlwaysOnTop is not drawn at all
		const common = { Adornee: holder, AlwaysOnTop: false, Transparency: 0.3, Visible: false };
		return {
			holder,
			ring: Element.create("CylinderHandleAdornment", { ...common, Parent: holder }),
			face: Element.create("BoxHandleAdornment", { ...common, Parent: holder }),
		};
	}
	/** The ring around a rim or the plate on a face, on a part moved to the end */
	private showEnd(mark: ReturnType<ShapeTool["createEndMark"]>, loftEnd: LoftEnd | undefined, color = pointColor) {
		mark.ring.Visible = loftEnd?.round === true;
		mark.face.Visible = loftEnd?.round === false;
		if (!loftEnd) return;

		mark.holder.CFrame = loftEnd.cframe;
		mark.holder.Parent = Workspace;
		const width = 0.08;
		if (loftEnd.round) {
			const radius = math.max(loftEnd.size.X, loftEnd.size.Y) / 2;
			// the adornment's cylinder runs along its Z, the rim's axis is its Y
			mark.ring.CFrame = CFrame.Angles(math.pi / 2, 0, 0);
			mark.ring.Radius = radius + width;
			mark.ring.InnerRadius = math.max(0, radius - width);
			mark.ring.Height = width;
			mark.ring.Color3 = color;
		} else {
			mark.face.CFrame = CFrame.identity;
			mark.face.Size = new Vector3(loftEnd.size.X + width, width, loftEnd.size.Y + width);
			mark.face.Color3 = color;
		}
	}
	/** Whether the player may place the developer Shape Block the loft builds */
	private canLoft(): boolean {
		if (this.loftAllowed !== undefined) return this.loftAllowed;

		const block = this.blockList.blocks[DevShapeBlock.id];
		const player: BlockLimits.Player = {
			isDev: PlayerRank.isDev(Players.LocalPlayer),
			isAdmin: isAdmin(),
			achieved: (id) => this.playerData.data.get().achievements[id]?.completed === true,
		};
		return (this.loftAllowed =
			block !== undefined && BlockLimits.isVisible(block, player, this.playerData.data.get().blocks));
	}
	/** A rim the Line puts its point in the middle of, or in a developer's Polygon mode a loft end: a rim to start, then a rim or face */
	private endAt(hit: CursorHit): LoftEnd | undefined {
		const shape = this.shape.get();
		if (shape === lineShape) return LoftEnds.rimAt(this.blockList, hit.part, hit.position);
		if (shape !== polygonShape || !this.placedPoints.get().isEmpty() || !this.canLoft()) return;

		const start = this.loftStart;
		const loftEnd =
			LoftEnds.rimAt(this.blockList, hit.part, hit.position) ??
			(start ? LoftEnds.faceAt(hit.part, hit.normal) : undefined);
		if (start && loftEnd && loftEnd.part === start.part && loftEnd.cframe === start.cframe) return;

		return loftEnd;
	}
	private isPickingLoft(): boolean {
		if (this.shape.get() !== polygonShape || !this.placedPoints.get().isEmpty()) return false;
		return this.loftStart !== undefined || this.hoveredEnd !== undefined;
	}
	private setHoveredEnd(loftEnd: LoftEnd | undefined) {
		const previous = this.hoveredEnd;
		if (previous?.part === loftEnd?.part && previous?.cframe === loftEnd?.cframe) return;

		this.hoveredEnd = loftEnd;
		this.showEnd(this.endMarks.hover, loftEnd);
		this.updateLoftPreview();
	}
	private updateLoftPreview() {
		const start = this.loftStart;
		const loftEnd = this.hoveredEnd;
		const placements = start && loftEnd ? this.loftPlacements(start, loftEnd) : undefined;
		if (!placements) {
			this.loftView?.Destroy();
			this.loftView = undefined;
			return;
		}

		const template = this.blockList.blocks[DevShapeBlock.id]!.model;
		let view = this.loftView;
		if (!view) {
			view = new Instance("Model");
			view.Name = "loftghost";
			this.loftView = view;
		}

		const ghosts = view.GetChildren() as BlockModel[];
		for (let i = placements.size(); i < ghosts.size(); i++) ghosts[i].Destroy();
		if (ghosts.size() < placements.size()) {
			for (let i = ghosts.size(); i < placements.size(); i++) {
				const ghost = template.Clone();
				ghost.Parent = view;
				ghosts[i] = ghost;
			}
			BlockGhoster.ghostModel(view);
		}

		let canBePlaced = true;
		placements.forEach((placement, i) => {
			const ghost = ghosts[i];
			SharedBuilding.scale(ghost, template, placement.scale);
			ghost.PivotTo(placement.location);
			canBePlaced &&= BuildingManager.blockCanBePlacedAt(
				this.plot.get(),
				{ model: ghost },
				placement.location,
				Vector3.one,
			);
			this.previewMesh(ghost, placement.config);
		});
		BlockGhoster.setColor(canBePlaced ? allowedColor : forbiddenColor);
	}
	/**
	 * Bakes a Shape Block ghost's mesh on the client, the template having none. A ghost reshaped while its bake waited
	 * for its turn skips it, and only the newest mesh is applied
	 */
	private previewMesh(ghost: BlockModel, config: PlacedBlockConfig | undefined) {
		const params = DevShape.params(config);
		const key = DevShape.key(params);
		if (ghost.GetAttribute("meshKey") === key) return;
		ghost.SetAttribute("meshKey", key);

		const current = () => ghost.Parent !== undefined && ghost.GetAttribute("meshKey") === key;
		task.spawn(() => {
			const source = previewBaking.execute(() => {
				if (!current()) return;

				const [ok, mesh] = pcall(DevShape.bake, params);
				if (ok) return mesh;
				$warn("Shape preview could not be baked:", mesh);
			});
			if (!source) return;

			const shape = ghost.FindFirstChild("Shape");
			if (current() && shape?.IsA("MeshPart")) shape.ApplyMesh(source);
			source.Destroy();
		});
	}
	private pickEnd() {
		const refuse = (message: string) => {
			LogControl.instance.addLine(message, Colors.red);
			SoundController.getUISounds().Build.BlockPlaceError.Play();
		};

		const loftEnd = this.hoveredEnd;
		if (!loftEnd) return refuse("Pick a rim or a face to loft to");

		const start = this.loftStart;
		if (!start) {
			this.loftStart = loftEnd;
			this.showEnd(this.endMarks.start, loftEnd, allowedColor);
			SoundController.getUISounds().Build.BlockPlace.PlaybackSpeed = SoundController.randomSoundSpeed();
			SoundController.getUISounds().Build.BlockPlace.Play();
			this.pointsChange.Fire();
			return;
		}

		const placements = this.loftPlacements(start, loftEnd);
		if (!placements) return refuse("The ends are too far apart or too large for a loft");

		const plot = this.plot.get();
		const template = this.blockList.blocks[DevShapeBlock.id]!.model;
		const fits = placements.all((placement) =>
			BuildingManager.blockCanBePlacedAt(plot, { model: template }, placement.location, placement.scale),
		);
		if (!fits) return refuse("Loft cannot be formed here");

		this.hideEverything();
		this.actionController.combine("Place Loft", () => {
			const response = this.building.placeOperation.execute({
				plot,
				blocks: placements.map((placement) => ({
					id: DevShapeBlock.id,
					color: this.selectedColor.get(),
					material: this.selectedMaterial.get(),
					scale: placement.scale,
					location: placement.location,
					uuid: undefined,
					config: placement.config,
				})),
			});
			processPlaceResponse(response);
		});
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
