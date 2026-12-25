import { CollectionService } from "@rbxts/services";
import { AirportLights } from "client/controller/airport/AirportLights";
import { HostedService } from "engine/shared/di/HostedService";
import { PerspectiveService } from "shared/PerspectiveService";

/** Studs from the lamps beyond which their parts are left unchanged; the lamps are a few studs across */
const reach = 1500;

/** Colours the parts of the festive lamps; their glows at night are coloured by AirportLights */
export class FestiveLightController extends HostedService {
	constructor() {
		super();

		if (!AirportLights.festive) return;

		const parts = new Map<BasePart, { readonly index: number; readonly position: Vector3 }>();
		let min: Vector3 | undefined;
		let max: Vector3 | undefined;

		const added = (instance: Instance) => {
			if (!instance.IsA("BasePart")) return;

			const index = instance.GetAttribute("FestiveIndex");
			if (!typeIs(index, "number")) return;

			parts.set(instance, { index, position: instance.Position });
			min = min?.Min(instance.Position) ?? instance.Position;
			max = max?.Max(instance.Position) ?? instance.Position;
		};
		const removed = (instance: Instance) => {
			if (instance.IsA("BasePart")) parts.delete(instance);
		};

		this.event.subscribeRegistration(() => {
			for (const instance of CollectionService.GetTagged(AirportLights.festiveTag)) {
				added(instance);
			}

			return [
				CollectionService.GetInstanceAddedSignal(AirportLights.festiveTag).Connect(added),
				CollectionService.GetInstanceRemovedSignal(AirportLights.festiveTag).Connect(removed),
			];
		});

		const step = () => {
			if (this.isDestroyed()) return;

			const camera = PerspectiveService.cameraPosition();
			if (camera && min && max) {
				const nearest = camera.Max(min).Min(max);
				if (camera.sub(nearest).Magnitude <= reach) {
					const t = time();
					for (const [part, { index, position }] of parts) {
						if (camera.sub(position).Magnitude > reach) continue;
						part.Color = AirportLights.festiveColor(index, t);
					}
				}
			}

			// a little past the step, so time() is already in it
			const period = AirportLights.festivePeriod;
			task.delay(period - (time() % period) + 0.05, step);
		};
		task.defer(step);
	}
}
