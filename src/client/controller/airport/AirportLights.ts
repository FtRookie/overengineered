import { CollectionService, Lighting, RunService, Workspace } from "@rbxts/services";
import { Element } from "engine/shared/Element";
import { PerspectiveService } from "shared/PerspectiveService";
import type { Component } from "engine/shared/component/Component";

/** White, a bright core fading to clear at the edge; tinted per light */
const glowImage = "rbxassetid://74635188871700";

const Glow = {
	minPixels: 7, // lamps themselves are not drawn far away
	maxPixels: 60,
	/** Glow diameter as a multiple of the lamp's */
	scale: 4,
	maxDistance: 60000,
	/** A directional light is at full strength within acos(1 / spread) of its axis, fading to nothing side-on */
	spread: 1.6,
	/** Lights dimmer than this are not drawn */
	cutoff: 0.02,
} as const;

const Dusk = {
	checkInterval: 2,
	/** Sun elevation in degrees where the lights start to show, and where they are at full strength */
	offAbove: 6,
	fullBelow: -2,
	/** Seconds the lights take to fade fully in or out */
	fade: 4,
} as const;

const Festive = {
	/** Seconds before the colours move one lamp along */
	period: 1,
	colors: [
		Color3.fromRGB(255, 40, 35),
		Color3.fromRGB(40, 220, 90),
		Color3.fromRGB(255, 190, 60),
		Color3.fromRGB(235, 240, 255),
	],
} as const;

const white = new Color3(1, 1, 1);
const today = DateTime.now().ToLocalTime();

export type AirportLight = {
	readonly position: Vector3;
	readonly size: number; // studs
	/** Enlarges the drawn glow, past the pixel limits too, so it stands out at any distance; 1 without */
	readonly glowScale?: number;
	/** Slides a gradient down over the glow, tinted by `color`; none without */
	readonly wipe?: {
		/** From the top down */
		readonly colors: ColorSequence;
		/** 0 shows only the last colour, 1 only the first; `step` changes it */
		amount: number;
	};
	/** Draws the glow over the scene, so the ground does not cut it off; `step` then has to dim it where the lamp is hidden */
	readonly onTop?: boolean;
	/** A second, fainter glow around the first, to tell the light apart from the others; none without */
	readonly halo?: {
		/** Diameter as a multiple of the glow's */
		readonly scale: number;
		/** 0 to 1, times the light's own */
		readonly brightness: number;
	};
	readonly facing?: Vector3; // world; none for an omnidirectional light
	color: Color3;
	readonly backColor?: Color3; // seen from behind a facing light, which is dark there without it
	brightness: number; // 0 to 1
	readonly step?: (light: AirportLight, camera: Vector3, t: number) => void;
};

const lights: AirportLight[] = [];
const indices = new Map<AirportLight, number>();
/** A box around every lamp; removing some does not shrink it */
let boxMin: Vector3 | undefined;
let boxMax: Vector3 | undefined;

let anchor: Part | undefined;
const attachments: Attachment[] = [];
const billboards: BillboardGui[] = [];
const labels: ImageLabel[] = [];
const shownPosition: Vector3[] = [];
const shownSize: number[] = [];
const shownColor: Color3[] = [];
const shownTransparency: number[] = [];
const shownOnTop: boolean[] = [];
const gradients: { [k in number]?: UIGradient } = {};
const shownWipe: { [k in number]?: number } = {};
let shown = 0;

let stepping: RBXScriptConnection | undefined;
let checking = false;
let strength = 0;
let target = 0;
let hidden = false;

const hideFrom = (count: number) => {
	for (let i = count; i < shown; i++) {
		billboards[i].Enabled = false;
	}
	shown = count;
};

const stopRendering = () => {
	stepping?.Disconnect();
	stepping = undefined;
	strength = 0;
	hideFrom(0);
};

const show = (
	i: number,
	position: Vector3,
	size: number,
	color: Color3,
	transparency: number,
	onTop: boolean,
	wipe: AirportLight["wipe"],
) => {
	let label = labels[i];
	if (!label) {
		anchor ??= Element.create("Part", {
			Name: "AirportLights",
			Anchored: true,
			CanCollide: false,
			CanQuery: false,
			CanTouch: false,
			Transparency: 1,
			Size: Vector3.one,
			CFrame: CFrame.identity,
			Parent: Workspace,
		});
		const attachment = Element.create("Attachment", { Parent: anchor });
		const billboard = Element.create("BillboardGui", {
			AlwaysOnTop: false,
			LightInfluence: 0,
			Enabled: false,
			Parent: attachment,
		});
		label = Element.create("ImageLabel", {
			BackgroundTransparency: 1,
			Image: glowImage,
			Size: UDim2.fromScale(1, 1),
			Parent: billboard,
		});
		attachments[i] = attachment;
		billboards[i] = billboard;
		labels[i] = label;
	}

	// each write crosses into the engine, so only what changed since the glow's last frame is written
	if (position !== shownPosition[i]) {
		shownPosition[i] = position;
		attachments[i].Position = position;
	}
	if (size !== shownSize[i]) {
		shownSize[i] = size;
		billboards[i].Size = UDim2.fromOffset(size, size);
	}
	if (color !== shownColor[i]) {
		shownColor[i] = color;
		label.ImageColor3 = color;
	}
	if (transparency !== shownTransparency[i]) {
		shownTransparency[i] = transparency;
		label.ImageTransparency = transparency;
	}
	if (onTop !== shownOnTop[i]) {
		shownOnTop[i] = onTop;
		billboards[i].AlwaysOnTop = onTop;
	}
	if (wipe?.amount !== shownWipe[i]) {
		shownWipe[i] = wipe?.amount;

		let gradient = gradients[i];
		if (wipe && !gradient) {
			gradient = Element.create("UIGradient", { Rotation: 90, Parent: label });
			gradients[i] = gradient;
		}
		if (gradient) {
			gradient.Enabled = wipe !== undefined;
			if (wipe) {
				gradient.Color = wipe.colors;
				gradient.Offset = new Vector2(0, wipe.amount * 2 - 1);
			}
		}
	}
	if (i >= shown) billboards[i].Enabled = true;
};

/** Whether every lamp is outside the camera's view, from the box around them */
const areAllOffScreen = (camera: Camera, focal: number): boolean => {
	if (!boxMin || !boxMax) return true;

	const { LookVector: look, RightVector: right, UpVector: up } = camera.CFrame;
	const { X: width, Y: height } = camera.ViewportSize;
	const half = boxMax.sub(boxMin).div(2);
	const middle = boxMin.add(half).sub(camera.CFrame.Position);
	const across = look.mul(width / (2 * focal));
	const along = look.mul(height / (2 * focal));
	// the normals of the view's sides, pointing into it: the box is out of view when it is wholly behind one of them
	return [look, across.add(right), across.sub(right), along.add(up), along.sub(up)].any(
		(side) => middle.Dot(side) + half.Dot(side.Abs()) < 0,
	);
};

const render = (dt: number) => {
	strength = math.clamp(target, strength - dt / Dusk.fade, strength + dt / Dusk.fade);
	if (strength <= 0 && target <= 0) return stopRendering();

	const camera = PerspectiveService.camera();
	if (!camera) return;

	const from = camera.CFrame.Position;
	const look = camera.CFrame.LookVector;
	const focal = camera.ViewportSize.Y / (2 * math.tan(math.rad(camera.FieldOfView) / 2));
	const t = time();
	const offScreen = areAllOffScreen(camera, focal);

	let count = 0;
	for (const light of lights) {
		// off screen too: the PAPI's fades and the spread of its casts depend on running every frame
		light.step?.(light, from, t);
		if (offScreen || light.brightness <= 0) continue;

		const to = from.sub(light.position);
		const distance = to.Magnitude;
		if (distance === 0 || distance > Glow.maxDistance) continue;

		const depth = -to.Dot(look);
		if (depth <= 0) continue;

		let color = light.color;
		let intensity = light.brightness * strength;
		if (light.facing) {
			let along = light.facing.Dot(to) / distance;
			if (along < 0) {
				if (!light.backColor) continue;

				along = -along;
				color = light.backColor;
			}
			intensity *= math.min(1, along * Glow.spread);
		}
		if (intensity < Glow.cutoff) continue;

		const [, onScreen] = camera.WorldToViewportPoint(light.position);
		if (!onScreen) continue;

		const size = math.round(
			math.clamp((light.size * Glow.scale * focal) / depth, Glow.minPixels, Glow.maxPixels) *
				(light.glowScale ?? 1),
		);
		// the glow is a flat card at the lamp, so it is drawn its own radius nearer the camera, clear of the lamp's part
		const onTop = light.onTop ?? false;
		let radius = (size / 2) * (depth / focal);
		if (light.halo) {
			const haloSize = math.round(size * light.halo.scale);
			const haloRadius = (haloSize / 2) * (depth / focal);
			show(
				count,
				light.position.add(to.mul(haloRadius / distance)),
				haloSize,
				color,
				1 - intensity * light.halo.brightness,
				onTop,
				light.wipe,
			);
			count++;
			// the glow goes in front of its halo
			radius += haloRadius;
		}
		show(count, light.position.add(to.mul(radius / distance)), size, color, 1 - intensity, onTop, light.wipe);
		count++;
	}
	hideFrom(count);
};

const check = () => {
	if (lights.size() === 0) {
		checking = false;
		return;
	}

	const elevation = math.deg(math.asin(Lighting.GetSunDirection().Y));
	target = hidden ? 0 : math.clamp((Dusk.offAbove - elevation) / (Dusk.offAbove - Dusk.fullBelow), 0, 1);
	if (target > 0) stepping ??= RunService.PreRender.Connect(render);
	task.delay(Dusk.checkInterval, check);
};

/**
 * Points of light drawn over the airport's lamps, which the engine stops drawing at a distance; shown from dusk to dawn.
 *
 * Each glow is a BillboardGui from a pool, on its own attachment, moved every frame to a visible lamp, so terrain and
 * parts in front of a lamp hide its glow. Screen space was measured against it below and dropped: it drew glows
 * through the world.
 *
 * Measured 2026-12-17 in a solo Studio playtest of NEW MAP (placeId 110449973897299): 2,042 tagged lamps, night,
 * camera circling the airport 9,000 studs out every frame, map and triangle terrain removed on the client so only the
 * glows render. Device Simulator iPhone 16 (733x392 viewport), play quality 10; the simulator does not slow the CPU or
 * GPU, so these are desktop speeds. 6 rounds of 15 s per method, alternating; ms per frame; 1% low is the mean of the
 * slowest 1% of frames, 1% high of the fastest.
 *
 * | method                                         | frame 1% low / avg / 1% high | round avgs  | render CPU | Luau avg / 1% low | drawn |
 * |------------------------------------------------|------------------------------|-------------|------------|-------------------|-------|
 * | nothing drawn                                  | 35.1 / 16.5 / 14.5           | 15.7 - 17.6 | 12.8       | -                 | 0     |
 * | screen space, one ScreenGui of labels          | 37.6 / 20.0 / 16.7           | 19.2 - 21.1 | 13.5       | 1.45 / 4.49       | 462   |
 * | BillboardGui per lamp, off when facing away    | 40.9 / 19.4 / 16.0           | 18.5 - 20.7 | 14.7       | 0.13 / 0.49       | 498   |
 * | BillboardGui per lamp, off unless on screen    | 49.4 / 20.1 / 16.2           | 18.6 - 22.4 | 14.8       | 0.61 / 1.88       | 467   |
 * | 500 BillboardGuis re-pointed to visible lamps  | 43.6 / 19.0 / 16.2           | 18.3 - 19.9 | 14.0       | 0.67 / 1.74       | 393   |
 *
 * - Average frame time is a tie: every method adds 2.5-3.6 ms, and the differences between methods are smaller than
 *   the spread between rounds of one method. Shorter runs (3 rounds of 5 s) had put billboards ahead by up to 4 ms;
 *   that did not hold.
 * - Screen space has the best 1% low and the lowest render CPU; every billboard variant costs 0.5-1.3 ms more there.
 * - Billboards use far less Luau (0.13-0.67 ms against 1.45 ms), the one difference likely to grow on a slow phone.
 *   Not measured on a phone.
 * - The re-pointed pool changed the Adornee of about 2 billboards a frame, and drew about 15% fewer glows than the
 *   others, which flatters its average.
 * - Memory, `Stats.GetMemoryUsageMbForTag` (Instances + Gui + LuaHeap + Signals), mean of 3 builds: a BillboardGui and
 *   ImageLabel per lamp +9.5 MB (4,084 instances, about 4.6 KB a lamp); a pool of 600 ScreenGui labels +1.0 MB. A
 *   500-billboard pool extrapolates to about 2.3 MB, not measured.
 * - Billboards with `AlwaysOnTop` off are hidden behind terrain and buildings; screen-space glows are not.
 *
 * Screen space was equal on average, with the best slowest frames and the least render CPU and memory, but it cannot be
 * hidden by the world. This pool is closest to the re-pointed pool above, moving attachments instead of Adornee; it
 * has not been measured itself.
 */
export namespace AirportLights {
	/** Lamps with this tag and a FestiveIndex attribute, their place along their row, show Christmas colours */
	export const festiveTag = "FestiveLight";
	/** 1 December to 6 January, in the player's own time zone */
	export const festive = today.Month === 12 || (today.Month === 1 && today.Day <= 6);
	export const festivePeriod = Festive.period;

	export function festiveColor(index: number, t: number): Color3 {
		return Festive.colors[(index + math.floor(t / Festive.period)) % Festive.colors.size()];
	}

	export function setShown(shown: boolean) {
		hidden = !shown;
		if (shown) return;

		target = 0;
		stopRendering();
	}

	/** Reads a tagged lamp: attributes LightColor, BackColor (Color3), Facing (Vector3, the part's own space) and GlowSize (studs) */
	export function fromPart(part: BasePart): AirportLight {
		const color = part.GetAttribute("LightColor");
		const backColor = part.GetAttribute("BackColor");
		const facing = part.GetAttribute("Facing");
		const size = part.GetAttribute("GlowSize");
		const festiveIndex = part.GetAttribute("FestiveIndex");

		return {
			position: part.Position,
			size: typeIs(size, "number") ? size : math.max(part.Size.X, part.Size.Y, part.Size.Z),
			facing: typeIs(facing, "Vector3") ? part.CFrame.VectorToWorldSpace(facing).Unit : undefined,
			color: typeIs(color, "Color3") ? color : white,
			backColor: typeIs(backColor, "Color3") ? backColor : undefined,
			brightness: 1,
			step:
				festive && typeIs(festiveIndex, "number")
					? (light: AirportLight, _camera: Vector3, t: number) =>
							(light.color = festiveColor(festiveIndex, t))
					: undefined,
		};
	}

	export function add(light: AirportLight) {
		if (indices.has(light)) return;

		indices.set(light, lights.size());
		lights.push(light);
		boxMin = boxMin?.Min(light.position) ?? light.position;
		boxMax = boxMax?.Max(light.position) ?? light.position;
		if (checking) return;

		checking = true;
		task.defer(check);
	}

	export function remove(light: AirportLight) {
		const index = indices.get(light);
		if (index === undefined) return;

		// swap with the last, so removal does not shift the rest
		const last = lights.pop()!;
		indices.delete(light);
		if (last !== light) {
			lights[index] = last;
			indices.set(last, index);
		}
		if (lights.size() === 0) {
			boxMin = boxMax = undefined;
			stopRendering();
		}
	}

	/** Draws every part with the tag while the owner is enabled, built by `make` */
	export function track(owner: Component, tag: string, make: (part: BasePart) => AirportLight = fromPart) {
		const tracked = new Map<Instance, AirportLight>();
		const added = (instance: Instance) => {
			if (!instance.IsA("BasePart") || tracked.has(instance)) return;

			const light = make(instance);
			tracked.set(instance, light);
			add(light);
		};
		const removed = (instance: Instance) => {
			const light = tracked.get(instance);
			if (!light) return;

			tracked.delete(instance);
			remove(light);
		};

		owner.event.subscribeRegistration(() => {
			for (const instance of CollectionService.GetTagged(tag)) {
				added(instance);
			}

			return [
				CollectionService.GetInstanceAddedSignal(tag).Connect(added),
				CollectionService.GetInstanceRemovedSignal(tag).Connect(removed),
			];
		});
		owner.onDisable(() => {
			for (const [, light] of tracked) {
				remove(light);
			}
			tracked.clear();
		});
	}
}
