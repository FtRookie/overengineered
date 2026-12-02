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

export const PwmBlock = {
	...BlockCreation.defaults,
	id: "pwm",
	displayName: "PWM Controller",
	description: "Use this to pulse your rocket engines or motors on a specific cycle",
	search: {
		partialAliases: ["pulse", "duty"],
	},

	modelSource: {
		model: BlockCreation.Model.fAutoCreated("TripleGenericLogicBlockPrefab", "PWM"),
		category: () => BlockCreation.Categories.other,
	} satisfies BlockModelSource,
	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
