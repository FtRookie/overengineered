import { CollectionService, Lighting } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

const NightLights = {
	tag: "NightLight",
	/** Sun elevation in degrees below which the lights are on, where the airport's lights start to show */
	onBelow: 6,
	checkInterval: 2,
} as const;

/** The lights and beams in every part tagged `NightLight`, such as the streetlights, shine only while it is dark, and cast shadows where the player's settings let them */
@injectable
export class NightLightController extends HostedService {
	constructor(@inject playerData: PlayerDataStorage) {
		super();

		let on: boolean | undefined;
		const set = (instance: Instance, enabled: boolean) => {
			for (const d of instance.GetDescendants()) {
				if (d.IsA("Light") || d.IsA("Beam")) d.Enabled = enabled;
			}
		};

		// the lights the map has shadows on, while those are turned off
		const shadowless = new WeakSet<Light>();
		const setShadows = (instance: Instance, enabled: boolean) => {
			for (const d of instance.GetDescendants()) {
				if (!d.IsA("Light")) continue;

				if (enabled) {
					if (shadowless.has(d)) d.Shadows = true;
					shadowless.delete(d);
				} else if (d.Shadows) {
					d.Shadows = false;
					shadowless.add(d);
				}
			}
		};
		const lampShadows = this.event.addObservable(
			playerData.config.fReadonlyCreateBased((c) => c.graphics.lampShadows),
		);
		this.event.subscribeObservable(
			lampShadows,
			(enabled) => {
				for (const instance of CollectionService.GetTagged(NightLights.tag)) setShadows(instance, enabled);
			},
			true,
		);

		// a map element switched back on in the settings comes back with the lights it was hidden with
		this.event.subscribeRegistration(() => [
			CollectionService.GetInstanceAddedSignal(NightLights.tag).Connect((instance) => {
				if (on !== undefined) set(instance, on);
				setShadows(instance, lampShadows.get());
			}),
		]);

		const check = () => {
			if (this.isDestroyed()) return;

			const dark = math.deg(math.asin(Lighting.GetSunDirection().Y)) < NightLights.onBelow;
			if (dark !== on) {
				on = dark;
				for (const instance of CollectionService.GetTagged(NightLights.tag)) set(instance, dark);
			}
			task.delay(NightLights.checkInterval, check);
		};
		task.defer(check);
	}
}
