import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	stateful: true,
	inputOrder: ["input", "repeats", "high", "low"],
	input: {
		input: {
			displayName: "Input",
			tooltip: "Turning true starts a burst of pulses.",
			types: {
				bool: {
					config: false,
				},
			},
		},
		repeats: {
			displayName: "Repeats",
			tooltip: "How many pulses one burst has.",
			connectorHidden: true,
			types: {
				number: {
					config: 3,
				},
			},
		},
		high: {
			displayName: "High",
			unit: "Tick",
			tooltip: "How many ticks each pulse is true for.",
			connectorHidden: true,
			types: {
				number: {
					config: 1,
				},
			},
		},
		low: {
			displayName: "Low",
			unit: "Tick",
			tooltip: "How many ticks the output is false for after each pulse.",
			connectorHidden: true,
			types: {
				number: {
					config: 1,
				},
			},
		},
	},
	output: {
		value: {
			displayName: "Output",
			types: ["bool"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as RepeaterBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);

		const input = this.initializeInputCache("input");

		let pulses = 0;
		let highTicks = 0;
		let cycleTicks = 0;
		this.onkFirstInputs(["repeats", "high", "low"], ({ repeats, high, low }) => {
			highTicks = math.floor(high);
			cycleTicks = highTicks + math.max(math.floor(low), 0);
			pulses = highTicks > 0 ? math.floor(repeats) : 0;
		});

		let wasOn = false;
		let cycleTick = 0;
		let pulsesLeft = 0;

		this.onTicc(() => {
			const on = input.tryGet() === true;
			const rose = on && !wasOn;
			wasOn = on;

			if (rose && pulsesLeft <= 0) {
				cycleTick = 0;
				pulsesLeft = pulses;
			}
			if (pulsesLeft <= 0) {
				this.output.value.set("bool", false);
				return;
			}

			this.output.value.set("bool", cycleTick < highTicks);
			cycleTick++;
			if (cycleTick < cycleTicks) return;

			cycleTick = 0;
			pulsesLeft--;
		});
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Bursts");
	{
		article.addHeader("A set number of pulses");
		article.addBody(
			"When <b>Input</b> turns true, <b>Output</b> pulses <b>Repeats</b> times. Each pulse is true for <b>High</b> logic ticks, then false for <b>Low</b> logic ticks. After the last pulse <b>Output</b> stays false.",
		);
		article.addBody(
			"A logic tick happens once every frame. The first pulse starts on the same logic tick that <b>Input</b> turns true.",
		);
	}
	article.addPage("Details");
	{
		article.addHeader("While a burst runs");
		article.addBody(
			"<b>Input</b> turning true again during a burst does nothing. A burst lasts until the <b>Low</b> part of its last pulse is over. Holding <b>Input</b> true does not start another burst: it has to turn false and then true again.",
		);
		article.addHeader("The numbers");
		article.addBody(
			"<b>Repeats</b>, <b>High</b> and <b>Low</b> are set in the block's config and cannot be wired. They are rounded down to whole numbers.",
		);
		article.addBody(
			"With <b>Low</b> at 0 the pulses join into one long true. With <b>Repeats</b> or <b>High</b> below 1 nothing is sent.",
		);
	}
});

export const RepeaterBlock = {
	...BlockCreation.defaults,
	id: "repeater",
	displayName: "Repeater",
	description: "Sends a set number of pulses each time its input turns true",
	page,
	search: {
		partialAliases: ["burst", "pulse"],
	},

	logic: { definition, ctor: Logic },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("GenericLogicBlockPrefab", "REPEAT"),
		category: () => BlockCreation.Categories.other,
	},
} as const satisfies BlockBuilder;
