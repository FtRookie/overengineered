import { CollectionService, Lighting } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";

const NightLights = {
	tag: "NightLight",
	/** Sun elevation in degrees below which the lights are on, where the airport's lights start to show */
	onBelow: 6,
	checkInterval: 2,
} as const;

/** The lights and beams in every part tagged `NightLight`, such as the streetlights, shine only while it is dark */
@injectable
export class NightLightController extends HostedService {
	constructor() {
		super();

		let on: boolean | undefined;
		const set = (instance: Instance, enabled: boolean) => {
			for (const d of instance.GetDescendants()) {
				if (d.IsA("Light") || d.IsA("Beam")) d.Enabled = enabled;
			}
		};

		// a map element switched back on in the settings comes back with the lights it was hidden with
		this.event.subscribeRegistration(() => [
			CollectionService.GetInstanceAddedSignal(NightLights.tag).Connect((instance) => {
				if (on !== undefined) set(instance, on);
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
