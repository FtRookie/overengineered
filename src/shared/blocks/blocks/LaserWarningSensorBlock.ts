import { RunService } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { LaserTrace, laserStates } from "shared/blocks/blocks/LaserBlock";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";
import type { LaserState } from "shared/blocks/blocks/LaserBlock";

/** How far each of red, green and blue may be from a channel's, 0 to 1, for a laser to count on it */
const channelTolerance = 0.1;
/** The direction is off by up to this much per stud of beam, up to {@link maxNoise} */
const noisePerStud = math.rad(1) / 100;
const maxNoise = math.rad(20);

const channel = (displayName: string, color: Color3) => ({
	displayName,
	tooltip: "Lasers of about this color are reported here",
	types: { color: { config: color } },
	connectorHidden: true,
});
const direction = (displayName: string) => ({
	displayName,
	tooltip: "Where the beam comes from, as a unit vector; (0, 0, 0) when no laser of this channel hits",
	types: ["vector3" as const],
});

const definition = {
	inputOrder: ["relativePositioning", "channel1", "channel2", "channel3", "channel4"],
	input: {
		relativePositioning: {
			displayName: "Object-Relative Output",
			tooltip: "Returns directions relative to this block instead of relative to global grid",
			types: { bool: { config: true } },
		},
		channel1: channel("Laser 1 Color", Color3.fromRGB(255, 255, 255)),
		channel2: channel("Laser 2 Color", Color3.fromRGB(255, 0, 0)),
		channel3: channel("Laser 3 Color", Color3.fromRGB(0, 255, 0)),
		channel4: channel("Laser 4 Color", Color3.fromRGB(0, 0, 255)),
	},
	outputOrder: ["detected", "laser1", "laser2", "laser3", "laser4"],
	output: {
		detected: {
			displayName: "Lasers Detected",
			types: ["number"],
		},
		laser1: direction("Laser 1 Direction"),
		laser2: direction("Laser 2 Direction"),
		laser3: direction("Laser 3 Direction"),
		laser4: direction("Laser 4 Direction"),
	},
} satisfies BlockLogicFullBothDefinitions;

const matches = (a: Color3, b: Color3) =>
	math.abs(a.R - b.R) <= channelTolerance &&
	math.abs(a.G - b.G) <= channelTolerance &&
	math.abs(a.B - b.B) <= channelTolerance;

/** One trace per laser per frame, however many sensors look at it */
const traces = new Map<BlockModel, { readonly trace: LaserTrace; at: number }>();
const traceOf = (state: LaserState) => {
	const block = state.block;
	let entry = traces.get(block);
	if (!entry) {
		entry = { trace: new LaserTrace(block), at: -1 };
		traces.set(block, entry);
		block.Destroying.Once(() => traces.delete(block));
	}

	const now = time();
	if (entry.at !== now) {
		entry.at = now;
		const pivot = block.GetPivot();
		entry.trace.cast(pivot.Position, pivot.UpVector, state.maxDistance, state.reflections, false);
	}
	return entry.trace;
};

type Hit = { color: Color3; distance: number; from: Vector3 };

export type { Logic as LaserWarningSensorBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const channels: Color3[] = [];
		this.onkFirstInputs(["channel1", "channel2", "channel3", "channel4"], (c) => {
			channels.push(c.channel1, c.channel2, c.channel3, c.channel4);
		});
		const isRelative = this.initializeInputCache("relativePositioning");

		if (!RunService.IsClient()) return;

		const outputs = [this.output.laser1, this.output.laser2, this.output.laser3, this.output.laser4];
		const reach = this.instance.GetExtentsSize().Magnitude / 2;
		const random = new Random();
		const hits: Hit[] = [];
		const used = new Set<Hit>();

		this.onTicc(() => {
			if (channels.size() === 0) return;

			table.clear(hits);
			const pivot = this.instance.GetPivot();
			for (const [laser, state] of laserStates) {
				if (!state.reflections) {
					// a straight beam that cannot come near this block needs no raycast
					const laserPivot = laser.GetPivot();
					const toSensor = pivot.Position.sub(laserPivot.Position);
					const along = toSensor.Dot(laserPivot.UpVector);
					if (along < -reach || along > state.maxDistance + reach) continue;
					if (toSensor.sub(laserPivot.UpVector.mul(along)).Magnitude > reach) continue;
				}

				const trace = traceOf(state);
				if (!trace.result?.Instance.IsDescendantOf(this.instance) || trace.totalDist < 0) continue;

				const last = trace.ends.size() - 1;
				const from = trace.origins[last].sub(trace.ends[last]).Unit;
				const noise = math.min(trace.totalDist * noisePerStud, maxNoise) * random.NextNumber();
				const axis = from.Cross(random.NextUnitVector());
				const noisy = axis.Magnitude > 1e-3 ? CFrame.fromAxisAngle(axis.Unit, noise).mul(from) : from;
				hits.push({ color: state.color, distance: trace.totalDist, from: noisy });
			}
			hits.sort((a, b) => a.distance < b.distance);

			used.clear();
			const relative = isRelative.get();
			for (let i = 0; i < outputs.size(); i++) {
				const hit = hits.find((h) => !used.has(h) && matches(h.color, channels[i]));
				if (!hit) {
					outputs[i].set("vector3", Vector3.zero);
					continue;
				}

				used.add(hit);
				outputs[i].set("vector3", relative ? pivot.VectorToObjectSpace(hit.from) : hit.from);
			}
			this.output.detected.set("number", hits.size());
		});
	}
}

const page = BlockCreation.page(
	(article) => {
		article.addPage("Laser Warning Sensor");
		article.addHeader("Lasers pointed at this block");
		article.addBody(
			"It reacts to the beam of a Laser pointer ending on it, your own or another player's, even when the beam is not drawn. A beam that bounces off mirrors counts where it finally lands.",
		);
		article.addBody(
			"Each <b>Laser Direction</b> output points back along the beam, toward where it came from, as a unit vector. It is (0, 0, 0) when no laser of its color hits. <b>Lasers Detected</b> is how many beams hit the block, whatever their color.",
		);
		article.addHeader("Colors");
		article.addBody(
			"Each output has its own <b>Laser Color</b>. A laser counts when its color is close to it. Each laser is reported once, the nearest first, so two outputs set to the same color follow two different lasers.",
		);
		article.addHeader("Accuracy");
		article.addBody(
			`The direction wobbles more the longer the beam is: about 1° for every 100 studs, up to ${math.deg(maxNoise)}°. With <b>Object-Relative Output</b> on, directions use this block's own axes; off, world axes.`,
		);
	},
	{ related: ["laser", "radarwarningreceiver"] },
);

export const LaserWarningSensorBlock = {
	...BlockCreation.defaults,
	id: "laserwarningsensor",
	displayName: "Laser Warning Sensor",
	description: "Returns the directions of the lasers hitting the block.",
	page,
	search: { aliases: ["lws"], partialAliases: ["laser", "warning"] },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("GenericLogicBlockPrefab", "LWS"),
		category: () => BlockCreation.Categories.sensor,
	},
	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
