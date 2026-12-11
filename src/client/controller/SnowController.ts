import { Lighting, RunService, Workspace } from "@rbxts/services";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { Component } from "engine/shared/component/Component";
import { Instances } from "engine/shared/fixes/Instances";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { GetUnloadables } from "shared/MapLoadingConfigurator";
import type { AtmosphereService } from "client/AtmosphereService";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

/** The snow settings; `amount` is Snowfall, where 0 stops it */
type SnowLook = {
	readonly amount: number;
	readonly size: number;
	readonly speed: number;
	readonly wind: number;
	readonly fog: number;
};

/** The snow-only terrain colour, so the map matches the ground around it */
const snowColor = new Color3(0.8, 0.8, 0.8);
const foliageMaterials: ReadonlySet<Enum.Material> = new Set([Enum.Material.Grass, Enum.Material.LeafyGrass]);

/** Above this many studs over the ground, nothing falls */
const snowCeiling = 1000;
/** Width of the emitter box, which sits ahead of the camera by a third of it, as in buildthomas's Rain module */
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
/** Studs above the camera the emitter box is centred */
const boxRaise = boxHeight / 2 - 5;
/** Seconds for the fog to come in or clear */
const snowFogFade = 2;

/** Flakes falling through a box over and ahead of the camera, lit by the scene instead of glowing */
const createSnowfall = () => {
	const box = new Instance("Part");
	box.Name = "Snowfall";
	box.Anchored = true;
	box.CanCollide = false;
	box.CanQuery = false;
	box.CanTouch = false;
	box.CastShadow = false;
	box.Transparency = 1;
	box.Size = new Vector3(boxWidth, boxHeight, boxWidth);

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

/** A cooler, less saturated picture while it snows */
const createWinterTint = () => {
	const tint = new Instance("ColorCorrectionEffect");
	tint.Name = "Winter";
	tint.TintColor = Color3.fromRGB(240, 246, 255);
	tint.Saturation = -0.1;
	return tint;
};

/** The winter look while the Snow setting is on: snow on the map's grass and leaves, falling snow, and a cooler tint */
@injectable
export class SnowController extends Component {
	constructor(@inject playerData: PlayerDataStorage, @inject atmosphere: AtmosphereService) {
		super();

		// the map's grass and tree leaves, each with its own look to restore when snow is turned off
		let foliage:
			{ readonly part: BasePart; readonly material: Enum.Material; readonly color: Color3 }[] | undefined;
		const paintSnow = (snow: boolean) => {
			if (!snow && !foliage) return;

			foliage ??= [Instances.waitForChild(Workspace, "Map", "Permanent"), ...GetUnloadables()]
				.flatmap((root) => root.GetDescendants())
				.filter((d): d is BasePart => d.IsA("BasePart") && foliageMaterials.has(d.Material))
				.map((part) => ({ part, material: part.Material, color: part.Color }));
			for (const { part, material, color } of foliage) {
				part.Material = snow ? Enum.Material.Snow : material;
				part.Color = snow ? snowColor : color;
			}
		};

		const cover = new RaycastParams();
		cover.IgnoreWater = true;

		let snowfall: ReturnType<typeof createSnowfall> | undefined;
		let tint: ColorCorrectionEffect | undefined;
		let following: RBXScriptConnection | undefined;
		const setTint = (on: boolean) => {
			if (on) (tint ??= createWinterTint()).Parent = Lighting;
			else if (tint) tint.Parent = undefined;
		};
		/** The box's turn, so flakes leave its bottom face with the wind, and its offset upwind of the camera */
		let tilt = new CFrame();
		let upwind = Vector3.zero;
		let lastLook: SnowLook | undefined;
		const setSnowfall = (look: SnowLook) => {
			lastLook = look;
			const { amount, size, speed, wind, fog } = look;
			if (amount <= 0) {
				following?.Disconnect();
				following = undefined;
				if (snowfall) snowfall.box.Parent = undefined;
				atmosphere.snowFog = 0;
				atmosphere.snowing = false;
				return;
			}

			snowfall ??= createSnowfall();
			const { box, flakes } = snowfall;
			flakes.Rate = snowfallRate * amount;
			flakes.Size = new NumberSequence(flakeSize * size);

			// the flakes leave the box along its turned bottom face at the speed that keeps their fall rate
			const fall = ((fallSpeed.Min + fallSpeed.Max) / 2) * speed;
			// the flakes drift with the global wind, and the Wind setting blows them further the same way
			const global = new Vector3(Workspace.GlobalWind.X, 0, Workspace.GlobalWind.Z);
			const drift = global.add((global.Magnitude > 1e-3 ? global.Unit : windDirection).mul(wind));
			const path = drift.sub(Vector3.yAxis.mul(fall));
			const across = math.max(path.Magnitude / fall, 1);
			flakes.Speed = new NumberRange(fallSpeed.Min * speed * across, fallSpeed.Max * speed * across);
			flakes.Lifetime = new NumberRange(flakeLifetime.Min / speed, flakeLifetime.Max / speed);
			const axis = Vector3.yAxis.mul(-1).Cross(path.Unit);
			tilt =
				axis.Magnitude > 1e-3
					? CFrame.fromAxisAngle(axis.Unit, math.acos(math.clamp(-path.Unit.Y, -1, 1)))
					: new CFrame();
			// a flake from the box's middle reaches the camera's height this far downwind
			upwind = drift.mul(-boxRaise / fall);

			box.Parent = Workspace;
			atmosphere.snowFogEnd = fog > 0 ? snowFogDistance / amount / fog : math.huge;
			atmosphere.snowing = true;

			let frame = coverPeriod;
			let covered = false;
			following ??= RunService.PreRender.Connect((dt) => {
				const camera = Workspace.CurrentCamera;
				if (!camera) return;

				const position = camera.CFrame.Position;
				if (++frame >= coverPeriod) {
					frame = 0;
					const character = LocalPlayer.character.get();
					const excluded: Instance[] = character ? [character] : [];
					covered = false;
					// only fixed things are a roof: a moving build overhead does not hide the snow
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

				const falling = !covered && position.Y - GameDefinitions.HEIGHT_OFFSET < snowCeiling;
				if (flakes.Enabled !== falling) flakes.Enabled = falling;
				atmosphere.snowFog = math.clamp(atmosphere.snowFog + (falling ? dt : -dt) / snowFogFade, 0, 1);
				if (!falling) return;

				const look = camera.CFrame.LookVector;
				const ahead = new Vector3(look.X, 0, look.Z).mul(boxWidth / 3);
				box.CFrame = new CFrame(
					position
						.add(ahead)
						.add(upwind)
						.add(new Vector3(0, boxRaise, 0)),
				).mul(tilt);
			});
		};
		this.onDisable(() => {
			setSnowfall({ amount: 0, size: 1, speed: 1, wind: 0, fog: 1 });
			setTint(false);
			atmosphere.snow = false;
		});
		this.onDestroy(() => {
			snowfall?.box.Destroy();
			tint?.Destroy();
		});

		const terrain = this.event.addObservable(playerData.config.fReadonlyCreateBased((c) => c.environment.terrain));
		const snowOnly = this.event.addObservable(terrain.fReadonlyCreateBased((t) => t.snowOnly));
		const look = this.event.addObservable(
			terrain.fReadonlyCreateBased((t): SnowLook => ({
				amount: t.snowOnly ? t.snowfall : 0,
				size: t.snowFlakeSize,
				speed: t.snowFallSpeed,
				wind: t.snowWind,
				fog: t.snowFog,
			})),
		);
		this.event.subscribeObservable(
			snowOnly,
			(snow) => {
				paintSnow(snow);
				setTint(snow);
				atmosphere.snow = snow;
			},
			true,
		);
		this.event.subscribeObservable(look, setSnowfall, true);
		this.event.subscribe(Workspace.GetPropertyChangedSignal("GlobalWind"), () => {
			if (lastLook) setSnowfall(lastLook);
		});
	}
}
