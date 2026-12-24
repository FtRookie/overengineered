import { Lighting, Players } from "@rbxts/services";
import { AirportLights } from "client/controller/airport/AirportLights";
import { Keybinds } from "engine/client/Keybinds";
import { HostedService } from "engine/shared/di/HostedService";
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
