import { AirportLights } from "client/controller/airport/AirportLights";
import { HostedService } from "engine/shared/di/HostedService";

/** Runway edge, centre line, touchdown zone, threshold and end lamps */
export class RunwayLightController extends HostedService {
	static readonly tag = "RunwayLight";

	constructor() {
		super();

		AirportLights.track(this, RunwayLightController.tag);
	}
}
