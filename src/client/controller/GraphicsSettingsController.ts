import { Lighting, Players, Workspace } from "@rbxts/services";
import { AirportLights } from "client/controller/airport/AirportLights";
import { Keybinds } from "engine/client/Keybinds";
import { HostedService } from "engine/shared/di/HostedService";
import { GetUnloadables } from "shared/MapLoadingConfigurator";
import { PartUtils } from "shared/utils/PartUtils";
import type { AtmosphereService } from "client/AtmosphereService";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { SharedPlot } from "shared/building/SharedPlot";
import type { SharedPlots } from "shared/building/SharedPlots";
import type { ExplosionEffect } from "shared/effects/ExplosionEffect";
import type { FireEffect } from "shared/effects/FireEffect";
import type { HeatGlowEffect } from "shared/effects/HeatGlowEffect";
import type { ParticleEffect } from "shared/effects/ParticleEffect";
import type { SparksEffect } from "shared/effects/SparksEffect";
import type { SweatEffect } from "shared/effects/SweatEffect";

const localShadowsKeybind = Keybinds.registerDefinition(
	"graphics_localShadows",
	["Graphics", "Toggle Local shadows"],
	[],
);

/** Seconds a pass over the map's props may take before it lets a frame through; there are about 28,000 */
const PROP_SLICE = 0.002;

/** Everything decorating the map. Trees are left out: they are made and removed as they come into range */
const getPropRoots = (): readonly Instance[] => {
	const childrenOf = (name: string, ...except: readonly string[]) =>
		(Workspace.FindFirstChild(name)?.GetChildren() ?? []).filter((c) => !except.includes(c.Name));

	return [
		...childrenOf("Map", "Unloadables", "Plots"),
		...childrenOf("Roads", "Collision"),
		...childrenOf("IslandRail"),
		...GetUnloadables().filter((u) => u.GetAttribute("WorldSeed") === undefined),
	];
};

/** A see-through texture casts the shadow of the whole mesh, so a chain-link fence would shade the ground like a wall */
const hasSeeThroughTexture = (part: BasePart) =>
	part.FindFirstChildOfClass("SurfaceAppearance")?.AlphaMode === Enum.AlphaMode.Transparency;

@injectable
export class GraphicsSettingsController extends HostedService {
	constructor(
		@inject plots: SharedPlots,
		@inject playerData: PlayerDataStorage,
		@inject keybinds: Keybinds,
		@inject atmosphere: AtmosphereService,
		@inject explosion: ExplosionEffect,
		@inject fire: FireEffect,
		@inject heatGlow: HeatGlowEffect,
		@inject particle: ParticleEffect,
		@inject sparks: SparksEffect,
		@inject sweat: SweatEffect,
	) {
		super();

		this.event.subscribeRegistration(() =>
			keybinds.fromDefinition(localShadowsKeybind).onDown(() => {
				playerData.sendPlayerConfig({
					graphics: { localShadows: !playerData.config.get().graphics.localShadows },
				});
				return "Sink";
			}),
		);

		const graphics = this.event.addObservable(playerData.config.fReadonlyCreateBased((x) => x.graphics));

		const castsShadow = (plot: SharedPlot) => {
			const { localShadows, othersShadows } = graphics.get();
			return plot.ownerId.get() === Players.LocalPlayer.UserId ? localShadows : othersShadows;
		};
		const applyShadows = () => {
			for (const plot of plots.plots) {
				const shadow = castsShadow(plot);
				PartUtils.applyToAllDescendantsOfType(
					"BasePart",
					plot.instance,
					(child) => (child.CastShadow = shadow),
				);
			}
		};
		for (const key of ["localShadows", "othersShadows"] as const) {
			this.event.subscribeObservable(
				this.event.addObservable(graphics.fReadonlyCreateBased((g) => g[key])),
				applyShadows,
			);
		}
		// builds already standing at the join
		if (!graphics.get().localShadows || !graphics.get().othersShadows) applyShadows();
		for (const plot of plots.plots) {
			this.event.subscribe(plot.instance.DescendantAdded, (child) => {
				if (child.IsA("BasePart")) child.CastShadow = castsShadow(plot);
			});
		}

		let shadowedProps: BasePart[] = [];
		let propShadows = false;
		let applyingProps = false;
		const applyPropShadows = () => {
			if (applyingProps) return;
			applyingProps = true;

			task.spawn(() => {
				let started = os.clock();
				const breathe = () => {
					if (os.clock() - started < PROP_SLICE) return;
					task.wait();
					started = os.clock();
				};

				// the setting can change back while a pass waits
				while (propShadows !== graphics.get().propShadows) {
					propShadows = !propShadows;
					if (!propShadows) {
						for (const part of shadowedProps) {
							part.CastShadow = false;
							breathe();
						}
						shadowedProps = [];
						continue;
					}

					for (const root of getPropRoots()) {
						for (const part of [root, ...root.GetDescendants()]) {
							breathe();
							if (!part.IsA("BasePart") || part.CastShadow || part.Transparency >= 1) continue;
							if (hasSeeThroughTexture(part)) continue;

							part.CastShadow = true;
							shadowedProps.push(part);
						}
					}
				}

				applyingProps = false;
			});
		};
		this.event.subscribeObservable(
			this.event.addObservable(graphics.fReadonlyCreateBased((g) => g.propShadows)),
			applyPropShadows,
			true,
		);

		const plotLights = plots.plots.flatmap((plot) =>
			plot.instance
				.GetChildren()
				.filter((c) => c.Name === "Light")
				.flatmap((c) => c.GetDescendants())
				.filter((d) => d.IsA("Light")),
		);

		const sunRays = Lighting.WaitForChild("SunRays") as SunRaysEffect;
		const bloom = Lighting.WaitForChild("Bloom") as BloomEffect;
		const colorCorrection = Lighting.WaitForChild("ColorCorrection") as ColorCorrectionEffect;
		const blur = Lighting.WaitForChild("Blur") as BlurEffect;
		const sunRaysIntensity = sunRays.Intensity;
		const bloomIntensity = bloom.Intensity;

		this.event.subscribeObservable(
			graphics,
			(g) => {
				Lighting.GlobalShadows = g.worldShadows;
				sunRays.Intensity = sunRaysIntensity * g.sunRays;
				sunRays.Enabled = g.sunRays > 0;
				bloom.Intensity = bloomIntensity * g.bloom;
				bloom.Enabled = g.bloom > 0;
				colorCorrection.Enabled = g.colorCorrection;
				blur.Enabled = g.menuBlur;
				atmosphere.sunGlare = g.sunGlare;

				explosion.shown = g.explosions;
				fire.shown = g.fire;
				heatGlow.shown = g.heatGlow;
				particle.setShown(g.exhaust);
				sparks.shown = sweat.shown = g.sparks;

				AirportLights.setShown(g.airportLights);
				for (const light of plotLights) light.Enabled = g.plotLights;
			},
			true,
		);
	}
}
