import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	stateful: true,
	inputOrder: ["newvalue", "step", "triggerStep", "triggerValue"],
	input: {
		newvalue: {
			displayName: "New value",
			types: {
				number: {
					config: 0,
				},
			},
		},
		step: {
			displayName: "Step value",
			types: {
				number: {
					config: 1,
				},
			},
		},
		triggerStep: {
			displayName: "Step",
			types: {
				bool: {
					config: false,
				},
			},
		},
		triggerValue: {
			//a.k.a. rewrite value
			displayName: "Rewrite",
			types: {
				bool: {
					config: false,
				},
			},
			configHidden: true,
		},
	},
	output: {
		value: {
			displayName: "Output",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as CounterBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);

		let currentValue = 0;

		this.onkFirstInputs(["newvalue"], ({ newvalue }) => {
			this.output.value.set("number", (currentValue = newvalue));
		});

		this.onAlwaysInputs(({ triggerStep, step, triggerValue, newvalue }) => {
			if (triggerStep) currentValue += step;
			if (triggerValue) currentValue = newvalue;
			this.output.value.set("number", currentValue);
		});
	}
}

const page = BlockCreation.page(
	(article) => {
md
suggestion
		article.addPage("Counting");
`				article.addPage("Counting");
		{
			article.addHeader("Counts on every logic tick");
			article.addBody("<b>Output</b> begins at <b>New value</b>.");
			article.addBody(
				"While <b>Step</b> is true, <b>Output</b> goes up by <b>Step value</b> on each logic tick, so holding <b>Step</b> keeps counting. Use a negative <b>Step value</b> to count down.",
			);
			article.addBody("If any input is missing a value, <b>Output</b> does not change.");
		}
		article.addPage("Rewrite");
		{
			article.addHeader("Returning to New value");
			article.addBody(
				"<b>Rewrite</b> only works when wired. On every logic tick where it is true, <b>Output</b> becomes <b>New value</b>. <b>Rewrite</b> wins over <b>Step</b> if both are true.",
			);
		}
		article.addPage("Once per press");
		{
			article.addHeader("Counting button presses");
			article.addBody(
				"To add only once each time a button is pressed, place a Signal Edge Detector between the button and <b>Step</b>.",
			);
		}
	},
	{ related: ["singleimpulse"] },
);

export const CounterBlock = {
	...BlockCreation.defaults,
	id: "counter",
	displayName: "Counter",
	description: "Increments value by Step Value, starting with New Value",
	page,

	logic: { definition, ctor: Logic },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("x4GenericLogicBlockPrefab", "COUNT"),
		category: () => BlockCreation.Categories.other,
	},
} as const satisfies BlockBuilder;
