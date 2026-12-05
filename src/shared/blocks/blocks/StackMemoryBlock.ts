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
			"When Push turns on, Input is added to the top. While Push stays on, every change to Input adds it again.",
		);
		article.addBody(
			"When Pop turns on, the top value is taken off and shown on Output. Turn Pop off and on again to take the next one.",
		);
		article.addBody("Output keeps the last popped value until the next Pop or Clear.");
	}
	article.addPage("Limits");
	{
		article.addHeader("Size, Clear and burning");
		article.addBody("Size is the number of values held. It holds at most 255; pushing more burns the block.");
		article.addBody("Popping when it is empty also burns the block.");
		article.addBody(
			"When Clear turns on, everything is erased and Output loses its value (AVAILABLELATER). In one logic tick, Pop happens first, then Push, then Clear.",
		);
	}
	article.addPage("Starting a ride");
	{
		article.addHeader("Every ride starts empty");
		article.addBody("Every ride starts with the stack empty and Output without a value.");
		article.addBody("Input needs a wire or a configured value, or Push adds nothing.");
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
