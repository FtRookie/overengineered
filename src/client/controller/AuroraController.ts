import { Lighting, RunService, Workspace } from "@rbxts/services";
import { InputController } from "engine/client/InputController";
import { HostedService } from "engine/shared/di/HostedService";
import { Element } from "engine/shared/Element";
import { PerspectiveService } from "shared/PerspectiveService";
import type { AtmosphereService } from "client/AtmosphereService";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

const Sky = {
	/** Seconds between checks of whether the aurora can be seen at all */
	checkInterval: 2,
	/** Sun elevation, in degrees below the horizon, where the aurora starts to show and where it is at full strength */
	duskDepth: 8,
	nightDepth: 16,
	/** Cloud cover over which the aurora is hidden and under which it is clear */
	clearCover: 0.55,
	overcastCover: 0.85,
	/** Seconds the aurora takes to fade fully in or out */
	fade: 6,
} as const;

/**
 * White, with alpha shaped for a ray: down the image, faint at the top, brightest four-fifths of the way down, then
 * fading out; across it, clear at both sides with faint streaks between. A beam maps the image's vertical axis along its
 * length, from Attachment0 (the top here) to Attachment1.
 */
const rayTexture = "rbxassetid://96273312032532";

type Band = {
	/** Studs from the camera of the band's middle, and its heading in degrees from north (-Z) toward east (+X) */
	readonly centre: Vector2;
	readonly heading: number;
	readonly length: number;
	/** Studs above the camera of the lower edge */
	readonly base: number;
	/** Studs the band swings to each side of its line, and how many swings it holds */
	readonly swing: number;
	readonly waves: number;
	/** Share of each swing spent going one way in the band's angular stretches: 0.5 is a triangle, near 0 or 1 a sawtooth */
	readonly lean: number;
	readonly strength: number;
	/**
	 * Lays the band along a spiral around its centre instead of a line: studs out from the centre at the band's middle,
	 * turns from end to end, and turns a second of the whole spiral at the flow rate
	 */
	readonly spiral?: { readonly radius: number; readonly turns: number; readonly spin: number };
	/** Shown only in the band's flares, rather than brighter in them */
	readonly onlyInFlares?: boolean;
	/** Multiplies how fast the band's shape and patches change */
	readonly flowRate?: number;
};
const bands: readonly Band[] = [
	{
		centre: new Vector2(-800, -3200),
		heading: 75,
		length: 12000,
		base: 1500,
		swing: 900,
		waves: 1.8,
		lean: 0.8,
		strength: 1,
	},
	{
		centre: new Vector2(400, -700),
		heading: 55,
		length: 7000,
		base: 2600,
		swing: 1200,
		waves: 1.4,
		lean: 0.5,
		strength: 0.8,
	},
	{
		centre: new Vector2(0, -8500),
		heading: 95,
		length: 14000,
		base: 1200,
		swing: 600,
		waves: 2.2,
		lean: 0.25,
		strength: 0.6,
	},
	// A curtain folded into a spiral overhead, centred under the point the rays meet in perspective (south of the camera
	// by the field line's lean at its base height), so its rays surround that point: the corona seen in strong displays
	{
		centre: new Vector2(0, 2600 * math.tan(math.rad(13))),
		heading: 0,
		length: 10000,
		base: 2600,
		swing: 250,
		waves: 3,
		lean: 0.5,
		strength: 1,
		spiral: { radius: 3000, turns: 2, spin: 0.01 },
		onlyInFlares: true,
		flowRate: 0.25,
	},
];

/** -1 to 1 over each 2π of `x`, rising for `lean` of the period and falling for the rest, with sharp corners */
const leaningTriangle = (x: number, lean: number) => {
	const u = x / (2 * math.pi) - math.floor(x / (2 * math.pi));
	return (u < lean ? u / lean : (1 - u) / (1 - lean)) * 2 - 1;
};

const Ray = {
	perStraight: 90,
	perSpiral: 60,
	/** Share of them a phone draws, each widened to close the gaps */
	touchShare: 0.5,
	/** Ray width as a share of the gap seen between neighbouring rays; well over 1, so the soft rays merge */
	overlap: 9,
	/**
	 * The least gap a ray's width is taken from, as a share of its distance: where a band runs away from the camera its
	 * rays stand almost behind each other
	 */
	leastGap: 0.012,
	/** Neighbours to each side the gap is averaged over */
	gapReach: 3,
	/** Frames over which every ray is moved once, each frame taking its share: writing to the beams is most of the cost */
	updateFrames: 4,
	/**
	 * Ray height as a multiple of its band's base height: real rays rise from about 100 km to 200 to 300 km. A band
	 * overhead then has rays tall enough to meet in perspective near the zenith, which is the corona seen from below it
	 */
	heightRatio: 1.6,
	brightness: 0.3,
	/** Brightness under which a ray cannot be seen and is disabled, as a beam at no brightness still draws */
	dimmest: 0.001,
	/** Studs each ray stands in front of or behind its band's line at most, so the band reads as a folded sheet */
	scatter: 350,
	/** The lowest the lower edge dips, as a share of its band's base height */
	leastBase: 0.3,
	/** Share by which a ray's height differs from the others at most, so the top edge is ragged */
	heightSpread: 0.6,
	/** Share of its length at each end over which a band fades out */
	endFade: 0.25,
	/**
	 * Studs from a straight band's middle to each end, whatever its length: real arcs run from horizon to horizon. Its
	 * length sets how far apart its bends are
	 */
	reach: 17500,
	/** Rays of a straight band stand cosh of this times farther apart at its ends than at its middle, nearest the camera */
	crowding: 2,
} as const;

/**
 * Where a band runs away from the camera, perspective stacks its rays into one narrow strip whose foot sinks to the
 * horizon. Its folds are widened there and its lower edge raised, so it hangs as a curtain
 */
const EndOn = {
	/** Cosine of the angle between a band and the sightline over which this starts; it is in full at 1 */
	from: 0.8,
	/** Past the first distance, the folds gain their own width again for each this many studs */
	widenFrom: 2500,
	widenDistance: 3000,
	/** Degrees above the horizon the lower edge is raised to, before it rises and dips */
	elevation: 22,
	/** Added to {@link Ray.leastBase}, so the lower edge dips less far back toward the horizon */
	leastBase: 0.6,
} as const;

/**
 * Rays low in the sky are drawn at this distance and larger to match: the same picture from the camera, but behind the
 * mountains instead of in front of them
 */
const Behind = {
	distance: 25000,
	/** The furthest that may be, as a share of the fog's end: the fog hides the mountains beyond it too */
	fogShare: 0.25,
	/** Height of a ray's foot over its distance, under which it is moved fully and over which not at all */
	low: 0.5,
	high: 0.8,
} as const;

/**
 * The direction a ray climbs, per stud of height: along the Earth's magnetic field, which at auroral latitudes dips
 * about 13° from the vertical, leaning south (+Z here, toward the camera from the bands in the north) as it rises. Rays
 * parallel to it meet in perspective near the zenith.
 */
const fieldLine = new Vector3(0, 1, math.tan(math.rad(13)));

// A beam draws only the first and last keypoint of its sequences (seen in Studio captures with 10 segments, curved or
// not), so each band of colour is a beam of its own: green 557.7 nm atomic oxygen through most of the curtain, brightest
// in a yellow-green strip along its lower edge, and violet over its upper part where red oxygen and blue nitrogen light
// mix. Sequences run from top to bottom.
const layers = [
	{
		from: 0,
		to: 1,
		color: new ColorSequence(Color3.fromRGB(40, 220, 150), Color3.fromRGB(30, 255, 90)),
		transparency: new NumberSequence(1, 0.25),
		brightness: 1,
		surge: 1.2,
	},
	{
		from: -0.05,
		to: 0.3,
		color: new ColorSequence(Color3.fromRGB(150, 255, 110), Color3.fromRGB(180, 255, 90)),
		transparency: new NumberSequence(1, 0.3),
		brightness: 0.8,
		surge: 0.8,
	},
	{
		from: 0.1,
		to: 2.1,
		color: new ColorSequence(Color3.fromRGB(150, 50, 200), Color3.fromRGB(200, 70, 210)),
		transparency: new NumberSequence(1, 0.45),
		brightness: 1.3,
		surge: 1.2,
	},
] as const;

/**
 * A navy glow over the sky all around, from the aurora's light in the air: a ring of untextured beams around the camera,
 * each as wide as its side of the ring and lying along it, so they meet without gaps. Turned to face the camera, each
 * turned on its own and their edges showed as blocks over the faint sky.
 *
 * A beam that does not face the camera is drawn across its attachments' Y axis.
 */
const Glow = {
	beams: 32,
	radius: 25000,
	from: -1700,
	to: 29000,
	/** Just over 1: beams that only meet leave dark seams between them */
	overlap: 1.004,
	color: new ColorSequence(Color3.fromRGB(20, 35, 120), Color3.fromRGB(20, 40, 110)),
	transparency: new NumberSequence(1, 0.45),
	brightness: 2.4,
	/** Least change of brightness worth writing to every beam of it */
	brightnessStep: 0.01,
} as const;

/**
 * The same glow overhead, where the ring does not reach: parallel strips lying flat across the sky at one height, each
 * in two halves fading out from the middle, the strips fainter toward the sides. Turned to face the camera, the strips
 * overhead showed edge-on as dark seams
 */
const Ceiling = {
	strips: 30,
	/** Each strip covers this many of its neighbours' spacings, so every point has as many strips over it */
	cover: 2,
	height: 6000,
	/** Studs out from overhead, along the strips and across them, at which the glow is gone */
	reach: 15000,
	/** Of each strip overhead, where the glow is strongest */
	transparency: 0.7,
} as const;

const Motion = {
	/** How fast the folds and bends travel and change, as a multiple of the rates written into the shape */
	flow: 3,
	/** How fast single rays brighten and dim, and by how much at most */
	flicker: 1.2,
	flickerDepth: 0.6,
	/** Bright pulses running along each band: radians a second, waves along the band, and depth */
	pulse: 1.5,
	pulseWaves: 3,
	pulseDepth: 0.3,
} as const;

type AuroraRay = {
	/** One per entry of {@link layers}, with the attachments at its ends */
	readonly beams: readonly Beam[];
	readonly ends: readonly (readonly [Attachment, Attachment])[];
	readonly band: number;
	/** Where along its band the ray stands, in band lengths from the middle: -reach to reach */
	readonly along: number;
	readonly reach: number;
	/** Indices of its band's first and last ray */
	readonly first: number;
	readonly last: number;
	/** Multiplies its width: neighbours differ, so their streaks do not line up across them */
	readonly widthScale: number;
	/** Multiplies its band's swing, and studs its foot is raised by: 1 and 0 except where {@link EndOn} applies */
	readonly widen: number;
	readonly rise: number;
	/** The lowest its foot dips, as a share of its band's base height, before it is raised */
	readonly leastBase: number;
	/** Where its band's line passes, before the ray's scatter, in studs east (X) and south (Y) of the camera */
	line: Vector2;
	/** How many times larger and further away it is drawn, for {@link Behind} */
	scale: number;
	shown: boolean;
};

/** Northern lights over snow on a clear night */
@injectable
export class AuroraController extends HostedService {
	private anchor?: Part;
	private rays: AuroraRay[] = [];
	private glow: Beam[] = [];
	private frame = 0;
	private glowBrightness = 0;
	/** 0 to 1 per band, how far it is into a flare */
	private readonly surges = bands.map(() => 0);
	private stepping?: RBXScriptConnection;
	/** 0 to 1, how visible the aurora is now */
	private strength = 0;
	/** 0 to 1, how visible the sky would let it be, which it fades toward */
	target = 0;

	constructor(
		@inject atmosphere: AtmosphereService,
		@inject private readonly playerData: PlayerDataStorage,
	) {
		super();

		const check = () => {
			if (this.isDestroyed()) return;

			this.target = this.visibility(atmosphere);
			if (this.target > 0 || this.strength > 0) this.start();
			task.delay(Sky.checkInterval, check);
		};
		task.defer(check);
		this.onDestroy(() => this.stop());
	}

	private visibility(atmosphere: AtmosphereService): number {
		if (!this.playerData.config.get().graphics.aurora) return 0;
		if (!atmosphere.snow || atmosphere.inSpace.get()) return 0;

		const sunDepth = -math.deg(math.asin(Lighting.GetSunDirection().Y));
		const night = math.clamp((sunDepth - Sky.duskDepth) / (Sky.nightDepth - Sky.duskDepth), 0, 1);
		if (night <= 0) return 0;

		const cover = Workspace.Terrain.FindFirstChildOfClass("Clouds")?.Cover ?? 0;
		const clear = 1 - math.clamp((cover - Sky.clearCover) / (Sky.overcastCover - Sky.clearCover), 0, 1);
		return night * clear;
	}

	private start() {
		if (this.stepping) return;

		this.build();
		this.frame = 0;
		this.glowBrightness = 0;
		this.stepping = RunService.PreRender.Connect((dt) => {
			this.strength = math.clamp(this.target, this.strength - dt / Sky.fade, this.strength + dt / Sky.fade);
			if (this.strength <= 0 && this.target <= 0) return this.stop();

			this.step();
		});
	}

	private stop() {
		this.stepping?.Disconnect();
		this.stepping = undefined;
		this.anchor?.Destroy();
		this.anchor = undefined;
		this.rays = [];
		this.glow = [];
		this.strength = 0;
	}

	private beam(anchor: Part, width: number, props: Partial<WritableInstanceProperties<Beam>>) {
		const bottom = Element.create("Attachment", { Parent: anchor });
		const top = Element.create("Attachment", { Parent: anchor });
		const beam = Element.create("Beam", {
			Attachment0: top,
			Attachment1: bottom,
			FaceCamera: true,
			Segments: 1,
			Width0: width,
			Width1: width,
			Texture: rayTexture,
			TextureMode: Enum.TextureMode.Stretch,
			TextureLength: 1,
			TextureSpeed: 0,
			LightEmission: 1,
			LightInfluence: 0,
			Brightness: 0,
			...props,
			Parent: anchor,
		});
		return [beam, bottom, top] as const;
	}

	private build() {
		const anchor = Element.create("Part", {
			Name: "Aurora",
			Anchored: true,
			CanCollide: false,
			CanQuery: false,
			CanTouch: false,
			Transparency: 1,
			Size: Vector3.one,
		});

		const glowWidth = 2 * Glow.radius * math.sin(math.pi / Glow.beams) * Glow.overlap;
		for (let i = 0; i < Glow.beams; i++) {
			const angle = ((i + 0.5) / Glow.beams) * 2 * math.pi;
			const [beam, bottom, top] = this.beam(anchor, glowWidth, {
				Texture: "",
				Color: Glow.color,
				Transparency: Glow.transparency,
				FaceCamera: false,
			});
			const at = new Vector3(math.sin(angle) * Glow.radius, 0, -math.cos(angle) * Glow.radius);
			const around = new Vector3(math.cos(angle), 0, math.sin(angle));
			bottom.CFrame = CFrame.fromMatrix(at.add(new Vector3(0, Glow.from, 0)), Vector3.yAxis, around);
			top.CFrame = CFrame.fromMatrix(at.add(new Vector3(0, Glow.to, 0)), Vector3.yAxis, around);
			this.glow.push(beam);
		}

		const stripWidth = ((2 * Ceiling.reach) / Ceiling.strips) * Ceiling.cover;
		for (let i = 0; i < Ceiling.strips; i++) {
			const x = ((i + 0.5) / Ceiling.strips - 0.5) * 2 * Ceiling.reach;
			const middle = Ceiling.transparency + (1 - Ceiling.transparency) * math.abs(x / Ceiling.reach);
			for (const side of [-1, 1]) {
				const [beam, outer, inner] = this.beam(anchor, stripWidth, {
					Texture: "",
					Color: Glow.color,
					Transparency: new NumberSequence(middle, 1),
					FaceCamera: false,
				});
				// Y across the strips, so they lie flat
				for (const attachment of [inner, outer]) attachment.Orientation = new Vector3(0, 0, 90);
				inner.Position = new Vector3(x, Ceiling.height, 0);
				outer.Position = new Vector3(x, Ceiling.height, side * Ceiling.reach);
				this.glow.push(beam);
			}
		}

		for (let b = 0; b < bands.size(); b++) {
			const band = bands[b];
			const reach = band.spiral ? 0.5 : Ray.reach / band.length;
			const share = InputController.getPhysicalInputType() === "Touch" ? Ray.touchShare : 1;
			const count = math.round((band.spiral ? Ray.perSpiral : Ray.perStraight) * share);
			const first = this.rays.size();
			const heading = math.rad(band.heading);
			const direction = new Vector2(math.sin(heading), -math.cos(heading));
			for (let i = 0; i < count; i++) {
				const beams: Beam[] = [];
				const ends: (readonly [Attachment, Attachment])[] = [];
				const u = (i / (count - 1)) * 2 - 1;
				const k = band.spiral ? 0 : Ray.crowding;
				const along = k > 0 ? (reach * math.sinh(k * u)) / math.sinh(k) : reach * u;
				const middle = band.centre.add(direction.mul(along * band.length));
				const distance = middle.Magnitude;
				const endOn = band.spiral
					? 0
					: math.clamp((math.abs(middle.Dot(direction)) / distance - EndOn.from) / (1 - EndOn.from), 0, 1);
				const widen = 1 + (endOn * math.max(0, distance - EndOn.widenFrom)) / EndOn.widenDistance;
				for (const layer of layers) {
					const [beam, bottom, top] = this.beam(anchor, 0, {
						Color: layer.color,
						Transparency: layer.transparency,
					});
					beams.push(beam);
					ends.push([bottom, top]);
				}
				this.rays.push({
					beams,
					ends,
					band: b,
					along,
					reach,
					first,
					last: first + count - 1,
					// wider folds spread the rays, and at full width they would cover far more of the screen to draw
					widthScale: (0.8 + ((i * 7) % 5) * 0.1) / math.sqrt(widen),
					widen,
					rise: endOn * math.max(0, distance * math.tan(math.rad(EndOn.elevation)) - band.base),
					leastBase: Ray.leastBase + endOn * EndOn.leastBase,
					line: Vector2.zero,
					scale: 1,
					shown: true,
				});
			}
		}

		anchor.Parent = Workspace;
		this.anchor = anchor;
	}

	private step() {
		const position = PerspectiveService.cameraPosition();
		const anchor = this.anchor;
		if (!position || !anchor) return;

		anchor.CFrame = new CFrame(position);

		const t = time();
		// the whole display brightens and dims over minutes
		const activity = 0.6 + 0.4 * math.noise(t / 90, 0.5);
		const glow = Glow.brightness * this.strength * activity;
		if (math.abs(glow - this.glowBrightness) >= Glow.brightnessStep) {
			this.glowBrightness = glow;
			for (const beam of this.glow) beam.Brightness = glow;
		}
		// now and then a band flares, brighter, with its violet standing out
		for (let b = 0; b < bands.size(); b++) {
			this.surges[b] = math.clamp(math.noise(t / 25, b * 4.3, 0.7) * 3 - 0.3, 0, 1);
		}

		const fogEnd = Lighting.FogEnd;
		const behind = math.min(Behind.distance, fogEnd * Behind.fogShare);
		// all of them on the first frame
		const stride = this.frame === 0 ? 1 : Ray.updateFrames;
		const offset = this.frame % stride;
		this.frame++;
		for (let i = offset; i < this.rays.size(); i += stride) {
			const ray = this.rays[i];
			const band = bands[ray.band];
			const flow = t * Motion.flow * (band.flowRate ?? 1);
			const heading = math.rad(band.heading);
			const along = new Vector2(math.sin(heading), -math.cos(heading));
			const across = new Vector2(-along.Y, along.X);

			// the band swings from side to side along its length, and the swings travel slowly along it. Noise warps the
			// phase so the bends differ in width, scales each bend's depth, and adds tighter kinks in some stretches only
			const phase =
				ray.along * band.waves * 2 * math.pi + math.noise(ray.along * 1.1, flow * 0.015, ray.band * 3.3) * 3;
			const depth = math.max(0.25, 0.85 + math.noise(ray.along * 0.9, flow * 0.01, ray.band * 5.9) * 1.4);
			const kinks = math.max(0, math.noise(ray.along * 1.7, flow * 0.02, ray.band * 7.1)) * 2;
			// some stretches swing in straight runs with sharp turns, the rest in curves
			const angular = math.clamp(0.5 + math.noise(ray.along * 0.6, flow * 0.008, ray.band * 2.9) * 2.5, 0, 1);
			const wave = phase + flow * 0.04 + ray.band * 2.1;
			const shape = math.sin(wave) + (leaningTriangle(wave, band.lean) - math.sin(wave)) * angular;
			const swing =
				band.swing *
				ray.widen *
				(shape * depth +
					math.sin(phase * 2.7 + flow * 0.07 + ray.band) * 0.3 * kinks +
					math.noise(ray.along * 3, flow * 0.02, ray.band * 4.7) * 0.4);
			const scatter = math.noise(ray.along * 23, flow * 0.03, ray.band * 1.9) * Ray.scatter;
			let line: Vector2;
			let outward: Vector2;
			if (band.spiral) {
				const angle = (ray.along + 0.5) * band.spiral.turns * 2 * math.pi + flow * band.spiral.spin;
				const radius = band.spiral.radius * (1 + ray.along) + swing;
				outward = new Vector2(math.cos(angle), math.sin(angle));
				line = band.centre.add(outward.mul(radius));
			} else {
				outward = across;
				line = band.centre.add(along.mul(ray.along * band.length)).add(across.mul(swing));
			}
			ray.line = line;
			const flat = line.add(outward.mul(scatter));
			// the lower edge rises and dips along the band rather than running level
			const base =
				ray.rise +
				band.base * math.max(ray.leastBase, 1 + math.noise(ray.along * 2.5, flow * 0.03, ray.band * 3.7) * 1.2);
			const height =
				band.base *
				Ray.heightRatio *
				math.max(0.5, 1 + math.noise(ray.along * 17, flow * 0.05, ray.band * 6.1) * Ray.heightSpread * 2);
			const foot = new Vector3(flat.X, base, flat.Y);

			// brightest along the middle of the band, with brighter patches drifting along it
			const ends = math.clamp((ray.reach - math.abs(ray.along)) / (2 * ray.reach * Ray.endFade), 0, 1) ** 2;
			const patches = math.clamp(0.75 + math.noise(ray.along * 2, flow * 0.1, ray.band * 2.3) * 0.6, 0.35, 1.15);
			const flicker = math.max(
				0.3,
				1 + math.noise(ray.along * 41, t * Motion.flicker, ray.band * 8.3) * Motion.flickerDepth,
			);
			const pulse =
				1 +
				Motion.pulseDepth * math.sin(ray.along * Motion.pulseWaves * 2 * math.pi - t * Motion.pulse + ray.band);
			const flare = band.onlyInFlares ? this.surges[ray.band] ** 2 : 1;
			const brightness =
				Ray.brightness * band.strength * this.strength * activity * ends * patches * flicker * pulse * flare;

			const shown = brightness > Ray.dimmest;
			if (shown !== ray.shown) {
				ray.shown = shown;
				for (const beam of ray.beams) beam.Enabled = shown;
			}
			if (!shown) continue;

			const away = flat.Magnitude;
			const low = math.clamp((Behind.high - base / away) / (Behind.high - Behind.low), 0, 1);
			const scale = 1 + math.max(0, behind / away - 1) * low;
			ray.scale = scale;
			for (let l = 0; l < layers.size(); l++) {
				const layer = layers[l];
				const [bottom, top] = ray.ends[l];
				const from = foot.add(fieldLine.mul(layer.from * height));
				const to = foot.add(fieldLine.mul(layer.to * height));
				bottom.Position = from.mul(scale);
				top.Position = to.mul(scale);
				// the fog dims it by its distance, so what the move adds to that is made up for
				const distance = from.add(to).Magnitude / 2;
				const clearer = math.max(0.1, 1 - distance / fogEnd) / math.max(0.1, 1 - (distance * scale) / fogEnd);
				ray.beams[l].Brightness =
					brightness * clearer * (layer.brightness + layer.surge * this.surges[ray.band]);
			}
		}

		// after every line is known, as a ray's width comes from its neighbours
		for (let i = offset; i < this.rays.size(); i += stride) {
			if (this.rays[i].shown) this.fitWidth(i);
		}
	}

	/** Makes a ray as wide as the gaps around it look from the camera, so a band seen end-on keeps narrow, sharp rays */
	private fitWidth(index: number) {
		const ray = this.rays[index];
		const from = math.max(ray.first, index - Ray.gapReach);
		const to = math.min(ray.last, index + Ray.gapReach);
		const between = this.rays[to].line.sub(this.rays[from].line).div(to - from);
		const distance = math.sqrt(ray.line.Magnitude ** 2 + bands[ray.band].base ** 2);
		const gap = math.max(math.abs(between.Cross(ray.line.Unit)), distance * Ray.leastGap);
		const width = gap * Ray.overlap * ray.widthScale * ray.scale;
		for (const beam of ray.beams) {
			beam.Width0 = width;
			beam.Width1 = width;
		}
	}
}
