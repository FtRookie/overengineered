import { Workspace } from "@rbxts/services";
import { AirportLights } from "client/controller/airport/AirportLights";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { HostedService } from "engine/shared/di/HostedService";
import type { AirportLight } from "client/controller/airport/AirportLights";

const white = new Color3(1, 1, 1);
const red = Color3.fromRGB(255, 45, 35);
/** Tells the boxes apart from the runway lights around them, with a core small enough to count the four from afar */
const look = {
	glowScale: 1.5,
	halo: { scale: 3, brightness: 0.5 },
	onTop: true,
} as const;
/** White over red with a soft edge between them, which crosses the light as the camera passes its set angle */
const flip = {
	colors: new ColorSequence([
		new ColorSequenceKeypoint(0, white),
		new ColorSequenceKeypoint(0.35, white),
		new ColorSequenceKeypoint(0.65, red),
		new ColorSequenceKeypoint(1, red),
	]),
	/** Radians from all red to all white, half to each side of the set angle; the boxes are set 0.33° apart */
	band: math.rad(0.15),
} as const;

const Sight = {
	/** Seconds between two casts to one box */
	interval: 0.2,
	/** Seconds a box takes to fade in or out as it comes into view or is hidden */
	fade: 0.15,
	/** Studs short of the box where a cast ends, clear of the box itself */
	clearance: 5,
	/** The engine's limit on the length of one cast */
	maxLength: 15000,
	/** Casts one line of sight may take, each going on past a see-through part or the length limit */
	maxCasts: 12,
	passStep: 0.05,
	/** Parts more see-through than this, such as a cockpit's glass, do not hide a box */
	seeThrough: 0.2,
} as const;

const sightParams = new RaycastParams();
sightParams.IgnoreWater = true;
// the drawn ground does not collide, and its collision shape is rougher than the ground's own colliders
sightParams.RespectCanCollide = true;

/** Fully transparent parts of the map stand in for drawn ground and walls; on a machine they are only hidden blocks */
const hides = (part: BasePart) => part.Transparency <= Sight.seeThrough || (part.Transparency >= 1 && part.Anchored);

const isInSight = (from: Vector3, position: Vector3): boolean => {
	const offset = position.sub(from);
	const direction = offset.Unit;
	const total = offset.Magnitude - Sight.clearance;

	let travelled = 0;
	for (let i = 0; i < Sight.maxCasts && travelled < total; i++) {
		const length = math.min(total - travelled, Sight.maxLength);
		const origin = from.add(direction.mul(travelled));
		const hit = Workspace.Raycast(origin, direction.mul(length), sightParams);
		if (!hit) {
			travelled += length;
			continue;
		}
		if (hides(hit.Instance)) return false;

		travelled += hit.Distance + Sight.passStep;
	}
	return true;
};

/**
 * Precision approach path indicator: each box shows white seen from above its set angle and red from below, so four
 * boxes set at 2°30′ to 3°30′ show two of each on a 3° path
 */
export class PAPIController extends HostedService {
	static readonly tag = "PAPILight";

	constructor() {
		super();

		this.event.subscribeObservable(
			LocalPlayer.character,
			(character) => (sightParams.ExcludeInstances = character ? [character] : []),
			true,
		);

		AirportLights.track(this, PAPIController.tag, (part) => {
			const light = AirportLights.fromPart(part);
			const angle = part.GetAttribute("Angle");
			const transition = math.rad(typeIs(angle, "number") ? angle : 3);

			const wipe = { colors: flip.colors, amount: 0 };
			let inSight = false;
			// a different start for each box, so their casts do not all fall on one frame
			let nextCast = time() + math.random() * Sight.interval;
			let last = time();

			return {
				...light,
				...look,
				color: white,
				wipe,
				brightness: 0,
				step: (lamp: AirportLight, camera: Vector3, t: number) => {
					const to = camera.sub(lamp.position);
					const elevation = math.atan2(to.Y, math.sqrt(to.X * to.X + to.Z * to.Z));
					wipe.amount = math.clamp((elevation - transition) / flip.band + 0.5, 0, 1);

					if (t >= nextCast) {
						nextCast = t + Sight.interval;
						// the back of a box is dark, so nothing is lost by not looking from there
						inSight = (!lamp.facing || lamp.facing.Dot(to) > 0) && isInSight(camera, lamp.position);
					}

					const change = (t - last) / Sight.fade;
					last = t;
					lamp.brightness = math.clamp(inSight ? 1 : 0, lamp.brightness - change, lamp.brightness + change);
				},
			};
		});
	}
}
