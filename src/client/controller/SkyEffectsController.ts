import { Lighting, Players, RunService, Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { Element } from "engine/shared/Element";
import { PlayerRank } from "engine/shared/PlayerRank";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { PerspectiveService } from "shared/PerspectiveService";
import type { AtmosphereService } from "client/AtmosphereService";

/** Same image as the aurora's rays: faint at one end, brightest near the other, with faint streaks across */
const rayTexture = "rbxassetid://96273312032532";
/** White, clear at both sides and solid along its length, so pieces laid end to end join into one soft band */
const bandTexture = "rbxassetid://86720998728243";

const Sky = {
	/** Studs from the camera at which everything is drawn */
	distance: 15000,
	checkInterval: 1,
	/** Seconds an effect takes to fade fully in or out */
	fade: 5,
	/** Radians the sun has to move before the shapes are laid out again */
	resolve: 0.001,
} as const;

/** Crepuscular rays fanning up from a low sun, and the anticrepuscular ones meeting at the point opposite it */
const Sunbeams = {
	/** Sun elevation in degrees: shown from `low` to `high`, fully between `fullLow` and `fullHigh` */
	low: -4,
	fullLow: 0,
	fullHigh: 6,
	high: 16,
	rays: 13,
	/** Degrees around the sun the fan covers, centred on straight up */
	fan: 200,
	/** Degrees of sky from the sun to the far end of a ray, and from the sun to its near end */
	reach: 50,
	start: 1.5,
	/** Degrees across a ray */
	width: 6,
	color: new ColorSequence(Color3.fromRGB(255, 222, 170), Color3.fromRGB(255, 200, 150)),
	transparency: new NumberSequence(0.82, 1),
	brightness: 1.2,
	/** Strength of the rays meeting opposite the sun, against those from it */
	anti: 0.35,
} as const;

/** A 22° ring round the sun, with sun dogs either side and a pillar above a low sun: ice in cold air */
const Halo = {
	radius: 22,
	segments: 36,
	/** The ring's reddish inner edge and whiter outer part, each as degrees out from the sun and across */
	rings: [
		{ at: 21.6, width: 0.8, color: Color3.fromRGB(255, 196, 170), transparency: 0.86 },
		{ at: 22.6, width: 1.6, color: Color3.fromRGB(235, 240, 255), transparency: 0.9 },
	],
	/** Sun dogs: degrees out from the sun along the horizon, their length outward and width */
	dogAt: 22.5,
	dogLength: 4,
	dogWidth: 2.5,
	dogColor: new ColorSequence([
		new ColorSequenceKeypoint(0, Color3.fromRGB(255, 120, 90)),
		new ColorSequenceKeypoint(0.35, Color3.fromRGB(255, 240, 200)),
		new ColorSequenceKeypoint(1, Color3.fromRGB(170, 200, 255)),
	]),
	dogTransparency: new NumberSequence(0.55, 1),
	/** The pillar: shown under this sun elevation in degrees, reaching this far up and this wide */
	pillarBelow: 6,
	pillarReach: 12,
	pillarWidth: 1.2,
	pillarColor: new ColorSequence(Color3.fromRGB(255, 220, 180)),
	pillarTransparency: new NumberSequence(0.7, 1),
	brightness: 1,
	/** Sun elevation in degrees over which the halo has faded out */
	sunHigh: 40,
	/** Cloud cover thin enough to be ice cloud: shown from `thin` up to `thick`, fading out past it */
	thin: 0.1,
	thick: 0.75,
} as const;

/** A primary rainbow round the point opposite the sun, for a while after rain stops */
const Rainbow = {
	/** Outer to inner: red at 42.3° from the antisolar point down to violet at 40.5° */
	bands: [
		{ at: 42.2, color: Color3.fromRGB(255, 60, 50) },
		{ at: 41.8, color: Color3.fromRGB(255, 170, 40) },
		{ at: 41.4, color: Color3.fromRGB(240, 240, 60) },
		{ at: 41, color: Color3.fromRGB(60, 220, 90) },
		{ at: 40.6, color: Color3.fromRGB(70, 110, 255) },
	],
	/** Degrees across each band: wider than their spacing, so the soft edges blend into each other */
	width: 0.8,
	segments: 60,
	transparency: new NumberSequence(0.8),
	brightness: 1.2,
	/** Seconds after the rain that it lasts, and the sun elevation in degrees above which none forms */
	lasts: 120,
	sunHigh: 40,
} as const;

/** The Milky Way, turning with the stars, on clear nights */
const MilkyWay = {
	segments: 36,
	/** The faint band and its brighter core, each as degrees across and its transparency */
	layers: [
		{ width: 22, transparency: 0.8 },
		{ width: 9, transparency: 0.75 },
	],
	color: new ColorSequence(Color3.fromRGB(205, 215, 255)),
	brightness: 1.3,
	/** Degrees between the celestial pole and the pole of the galaxy's plane */
	poleTilt: 62.6,
	/** Degrees of elevation under which it is hidden: near the horizon it is lost in the thick air */
	lowest: 8,
	/** Sun depth below the horizon, in degrees, where it starts to show and where it is at full strength */
	duskDepth: 12,
	nightDepth: 18,
} as const;

/** Far land fading toward the sky's colour by day, near the ground */
const Haze = {
	/** Studs at which the fog has fully closed in */
	fogEnd: 40000,
	/** Studs above the sea under which the haze is full, and over which it has gone */
	fullBelow: 2000,
	goneAbove: 8000,
} as const;

/** The celestial pole at 66°N, north being -Z */
const celestialPole = new Vector3(0, math.sin(math.rad(66)), -math.cos(math.rad(66)));

type Strip = {
	readonly beam: Beam;
	readonly a: Attachment;
	readonly b: Attachment;
	/** Whether it lies where it can be seen; a beam at no brightness still draws, so it is also disabled while faded out */
	placed: boolean;
};
type Effect = {
	readonly strips: Strip[];
	readonly brightness: number;
	strength: number;
	target: number;
	/** Brightness last written, so a steady effect writes nothing */
	written: number;
};

export type SkyEffectsForce = {
	readonly sunbeams?: number;
	readonly halo?: number;
	readonly rainbow?: number;
	readonly milkyWay?: number;
};

const sideOf = (centre: Vector3) => {
	const side = centre.Cross(Vector3.yAxis);
	return side.Magnitude > 1e-4 ? side.Unit : Vector3.xAxis;
};
/** The direction `radius` radians from `centre`, turned `angle` radians round it from its right toward its top */
const around = (centre: Vector3, angle: number, radius: number) => {
	const side = sideOf(centre);
	const up = side.Cross(centre).Unit;
	return centre.mul(math.cos(radius)).add(
		side
			.mul(math.cos(angle))
			.add(up.mul(math.sin(angle)))
			.mul(math.sin(radius)),
	);
};
const studsAcross = (degrees: number) => 2 * Sky.distance * math.tan(math.rad(degrees) / 2);
const ramp = (x: number, from: number, to: number) => math.clamp((x - from) / (to - from), 0, 1);

/** Painted sunbeams, ice halos, rainbows and the Milky Way, and haze over far land; shown to developers only while tuned */
@injectable
export class SkyEffectsController extends HostedService {
	/** Strengths that replace what the sky would show, for tuning */
	force: SkyEffectsForce = {};

	private anchor?: Part;
	private sunbeams?: Effect;
	private halo?: Effect;
	private rainbow?: Effect;
	private milkyWay?: Effect;
	private stepping?: RBXScriptConnection;
	private laidOutFor?: Vector3;
	private lastRain = -math.huge;

	constructor(@inject private readonly atmosphere: AtmosphereService) {
		super();

		if (!PlayerRank.isDev(Players.LocalPlayer)) return;

		const check = () => {
			if (this.isDestroyed()) return;

			this.check();
			task.delay(Sky.checkInterval, check);
		};
		task.defer(check);
		this.onDestroy(() => {
			this.stop();
			atmosphere.hazeEnd = math.huge;
		});
	}

	private check() {
		const atmosphere = this.atmosphere;
		const sun = Lighting.GetSunDirection();
		const elevation = math.deg(math.asin(sun.Y));
		const cover = Workspace.Terrain.FindFirstChildOfClass("Clouds")?.Cover ?? 0;
		const space = atmosphere.inSpace.get();
		const raining = atmosphere.weatherFog > 0.05 && !atmosphere.snow;
		if (raining) this.lastRain = os.clock();

		const position = PerspectiveService.cameraPosition();
		const altitude = position ? position.Y - GameDefinitions.HEIGHT_OFFSET : 0;
		const day = ramp(elevation, -6, 0);
		const haze = day * (1 - ramp(altitude, Haze.fullBelow, Haze.goneAbove));
		atmosphere.hazeEnd = haze > 0 && !space ? Haze.fogEnd / haze : math.huge;

		const clear = 1 - cover;
		const targets = {
			sunbeams: space
				? 0
				: math.min(
						ramp(elevation, Sunbeams.low, Sunbeams.fullLow),
						1 - ramp(elevation, Sunbeams.fullHigh, Sunbeams.high),
					) *
					(0.4 + 0.6 * math.min(cover * 2, 1)),
			halo:
				space || elevation <= 0
					? 0
					: (1 - ramp(elevation, Halo.sunHigh * 0.6, Halo.sunHigh)) *
						math.max(
							atmosphere.snow ? 0.8 : 0,
							ramp(cover, Halo.thin, Halo.thin + 0.15) * (1 - ramp(cover, Halo.thick - 0.15, Halo.thick)),
						),
			rainbow:
				space || raining || elevation <= 0 || elevation >= Rainbow.sunHigh
					? 0
					: 1 - ramp(os.clock() - this.lastRain, Rainbow.lasts * 0.5, Rainbow.lasts),
			milkyWay: space ? 0 : ramp(-elevation, MilkyWay.duskDepth, MilkyWay.nightDepth) * clear,
		};
		const force = this.force;
		const wanted = {
			sunbeams: force.sunbeams ?? targets.sunbeams,
			halo: force.halo ?? targets.halo,
			rainbow: force.rainbow ?? targets.rainbow,
			milkyWay: force.milkyWay ?? targets.milkyWay,
		};

		const any = wanted.sunbeams > 0 || wanted.halo > 0 || wanted.rainbow > 0 || wanted.milkyWay > 0;
		if (!any && !this.stepping) return;

		this.start();
		this.sunbeams!.target = wanted.sunbeams;
		this.halo!.target = wanted.halo;
		this.rainbow!.target = wanted.rainbow;
		this.milkyWay!.target = wanted.milkyWay;
	}

	private start() {
		if (this.stepping) return;

		this.build();
		this.stepping = RunService.PreRender.Connect((dt) => this.step(dt));
	}

	private stop() {
		this.stepping?.Disconnect();
		this.stepping = undefined;
		this.anchor?.Destroy();
		this.anchor = undefined;
		this.sunbeams = this.halo = this.rainbow = this.milkyWay = undefined;
		this.laidOutFor = undefined;
	}

	private strip(
		anchor: Part,
		width: number,
		props: Partial<WritableInstanceProperties<Beam>>,
		width1: number = width,
	): Strip {
		const a = Element.create("Attachment", { Parent: anchor });
		const b = Element.create("Attachment", { Parent: anchor });
		const beam = Element.create("Beam", {
			Attachment0: a,
			Attachment1: b,
			FaceCamera: true,
			Segments: 1,
			Width0: width,
			Width1: width1,
			Texture: "",
			LightEmission: 1,
			LightInfluence: 0,
			Brightness: 0,
			Enabled: false,
			...props,
			Parent: anchor,
		});
		return { beam, a, b, placed: false };
	}

	private effect(brightness: number, strips: Strip[]): Effect {
		return { strips, brightness, strength: 0, target: 0, written: -1 };
	}

	private build() {
		const anchor = Element.create("Part", {
			Name: "SkyEffects",
			Anchored: true,
			CanCollide: false,
			CanQuery: false,
			CanTouch: false,
			Transparency: 1,
			Size: Vector3.one,
		});

		const beams: Strip[] = [];
		for (let i = 0; i < Sunbeams.rays * 2; i++) {
			// neighbours differ in width, so their streaks do not line up
			const width = studsAcross(Sunbeams.width) * (0.7 + ((i * 7) % 5) * 0.15);
			beams.push(
				this.strip(
					anchor,
					width * 0.3,
					{
						Texture: rayTexture,
						TextureMode: Enum.TextureMode.Stretch,
						TextureLength: 1,
						Color: Sunbeams.color,
						Transparency: Sunbeams.transparency,
					},
					width,
				),
			);
		}
		this.sunbeams = this.effect(Sunbeams.brightness, beams);

		const halo: Strip[] = [];
		for (const ring of Halo.rings) {
			for (let i = 0; i < Halo.segments; i++) {
				halo.push(
					this.strip(anchor, studsAcross(ring.width), {
						Texture: bandTexture,
						TextureMode: Enum.TextureMode.Stretch,
						TextureLength: 1,
						Color: new ColorSequence(ring.color),
						Transparency: new NumberSequence(ring.transparency),
					}),
				);
			}
		}
		for (let i = 0; i < 2; i++) {
			halo.push(
				this.strip(anchor, studsAcross(Halo.dogWidth), {
					Texture: rayTexture,
					TextureMode: Enum.TextureMode.Stretch,
					TextureLength: 1,
					Color: Halo.dogColor,
					Transparency: Halo.dogTransparency,
				}),
			);
		}
		halo.push(
			this.strip(anchor, studsAcross(Halo.pillarWidth), {
				Color: Halo.pillarColor,
				Transparency: Halo.pillarTransparency,
			}),
		);
		this.halo = this.effect(Halo.brightness, halo);

		const rainbow: Strip[] = [];
		for (const band of Rainbow.bands) {
			for (let i = 0; i < Rainbow.segments; i++) {
				rainbow.push(
					this.strip(anchor, studsAcross(Rainbow.width), {
						Texture: bandTexture,
						TextureMode: Enum.TextureMode.Stretch,
						TextureLength: 1,
						Color: new ColorSequence(band.color),
						Transparency: Rainbow.transparency,
					}),
				);
			}
		}
		this.rainbow = this.effect(Rainbow.brightness, rainbow);

		const milkyWay: Strip[] = [];
		for (const layer of MilkyWay.layers) {
			for (let i = 0; i < MilkyWay.segments; i++) {
				milkyWay.push(
					this.strip(anchor, studsAcross(layer.width), {
						Texture: bandTexture,
						TextureMode: Enum.TextureMode.Stretch,
						TextureLength: 1,
						// laid flat on the sky: turned to the camera, pieces passing near the line of sight swept across the view
						FaceCamera: false,
						Color: MilkyWay.color,
						Transparency: new NumberSequence(layer.transparency),
					}),
				);
			}
		}
		this.milkyWay = this.effect(MilkyWay.brightness, milkyWay);

		anchor.Parent = Workspace;
		this.anchor = anchor;
	}

	/** Puts a strip between two directions from the camera, hidden if either end is under `lowest` degrees of elevation */
	private place(strip: Strip, from: Vector3, to: Vector3, lowest = -90, across?: Vector3) {
		if (across) {
			// a beam that does not face the camera spans the Y axes of its attachments
			strip.a.CFrame = CFrame.fromMatrix(from.mul(Sky.distance), from, across);
			strip.b.CFrame = CFrame.fromMatrix(to.mul(Sky.distance), to, across);
		} else {
			strip.a.Position = from.mul(Sky.distance);
			strip.b.Position = to.mul(Sky.distance);
		}
		const floor = math.sin(math.rad(lowest));
		const shown = from.Y > floor && to.Y > floor;
		strip.placed = shown;
	}

	private layOut(sun: Vector3) {
		const turn = (deg: number) => math.rad(deg);

		const beams = this.sunbeams!.strips;
		for (let i = 0; i < Sunbeams.rays; i++) {
			const angle = turn(90 - Sunbeams.fan / 2 + (Sunbeams.fan * i) / (Sunbeams.rays - 1));
			this.place(beams[i], around(sun, angle, turn(Sunbeams.start)), around(sun, angle, turn(Sunbeams.reach)));
			const anti = sun.mul(-1);
			this.place(
				beams[Sunbeams.rays + i],
				around(anti, angle, turn(Sunbeams.start * 3)),
				around(anti, angle, turn(Sunbeams.reach)),
				-1,
			);
		}

		const halo = this.halo!.strips;
		let h = 0;
		for (const ring of Halo.rings) {
			for (let i = 0; i < Halo.segments; i++) {
				const from = around(sun, (i / Halo.segments) * 2 * math.pi, turn(ring.at));
				const to = around(sun, ((i + 1) / Halo.segments) * 2 * math.pi, turn(ring.at));
				this.place(halo[h++], from, to, -1);
			}
		}
		// sun dogs sit level with the sun, a little beyond the ring
		for (const side of [-1, 1]) {
			const at = (deg: number) => CFrame.Angles(0, turn(deg * side), 0).VectorToWorldSpace(sun);
			this.place(halo[h++], at(Halo.dogAt), at(Halo.dogAt + Halo.dogLength));
		}
		const pillar = halo[h];
		this.place(pillar, sun, around(sun, math.pi / 2, turn(Halo.pillarReach)));
		const lowSun = math.deg(math.asin(sun.Y)) < Halo.pillarBelow;
		pillar.placed = lowSun;

		const anti = sun.mul(-1);
		const rainbow = this.rainbow!.strips;
		let r = 0;
		for (const band of Rainbow.bands) {
			for (let i = 0; i < Rainbow.segments; i++) {
				const from = around(anti, (i / Rainbow.segments) * 2 * math.pi, turn(band.at));
				const to = around(anti, ((i + 1) / Rainbow.segments) * 2 * math.pi, turn(band.at));
				this.place(rainbow[r++], from, to, -1);
			}
		}

		// the galaxy's plane, turned round the celestial pole with the time of day
		const spin = (Lighting.ClockTime / 24) * 2 * math.pi;
		// looking along the celestial pole, then tilted off it and spun round it
		const plane = CFrame.lookAt(Vector3.zero, celestialPole)
			.mul(CFrame.Angles(0, 0, spin))
			.VectorToWorldSpace(new Vector3(0, math.sin(turn(MilkyWay.poleTilt)), -math.cos(turn(MilkyWay.poleTilt))));
		const milky = this.milkyWay!.strips;
		for (let layer = 0; layer < MilkyWay.layers.size(); layer++) {
			for (let i = 0; i < MilkyWay.segments; i++) {
				const from = around(plane, (i / MilkyWay.segments) * 2 * math.pi, math.pi / 2);
				const to = around(plane, ((i + 1) / MilkyWay.segments) * 2 * math.pi, math.pi / 2);
				this.place(milky[layer * MilkyWay.segments + i], from, to, MilkyWay.lowest, plane);
			}
		}
	}

	private fadeEffect(effect: Effect, dt: number, flicker?: (i: number) => number) {
		effect.strength = math.clamp(effect.target, effect.strength - dt / Sky.fade, effect.strength + dt / Sky.fade);
		if (flicker && effect.strength > 0) {
			for (let i = 0; i < effect.strips.size(); i++) {
				const strip = effect.strips[i];
				strip.beam.Brightness = effect.brightness * effect.strength * flicker(i);
				if (strip.beam.Enabled !== strip.placed) strip.beam.Enabled = strip.placed;
			}
			effect.written = -1;
			return;
		}

		const brightness = effect.brightness * effect.strength;
		if (brightness === effect.written) return;

		effect.written = brightness;
		for (const strip of effect.strips) {
			strip.beam.Brightness = brightness;
			const shown = brightness > 0 && strip.placed;
			if (strip.beam.Enabled !== shown) strip.beam.Enabled = shown;
		}
	}

	private step(dt: number) {
		const position = PerspectiveService.cameraPosition();
		const anchor = this.anchor;
		if (!position || !anchor) return;

		anchor.CFrame = new CFrame(position);

		const sun = Lighting.GetSunDirection();
		const laidOut = this.laidOutFor;
		if (!laidOut || laidOut.Dot(sun) < math.cos(Sky.resolve)) {
			this.laidOutFor = sun;
			this.layOut(sun);
			for (const effect of [this.sunbeams!, this.halo!, this.rainbow!, this.milkyWay!]) effect.written = -1;
		}

		const t = time();
		// each ray brightens and dims slowly, as clouds and peaks shade it
		this.fadeEffect(this.sunbeams!, dt, (i) => {
			const anti = i >= Sunbeams.rays ? Sunbeams.anti : 1;
			return anti * math.clamp(0.75 + math.noise(i * 1.7, t / 12) * 0.9, 0.2, 1.3);
		});
		this.fadeEffect(this.halo!, dt);
		this.fadeEffect(this.rainbow!, dt);
		this.fadeEffect(this.milkyWay!, dt);

		const idle = (e: Effect) => e.strength <= 0 && e.target <= 0;
		if (idle(this.sunbeams!) && idle(this.halo!) && idle(this.rainbow!) && idle(this.milkyWay!)) this.stop();
	}
}
