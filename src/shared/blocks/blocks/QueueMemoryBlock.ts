import { Objects } from "engine/shared/fixes/Objects";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	stateful: true,
	inputOrder: ["value", "enqueue", "dequeue", "clear"],
	outputOrder: ["result", "size"],
	input: {
		enqueue: {
			displayName: "Enqueue",
			types: {
				bool: {
					config: false,
				},
			},
			configHidden: true,
		},
		dequeue: {
			displayName: "Dequeue",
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

export type { Logic as QueueMemoryBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);

		type PrimitiveValues = BlockLogicTypes.TypeListOfOutputType<typeof definition.output.result.types>;
		type PrimitiveKeys = BlockLogicTypes.IdListOfOutputType<typeof definition.output.result.types>;
		const internalMemory: { readonly value: PrimitiveValues; readonly type: PrimitiveKeys }[] = [];

		const enqueueValue = (value: PrimitiveValues, valueType: PrimitiveKeys) => {
			if (internalMemory.size() >= size) {
				this.disableAndBurn();
				return;
			}

			internalMemory.push({ value, type: valueType });
			this.output.size.set("number", internalMemory.size());
		};

		const dequeueValue = () => {
			const value = internalMemory.shift();
			if (value === undefined) {
				this.disableAndBurn();
				return;
			}

			this.output.result.set(value.type as never, value.value as never);
			this.output.size.set("number", internalMemory.size());
		};

		this.output.size.set("number", 0);
		this.onk(["dequeue"], ({ dequeue }) => {
			if (!dequeue) return;
			dequeueValue();
		});

		this.onk(["enqueue", "value"], ({ enqueue, value, valueType }) => {
			if (!enqueue) return;
			enqueueValue(value, valueType);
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
	article.addPage("Enqueue and Dequeue");
	{
		article.addHeader("First in, first out");
		article.addBody(
			"When Enqueue turns on, Input is added to the back. While Enqueue stays on, every change to Input adds it again.",
		);
		article.addBody(
			"When Dequeue turns on, the oldest value is taken out and shown on Output. Turn Dequeue off and on again to take the next one.",
		);
		article.addBody("Output keeps the last value taken out until the next Dequeue or Clear.");
	}
	article.addPage("Limits");
	{
		article.addHeader("Size, Clear and burning");
		article.addBody("Size is the number of values held. It holds at most 255; adding more burns the block.");
		article.addBody("Dequeuing when it is empty also burns the block.");
		article.addBody(
			"When Clear turns on, everything is erased and Output loses its value (AVAILABLELATER). In one logic tick, Dequeue happens first, then Enqueue, then Clear.",
		);
	}
	article.addPage("Starting a ride");
	{
		article.addHeader("Every ride starts empty");
		article.addBody("Every ride starts with the queue empty and Output without a value.");
		article.addBody("Input needs a wire or a configured value, or Enqueue adds nothing.");
	}
});

export const QueueMemoryBlock = {
	...BlockCreation.defaults,
	id: "queuememory",
	displayName: "Queue",
	description: `Works like Stack, except values come out the bottom. Allows to store up to ${size} values`,
	page,

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
