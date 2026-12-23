import { ContentProvider, Lighting, Players, RunService, TweenService, Workspace } from "@rbxts/services";
import { Freecam } from "client/Freecam";
import { SceneRunner, SceneStep } from "client/scene/SceneRunner";
import { Interface } from "engine/client/gui/Interface";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { Component } from "engine/shared/component/Component";
import { Element } from "engine/shared/Element";
import { PerspectiveService } from "shared/PerspectiveService";
import { CustomRemotes } from "shared/Remotes";
import type { AtmosphereService } from "client/AtmosphereService";
import type { DayCycleController } from "client/controller/DayCycleController";
import type { FoliageController } from "client/controller/FoliageController";
import type { MusicController } from "client/controller/sound/MusicController";
import type { PopupController } from "client/gui/PopupController";

export type CutsceneShot = {
	readonly position: Vector3;
	/** Degrees, as Studio shows a camera's rotation: pitch, yaw, roll */
	readonly rotation: Vector3;
	readonly fieldOfView: number;
	/** Hours, 0 to 24 */
	readonly timeOfDay: number;
	/** Seconds the camera takes to move here from the previous shot */
	readonly travel?: number;
	/** How the move here from the previous shot speeds up and slows down; Sine by default */
	readonly easing?: Enum.EasingStyle;
	/** Jumps straight here instead of moving from the previous shot; the first shot always does */
	readonly cut?: boolean;
	/** Seconds of a fade through black into this shot, half out and half in; jumps here as {@link cut} does */
	readonly transition?: number;
	/** Seconds the camera stays here */
	readonly hold?: number;
	/** Read on the last shot only: seconds of a fade to black after its hold, before the player is given back */
	readonly fadeOut?: number;
};

const defaults = { travel: 6, hold: 0.5 } as const;

const Loading = {
	/** Seconds to wait at most for the island's meshes to load, and for the shots' trees and surroundings after that */
	limit: 40,
	/** Seconds the camera spends under black at each shot it will jump to, so what that shot shows is asked for early */
	visit: 1,
	/** Seconds the first shot is given to load at least, under black, after those visits */
	firstShot: 3,
	/** Trees are loaded round points this many studs apart along the camera's path */
	treeSpacing: 1000,
	/** Seconds of the fade in from black to the first shot, and to the game at the end */
	fadeIn: 0.5,
	/** Seconds the screen stays black at the end, while the camera and the trees catch up with the player */
	arrival: 0.5,
	/** What a shot looks at is streamed in round points this far ahead, along these directions in degrees either side */
	distances: [2500, 5000, 7500],
	spread: [-25, 0, 25],
	/** Points closer together than this are streamed in once */
	spacing: 2000,
	/** At most this many points; the server refuses more */
	points: 64,
} as const;

/**
 * Streaming follows the player's character, so the character rides along this far behind the camera, out of sight, and
 * goes on ahead to the next shot before a cut
 */
const behindCamera = new CFrame(0, 0, 30);

/** The PlayerModule's own camera and movement handlers; its CameraModule moves the camera on this render step every frame */
type PlayerModule = {
	GetCameras(this: PlayerModule): { Update(this: unknown, dt: number): void };
	GetControls(this: PlayerModule): { Enable(this: unknown): void; Disable(this: unknown): void };
};
const cameraRenderStep = "cameraRenderUpdate";

const frameOf = (shot: CutsceneShot) =>
	new CFrame(shot.position).mul(
		CFrame.fromOrientation(math.rad(shot.rotation.X), math.rad(shot.rotation.Y), math.rad(shot.rotation.Z)),
	);

/** Points covering what the shots look at, at most one per {@link Loading.spacing} studs and {@link Loading.points} in all */
const viewPoints = (shots: readonly CutsceneShot[]): Vector3[] => {
	const cells = new Set<string>();
	const points: Vector3[] = [];
	for (const shot of shots) {
		const look = frameOf(shot).LookVector;
		for (const degrees of Loading.spread) {
			const direction = CFrame.Angles(0, math.rad(degrees), 0).VectorToWorldSpace(look);
			for (const distance of Loading.distances) {
				const point = shot.position.add(direction.mul(distance));
				const cell = point.div(Loading.spacing);
				const key = `${math.round(cell.X)},${math.round(cell.Y)},${math.round(cell.Z)}`;
				if (cells.has(key) || points.size() >= Loading.points) continue;

				cells.add(key);
				points.push(point);
			}
		}
	}
	return points;
};

/** Whether the camera moves into `shot` rather than jumping there */
const movedInto = (shot: CutsceneShot, isFirst: boolean) => !isFirst && !shot.cut && shot.transition === undefined;

/** Points along the camera's path, for loading the trees round it */
const pathPoints = (shots: readonly CutsceneShot[]): Vector3[] => {
	const points: Vector3[] = [];
	let previous: CutsceneShot | undefined;
	for (const shot of shots) {
		if (!previous || !movedInto(shot, false)) {
			points.push(shot.position);
		} else {
			const move = shot.position.sub(previous.position);
			const pieces = math.ceil(move.Magnitude / Loading.treeSpacing);
			for (let i = 1; i <= pieces; i++) points.push(previous.position.add(move.mul(i / pieces)));
		}
		previous = shot;
	}
	return points;
};

/** The Catmull-Rom curve from `p1` to `p2` at `t`, shaped by the points either side; an end repeats its own point */
const catmullRom = (p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, t: number) =>
	p1
		.mul(2)
		.add(p2.sub(p0).mul(t))
		.add(
			p0
				.mul(2)
				.sub(p1.mul(5))
				.add(p2.mul(4))
				.sub(p3)
				.mul(t * t),
		)
		.add(
			p1
				.mul(3)
				.sub(p0)
				.sub(p2.mul(3))
				.add(p3)
				.mul(t * t * t),
		)
		.mul(0.5);

/** The time of day `alpha` of the way from `from` to `to`, going forward round the clock */
const timeBetween = (from: number, to: number, alpha: number) => (from + ((to - from) % 24) * alpha) % 24;

/**
 * Flies the camera through its shots, one runner step each, with the interface hidden, and gives the camera, interface,
 * clock and character back when it ends. Nothing else may move the camera or set the clock meanwhile: {@link play} holds
 * the services that do
 */
export class Cutscene extends Component {
	/** Whether one is on screen, its loading under black included */
	static isPlaying = false;

	readonly runner = this.parent(new SceneRunner());
	/** Outlive the cutscene: {@link play} clears them once the player has arrived */
	private readonly screen: ScreenGui;
	private readonly black: Frame;

	/** Loads the island's surface meshes, which every shot shows, for at most {@link Loading.limit} seconds */
	static prepare(): void {
		const deadline = os.clock() + Loading.limit;
		const surfaces: Instance[] = [];
		for (const part of Workspace.FindFirstChild("IslandMesh")?.GetDescendants() ?? []) {
			if (part.IsA("MeshPart") && part.Transparency < 1) surfaces.push(part);
		}

		let loaded = false;
		task.spawn(() => {
			pcall(() => ContentProvider.PreloadAsync(surfaces));
			loaded = true;
		});
		while (!loaded && os.clock() < deadline) task.wait();
	}

	/**
	 * Plays `shots` and returns once they have ended. The game's services have to be running: they load the trees and the
	 * sea, draw the sky and lights, and hide the parts that only mark places in the map. `music` names the build mode
	 * track that starts with the first shot and plays on after the last. `arrive` runs once the player is
	 * given back, while a last shot's {@link CutsceneShot.fadeOut} still covers the screen
	 */
	static play(shots: readonly CutsceneShot[], music: string, di: DIContainer, arrive?: () => void): void {
		Cutscene.isPlaying = true;
		Cutscene.prepare();

		const dayCycle = di.resolve<DayCycleController>();
		dayCycle.disable();
		const atmosphere = di.resolve<AtmosphereService>();
		atmosphere.clearView = true;
		const freecams = [Freecam.toggle, Freecam.cinematicToggle];
		for (const freecam of freecams) freecam.canExecute.and("cutscene", false);

		const foliage = di.resolve<FoliageController>();
		const trees = pathPoints(shots).map((point) => foliage.loadRegion(point));
		const musicController = di.resolve<MusicController>();
		musicController.stopAll();
		const cutscene = new Cutscene(
			shots,
			() => trees.all((region) => region.isLoaded()),
			() => musicController.playBuildingTrack(music),
		);
		cutscene.enable();
		while (!cutscene.isDestroyed()) task.wait();

		for (const freecam of freecams) freecam.canExecute.and("cutscene", undefined);
		atmosphere.clearView = false;
		dayCycle.enable();
		// a popup that opened out of sight meanwhile holds the character still, as any open popup does
		if (di.resolve<PopupController>().isShown.get()) LocalPlayer.getPlayerModule().GetControls().Disable();

		arrive?.();
		Cutscene.isPlaying = false;
		for (const region of trees) region.release();
		task.wait(Loading.arrival);
		const { screen, black } = cutscene;
		const reveal = TweenService.Create(black, new TweenInfo(Loading.fadeIn, Enum.EasingStyle.Linear), {
			BackgroundTransparency: 1,
		});
		reveal.Completed.Once(() => screen.Destroy());
		reveal.Play();
	}

	/** The first shot waits for `isReady`, for at most {@link Loading.limit} seconds; `onShown` runs as it appears */
	constructor(shots: readonly CutsceneShot[], isReady: () => boolean, onShown: () => void) {
		super();

		const camera = PerspectiveService.camera()!;
		const cameraType = camera.CameraType;
		const view = camera.CFrame;
		const fieldOfView = camera.FieldOfView;
		const clockTime = Lighting.ClockTime;
		camera.CameraType = Enum.CameraType.Scriptable;

		const playerModule = require(
			Players.LocalPlayer.FindFirstChildOfClass("PlayerScripts")!.WaitForChild("PlayerModule") as ModuleScript,
		) as PlayerModule;
		const cameras = playerModule.GetCameras();
		const controls = playerModule.GetControls();
		RunService.UnbindFromRenderStep(cameraRenderStep);
		controls.Disable();

		CustomRemotes.cutsceneFocus.send(viewPoints(shots));
		this.onDestroy(() => CustomRemotes.cutsceneFocus.send([]));

		const guis = [Interface.getInterface(), Interface.getUnscaled(), Interface.getPopupUI()];
		const shown = guis.map((gui) => gui.Enabled);
		for (const gui of guis) gui.Enabled = false;

		// an open popup blurs the world
		const blur = Lighting.FindFirstChild("Blur") as BlurEffect | undefined;
		const blurred = blur?.Enabled ?? false;
		if (blur) blur.Enabled = false;

		// the character is moved, not anchored: an anchored part moved on the client is not replicated
		const root = () => Players.LocalPlayer.Character?.FindFirstChild("HumanoidRootPart") as BasePart | undefined;
		let home: CFrame | undefined;
		let focus: CFrame | undefined;
		let ahead: CFrame | undefined;
		this.event.subscribe(RunService.Heartbeat, () => {
			const part = root();
			const target = ahead ?? focus;
			if (!part || !target) return;

			home ??= part.CFrame;
			part.CFrame = target.mul(behindCamera);
			part.AssemblyLinearVelocity = Vector3.zero;
			part.AssemblyAngularVelocity = Vector3.zero;
		});

		this.onDestroy(() => {
			RunService.BindToRenderStep(cameraRenderStep, Enum.RenderPriority.Camera.Value, (dt) => cameras.Update(dt));
			controls.Enable();
			// the PlayerModule goes on from wherever the camera looks
			PerspectiveService.moveCamera(camera, view);
			camera.CameraType = cameraType;
			camera.FieldOfView = fieldOfView;
			PerspectiveService.follow(camera, LocalPlayer.humanoid.get());
			Lighting.ClockTime = clockTime;
			guis.forEach((gui, i) => (gui.Enabled = shown[i]));
			if (blur) blur.Enabled = blurred;

			const part = root();
			if (part && home) {
				part.CFrame = home;
				part.AssemblyLinearVelocity = Vector3.zero;
			}
		});

		const black = Element.create("Frame", {
			BackgroundColor3: new Color3(0, 0, 0),
			BackgroundTransparency: 0,
			BorderSizePixel: 0,
			Size: UDim2.fromScale(1, 1),
		});
		const screen = Element.create("ScreenGui", {
			Name: "Cutscene",
			DisplayOrder: 1000,
			IgnoreGuiInset: true,
			ResetOnSpawn: false,
			Parent: Players.LocalPlayer.WaitForChild("PlayerGui"),
		});
		black.Parent = screen;
		this.screen = screen;
		this.black = black;
		const fade = (scope: Component, seconds: number, toBlack: boolean) =>
			this.runner.tween(
				scope,
				seconds,
				(alpha) => (black.BackgroundTransparency = toBlack ? 1 - alpha : alpha),
				Enum.EasingStyle.Linear,
			);

		const show = (frame: CFrame, fov: number, time: number) => {
			PerspectiveService.moveCamera(camera, frame, frame);
			camera.FieldOfView = fov;
			Lighting.ClockTime = time;
			focus = frame;
			ahead = undefined;
		};

		// under black, the camera and the character visit the shots they will jump to, then wait at the first one
		for (const shot of shots) {
			if (shot === shots[0] || movedInto(shot, false)) continue;
			this.runner.add({
				begin: () => show(frameOf(shot), shot.fieldOfView, shot.timeOfDay),
				done: (elapsed) => elapsed >= Loading.visit,
			});
		}
		const first = shots[0];
		if (first) {
			this.runner.add({
				begin: () => show(frameOf(first), first.fieldOfView, first.timeOfDay),
				done: (elapsed) =>
					elapsed >= Loading.limit ||
					(elapsed >= Loading.firstShot && ContentProvider.RequestQueueSize === 0 && isReady()),
			});
		}

		let previous: CutsceneShot | undefined;
		for (const [i, shot] of ipairs(shots)) {
			const from = previous;
			const to = frameOf(shot);
			if (!from) {
				this.runner.add(
					SceneStep.once(() => {
						show(to, shot.fieldOfView, shot.timeOfDay);
						fade(this, Loading.fadeIn, false);
						onShown();
					}),
				);
			} else if (shot.transition !== undefined) {
				const half = shot.transition / 2;
				this.runner.add({ begin: (scope) => fade(scope, half, true), done: (elapsed) => elapsed >= half });
				// the fade back in runs alongside the shot's hold and the move after it, so a move starts at the cut
				this.runner.add(
					SceneStep.once(() => {
						show(to, shot.fieldOfView, shot.timeOfDay);
						fade(this, half, false);
					}),
				);
			} else if (!shot.cut) {
				const start = frameOf(from);
				const travel = shot.travel ?? defaults.travel;
				// moves that run on into each other with no hold between follow one smooth curve through their points
				const before = shots[i - 3];
				const after = shots[i];
				const p0 =
					before && movedInto(from, i === 2) && (from.hold ?? defaults.hold) === 0
						? before.position
						: from.position;
				const p3 =
					after && movedInto(after, false) && (shot.hold ?? defaults.hold) === 0
						? after.position
						: shot.position;
				this.runner.add({
					begin: (scope) =>
						this.runner.tween(
							scope,
							travel,
							(alpha) =>
								show(
									new CFrame(catmullRom(p0, from.position, shot.position, p3, alpha)).mul(
										start.Lerp(to, alpha).Rotation,
									),
									from.fieldOfView + (shot.fieldOfView - from.fieldOfView) * alpha,
									timeBetween(from.timeOfDay, shot.timeOfDay, alpha),
								),
							shot.easing ?? Enum.EasingStyle.Sine,
							Enum.EasingDirection.InOut,
						),
					done: (elapsed) => elapsed >= travel,
				});
			} else {
				this.runner.add(SceneStep.once(() => show(to, shot.fieldOfView, shot.timeOfDay)));
			}

			// ipairs counts from 1, so shots[i] is the shot after this one; before a jump there, the character goes ahead
			const upcoming = shots[i];
			const jumpsNext = upcoming !== undefined && (upcoming.cut || upcoming.transition !== undefined);
			const hold = shot.hold ?? defaults.hold;
			this.runner.add({
				begin: () => {
					if (jumpsNext) ahead = frameOf(upcoming);
				},
				done: (elapsed) => elapsed >= hold,
			});
			previous = shot;
		}

		const fadeOut = previous?.fadeOut;
		if (fadeOut !== undefined) {
			this.runner.add({ begin: () => fade(this, fadeOut, true), done: (elapsed) => elapsed >= fadeOut });
		}

		this.event.subscribe(this.runner.finished, () => this.destroy());
		this.onEnable(() => this.runner.start());
	}
}
