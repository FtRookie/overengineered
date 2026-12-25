import { AirportLights } from "client/controller/airport/AirportLights";
import { HostedService } from "engine/shared/di/HostedService";
import type { AirportLight } from "client/controller/airport/AirportLights";

/** Seconds for both lamps of a pair to flash once: 48 a minute, where ICAO Annex 14 5.3.23.19 asks for 30 to 60 */
const period = 1.25;

/** The pairs of yellow lamps beside each runway holding position; the lamp with attribute Second lights while the other is dark */
export class RunwayGuardLightController extends HostedService {
	static readonly tag = "RunwayGuardLight";

	constructor() {
		super();

		AirportLights.track(this, RunwayGuardLightController.tag, (part) => {
			const second = part.GetAttribute("Second") === true;

			return {
				...AirportLights.fromPart(part),
				step: (lamp: AirportLight, _camera: Vector3, t: number) => {
					lamp.brightness = t % period < period / 2 !== second ? 1 : 0;
				},
			};
		});
	}
}
