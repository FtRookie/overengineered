import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder, BlockModelSource } from "shared/blocks/Block";

const definition = {
	stateful: true,
	inputOrder: ["duty", "period", "high", "low", "enabled"],
	outputOrder: ["value", "pulse"],
	input: {
		duty: {
			displayName: "Duty Cycle",
			unit: "Percentage",
			tooltip: "How much of each interval the output is high. 0 is always low, 100 always high.",
			types: {
				number: {
					config: 50,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 100,
					},
				},
			},
		},
		period: {
			displayName: "Interval",
			unit: "seconds",
			tooltip: "How long one full pulse takes, high part and low part together.",
			types: {
				number: {
					config: 1,
				},
			},
		},
		high: {
			displayName: "High Level",
			tooltip: "The output's value during the high part of each interval: the peak.",
			types: {
				number: {
					config: 1,
				},
			},
		},
		low: {
			displayName: "Low Level",
			tooltip: "The output's value during the low part of each interval, and while disabled.",
			types: {
				number: {
					config: 0,
				},
			},
		},
		enabled: {
			displayName: "Enabled",
			tooltip: "While false, the output stays at the low level and the pulse false.",
			types: {
				bool: {
					config: true,
				},
			},
		},
	},
	output: {
		value: {
			displayName: "Output",
			types: ["number"],
		},
		pulse: {
			displayName: "Pulse",
			types: ["bool"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as PwmBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);

		const duty = this.initializeInputCache("duty");
		const period = this.initializeInputCache("period");
		const high = this.initializeInputCache("high");
		const low = this.initializeInputCache("low");
		const enabled = this.initializeInputCache("enabled");
		const started = time();

		this.onTicc(() => {
			const length = period.tryGet() ?? 0;
			const fraction = math.clamp(duty.tryGet() ?? 0, 0, 100) / 100;
			const on = enabled.get() === true && length > 0 && (time() - started) % length < length * fraction;

			this.output.value.set("number", on ? (high.tryGet() ?? 1) : (low.tryGet() ?? 0));
			this.output.pulse.set("bool", on);
		});
	}
}

const page = BlockCreation.page(
	(article) => {
		article.addPage("Pulsing");
		{
			article.addHeader("One interval");
			article.addBody(
				"Each <b>Interval</b>, in seconds, <b>Output</b> gives <b>High Level</b> for the first part and <b>Low Level</b> for the rest.",
			);
			article.addBody("<b>Duty Cycle</b> sets how much of the <b>Interval</b> is high, from 0 to 100 percent.");
			article.addBody("<b>Pulse</b> is true during the high part and false during the low part.");
			article.addBody(
				"PWM stands for pulse width modulation: switching between two levels and choosing how long the high one lasts.",
			);
		}
		article.addPage("Timing");
		{
			article.addHeader("Counted from the start of ride mode");
			article.addBody(
				"The <b>Interval</b> is counted in seconds from when you enter ride mode, so Logic overclock does not change it.",
			);
			article.addBody(
				"While <b>Enabled</b> is false, <b>Output</b> gives <b>Low Level</b> and <b>Pulse</b> is false. Turning it back on does not restart the <b>Interval</b>.",
			);
			article.addBody("An <b>Interval</b> of 0 or less keeps <b>Output</b> at <b>Low Level</b>.");
			article.addBody(
				"<b>Output</b> is checked once per logic tick. A high part shorter than one tick can be missed.",
			);
		}
	},
	{ related: ["logicoverclock"] },
);

export const PwmBlock = {
	...BlockCreation.defaults,
	id: "pwm",
	displayName: "PWM Controller",
	description: "Use this to pulse your rocket engines or motors on a specific cycle",
	page,
	search: {
		partialAliases: ["pulse", "duty"],
	},

	modelSource: {
		model: BlockCreation.Model.fAutoCreated("TripleGenericLogicBlockPrefab", "PWM"),
		category: () => BlockCreation.Categories.other,
	} satisfies BlockModelSource,
	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
