import { ContentProvider, Lighting, Players, RunService, TweenService, Workspace } from "@rbxts/services";
import { Freecam } from "client/Freecam";
import { SceneRunner, SceneStep } from "client/scene/SceneRunner";
import { Interface } from "engine/client/gui/Interface";
import { InputController } from "engine/client/InputController";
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

/** One picture of a title; its place in the whole title is in fractions of the title's size */
type TitlePart = {
	readonly image: string;
	readonly center: Vector2;
	readonly size: Vector2;
};
/** A title in the middle of the screen: `text` fades in from left to right, then `icon` from the bottom up */
export type CutsceneTitle = {
	/** Fraction of the screen's width */
	readonly width: number;
	/** Width over height */
	readonly aspectRatio: number;
	readonly icon: TitlePart;
	readonly text: TitlePart;
};

type CutsceneView = {
	readonly position: Vector3;
	/** Degrees, as Studio shows a camera's rotation: pitch, yaw, roll */
	readonly rotation: Vector3;
};
/** A view the camera passes `at` this fraction of a move, 0 to 1 */
type CutsceneWaypoint = CutsceneView & { readonly at: number };

export type CutsceneShot = CutsceneView & {
	readonly fieldOfView: number;
	/** Hours, 0 to 24 */
	readonly timeOfDay: number;
	/** Seconds the camera takes to move here from the previous shot */
	readonly travel?: number;
	/** How the move here from the previous shot speeds up and slows down; Sine by default */
	readonly easing?: Enum.EasingStyle;
	/** Views the move here passes without stopping, in order; its yaw goes from one number to the next, never round past 180 */
	readonly through?: readonly CutsceneWaypoint[];
	/** Jumps straight here instead of moving from the previous shot; the first shot always does */
	readonly cut?: boolean;
	/** Seconds of a fade through black into this shot, half out and half in; jumps here as {@link cut} does */
	readonly transition?: number;
	/** Seconds the camera stays here */
	readonly hold?: number;
	/** Seconds of the move here still left when the hold begins; the camera moves on under the hold, title and fade */
	readonly moveOn?: number;
	/** Fades in as the hold begins and out after it, before the next shot or the fade to black */
	readonly title?: CutsceneTitle;
	/** Read on the last shot only: seconds of a fade to black after its hold, before the player is given back */
	readonly fadeOut?: number;
};

const defaults = { travel: 6, hold: 0.5 } as const;

const isPhone = InputController.getPhysicalInputType() === "Touch";

const Loading = {
	/** Seconds the first shot waits at most for the island's meshes and the shots' trees and surroundings */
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
	/** On a phone only the nearest: all of them hold most of the map in memory at once */
	touchDistances: [2500],
	spread: [-25, 0, 25],
	/** Points closer together than this are streamed in once */
	spacing: 2000,
	/** At most this many points; the server refuses more */
	points: 64,
	/** Shown on the black screen until the first shot */
	message: "Please be patient, game assets are loading",
	/** Added under it, except on a phone */
	qualityHint: "\nFor best experience, turn up your game quality",
} as const;

const Title = {
	/** Seconds the text takes to fade in, then the wait before the icon, then the icon's fade in */
	text: 1.2,
	pause: 0.5,
	icon: 1.6,
	/** Seconds both take to fade out after the shot's hold */
	out: 0.6,
	/** Width of the fade's soft edge, as a fraction of the picture */
	edge: 0.3,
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

const frameOf = ({ position, rotation }: CutsceneView) =>
	new CFrame(position).mul(CFrame.fromOrientation(math.rad(rotation.X), math.rad(rotation.Y), math.rad(rotation.Z)));

type ViewPoint = {
	readonly point: Vector3;
	/** 1-based number of the last shot that looks near it */
	lastShot: number;
};
/** Points covering what the shots look at, at most one per {@link Loading.spacing} studs and {@link Loading.points} in all */
const viewPoints = (shots: readonly CutsceneShot[]): readonly ViewPoint[] => {
	const cells = new Map<string, ViewPoint>();
	const points: ViewPoint[] = [];
	// the nearest of every shot first, so that the limit leaves out no shot
	const distances: readonly number[] = isPhone ? Loading.touchDistances : Loading.distances;
	for (const distance of distances) {
		for (const [i, shot] of ipairs(shots)) {
			const look = frameOf(shot).LookVector;
			for (const degrees of Loading.spread) {
				const direction = CFrame.Angles(0, math.rad(degrees), 0).VectorToWorldSpace(look);
				const point = shot.position.add(direction.mul(distance));
				const cell = point.div(Loading.spacing);
				const key = `${math.round(cell.X)},${math.round(cell.Y)},${math.round(cell.Z)}`;
				const existing = cells.get(key);
				if (existing) {
					existing.lastShot = math.max(existing.lastShot, i);
					continue;
				}
				if (points.size() >= Loading.points) continue;

				const viewPoint: ViewPoint = { point, lastShot: i };
				cells.set(key, viewPoint);
				points.push(viewPoint);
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

/** The view at `alpha` on a smooth curve through `path`, whose speed does not jump at its points however uneven they are */
const viewAlong = (path: readonly CutsceneWaypoint[], alpha: number): CFrame => {
	const last = path.size() - 1;
	let i = 0;
	while (i < last - 1 && alpha > path[i + 1].at) i++;
	const span = path[i + 1].at - path[i].at;
	const t = (alpha - path[i].at) / span;

	const curve = (key: "position" | "rotation") => {
		const speed = (j: number) => path[j + 1][key].sub(path[j][key]).div(path[j + 1].at - path[j].at);
		const speedAt = (j: number) => {
			if (j === 0) return speed(0);
			if (j === last) return speed(last - 1);
			return speed(j - 1).Lerp(speed(j), (path[j].at - path[j - 1].at) / (path[j + 1].at - path[j - 1].at));
		};
		const eased = t * t * (3 - 2 * t);
		return path[i][key]
			.Lerp(path[i + 1][key], eased)
			.add(speedAt(i).mul(span * t * (1 - t) * (1 - t)))
			.sub(speedAt(i + 1).mul(span * t * t * (1 - t)));
	};
	return frameOf({ position: curve("position"), rotation: curve("rotation") });
};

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

	private static surfaces?: { loaded: boolean };
	/** Starts loading the island's surface meshes, which every shot shows; the first shot waits for them */
	static prepare(): void {
		if (Cutscene.surfaces) return;

		const state = { loaded: false };
		Cutscene.surfaces = state;
		task.spawn(() => {
			const surfaces: Instance[] = [];
			for (const part of Workspace.WaitForChild("IslandMesh", Loading.limit)?.GetDescendants() ?? []) {
				if (part.IsA("MeshPart") && part.Transparency < 1) surfaces.push(part);
			}
			pcall(() => ContentProvider.PreloadAsync(surfaces));
			state.loaded = true;
		});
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
			() => Cutscene.surfaces?.loaded === true && trees.all((region) => region.isLoaded()),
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

		const points = viewPoints(shots);
		CustomRemotes.cutsceneFocus.send(points.map((p) => p.point));
		/** Stops streaming round what only the shots before this one looked at */
		const dropPassed = (shot: number) =>
			CustomRemotes.cutsceneFocus.send(points.filter((p) => p.lastShot >= shot).map((p) => p.point));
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
			ZIndex: 10,
		});
		const screen = Element.create("ScreenGui", {
			Name: "Cutscene",
			DisplayOrder: 1000,
			IgnoreGuiInset: true,
			ResetOnSpawn: false,
			Parent: Players.LocalPlayer.WaitForChild("PlayerGui"),
		});
		black.Parent = screen;
		const message = Element.create("TextLabel", {
			AnchorPoint: new Vector2(0.5, 0.5),
			BackgroundTransparency: 1,
			FontFace: Element.newFont(Enum.Font.Ubuntu, Enum.FontWeight.Bold),
			LineHeight: 1.4,
			Position: UDim2.fromScale(0.5, 0.5),
			Size: UDim2.fromScale(0.9, 0.5),
			Text: isPhone ? Loading.message : Loading.message + Loading.qualityHint,
			TextColor3: new Color3(1, 1, 1),
			TextSize: 28,
			TextWrapped: true,
			ZIndex: black.ZIndex + 1,
			Parent: screen,
		});
		this.screen = screen;
		this.black = black;
		const fade = (scope: Component, seconds: number, toBlack: boolean) =>
			this.runner.tween(
				scope,
				seconds,
				(alpha) => (black.BackgroundTransparency = toBlack ? 1 - alpha : alpha),
				Enum.EasingStyle.Linear,
			);

		const createTitle = ({ width, aspectRatio, icon, text }: CutsceneTitle) => {
			const frame = Element.create("Frame", {
				AnchorPoint: new Vector2(0.5, 0.5),
				BackgroundTransparency: 1,
				Position: UDim2.fromScale(0.5, 0.5),
				Size: UDim2.fromScale(width, 1),
				Visible: false,
			});
			Element.create("UIAspectRatioConstraint", { AspectRatio: aspectRatio, Parent: frame });
			const picture = (part: TitlePart) =>
				Element.create("ImageLabel", {
					AnchorPoint: new Vector2(0.5, 0.5),
					BackgroundTransparency: 1,
					Image: part.image,
					Position: UDim2.fromScale(part.center.X, part.center.Y),
					Size: UDim2.fromScale(part.size.X, part.size.Y),
					Parent: frame,
				});
			const iconLabel = picture(icon);
			const textLabel = picture(text);

			const half = Title.edge / 2;
			const transparency = new NumberSequence([
				new NumberSequenceKeypoint(0, 0),
				new NumberSequenceKeypoint(0.5 - half, 0),
				new NumberSequenceKeypoint(0.5 + half, 1),
				new NumberSequenceKeypoint(1, 1),
			]);
			// this far either way, the whole picture is past the soft edge
			const reach = 0.5 + half;
			/** Hides the picture until the returned function moves the edge along `direction`, by an alpha of 0 to 1 */
			const reveal = (label: ImageLabel, direction: Vector2) => {
				const gradient = Element.create("UIGradient", {
					Rotation: math.deg(math.atan2(direction.Y, direction.X)),
					Transparency: transparency,
					Parent: label,
				});
				const move = (alpha: number) => (gradient.Offset = direction.mul(reach * (2 * alpha - 1)));
				move(0);
				return move;
			};
			const revealText = reveal(textLabel, new Vector2(1, 0));
			const revealIcon = reveal(iconLabel, new Vector2(0, -1));

			frame.Parent = screen;
			this.onDestroy(() => frame.Destroy());
			task.spawn(() => pcall(() => ContentProvider.PreloadAsync([iconLabel, textLabel])));

			return {
				fadeIn: () => {
					frame.Visible = true;
					const showIcon = () => this.runner.tween(this, Title.icon, revealIcon, Enum.EasingStyle.Sine);
					const pause = () => this.runner.tween(this, Title.pause, () => {}, undefined, undefined, showIcon);
					this.runner.tween(this, Title.text, revealText, Enum.EasingStyle.Sine, undefined, pause);
				},
				fadeOut: () =>
					this.runner.tween(
						this,
						Title.out,
						(alpha) => (iconLabel.ImageTransparency = textLabel.ImageTransparency = alpha),
						Enum.EasingStyle.Linear,
					),
			};
		};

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
						this.runner.tween(
							this,
							Loading.fadeIn,
							(alpha) => (message.TextTransparency = alpha),
							Enum.EasingStyle.Linear,
						);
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
						dropPassed(i);
						fade(this, half, false);
					}),
				);
			} else if (!shot.cut) {
				const start = frameOf(from);
				const travel = shot.travel ?? defaults.travel;
				const moveOn = shot.moveOn ?? 0;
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
				const path = shot.through && [{ ...from, at: 0 }, ...shot.through, { ...shot, at: 1 }];
				this.runner.add({
					begin: (scope) =>
						this.runner.tween(
							moveOn > 0 ? this : scope,
							travel,
							(alpha) =>
								show(
									path
										? viewAlong(path, alpha)
										: new CFrame(catmullRom(p0, from.position, shot.position, p3, alpha)).mul(
												start.Lerp(to, alpha).Rotation,
											),
									from.fieldOfView + (shot.fieldOfView - from.fieldOfView) * alpha,
									timeBetween(from.timeOfDay, shot.timeOfDay, alpha),
								),
							shot.easing ?? Enum.EasingStyle.Sine,
							Enum.EasingDirection.InOut,
						),
					done: (elapsed) => elapsed >= travel - moveOn,
				});
			} else {
				this.runner.add(
					SceneStep.once(() => {
						show(to, shot.fieldOfView, shot.timeOfDay);
						dropPassed(i);
					}),
				);
			}

			// ipairs counts from 1, so shots[i] is the shot after this one; before a jump there, the character goes ahead
			const upcoming = shots[i];
			const jumpsNext = upcoming !== undefined && (upcoming.cut || upcoming.transition !== undefined);
			const hold = shot.hold ?? defaults.hold;
			const title = shot.title && createTitle(shot.title);
			this.runner.add({
				begin: () => {
					title?.fadeIn();
					if (jumpsNext) ahead = frameOf(upcoming);
				},
				done: (elapsed) => elapsed >= hold,
			});
			if (title) this.runner.add({ begin: title.fadeOut, done: (elapsed) => elapsed >= Title.out });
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
