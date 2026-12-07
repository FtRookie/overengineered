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
			"When <b>Enqueue</b> turns on, <b>Input</b> is added to the back. While <b>Enqueue</b> stays on, every change to <b>Input</b> adds it again.",
		);
		article.addBody(
			"When <b>Dequeue</b> turns on, the oldest value is taken out and shown on <b>Output</b>. Turn <b>Dequeue</b> off and on again to take the next one.",
		);
		article.addBody("<b>Output</b> keeps the last value taken out until the next <b>Dequeue</b> or <b>Clear</b>.");
	}
	article.addPage("Limits");
	{
		article.addHeader("Size, Clear and burning");
		article.addBody(
			"<b>Size</b> is the number of values held. The queue holds at most 255 values. Adding more burns the block.",
		);
		article.addBody("Dequeuing when the queue is empty also burns the block.");
		article.addBody(
			"When <b>Clear</b> turns on, everything is erased and <b>Output</b> has no value (AVAILABLELATER). In one logic tick, <b>Dequeue</b> happens first, then <b>Enqueue</b>, then <b>Clear</b>.",
		);
	}
	article.addPage("Entering ride mode");
	{
		article.addHeader("Starting empty");
		article.addBody("Each time you enter ride mode, the queue is empty and <b>Output</b> has no value.");
		article.addBody("<b>Input</b> needs a wire or a configured value, or <b>Enqueue</b> adds nothing.");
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
