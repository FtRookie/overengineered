import { CollectionService, Lighting, ReplicatedStorage, RunService, SoundService, Workspace } from "@rbxts/services";
import { nightSnowFogColor, snowFogColor } from "client/AtmosphereService";
import { CollisionDetailController } from "client/terrain/CollisionDetailController";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { Component } from "engine/shared/component/Component";
import { Instances } from "engine/shared/fixes/Instances";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { GetUnloadables } from "shared/MapLoadingConfigurator";
import { PerspectiveService } from "shared/PerspectiveService";
import { Sound } from "shared/Sound";
import type { AtmosphereService } from "client/AtmosphereService";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

/** The snow settings; `amount` is Snowfall, where 0 stops it */
type SnowLook = {
	readonly amount: number;
	readonly size: number;
	readonly speed: number;
	readonly wind: number;
	readonly fog: number;
	readonly fogIndoors: boolean;
};

type RainLevel = Exclude<TerrainConfiguration["rain"], "Off">;
type RainLook = {
	readonly rate: number; // drops/sec over the whole emitter box
	readonly speed: number; // studs/sec
	readonly size: number; // texture is a streak, so mostly its length
	readonly transparency: number; // once faded in
	readonly wind: number; // studs/sec sideways, added to the global wind
	readonly splashes: number; // per frame around the camera
	readonly nearSplashes: number; // per frame close around the character, each throwing droplets
	readonly fogEnd: number;
	readonly cloudCover: number;
	readonly storm: number; // 0 to 1, darkens clouds and light
	readonly volume: number; // multiple of the template's
};

const rainLevels: { readonly [k in RainLevel]: RainLook } = {
	Mist: {
		rate: 600,
		speed: 14,
		size: 2,
		transparency: 0.6,
		wind: 2,
		splashes: 0,
		nearSplashes: 0,
		fogEnd: 350,
		cloudCover: 0.9,
		storm: 0.15,
		volume: 0.1,
	},
	Light: {
		rate: 100,
		speed: 50,
		size: 6,
		transparency: 0.55,
		wind: 3,
		splashes: 0,
		nearSplashes: 0,
		fogEnd: 4000,
		cloudCover: 0.95,
		storm: 0.25,
		volume: 0.35,
	},
	Heavy: {
		rate: 400,
		speed: 60,
		size: 9,
		transparency: 0.35,
		wind: 8,
		splashes: 0,
		nearSplashes: 0,
		fogEnd: 1200,
		cloudCover: 1,
		storm: 0.5,
		volume: 0.7,
	},
	Typhoon: {
		rate: 800,
		speed: 80,
		size: 11,
		transparency: 0.3,
		wind: 55,
		splashes: 0,
		nearSplashes: 0,
		fogEnd: 450,
		cloudCover: 1,
		storm: 0.75,
		volume: 1,
	},
};

type Weather = { readonly kind: "snow"; readonly look: SnowLook } | { readonly kind: "rain"; readonly look: RainLook };

/** The snow-only terrain colour, so the map matches the ground around it */
const snowColor = new Color3(0.8, 0.8, 0.8);
const foliageMaterials: ReadonlySet<Enum.Material> = new Set([Enum.Material.Grass, Enum.Material.LeafyGrass]);
const snowMaterial = new PhysicalProperties(Enum.Material.Snow);
/**
 * The island's ground while snow lies on it: the engine's Snow, at the full friction weight of 100 that wheels give
 * their own grip (`WheelBlocks`), since touching parts' frictions are averaged by weight and Snow's own 3 would leave
 * a wheel's grip almost as it was. A default wheel goes from 0.99 to 0.65. The roads keep their own grip
 */
const snowGround = new PhysicalProperties(
	snowMaterial.Density,
	snowMaterial.Friction,
	snowMaterial.Elasticity,
	100,
	snowMaterial.ElasticityWeight,
);

/** Above this many studs over the ground, nothing falls */
const weatherCeiling = 1000;
/** Width of the snow emitter box, which sits ahead of the camera by a third of it, as in buildthomas's Rain module */
const boxWidth = 100;
const boxHeight = 40;
/** How far up from the camera a roof counts as cover */
const coverScan = 500;
/** Unanchored parts passed through before giving up on finding a roof */
const maxCoverSkips = 8;
/** Frames between two cover checks */
const coverPeriod = 6;
/** Flakes per second at a Snowfall setting of 1 */
const snowfallRate = 250;
/** Where the fog is full while snow falls, at a Snowfall setting of 1; more snow brings it closer */
const snowFogDistance = 3000;
/** Flake size and fall speed at the setting of 1; the flakes live long enough to fall the same distance at any speed */
const flakeSize = 0.15;
const fallSpeed = new NumberRange(4, 6);
const flakeLifetime = new NumberRange(8, 12);
/** Horizontal, the way the Wind setting blows the flakes when there is no global wind to follow */
const windDirection = new Vector3(1, 0, 0.3).Unit;
/** Studs above the camera the snow emitter box is centred */
const boxRaise = boxHeight / 2 - 5;
/**
 * A second, smaller box just over and ahead of the camera, for Snowfall above 1: one emitter stops adding flakes at
 * about 2000 a second, and the big box spreads them too thinly to fill the view
 */
const nearBoxWidth = 30;
const nearBoxHeight = 12;
const nearBoxRaise = nearBoxHeight / 2;
/** Near flakes per second for each step of Snowfall above 1 */
const nearSnowfallRate = 300;
/** Studs a near flake falls before it fades */
const nearDrop = 20;
/** Seconds for the fog to come in or clear */
const weatherFogFade = 2;
/** Least cloud cover while snow falls: snow falls from an unbroken layer of cloud */
const snowingCloudCover = 0.95;

/** The rain box is centred over the camera and its drops are locked to it, so turning the camera does not move them */
const rainBoxWidth = 100;
/** Studs above the camera the rain is released; a drop falls twice this far */
const rainRaise = 40;
/** Splashes land within this many studs of the camera, from rays cast down from this far above it */
const splashRange = 60;
const splashScan = 200;
/** The splashes close to the player land within this many studs of the character */
const nearSplashRange = 14;
/** The cross-fade to the top-down drops moves in steps this size, so a slow look changes the rates rarely */
const topDownStep = 0.1;
const rainFogColor = Color3.fromRGB(165, 172, 180);
const nightRainFogColor = Color3.fromRGB(38, 42, 50);
/** Seconds for the rain sound to fade in or out */
const rainSoundFade = 1;
/** How loud the rain is from under a roof */
const coveredVolume = 0.35;

/** Textures from buildthomas's Rain module: a streak seen side on, and a drop or splash seen from above */
const rainStreakTexture = "rbxassetid://1822883048";
const rainDotTexture = "rbxassetid://1822856633";

/** Flakes falling through a box over and ahead of the camera, lit by the scene instead of glowing */
const createFlakeBox = (name: string, width: number, height: number) => {
	const box = new Instance("Part");
	box.Name = name;
	box.Anchored = true;
	box.CanCollide = false;
	box.CanQuery = false;
	box.CanTouch = false;
	box.CastShadow = false;
	box.Transparency = 1;
	box.Size = new Vector3(width, height, width);

	const flakes = new Instance("ParticleEmitter");
	flakes.Texture = "rbxassetid://8163218169";
	flakes.Shape = Enum.ParticleEmitterShape.Box;
	flakes.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume;
	flakes.EmissionDirection = Enum.NormalId.Bottom;
	flakes.SpreadAngle = new Vector2(15, 15);
	flakes.Rotation = new NumberRange(0, 360);
	flakes.RotSpeed = new NumberRange(-60, 60);
	flakes.Transparency = new NumberSequence([
		new NumberSequenceKeypoint(0, 1),
		new NumberSequenceKeypoint(0.15, 0.1),
		new NumberSequenceKeypoint(0.85, 0.1),
		new NumberSequenceKeypoint(1, 1),
	]);
	flakes.LightEmission = 0.2;
	flakes.LightInfluence = 0.9;
	flakes.Parent = box;

	return { box, flakes };
};
const createSnowfall = () => ({
	...createFlakeBox("Snowfall", boxWidth, boxHeight),
	near: createFlakeBox("NearSnowfall", nearBoxWidth, nearBoxHeight),
});

/** Rain drops released from a flat box over the camera, seen as streaks from the side and as drops from above */
const createRainfall = () => {
	const box = new Instance("Part");
	box.Name = "Rainfall";
	box.Anchored = true;
	box.CanCollide = false;
	box.CanQuery = false;
	box.CanTouch = false;
	box.CastShadow = false;
	box.Transparency = 1;
	box.Size = new Vector3(rainBoxWidth, 1, rainBoxWidth);

	const drops = (name: string, texture: string, orientation: Enum.ParticleOrientation) => {
		const emitter = new Instance("ParticleEmitter");
		emitter.Name = name;
		emitter.Texture = texture;
		emitter.Orientation = orientation;
		emitter.Shape = Enum.ParticleEmitterShape.Box;
		emitter.EmissionDirection = Enum.NormalId.Bottom;
		emitter.LockedToPart = true;
		emitter.LightEmission = 0.05;
		emitter.LightInfluence = 0.9;
		emitter.Parent = box;
		return emitter;
	};
	const straight = drops("Straight", rainStreakTexture, Enum.ParticleOrientation.VelocityParallel);
	// VelocityParallel lays the texture's width along the motion, and the streaks run down the texture's height
	straight.Rotation = new NumberRange(90);
	const topDown = drops("TopDown", rainDotTexture, Enum.ParticleOrientation.FacingCamera);
	topDown.Rotation = new NumberRange(0, 360);

	const splash = new Instance("ParticleEmitter");
	splash.Name = "Splash";
	splash.Texture = rainDotTexture;
	splash.Enabled = false;
	splash.Speed = new NumberRange(0);
	splash.Rotation = new NumberRange(0, 360);
	splash.Lifetime = new NumberRange(0.1, 0.15);
	splash.Size = new NumberSequence([
		new NumberSequenceKeypoint(0, 0),
		new NumberSequenceKeypoint(0.4, 3),
		new NumberSequenceKeypoint(1, 0),
	]);
	splash.Transparency = new NumberSequence([
		new NumberSequenceKeypoint(0, 1),
		new NumberSequenceKeypoint(0.3, 0.6),
		new NumberSequenceKeypoint(0.7, 0.6),
		new NumberSequenceKeypoint(1, 1),
	]);
	splash.LightEmission = 0.05;
	splash.LightInfluence = 0.9;
	const droplets = new Instance("ParticleEmitter");
	droplets.Name = "Droplets";
	droplets.Texture = rainDotTexture;
	droplets.Enabled = false;
	droplets.EmissionDirection = Enum.NormalId.Top;
	droplets.SpreadAngle = new Vector2(35, 35);
	droplets.Speed = new NumberRange(5, 9);
	droplets.Acceleration = new Vector3(0, -50, 0);
	droplets.Lifetime = new NumberRange(0.25, 0.4);
	droplets.Size = new NumberSequence(0.15);
	droplets.Transparency = new NumberSequence(0.4);
	droplets.LightEmission = 0.05;
	droplets.LightInfluence = 0.9;

	const splashAt = new Instance("Attachment");
	splashAt.Name = "RainSplash";
	splash.Parent = splashAt;
	droplets.Parent = splashAt;

	return { box, straight, topDown, splash, droplets, splashAt };
};

/** A cooler, less saturated picture while it snows */
const createWinterTint = () => {
	const tint = new Instance("ColorCorrectionEffect");
	tint.Name = "Winter";
	tint.TintColor = Color3.fromRGB(240, 246, 255);
	tint.Saturation = -0.1;
	return tint;
};

/** The emitter turn that sends particles out of its bottom face along `path`, and that path's speed over its fall */
const tiltAlong = (path: Vector3, fall: number) => {
	const axis = Vector3.yAxis.mul(-1).Cross(path.Unit);
	const tilt =
		axis.Magnitude > 1e-3
			? CFrame.fromAxisAngle(axis.Unit, math.acos(math.clamp(-path.Unit.Y, -1, 1)))
			: new CFrame();
	return $tuple(tilt, math.max(path.Magnitude / fall, 1));
};

/** The global wind, flattened, and the extra drift in its direction (or a fixed one when there is none) */
const driftWith = (extra: number) => {
	const global = new Vector3(Workspace.GlobalWind.X, 0, Workspace.GlobalWind.Z);
	return global.add((global.Magnitude > 1e-3 ? global.Unit : windDirection).mul(extra));
};

/**
 * The weather: while the Snow setting is on, snow on the map's and the island's grass and leaves, falling snow and a
 * cooler tint; otherwise the Rain setting's rain, with its splashes, sound and storm sky
 */
@injectable
export class WeatherController extends Component {
	constructor(@inject playerData: PlayerDataStorage, @inject atmosphere: AtmosphereService) {
		super();

		// the map's and the island's grass and tree leaves, each with its own look to restore when snow is turned off
		let foliage:
			{ readonly part: BasePart; readonly material: Enum.Material; readonly color: Color3 }[] | undefined;
		let ground: { readonly part: BasePart; readonly physics: PhysicalProperties | undefined }[] | undefined;
		const paintSnow = (snow: boolean) => {
			if (!snow && !foliage) return;

			const island = Workspace.FindFirstChild("IslandMesh");
			foliage ??= [
				Instances.waitForChild(Workspace, "Map", "Permanent"),
				...GetUnloadables(),
				...(island ? [island] : []),
			]
				.flatmap((root) => root.GetDescendants())
				.filter((d): d is BasePart => d.IsA("BasePart") && foliageMaterials.has(d.Material))
				.map((part) => ({ part, material: part.Material, color: part.Color }));
			for (const { part, material, color } of foliage) {
				part.Material = snow ? Enum.Material.Snow : material;
				part.Color = snow ? snowColor : color;
			}

			// the island's invisible collision pieces, which the visible surfaces do not touch
			ground ??= (island?.GetDescendants() ?? [])
				.filter((d): d is BasePart => d.IsA("BasePart") && d.Name.find("TerrainCollider_")[0] === 1)
				.map((part) => ({ part, physics: part.CustomPhysicalProperties }));
			const coarse = new Map<string, BasePart>();
			for (const { part, physics } of ground) {
				part.CustomPhysicalProperties = snow ? snowGround : physics;
				coarse.set(part.Name, part);
			}
			// a detailed tile copies the grip of the collider it replaces only as it switches on
			for (const model of CollectionService.GetTagged(CollisionDetailController.tag)) {
				for (const tile of model.GetDescendants()) {
					if (!tile.IsA("BasePart")) continue;

					const replaces = tile.GetAttribute("Replaces");
					if (!typeIs(replaces, "string")) continue;

					const replaced = coarse.get(replaces.split(",")[0]);
					if (replaced) tile.CustomPhysicalProperties = replaced.CustomPhysicalProperties;
				}
			}
		};

		const cover = new RaycastParams();
		cover.IgnoreWater = true;
		const splashCast = new RaycastParams();
		const random = new Random();

		let snowfall: ReturnType<typeof createSnowfall> | undefined;
		let rainfall: ReturnType<typeof createRainfall> | undefined;
		let rainSound: Sound | undefined;
		/** The rain sound's volume, as a multiple of its template's */
		let rainVolume = 0;
		let tint: ColorCorrectionEffect | undefined;
		let following: RBXScriptConnection | undefined;
		const setTint = (on: boolean) => {
			if (on) (tint ??= createWinterTint()).Parent = Lighting;
			else if (tint) tint.Parent = undefined;
		};
		/** The box's turn, so particles leave its bottom face with the wind, and its offset upwind of the camera */
		let tilt = new CFrame();
		let upwind = Vector3.zero;
		let nearUpwind = Vector3.zero;
		/** The way the drops fall, for the cross-fade to the top-down drops */
		let fallDirection = Vector3.yAxis.mul(-1);
		let lastWeather: Weather | undefined;

		/** Takes away whatever the next weather does not use; the fog, storm and sound fade from where they are */
		const stop = (upcoming: Weather["kind"] | undefined) => {
			following?.Disconnect();
			following = undefined;
			if (upcoming !== "snow" && snowfall) {
				snowfall.box.Parent = undefined;
				snowfall.near.box.Parent = undefined;
			}
			if (upcoming !== "rain") {
				if (rainfall) {
					rainfall.box.Parent = undefined;
					rainfall.splashAt.Parent = undefined;
				}
				if (rainSound) rainSound.Playing = false;
				rainVolume = 0;
				atmosphere.storm = 0;
			}
			if (upcoming) return;

			atmosphere.weatherFog = 0;
			atmosphere.weatherCloudCover = 0;
		};

		const setSnow = (look: SnowLook) => {
			const { amount, size, speed, wind, fog } = look;
			snowfall ??= createSnowfall();
			const { box, flakes, near } = snowfall;
			flakes.Rate = snowfallRate * amount;
			flakes.Size = new NumberSequence(flakeSize * size);
			near.flakes.Rate = nearSnowfallRate * math.max(0, amount - 1);
			near.flakes.Size = flakes.Size;

			// the flakes leave the box along its turned bottom face at the speed that keeps their fall rate
			const fall = ((fallSpeed.Min + fallSpeed.Max) / 2) * speed;
			// the flakes drift with the global wind, and the Wind setting blows them further the same way
			const drift = driftWith(wind);
			const [turn, across] = tiltAlong(drift.sub(Vector3.yAxis.mul(fall)), fall);
			tilt = turn;
			flakes.Speed = new NumberRange(fallSpeed.Min * speed * across, fallSpeed.Max * speed * across);
			flakes.Lifetime = new NumberRange(flakeLifetime.Min / speed, flakeLifetime.Max / speed);
			near.flakes.Speed = flakes.Speed;
			near.flakes.Lifetime = new NumberRange(
				nearDrop / (fallSpeed.Max * speed),
				nearDrop / (fallSpeed.Min * speed),
			);
			// a flake from the box's middle reaches the camera's height this far downwind
			upwind = drift.mul(-boxRaise / fall);
			nearUpwind = drift.mul(-nearBoxRaise / fall);

			box.Parent = Workspace;
			near.box.Parent = near.flakes.Rate > 0 ? Workspace : undefined;
			atmosphere.weatherFogEnd = fog > 0 ? snowFogDistance / amount / fog : math.huge;
			atmosphere.weatherFogColor = snowFogColor;
			atmosphere.weatherNightFogColor = nightSnowFogColor;
			atmosphere.weatherCloudCover = snowingCloudCover;
		};

		/** Splashes where rays cast down around `centre` land, with droplets thrown up from each if `droplets` */
		const splashAround = (
			rain: ReturnType<typeof createRainfall>,
			centre: Vector3,
			range: number,
			count: number,
			droplets: boolean,
		) => {
			for (let i = 0; i < count; i++) {
				const from = centre.add(
					new Vector3(random.NextNumber(-range, range), rainRaise, random.NextNumber(-range, range)),
				);
				const hit = Workspace.Raycast(from, new Vector3(0, -splashScan, 0), splashCast);
				if (!hit) continue;

				rain.splashAt.WorldPosition = hit.Position.add(new Vector3(0, 0.5, 0));
				rain.splash.Emit(1);
				if (droplets) rain.droplets.Emit(2);
			}
		};

		const rainTemplateVolume = ReplicatedStorage.Assets.Sounds.Effects.Rain.Volume;
		const setRain = (look: RainLook) => {
			rainfall ??= createRainfall();
			const { box, straight, topDown, splash, splashAt } = rainfall;

			const drift = driftWith(look.wind);
			const path = drift.sub(Vector3.yAxis.mul(look.speed));
			const [turn, across] = tiltAlong(path, look.speed);
			tilt = turn;
			fallDirection = path.Unit;
			// released over the camera's upwind side, so the drops cross the view around the camera's height
			upwind = drift.mul(-rainRaise / look.speed);

			const lifetime = new NumberRange((rainRaise * 2) / look.speed);
			const transparency = new NumberSequence([
				new NumberSequenceKeypoint(0, 1),
				new NumberSequenceKeypoint(0.1, look.transparency),
				new NumberSequenceKeypoint(0.9, look.transparency),
				new NumberSequenceKeypoint(1, 1),
			]);
			for (const emitter of [straight, topDown]) {
				emitter.Speed = new NumberRange(look.speed * across);
				emitter.Lifetime = lifetime;
				emitter.Transparency = transparency;
			}
			straight.Size = new NumberSequence(look.size);
			topDown.Size = new NumberSequence(look.size / 3);
			splash.Transparency = transparency;

			box.Parent = Workspace;
			splashAt.Parent = look.splashes > 0 || look.nearSplashes > 0 ? Workspace.Terrain : undefined;
			if (!rainSound) {
				rainSound = Sound.cloneRouted(ReplicatedStorage.Assets.Sounds.Effects.Rain);
				rainSound.Parent = SoundService;
			}
			rainSound.Volume = rainTemplateVolume * rainVolume;
			if (!rainSound.Playing) rainSound.Playing = true;

			atmosphere.weatherFogEnd = look.fogEnd;
			atmosphere.weatherFogColor = rainFogColor;
			atmosphere.weatherNightFogColor = nightRainFogColor;
			atmosphere.weatherCloudCover = look.cloudCover;
		};

		const setWeather = (weather: Weather | undefined) => {
			lastWeather = weather;
			stop(weather?.kind);
			if (!weather) return;

			if (weather.kind === "snow") setSnow(weather.look);
			else setRain(weather.look);

			let frame = coverPeriod;
			let covered = false;
			let topDownShare = -1;
			following = RunService.PreRender.Connect((dt) => {
				const camera = PerspectiveService.camera();
				if (!camera) return;

				const position = camera.CFrame.Position;
				if (++frame >= coverPeriod) {
					frame = 0;
					const character = LocalPlayer.character.get();
					const excluded: Instance[] = character ? [character] : [];
					covered = false;
					// only fixed things are a roof: a moving build overhead does not hide the weather
					for (let i = 0; i <= maxCoverSkips; i++) {
						cover.ExcludeInstances = excluded;
						const hit = Workspace.Raycast(position, new Vector3(0, coverScan, 0), cover);
						if (!hit) break;
						if (!hit.Instance.IsA("BasePart") || hit.Instance.Anchored) {
							covered = true;
							break;
						}
						excluded.push(hit.Instance);
					}
				}

				const belowCeiling = position.Y - GameDefinitions.HEIGHT_OFFSET < weatherCeiling;
				const falling = !covered && belowCeiling;
				const foggy = weather.kind === "snow" && weather.look.fogIndoors ? belowCeiling : falling;
				const fogTarget = foggy ? 1 : 0;
				if (atmosphere.weatherFog !== fogTarget) {
					atmosphere.weatherFog = math.clamp(
						atmosphere.weatherFog + (foggy ? dt : -dt) / weatherFogFade,
						0,
						1,
					);
				}
				const stormTarget = weather.kind === "rain" && belowCeiling ? weather.look.storm : 0;
				if (atmosphere.storm !== stormTarget) {
					const step = dt / weatherFogFade;
					atmosphere.storm = math.clamp(stormTarget, atmosphere.storm - step, atmosphere.storm + step);
				}

				if (weather.kind === "snow") {
					const { flakes, near } = snowfall!;
					if (flakes.Enabled !== falling) {
						flakes.Enabled = falling;
						near.flakes.Enabled = falling;
					}
					if (!falling) return;

					const look = camera.CFrame.LookVector;
					const flat = new Vector3(look.X, 0, look.Z);
					snowfall!.box.CFrame = new CFrame(
						position
							.add(flat.mul(boxWidth / 3))
							.add(upwind)
							.add(new Vector3(0, boxRaise, 0)),
					).mul(tilt);
					if (near.box.Parent) {
						near.box.CFrame = new CFrame(
							position
								.add(flat.mul(nearBoxWidth / 3))
								.add(nearUpwind)
								.add(new Vector3(0, nearBoxRaise, 0)),
						).mul(tilt);
					}
					return;
				}

				const rain = rainfall!;
				const { rate, splashes, nearSplashes } = weather.look;
				const volumeTarget = belowCeiling ? weather.look.volume * (covered ? coveredVolume : 1) : 0;
				if (rainVolume !== volumeTarget) {
					const step = dt / rainSoundFade;
					rainVolume = math.clamp(volumeTarget, rainVolume - step, rainVolume + step);
					rainSound!.Volume = rainTemplateVolume * rainVolume;
				}

				if (rain.straight.Enabled !== falling) {
					rain.straight.Enabled = falling;
					rain.topDown.Enabled = falling;
				}
				if (falling) {
					// looking along the fall a streak is seen end on, so the top-down drops take over
					const share =
						math.round(math.abs(camera.CFrame.LookVector.Dot(fallDirection)) / topDownStep) * topDownStep;
					if (share !== topDownShare) {
						topDownShare = share;
						rain.straight.Rate = rate * (1 - share);
						rain.topDown.Rate = rate * share;
					}
					rain.box.CFrame = new CFrame(position.add(upwind).add(new Vector3(0, rainRaise, 0))).mul(tilt);
				}

				// splashes land outside even while under a roof
				if (!belowCeiling || (splashes === 0 && nearSplashes === 0)) return;
				const character = LocalPlayer.character.get();
				splashCast.ExcludeInstances = character ? [character] : [];
				splashAround(rain, position, splashRange, splashes, false);
				splashAround(rain, character?.PrimaryPart?.Position ?? position, nearSplashRange, nearSplashes, true);
			});
		};
		this.onDisable(() => {
			setWeather(undefined);
			setTint(false);
			atmosphere.snow = false;
		});
		this.onDestroy(() => {
			snowfall?.box.Destroy();
			snowfall?.near.box.Destroy();
			rainfall?.box.Destroy();
			rainfall?.splashAt.Destroy();
			rainSound?.Destroy();
			tint?.Destroy();
		});

		const terrain = this.event.addObservable(playerData.config.fReadonlyCreateBased((c) => c.environment.terrain));
		const snowOnly = this.event.addObservable(terrain.fReadonlyCreateBased((t) => t.snowOnly));
		const weather = this.event.addObservable(
			terrain.fReadonlyCreateBased((t): Weather | undefined => {
				if (t.snowOnly) {
					if (t.snowfall <= 0) return undefined;
					return {
						kind: "snow",
						look: {
							amount: t.snowfall,
							size: t.snowFlakeSize,
							speed: t.snowFallSpeed,
							wind: t.snowWind,
							fog: t.snowFog,
							fogIndoors: t.snowFogIndoors,
						},
					};
				}
				if (t.rain === "Off") return undefined;
				return { kind: "rain", look: rainLevels[t.rain] };
			}),
		);
		// streaming sends the island after the game has loaded, which may be after the first paint
		this.event.subscribe(Workspace.ChildAdded, (child) => {
			if (child.Name !== "IslandMesh" || !foliage) return;

			paintSnow(false);
			foliage = undefined;
			ground = undefined;
			paintSnow(snowOnly.get());
		});
		this.event.subscribeObservable(
			snowOnly,
			(snow) => {
				paintSnow(snow);
				atmosphere.snow = snow;
			},
			true,
		);
		const tinted = this.event.addObservable(terrain.fReadonlyCreateBased((t) => t.snowOnly && t.snowTint));
		this.event.subscribeObservable(tinted, setTint, true);
		this.event.subscribeObservable(weather, setWeather, true);
		this.event.subscribe(Workspace.GetPropertyChangedSignal("GlobalWind"), () => {
			if (lastWeather) setWeather(lastWeather);
		});
	}
}
