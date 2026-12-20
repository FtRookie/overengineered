import { AirportLights } from "client/controller/airport/AirportLights";
import { HostedService } from "engine/shared/di/HostedService";
import type { AirportLight } from "client/controller/airport/AirportLights";

const white = new Color3(1, 1, 1);
const red = Color3.fromRGB(255, 45, 35);

/**
 * Precision approach path indicator: each box shows white seen from above its set angle and red from below, so four
 * boxes set at 2°30′ to 3°30′ show two of each on a 3° path
 */
export class PAPIController extends HostedService {
	static readonly tag = "PAPILight";

	constructor() {
		super();

		AirportLights.track(this, PAPIController.tag, (part) => {
			const light = AirportLights.fromPart(part);
			const angle = part.GetAttribute("Angle");
			const transition = math.rad(typeIs(angle, "number") ? angle : 3);

			return {
				...light,
				step: (lamp: AirportLight, camera: Vector3) => {
					const to = camera.sub(lamp.position);
					const elevation = math.atan2(to.Y, math.sqrt(to.X * to.X + to.Z * to.Z));
					lamp.color = elevation >= transition ? white : red;
				},
			};
		});
	}
}
