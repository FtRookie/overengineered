import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	stateful: true,
	inputOrder: ["reset", "startValue", "targetValue", "speed"],
	input: {
		startValue: {
			displayName: "Start value",
			types: {
				number: { config: 0 },
			},
		},
		targetValue: {
			displayName: "Target value",
			types: { number: { config: 100 } },
		},
		speed: {
			displayName: "Speed",
			unit: "Change per second",
			types: {
				number: { config: 20 },
			},
		},

		reset: {
			displayName: "Reset",
			tooltip: "Reset to starting value",
			types: {
				bool: { config: false },
			},
		},
	},
	output: {
		value: {
			displayName: "Output",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as LinearEasingBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);

		const startCache = this.initializeInputCache("startValue");
		const resetCache = this.initializeInputCache("reset");
		const set = (value: number) => this.output.value.set("number", value);
		this.onkFirstInputs(["startValue"], ({ startValue }) => set(startValue));

		this.onAlwaysInputs(({ targetValue, speed }, { dt }) => {
			if (resetCache.get()) {
				set(startCache.get());
				return;
			}
			const start = this.output.value.justGet().value;
			if (start === targetValue) return;

			const direction = targetValue < start ? -1 : 1;
			const diffdt = math.min(dt * speed, math.abs(targetValue - start)) * direction;

			this.output.value.set("number", start + diffdt);
		});
		this.unsetOutputsOnDisable();
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Moving at a set speed");
	{
		article.addHeader("From start to target");
		article.addBody(
			"<b>Output</b> starts at <b>Start value</b> and moves toward <b>Target value</b> by <b>Speed</b> units per second, then stops exactly on it.",
		);
		article.addBody(
			"Change Target value at any time and Output heads for it from where it is, without jumping. Use a positive Speed: a negative one moves Output away from the target.",
		);
		article.addBody(
			"While <b>Reset</b> is true, Output is held at Start value. When Reset turns false, it moves toward the target again.",
		);
	}
});

export const LinearEasingBlock = {
	...BlockCreation.defaults,
	id: "lineareasing",
	displayName: "Linear Easing",
	description: "Smoothly changes the output value to the input target",
	page,

	logic: { definition, ctor: Logic },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("DoubleGenericLogicBlockPrefab", "LINEAR EASING"),
		category: () => BlockCreation.Categories.math,
	},
} as const satisfies BlockBuilder;
