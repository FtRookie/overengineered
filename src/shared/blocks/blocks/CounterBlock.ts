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
		article.addPage("Counting");
		{
			article.addHeader("Adds every logic tick");
			article.addBody("<b>Output</b> starts at <b>New value</b>.");
			article.addBody(
				"Every logic tick that <b>Step</b> is true, <b>Step value</b> is added to <b>Output</b>. Holding <b>Step</b> true keeps adding. A negative <b>Step value</b> counts down.",
			);
			article.addBody("While any input has no value, <b>Output</b> stays as it is.");
		}
		article.addPage("Rewrite");
		{
			article.addHeader("Going back to New value");
			article.addBody(
				"<b>Rewrite</b> has to be wired. Every logic tick it is true, <b>Output</b> is set to <b>New value</b>. If <b>Rewrite</b> and <b>Step</b> are both true, <b>Rewrite</b> takes priority.",
			);
		}
		article.addPage("Once per press");
		{
			article.addHeader("Counting presses");
			article.addBody(
				"To count once per button press, put a Signal Edge Detector between the button and <b>Step</b>.",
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
