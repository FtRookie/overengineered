import { Lighting, Players, RunService } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { HeatSources } from "shared/HeatSources";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";
import type { HeatSource } from "shared/HeatSources";

const maxSeekerDistance = 2048;
/** The weakest heat it locks on to: a source at full heat as far away as the seeker can see */
const minReceived = 1 / (maxSeekerDistance * maxSeekerDistance);
/** The sun is seen as a source at full heat this many studs away, so only by a seeker that sees that far */
const sunDistance = 1024;
const sunReceived = 1 / (sunDistance * sunDistance);
const sunHeat = 1;
const sun = "sun";
type Sighting = HeatSource | typeof sun;
/** Seconds a target is kept before the seeker looks again, as the radar does */
const retargetSeconds = 5;
/** A lost target keeps reporting its last position this many ticks, as the radar does */
const lostSightGraceTicks = 1;

const definition = {
	inputOrder: [
		"maxDistance",
		"fieldOfView",
		"detectSelf",
		"relativePositioning",
		"minimalDistance",
		"holdLostTarget",
	],
	input: {
		maxDistance: {
			displayName: "Max Distance",
			tooltip: `How far it sees heat, up to ${maxSeekerDistance} studs`,
			unit: "Studs",
			types: {
				number: {
					config: 500,
					clamp: { showAsSlider: true, min: 1, max: maxSeekerDistance },
				},
			},
		},
		fieldOfView: {
			displayName: "Field Of View",
			tooltip: "How wide the cone it looks in is, in degrees",
			types: {
				number: {
					config: 30,
					clamp: { showAsSlider: true, min: 1, max: 120 },
				},
			},
		},
		detectSelf: {
			displayName: "Detect Self",
			tooltip: "Whether your own machine and character count",
			types: { bool: { config: false } },
			connectorHidden: true,
		},
		relativePositioning: {
			displayName: "Object-Relative Output",
			tooltip: "Returns coordinates relative to this block instead of relative to global grid",
			types: { bool: { config: true } },
		},
		minimalDistance: {
			displayName: "Minimal Detection Distance",
			tooltip: "Heat closer than this is ignored",
			unit: "Studs",
			types: {
				number: {
					config: 5,
					clamp: { showAsSlider: true, min: 0, max: maxSeekerDistance },
				},
			},
		},
		holdLostTarget: {
			displayName: "Hold Lost Target",
			tooltip: "Keeps last target tracked for 1 tick",
			types: { bool: { config: true } },
			connectorHidden: true,
		},
	},
	output: {
		position: {
			displayName: "Target Position",
			tooltip: "Where the heat source it locks on to is, measured from the seeker",
			types: ["vector3"],
		},
		heat: {
			displayName: "Heat Value",
			tooltip: "How hot that source is, from 0 to 1; 0 when it sees nothing",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as ThermalSeekerBlockLogic };
@injectable
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs, @inject blockList: BlockList) {
		super(definition, block);
		if (!RunService.IsClient()) return;

		let release: (() => void) | undefined;
		this.onEnable(() => (release = HeatSources.acquire(blockList)));
		this.onDisable(() => {
			release?.();
			release = undefined;
		});

		let detectSelf = false;
		this.onkFirstInputs(["detectSelf"], ({ detectSelf: value }) => (detectSelf = value));
		let holdLostTarget = true;
		this.onkFirstInputs(["holdLostTarget"], ({ holdLostTarget: value }) => (holdLostTarget = value));
		const maxDistanceCache = this.initializeInputCache("maxDistance");
		const fieldOfViewCache = this.initializeInputCache("fieldOfView");
		const minimalDistanceCache = this.initializeInputCache("minimalDistance");
		const relativeCache = this.initializeInputCache("relativePositioning");

		let target: Sighting | undefined;
		let lockedAt = 0;
		let lastTarget: Sighting | undefined;
		let lastHeat = 0;
		let missedTicks = 0;
		// what was in view last tick, to tell when something new comes into it
		let inView = new Set<Sighting>();
		let wasInView = new Set<Sighting>();
		this.onDisable(() => {
			target = lastTarget = undefined;
			inView.clear();
			wasInView.clear();
		});

		const localPlayer = Players.LocalPlayer;
		const random = new Random();
		this.onTicc(() => {
			const maxDistance = maxDistanceCache.tryGet() ?? definition.input.maxDistance.types.number.config;
			const fieldOfView = fieldOfViewCache.tryGet() ?? definition.input.fieldOfView.types.number.config;
			const minDistance = minimalDistanceCache.tryGet() ?? definition.input.minimalDistance.types.number.config;
			const minDot = math.cos(math.rad(fieldOfView / 2));

			const pivot = this.instance.GetPivot();
			const origin = pivot.Position;
			// out of the lens, which the model puts on the block's -X face
			const forward = pivot.RightVector.mul(-1);

			const previous = wasInView;
			wasInView = inView;
			inView = previous;
			inView.clear();

			let strongest: Sighting | undefined;
			let strongestReceived = minReceived;
			let newcomer = false;

			// GetSunDirection keeps pointing at the sun after it sets, below the horizon (Creator Docs, Lighting)
			const sunDirection = Lighting.GetSunDirection().Unit;
			if (
				sunDirection.Y > 0 &&
				sunDistance <= maxDistance &&
				sunDistance >= minDistance &&
				sunDirection.Dot(forward) >= minDot
			) {
				inView.add(sun);
				if (!wasInView.has(sun)) newcomer = true;
				strongest = sun;
				strongestReceived = sunReceived;
			}

			for (const source of HeatSources.current()) {
				if (!detectSelf && (source.ownerId === localPlayer.UserId || source.adornee === localPlayer.Character))
					continue;

				const offset = source.part.Position.sub(origin);
				const distance = offset.Magnitude;
				if (distance <= 0 || distance < minDistance || distance > maxDistance) continue;
				if (offset.Unit.Dot(forward) < minDot) continue;

				// heat reaching the seeker falls with the square of the distance
				const received = source.heat / (distance * distance);
				if (received < minReceived) continue;

				inView.add(source);
				if (!wasInView.has(source)) newcomer = true;
				if (received <= strongestReceived) continue;

				strongest = source;
				strongestReceived = received;
			}

			// as the radar: look again when the target is lost, something new comes into view, or a while has passed
			const now = os.clock();
			if (!target || !inView.has(target) || newcomer || now - lockedAt >= retargetSeconds) {
				target = strongest;
				lockedAt = now;
			}

			let shown: Sighting | undefined;
			let heat = 0;
			if (target) {
				shown = lastTarget = target;
				heat = lastHeat = target === sun ? sunHeat : target.heat;
				missedTicks = 0;
			} else if (
				holdLostTarget &&
				missedTicks < lostSightGraceTicks &&
				(lastTarget === sun || lastTarget?.part.Parent)
			) {
				missedTicks++;
				shown = lastTarget;
				heat = lastHeat;
			}

			let at = shown === sun ? origin.add(sunDirection.mul(sunDistance)) : shown?.part.Position;

			// a pulsing IR Spotlight in view drowns out whatever it tracks: a random direction in the cone, at a random range
			let jammed = false;
			for (const source of HeatSources.jamming()) {
				if (!detectSelf && source.ownerId === localPlayer.UserId) continue;

				const offset = source.part.Position.sub(origin);
				const distance = offset.Magnitude;
				if (distance <= 0 || distance < minDistance || distance > maxDistance) continue;
				if (offset.Unit.Dot(forward) < minDot) continue;

				jammed = true;
				break;
			}
			if (jammed) {
				const along = random.NextNumber(minDot, 1);
				const around = random.NextNumber(0, 2 * math.pi);
				const across = pivot.UpVector.mul(math.cos(around)).add(pivot.LookVector.mul(math.sin(around)));
				const direction = forward.mul(along).add(across.mul(math.sqrt(1 - along * along)));
				at = origin.add(direction.mul(random.NextNumber(minDistance, maxDistance)));
				heat = 1;
			}

			const position = !at
				? Vector3.zero
				: relativeCache.tryGet() !== false
					? pivot.PointToObjectSpace(at)
					: at.sub(origin);
			this.output.position.set("vector3", position);
			this.output.heat.set("number", heat);
		});
		this.unsetOutputsOnDisable();
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Seeking heat");
	{
		article.addHeader("What it sees");
		article.addBody(
			"The Thermal Seeker looks in a cone straight out of its lens. It locks on to the strongest heat in that cone.",
		);
		article.addBody(
			"These things are hot: burning blocks, players, rocket and jet engines that are running, motors and servos that are turning, and IR Spotlights that are on.",
		);
		article.addBody(
			"Engines get hotter the higher their throttle. Everything takes about 2 seconds to heat up and about 8 seconds to cool down.",
		);
		article.addBody(
			"<b>Max Distance</b> is how far it sees. <b>Field Of View</b> is how wide the cone is, in degrees. Heat closer than <b>Minimal Detection Distance</b> (5 studs by default) is ignored.",
		);
		article.addHeader("Distance and the sun");
		article.addBody(
			"Heat reaching the seeker falls with the square of the distance. Something twice as far away counts for a quarter as much. So a player close by can count for more than a rocket engine far away.",
		);
		article.addBody(
			"Heat too faint to lock on to is not reported at all. A rocket engine at full throttle becomes too faint at 2048 studs, and anything cooler becomes too faint sooner.",
		);
		article.addBody(
			`The sun is hot too. The seeker sees it as a rocket engine at full throttle ${sunDistance} studs away, so it only sees the sun while the sun is up, in the cone, and <b>Max Distance</b> is at least ${sunDistance}. Almost anything warm that is much closer counts for more.`,
		);
		article.addBody(
			`When the seeker picks the sun, <b>Target Position</b> points toward the sun, ${sunDistance} studs away, and <b>Heat Value</b> is 1.`,
		);
		article.addHeader("Jamming");
		article.addBody(
			"An IR Spotlight switched on and off 8 or more times in 1 second jams the seeker while the spotlight is in the cone and in range.",
		);
		article.addBody(
			"While jammed, <b>Target Position</b> goes to a random point in the cone and <b>Heat Value</b> is 1, whatever the seeker was tracking.",
		);
		article.addBody("<b>Detect Self</b> lets the seeker see your own machine and character. It is off by default.");
	}
	article.addPage("Changing target");
	{
		article.addHeader("When it looks again");
		article.addBody(
			"Like the radar, it keeps its target until the target leaves the cone or cools down, something new comes into the cone, or 5 seconds pass. Then it picks the strongest heat again.",
		);
		article.addBody(
			"With <b>Hold Lost Target</b> on, the seeker reports a lost target for 1 more logic tick before letting go.",
		);
	}
	article.addPage("Outputs");
	{
		article.addHeader("Target Position and Heat Value");
		article.addBody(
			"<b>Target Position</b> is where the heat it picked is, measured from the seeker. It uses the seeker's own axes while <b>Object-Relative Output</b> is on, and world axes while it is off. It is on by default.",
		);
		article.addBody(
			"<b>Heat Value</b> is how hot that thing is, from 0 to 1. With nothing in view, <b>Target Position</b> is (0, 0, 0) and <b>Heat Value</b> is 0.",
		);
	}
});

export const ThermalSeekerBlock = {
	...BlockCreation.defaults,
	id: "thermalseeker",
	displayName: "Thermal Seeker",
	description: "TEMPORARY MODEL - Returns the position and heat of the hottest thing it sees",
	page,

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
