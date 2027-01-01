import { GuiService, Players, RunService, UserInputService, Workspace } from "@rbxts/services";
import { Signals } from "client/Signals";
import { setFallbackCursor } from "engine/client/gui/Cursor";
import { holdSlop } from "engine/client/gui/HoldPress";
import { Interface } from "engine/client/gui/Interface";
import { Keybinds } from "engine/client/Keybinds";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { HostedService } from "engine/shared/di/HostedService";
import { ObservableCollectionSet } from "engine/shared/event/ObservableCollection";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { ArgsSignal } from "engine/shared/event/Signal";
import { PlayerUtils } from "engine/shared/utils/PlayerUtils";
import { ButtonPresses } from "shared/blocks/blocks/grouped/ButtonBlocks";
import { BlockGroups } from "shared/building/BlockGroups";
import { BlockManager } from "shared/building/BlockManager";
import { PerspectiveService } from "shared/PerspectiveService";

export type CursorHit = {
	readonly part: BasePart;
	readonly block: BlockModel | undefined;
	readonly position: Vector3;
	readonly normal: Vector3;
	/** Undefined only when a plot cast landed on a different part than the engine's mouse */
	readonly surface: Enum.NormalId | undefined;
};

/** What a cast is allowed to hit: the current plot only, or everything but the local character */
export type CursorFilter = "plot" | "world";

type CacheSlot = {
	stale: boolean;
	hit: CursorHit | undefined;
};

const RAY_LENGTH = 1000;

/** Include list, filled with the current plot by BuildingMode */
export const plotRaycastParams = new RaycastParams();
plotRaycastParams.CollisionGroup = "BlockRaycast";

/** The block group the tools work on, with the groups inside it; undefined works on every block */
export const openBlockGroup = new ObservableValue<string | undefined>(undefined);
/** Groups hidden or locked in the Groups window; empty while build mode is off */
export const hiddenBlockGroups = new ObservableCollectionSet<string>();
export const lockedBlockGroups = new ObservableCollectionSet<string>();

const isInAny = (group: string | undefined, paths: ReadonlySet<string>): boolean => {
	if (group === undefined) return false;
	for (const path of paths) {
		if (BlockGroups.isIn(group, path)) return true;
	}

	return false;
};

/** Whether the block is in a hidden group */
export function isGroupHidden(block: BlockModel): boolean {
	return isInAny(BlockManager.manager.group.get(block), hiddenBlockGroups.get());
}

/** Whether the block is in the open group, or no group is open */
export function isInOpenGroup(block: BlockModel): boolean {
	const open = openBlockGroup.get();
	return open === undefined || BlockGroups.isIn(BlockManager.manager.group.get(block), open);
}

/** Whether the block is outside the open group or in a hidden or locked one: casts see through it and tools leave it out */
export function isOutOfReach(block: BlockModel): boolean {
	const group = BlockManager.manager.group.get(block);
	const open = openBlockGroup.get();
	if (open !== undefined && !BlockGroups.isIn(group, open)) return true;

	return isInAny(group, hiddenBlockGroups.get()) || isInAny(group, lockedBlockGroups.get());
}

/** False while the ESC menu is open, the player is dead, or the cursor is over a visible GUI element */
export function isCursorUsable(): boolean {
	if (GuiService.MenuIsOpen) return false;
	if (!PlayerUtils.isAlive(Players.LocalPlayer)) return false;
	if (Interface.isCursorOnVisibleGui()) return false;

	return true;
}

const caches = new Map<CursorFilter, CacheSlot>();
let cachedRay: Ray | undefined;
let cachedPoint: Vector3 | undefined;
const invalidateCaches = () => {
	cachedRay = undefined;
	cachedPoint = undefined;

	for (const [, cache] of caches) {
		cache.stale = true;
	}
};
// the world moves every frame, the ray moves with the cursor and with the camera
RunService.PostSimulation.Connect(invalidateCaches);
LocalPlayer.mouse.Move.Connect(invalidateCaches);
Signals.CAMERA.MOVED.Connect(invalidateCaches);

/** What is under the cursor, resolved at most once per frame per filter. No usability checks */
export function castCursor(filter: CursorFilter = "plot"): CursorHit | undefined {
	const cache = caches.getOrSet(filter, () => ({ stale: true, hit: undefined }) as CacheSlot);
	if (!cache.stale) return cache.hit;

	cache.stale = false;
	const hit = filter === "plot" ? castPlot() : readMouse();
	cache.hit = hit?.block && isOutOfReach(hit.block) ? castPastOutside(filter, hit) : hit;
	return cache.hit;
}

const worldParams = new RaycastParams();
// how far past a skipped hit the next cast starts, and how many parts of other groups one cast may pass through
const passStep = 0.01;
const maxPasses = 64;

/** Continues the cursor ray past blocks outside the open group, to the first hit that is not */
function castPastOutside(filter: CursorFilter, first: CursorHit): CursorHit | undefined {
	return castReachable(filter, first.position, getCursorRay().Direction);
}

/** The first hit along the ray that is not a block outside the open group */
function castReachable(filter: CursorFilter, from: Vector3, direction: Vector3): CursorHit | undefined {
	const params = filter === "plot" ? plotRaycastParams : worldParams;
	if (filter === "world") {
		const character = LocalPlayer.character.get();
		worldParams.ExcludeInstances = character ? [character] : [];
	}

	for (let i = 0; i < maxPasses; i++) {
		from = from.add(direction.mul(passStep));
		const result = Workspace.Raycast(from, direction.mul(RAY_LENGTH), params);
		if (!result) return;

		const block = BlockManager.tryGetBlockModelByPart(result.Instance);
		if (block && isOutOfReach(block)) {
			from = result.Position;
			continue;
		}

		return {
			part: result.Instance,
			block,
			position: result.Position,
			normal: result.Normal,
			surface: undefined,
		};
	}
}

function getScreenCenterRay(): Ray | undefined {
	const camera = PerspectiveService.camera();
	if (!camera) return;

	const { X: x, Y: y } = camera.ViewportSize;
	return camera.ViewportPointToRay(x / 2, y / 2);
}

/** What is in the middle of the screen, wherever the cursor or the last touch is */
export function castScreenCenter(filter: CursorFilter = "plot"): CursorHit | undefined {
	const ray = getScreenCenterRay();
	if (!ray) return;

	return castReachable(filter, ray.Origin, ray.Direction);
}

function castPlot(): CursorHit | undefined {
	const ray = getCursorRay();
	const hit = Workspace.Raycast(ray.Origin, ray.Direction.mul(RAY_LENGTH), plotRaycastParams);
	if (!hit) return;

	const mouse = LocalPlayer.mouse;
	return {
		part: hit.Instance,
		block: BlockManager.tryGetBlockModelByPart(hit.Instance),
		position: hit.Position,
		normal: hit.Normal,
		surface: hit.Instance === mouse.Target ? mouse.TargetSurface : undefined,
	};
}

// the engine casts its own mouse ray every frame anyway, so world hits are read rather than cast again
function readMouse(): CursorHit | undefined {
	const mouse = LocalPlayer.mouse;
	const part = mouse.Target;
	if (!part) return;

	const surface = mouse.TargetSurface;
	return {
		part,
		block: BlockManager.tryGetBlockModelByPart(part),
		position: getCursorPoint(),
		normal: part.CFrame.Rotation.VectorToWorldSpace(Vector3.FromNormalId(surface)),
		surface,
	};
}

/** World-space normal of the face under the cursor, the six directions Mouse.TargetSurface is limited to */
export function hitFaceNormal(hit: CursorHit): Vector3 {
	if (hit.surface) return hit.part.CFrame.Rotation.VectorToWorldSpace(Vector3.FromNormalId(hit.surface));

	return snapNormalToFace(hit.part, hit.normal);
}

/** Round a hit normal to the nearest face of the part, the six directions Mouse.TargetSurface is limited to */
export function snapNormalToFace(part: BasePart, normal: Vector3): Vector3 {
	const localNormal = part.CFrame.VectorToObjectSpace(normal);
	const x = math.abs(localNormal.X);
	const y = math.abs(localNormal.Y);
	const z = math.abs(localNormal.Z);

	const axis =
		x >= y && x >= z
			? new Vector3(math.sign(localNormal.X), 0, 0)
			: y >= z
				? new Vector3(0, math.sign(localNormal.Y), 0)
				: new Vector3(0, 0, math.sign(localNormal.Z));

	return part.CFrame.VectorToWorldSpace(axis);
}

/** Unit ray from the camera through the cursor, built once per frame. No screen coordinates, so no GUI inset to get wrong */
export function getCursorRay(): Ray {
	return (cachedRay ??= LocalPlayer.mouse.UnitRay);
}

/** Point under the cursor, 1000 studs out when pointing at nothing. Engine-side, unaffected by the filters */
export function getCursorPoint(): Vector3 {
	return (cachedPoint ??= LocalPlayer.mouse.Hit.Position);
}

const isLMB = (input: InputObject) =>
	input.UserInputType === Enum.UserInputType.MouseButton1 || input.UserInputType === Enum.UserInputType.Touch;

const isRMB = (input: InputObject) => input.UserInputType === Enum.UserInputType.MouseButton2;

// R2 is what Roblox's PlayerModule activates ClickDetectors with on a gamepad
const pressKeybind = Keybinds.registerDefinition(
	"rideMode_pressButton",
	["Ride mode", "Press Button block"],
	[["ButtonR2"]],
);

/** Seconds a finger stays down before it presses a Button block, to tell a press from turning the camera */
const TOUCH_PRESS_DELAY = 0.1;

/** decal 428074925, a pointing hand made as a mouse icon: its fingertip is at the centre, where the cursor points */
const CLICK_CURSOR = "rbxassetid://428074924";

/**
 * Whether the mouse is over a button it can press. The list runs top to bottom: an icon or label inside a button is
 * passed over to the button under it, and an Active frame on top takes the input, so a button under it does not count
 */
function isOverButton(): boolean {
	if (UserInputService.MouseBehavior !== Enum.MouseBehavior.Default) return false;

	const [inset] = GuiService.GetGuiInset();
	const at = UserInputService.GetMouseLocation().sub(inset);
	for (const gui of Interface.getPlayerGui().GetGuiObjectsAtPosition(at.X, at.Y)) {
		if (gui.IsA("GuiButton")) return gui.Interactable;
		if (gui.Active) return false;
	}

	return false;
}

@injectable
export class CursorService extends HostedService {
	/** Generic platform tap/touch/click start */
	readonly pressed = new ArgsSignal<[hit: CursorHit]>();
	/** Fires every frame while any button or finger is down */
	readonly held = new ArgsSignal<[hit: CursorHit]>();
	/** Fires once the last button or finger is released */
	readonly released = new ArgsSignal();
	/** PC-specific right mouse button click trigger */
	readonly rightPressed = new ArgsSignal<[hit: CursorHit]>();

	constructor(@inject keybinds: Keybinds) {
		super();

		let holding = false;

		type Press = { waiting?: RBXScriptConnection; released: boolean; release?: () => void };
		/** By what holds it down: a finger, the mouse or a key */
		const presses = new Map<InputObject | "mouse" | "key", Press>();
		/**
		 * Input comes at the start of a frame, when physics has moved the build and the camera has not followed yet: at 100
		 * studs per second the ray misses a button the cursor is on. After rendering both are where the player sees them
		 */
		const pressButton = (by: InputObject | "mouse" | "key", getRay: () => Ray | undefined) => {
			releaseButton(by);
			const press: Press = { released: false };
			presses.set(by, press);
			press.waiting = RunService.PreAnimation.Once(() => {
				press.waiting = undefined;
				const ray = getRay();
				press.release = ray && ButtonPresses.press(ray);
				if (press.released) press.release?.();
			});
		};
		const releaseButton = (by: InputObject | "mouse" | "key") => {
			const press = presses.get(by);
			if (!press) return;

			presses.delete(by);
			if (press.waiting) press.released = true;
			else press.release?.();
		};
		this.onDisable(() => {
			for (const [by] of presses) releaseButton(by);
		});

		/** Where each finger went down; it presses once it has stayed there, as one that moves turns the camera */
		const touches = new Map<InputObject, Vector2>();
		const positionOf = (input: InputObject) => new Vector2(input.Position.X, input.Position.Y);
		const pressByTouch = (touch: InputObject) => {
			const from = touches.get(touch);
			touches.delete(touch);
			if (!from || positionOf(touch).sub(from).Magnitude > holdSlop) return;

			pressButton(touch, () => PerspectiveService.camera()?.ScreenPointToRay(from.X, from.Y));
		};

		this.event.subscribeRegistration(() => {
			const press = keybinds.fromDefinition(pressKeybind);
			return [
				// "Pass", as R2 is also the throttle of a VehicleSeat
				press.onDown(() => {
					pressButton("key", getScreenCenterRay);
					return "Pass";
				}),
				press.onUp(() => {
					releaseButton("key");
					return "Pass";
				}),
			];
		});

		this.event.subscribe(UserInputService.InputBegan, (input, processed) => {
			if (processed) return;

			if (isRMB(input)) {
				const hit = this.getHit();
				if (hit) this.rightPressed.Fire(hit);
				return;
			}

			if (input.UserInputType === Enum.UserInputType.Touch) {
				if (!GuiService.MenuIsOpen && PlayerUtils.isAlive(Players.LocalPlayer)) {
					touches.set(input, positionOf(input));
					task.delay(TOUCH_PRESS_DELAY, () => pressByTouch(input));
				}
			} else if (isLMB(input) && isCursorUsable()) {
				pressButton("mouse", () => LocalPlayer.mouse.UnitRay);
			}

			if (!holding && isLMB(input)) {
				holding = true;
				const hit = this.getHit();
				if (hit) this.pressed.Fire(hit);
				return;
			}
		});

		this.event.subscribe(UserInputService.InputEnded, (input) => {
			if (!isLMB(input)) return;
			if (input.UserInputType === Enum.UserInputType.MouseButton1) {
				releaseButton("mouse");
			} else {
				// a quick tap lifts before the delay is over
				pressByTouch(input);
				releaseButton(input);
			}
			// ignore if nothing was pressed in the world
			if (!holding) return;

			holding = false;
			this.released.Fire();
		});

		this.event.subscribe(RunService.PostSimulation, () => {
			if (!holding) return;

			const hit = this.getHit();
			if (hit) this.held.Fire(hit);
		});

		// moves queued before the check runs share it; a click re-checks too, since it often hides the button it pressed
		let hovering = false;
		let queued = false;
		const refreshHover = () => {
			queued = false;
			const now = isOverButton();
			if (now === hovering) return;

			hovering = now;
			setFallbackCursor(now ? CLICK_CURSOR : undefined);
		};
		const queueHover = () => {
			if (queued) return;
			queued = true;
			task.defer(refreshHover);
		};
		this.event.subscribe(UserInputService.InputChanged, (input) => {
			if (input.UserInputType === Enum.UserInputType.MouseMovement) queueHover();
		});
		this.event.subscribe(UserInputService.InputEnded, (input) => {
			if (input.UserInputType === Enum.UserInputType.MouseButton1) queueHover();
		});
		this.onDisable(() => setFallbackCursor(undefined));
	}

	/** Unit ray from the camera through the cursor */
	getRay(): Ray {
		return getCursorRay();
	}

	/** Point under the cursor, 1000 studs out when pointing at nothing. Engine-side, unaffected by the filter */
	getPoint(): Vector3 {
		return getCursorPoint();
	}

	/** Part and block under the cursor */
	getHit(filter: CursorFilter = "plot"): CursorHit | undefined {
		if (!isCursorUsable()) return;

		return castCursor(filter);
	}
}
