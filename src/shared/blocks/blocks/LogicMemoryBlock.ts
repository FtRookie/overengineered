import { Objects } from "engine/shared/fixes/Objects";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { AllInputKeysToObject, BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	stateful: true,
	inputOrder: ["set", "value", "defaultValue", "reset"],
	input: {
		set: {
			displayName: "Set",
			types: {
				bool: {
					config: false,
				},
			},
		},
		value: {
			displayName: "Value",
			types: BlockConfigDefinitions.any,
			group: "1",
		},
		defaultValue: {
			displayName: "Default value",
			types: BlockConfigDefinitions.any,
			group: "1",
			connectorHidden: true,
		},
		reset: {
			displayName: "Reset",
			tooltip: "Reset the value to the default one",
			types: BlockConfigDefinitions.bool,
			configHidden: true,
		},
	},
	output: {
		result: {
			displayName: "Result",
			types: Objects.keys(BlockConfigDefinitions.any),
			group: "1",
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as LogicMemoryBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);

		let defaults: AllInputKeysToObject<(typeof definition)["input"], "defaultValue"> | undefined;
		this.onkFirstInputs(["defaultValue"], (inputs) => {
			defaults = inputs;
			this.output.result.set(inputs.defaultValueType, inputs.defaultValue);
		});
		this.onk(["value", "set"], ({ value, valueType, set }) => {
			if (!set) return;
			this.output.result.set(valueType, value);
		});

		this.onk(["reset"], ({ reset, resetChanged }) => {
			if (!defaults || !resetChanged || !reset) return;
			this.output.result.set(defaults.defaultValueType, defaults.defaultValue);
		});
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Storing a value");
	{
		article.addHeader("Set and Value");
		article.addBody(
			"While <b>Set</b> is on, the cell stores <b>Value</b>, and <b>Result</b> follows it as it changes.",
		);
		article.addBody("When <b>Set</b> turns off, <b>Result</b> keeps the last value it stored.");
		article.addBody("<b>Value</b> needs a wire or a configured value, or <b>Set</b> stores nothing.");
	}
	article.addPage("Default value and Reset");
	{
		article.addHeader("Where it starts");
		article.addBody(
			"Each time you enter ride mode, <b>Result</b> starts at <b>Default value</b>. Nothing is kept from the last time. To keep a value, use the Non-Volatile Memory Cell instead.",
		);
		article.addBody(
			"<b>Reset</b> puts <b>Result</b> back to <b>Default value</b> once, in the logic tick it turns on. If <b>Set</b> is also on in that tick, <b>Reset</b> takes priority.",
		);
		article.addBody("<b>Default value</b> can only be set with the Configuring tool, not wired.");
	}
});

export const LogicMemoryBlock = {
	...BlockCreation.defaults,
	id: "logicmemory",
	displayName: "Memory Cell",
	description: "Stores the value you gave it",
	page,
	logic: { definition, ctor: Logic },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("DoubleGenericLogicBlockPrefab", "MEMORY"),
		category: () => BlockCreation.Categories.memory,
	},
	search: {
		partialAliases: ["d flip-flop", "d-latch", "d latch"],
	},
} as const satisfies BlockBuilder;
