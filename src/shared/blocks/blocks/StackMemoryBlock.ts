import { Objects } from "engine/shared/fixes/Objects";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	stateful: true,
	inputOrder: ["value", "push", "pop", "clear"],
	outputOrder: ["result", "size"],
	input: {
		push: {
			displayName: "Push",
			types: {
				bool: {
					config: false,
				},
			},
			configHidden: true,
		},
		pop: {
			displayName: "Pop",
			types: {
				bool: {
					config: false,
				},
			},
			configHidden: true,
		},
		value: {
			displayName: "Input",
			types: BlockConfigDefinitions.any,
			group: "1",
		},
		clear: {
			displayName: "Clear",
			types: BlockConfigDefinitions.bool,
			configHidden: true,
		},
	},
	output: {
		size: {
			displayName: "Size",
			types: ["number"],
		},
		result: {
			displayName: "Output",
			types: Objects.keys(BlockConfigDefinitions.any),
			group: "1",
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export const size = 0xff;

export type { Logic as StackMemoryBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);

		type PrimitiveValues = BlockLogicTypes.TypeListOfOutputType<typeof definition.output.result.types>;
		type PrimitiveKeys = BlockLogicTypes.IdListOfOutputType<typeof definition.output.result.types>;
		const internalMemory: { readonly value: PrimitiveValues; readonly type: PrimitiveKeys }[] = [];

		const pushValue = (value: PrimitiveValues, valueType: PrimitiveKeys) => {
			if (internalMemory.size() >= size) {
				this.disableAndBurn();
				return;
			}

			internalMemory.push({ value, type: valueType });
			this.output.size.set("number", internalMemory.size());
		};

		const popValue = () => {
			const value = internalMemory.pop();
			if (value === undefined) {
				this.disableAndBurn();
				return;
			}

			this.output.result.set(value.type as never, value.value as never);
			this.output.size.set("number", internalMemory.size());
		};

		this.output.size.set("number", 0);
		this.onk(["pop"], ({ pop }) => {
			if (!pop) return;
			popValue();
		});

		this.onk(["push", "value"], ({ push, value, valueType }) => {
			if (!push) return;
			pushValue(value, valueType);
		});

		this.onk(["clear"], ({ clear, clearChanged }) => {
			if (clearChanged && clear) {
				internalMemory.clear();

				this.output.result.unset();
				this.output.size.set("number", internalMemory.size());
			}
		});
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Push and Pop");
	{
		article.addHeader("Last in, first out");
		article.addBody(
			"When <b>Push</b> turns on, <b>Input</b> is added to the top. While <b>Push</b> stays on, every change to <b>Input</b> adds it again.",
		);
		article.addBody(
			"When <b>Pop</b> turns on, the top value is taken off and shown on <b>Output</b>. Turn <b>Pop</b> off and on again to take the next one.",
		);
		article.addBody("<b>Output</b> keeps the last popped value until the next <b>Pop</b> or <b>Clear</b>.");
	}
	article.addPage("Limits");
	{
		article.addHeader("Size, Clear and burning");
		article.addBody(
			`<b>Size</b> is the number of values held. The stack holds at most ${size} values. Pushing more burns the block.`,
		);
		article.addBody("Popping when the stack is empty also burns the block.");
		article.addBody(
			"When <b>Clear</b> turns on, everything is erased and <b>Output</b> has no value (AVAILABLELATER). In one logic tick, <b>Pop</b> happens first, then <b>Push</b>, then <b>Clear</b>.",
		);
	}
	article.addPage("Entering ride mode");
	{
		article.addHeader("Starting empty");
		article.addBody("Each time you enter ride mode, the stack is empty and <b>Output</b> has no value.");
		article.addBody("<b>Input</b> needs a wire or a configured value, or <b>Push</b> adds nothing.");
	}
});

export const StackMemoryBlock = {
	...BlockCreation.defaults,
	id: "stackmemory",
	displayName: "Stack",
	description: `Storage for your stacked data. Allows to store up to ${size} values`,
	page,

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
