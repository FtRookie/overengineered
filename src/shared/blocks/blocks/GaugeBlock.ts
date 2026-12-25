import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

type GaugeModel = BlockModel & {
	readonly Dial: MeshPart & { readonly NeedleHinge: HingeConstraint };
	readonly Needle: MeshPart;
	readonly Face: BasePart & { readonly SurfaceGui: SurfaceGui };
};

const definition = {
	inputOrder: ["value", "min", "max", "step", "start", "sweep", "needleColor", "textColor"],
	input: {
		value: {
			displayName: "Value",
			types: { number: { config: 0 } },
		},
		min: {
			displayName: "Min",
			tooltip: "The value where the needle starts",
			types: { number: { config: 0 } },
			connectorHidden: true,
		},
		max: {
			displayName: "Max",
			tooltip: "The value where the needle ends",
			types: { number: { config: 100 } },
			connectorHidden: true,
		},
		step: {
			displayName: "Step",
			tooltip: "How far apart the numbers on the dial are. 0 picks a round step",
			types: { number: { config: 0 } },
			connectorHidden: true,
		},
		start: {
			displayName: "Start",
			tooltip: "Where the needle points at Min, clockwise from straight ahead",
			unit: "Degrees",
			types: {
				number: {
					config: -135,
					clamp: { showAsSlider: true, min: -180, max: 180, step: 1 },
				},
			},
			connectorHidden: true,
		},
		sweep: {
			displayName: "Sweep",
			tooltip: "How far the needle turns from Min to Max",
			unit: "Degrees",
			types: {
				number: {
					config: 270,
					clamp: { showAsSlider: true, min: 30, max: 360, step: 1 },
				},
			},
			connectorHidden: true,
		},
		needleColor: {
			displayName: "Needle Color",
			types: { color: { config: Color3.fromRGB(196, 40, 28) } },
			connectorHidden: true,
		},
		textColor: {
			displayName: "Text Color",
			tooltip: "The numbers and marks on the dial",
			types: { color: { config: Color3.fromRGB(30, 30, 30) } },
			connectorHidden: true,
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

/** How far clockwise from straight ahead the needle points at `value`, in degrees */
const needleAngle = (value: number, min: number, max: number, start: number, sweep: number) => {
	const fraction = max === min ? 0.5 : math.clamp((value - min) / (max - min), 0, 1);
	return start + fraction * sweep;
};

// the face is 1.5 studs across and the dish floor stays flat out to 0.7 studs from the centre
const canvas = 300;
const centre = canvas / 2;
const tickOuter = 132;
const majorLength = 22;
const minorLength = 11;
const labelRadius = 92;
const maxTicks = 100;
const labelSize = 20;
const smallestLabel = 10;
/** Width of a GothamBold digit, in text sizes */
const digitWidth = 0.65;

/** A round step between labelled ticks, about every 45° of the sweep */
const majorStep = (span: number, sweep: number) => {
	const raw = span / math.max(2, math.round(sweep / 45));
	const magnitude = 10 ** math.floor(math.log10(raw));
	for (const multiple of [1, 2, 5]) {
		if (raw <= multiple * magnitude) return multiple * magnitude;
	}
	return 10 * magnitude;
};

const dialType = t.interface({
	block: t.instance("Model").nominal("blockModel"),
	min: t.number,
	max: t.number,
	step: t.number,
	start: t.numberWithBounds(-180, 180),
	sweep: t.numberWithBounds(30, 360),
	needleColor: t.color,
	textColor: t.color,
});
type DialData = t.Infer<typeof dialType>;

const finite = (value: number) => value === value && math.abs(value) < math.huge;

/** Parts between two numbers that land on round values */
const minorParts = (step: number) => {
	const mantissa = step / 10 ** math.floor(math.log10(step));
	const isMultipleOf = (n: number) => math.abs(mantissa / n - math.round(mantissa / n)) < 1e-6;
	if (isMultipleOf(2) && !isMultipleOf(3)) return 4;
	return isMultipleOf(3) ? 3 : 5;
};

const textOf = (value: number) => string.format("%g", value);

const drawDial = ({ block, min, max, step: wantedStep, start, sweep, needleColor, textColor }: DialData) => {
	const needle = block.FindFirstChild("Needle");
	if (needle?.IsA("BasePart")) needle.Color = needleColor;

	const gui = block.FindFirstChild("Face")?.FindFirstChild("SurfaceGui") as SurfaceGui | undefined;
	if (!gui) return;
	gui.ClearAllChildren();
	if (!finite(min) || !finite(max) || !finite(start) || !finite(sweep)) return;

	const tick = (value: number, length: number, width: number) => {
		const angle = needleAngle(value, min, max, start, sweep);
		const radians = math.rad(angle);
		const radius = tickOuter - length / 2;

		const frame = new Instance("Frame");
		frame.AnchorPoint = new Vector2(0.5, 0.5);
		frame.Size = UDim2.fromOffset(width, length);
		frame.Position = UDim2.fromOffset(centre + radius * math.sin(radians), centre - radius * math.cos(radians));
		frame.Rotation = angle;
		frame.BackgroundColor3 = textColor;
		frame.BorderSizePixel = 0;
		frame.Parent = gui;
	};

	const low = math.min(min, max);
	const span = math.abs(max - min);
	if (span === 0) {
		tick(min, majorLength, 4);
		return;
	}

	const custom = finite(wantedStep) && wantedStep > 0 && span / wantedStep <= maxTicks;
	const step = custom ? wantedStep : majorStep(span, sweep);
	// numbers set close together shrink, and past that only every few are written
	let labelEvery = 1;
	let textSize = labelSize;
	if (custom) {
		const room = (math.rad(sweep) * labelRadius * step) / span;
		const width = math.max(textOf(low).size(), textOf(low + span).size(), textOf(step).size()) * digitWidth;
		labelEvery = [1, 2, 5, 10, 20, 50].find((every) => every * room >= smallestLabel * width) ?? maxTicks;
		textSize = math.clamp(math.floor((room * labelEvery) / width), smallestLabel, labelSize);
	}

	const parts = minorParts(step);
	const crowded = labelEvery > 1 || (custom && (span / step) * parts > maxTicks);
	const minor = crowded ? step : step / parts;
	const first = math.ceil(low / minor - 1e-9);
	const last = math.floor((low + span) / minor + 1e-9);
	const count = last - first;
	if (!(count <= maxTicks)) return; // at most 41 at a round step; NaN fails too

	// counted from 0: past 2^53 `first + 1` can round back to `first`
	for (let k = 0; k <= count; k++) {
		const value = (first + k) * minor;
		const steps = math.round(value / step);
		const major = math.abs(value / step - steps) < 1e-6 && steps % labelEvery === 0;
		tick(value, major ? majorLength : minorLength, major ? 4 : 2);
		if (!major) continue;

		const radians = math.rad(needleAngle(value, min, max, start, sweep));
		const label = new Instance("TextLabel");
		label.AnchorPoint = new Vector2(0.5, 0.5);
		label.Size = UDim2.fromOffset(60, 24);
		label.Position = UDim2.fromOffset(
			centre + labelRadius * math.sin(radians),
			centre - labelRadius * math.cos(radians),
		);
		label.BackgroundTransparency = 1;
		label.Font = Enum.Font.GothamBold;
		label.TextSize = textSize;
		label.TextColor3 = textColor;
		label.Text = textOf(math.abs(value) < step * 1e-6 ? 0 : value);
		label.Parent = gui;
	}
};

const events = {
	dial: new BlockSynchronizer("gauge_dial", dialType, drawDial),
} as const;

const immediate = BlockCreation.immediate(definition, (block, config) => {
	events.dial.send({
		block,
		min: BlockCreation.defaultIfWiredUnset(config?.min, definition.input.min.types.number.config),
		max: BlockCreation.defaultIfWiredUnset(config?.max, definition.input.max.types.number.config),
		step: BlockCreation.defaultIfWiredUnset(config?.step, definition.input.step.types.number.config),
		start: BlockCreation.defaultIfWiredUnset(config?.start, definition.input.start.types.number.config),
		sweep: BlockCreation.defaultIfWiredUnset(config?.sweep, definition.input.sweep.types.number.config),
		needleColor: BlockCreation.defaultIfWiredUnset(
			config?.needleColor,
			definition.input.needleColor.types.color.config,
		),
		textColor: BlockCreation.defaultIfWiredUnset(config?.textColor, definition.input.textColor.types.color.config),
	});
});

export type { Logic as GaugeBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, GaugeModel> {
	static readonly events = events;

	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const hinge = this.instance.Dial.NeedleHinge;
		this.onk(
			["min", "max", "step", "start", "sweep", "needleColor", "textColor"],
			({ min, max, step, start, sweep, needleColor, textColor }) =>
				events.dial.sendOrBurn(
					{ block: this.instance, min, max, step, start, sweep, needleColor, textColor },
					this,
				),
		);
		// the hinge turns counterclockwise seen from the face, so clockwise on the dial is a negative target
		this.on(({ value, min, max, start, sweep }) => {
			if (!finite(value)) return;
			hinge.TargetAngle = -(((needleAngle(value, min, max, start, sweep) + 180) % 360) - 180);
		});
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Gauge");
	article.addHeader("A needle that points at Value");
	article.addBody(
		"The needle points at <b>Value</b> on the dial. It turns clockwise from <b>Min</b> to <b>Max</b>, across <b>Sweep</b> degrees. <b>Start</b> is where Min sits, in degrees clockwise from straight ahead.",
	);
	article.addBody("A value below Min or above Max stops the needle at that end of the dial.");
	article.addBody("<b>Needle Color</b> colors the needle, and <b>Text Color</b> the numbers and marks on the dial.");
	article.addBody(
		"The dial marks round numbers between Min and Max. <b>Step</b> sets how far apart they are: a smaller Step gives more marks. At 0 the dial picks a round step. Every player sees the needle and the dial.",
	);
});

export const GaugeBlock = {
	...BlockCreation.defaults,
	id: "gauge",
	lagWeight: 1,
	displayName: "Gauge",
	description: "A dial with a needle that points at its value",
	page,

	logic: { definition, ctor: Logic, events, immediate },
} as const satisfies BlockBuilder;
