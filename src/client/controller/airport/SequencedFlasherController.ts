import { AirportLights } from "client/controller/airport/AirportLights";
import { HostedService } from "engine/shared/di/HostedService";
import type { AirportLight } from "client/controller/airport/AirportLights";

const Flash = {
	/** Seconds between runs, which start at the outermost flasher and end nearest the runway: twice a second */
	period: 0.5,
	/** Seconds from one flasher's flash to the next one's, and how long each stays lit */
	gap: 0.04,
	length: 0.04,
	color: Color3.fromRGB(220, 232, 255),
} as const;

/** The approach's sequenced flashers, firing one after the other toward the runway; attribute Sequence, 1 outermost */
export class SequencedFlasherController extends HostedService {
	static readonly tag = "SequencedFlasher";

	constructor() {
		super();

		AirportLights.track(this, SequencedFlasherController.tag, (part) => {
			const sequence = part.GetAttribute("Sequence");
			const start = ((typeIs(sequence, "number") ? sequence : 1) - 1) * Flash.gap;

			return {
				...AirportLights.fromPart(part),
				color: Flash.color,
				brightness: 0,
				step: (lamp: AirportLight, _camera: Vector3, t: number) => {
					const phase = (t % Flash.period) - start;
					lamp.brightness = phase >= 0 && phase < Flash.length ? 1 : 0;
				},
			};
		});
	}
}
