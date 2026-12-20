import { AirportLights } from "client/controller/airport/AirportLights";
import { HostedService } from "engine/shared/di/HostedService";

/** The approach light lamps, white along the centre line and crossbars, red in the side rows */
export class ILSLightController extends HostedService {
	static readonly tag = "ApproachLight";

	constructor() {
		super();

		AirportLights.track(this, ILSLightController.tag);
	}
}
