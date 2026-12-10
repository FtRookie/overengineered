import { Objects } from "engine/shared/fixes/Objects";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { BlockBuilder } from "shared/blocks/Block";

const { any } = BlockConfigDefinitions;
const sortable = { number: any.number, vector3: any.vector3, string: any.string, byte: any.byte };

const definition = {
	stateful: true,
	inputOrder: ["order", "value", "enqueue", "dequeue", "clear"],
	outputOrder: ["result", "size"],
	input: {
		order: {
			displayName: "Order",
			connectorHidden: true,
			types: {
				enum: {
					config: "ascending",
					elementOrder: ["ascending", "descending"],
					elements: {
						ascending: { displayName: "Ascending", tooltip: "The smallest value comes out first" },
						descending: { displayName: "Descending", tooltip: "The largest value comes out first" },
					},
				},
			},
		},
		value: {
			displayName: "Input",
			types: sortable,
			group: "1",
		},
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
		clear: {
			displayName: "Clear",
			types: BlockConfigDefinitions.bool,
			configHidden: true,
		},
	},
	output: {
		result: {
			displayName: "Output",
			types: Objects.keys(sortable),
			group: "1",
		},
		size: {
			displayName: "Size",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

const capacity = 0xff;

type Value = BlockLogicTypes.TypeListOfOutputType<typeof definition.output.result.types>;
type ValueType = BlockLogicTypes.IdListOfOutputType<typeof definition.output.result.types>;
type SortKey = number | string;

/** Strings sort by character code, so every uppercase letter comes before any lowercase one */
const sortKey = (value: Value): SortKey => {
	if (typeIs(value, "Vector3")) return value.Magnitude;
	return value;
};
// the input group keeps one type per queue, so both keys are always the same type
const atOrBefore = (a: SortKey, b: SortKey) => (typeIs(a, "string") ? a <= (b as string) : a <= (b as number));

export type { Logic as SortedQueueBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);

		const memory: { readonly value: Value; readonly type: ValueType; readonly key: SortKey }[] = [];
		let descending = false;

		const enqueueValue = (value: Value, valueType: ValueType) => {
			if (memory.size() >= capacity) {
				this.disableAndBurn();
				return;
			}

			// after any equal keys, so equal keys come out in the order they went in
			const key = sortKey(value);
			let low = 0;
			let high = memory.size();
			while (low < high) {
				const mid = math.floor((low + high) / 2);
				const goesAfter = descending ? atOrBefore(key, memory[mid].key) : atOrBefore(memory[mid].key, key);
				if (goesAfter) low = mid + 1;
				else high = mid;
			}

			memory.insert(low, { value, type: valueType, key });
			this.output.size.set("number", memory.size());
		};

		const dequeueValue = () => {
			const entry = memory.shift();
			if (entry === undefined) {
				this.disableAndBurn();
				return;
			}

			this.output.result.set(entry.type as never, entry.value as never);
			this.output.size.set("number", memory.size());
		};

		this.output.size.set("number", 0);
		this.onkFirstInputs(["order"], ({ order }) => (descending = order === "descending"));
		this.onk(["dequeue"], ({ dequeue }) => {
			if (!dequeue) return;
			dequeueValue();
		});

		this.onk(["enqueue", "value"], ({ enqueue, value, valueType }) => {
			if (!enqueue) return;
			enqueueValue(value, valueType);
		});

		this.onk(["clear"], ({ clear, clearChanged }) => {
			if (!clearChanged || !clear) return;

			memory.clear();
			this.output.result.unset();
			this.output.size.set("number", 0);
		});
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Enqueue and Dequeue");
	{
		article.addHeader("Values come out sorted");
		article.addBody(
			"When <b>Enqueue</b> turns on, <b>Input</b> is put in its sorted place. While <b>Enqueue</b> stays on, every change to <b>Input</b> adds it again.",
		);
		article.addBody(
			"When <b>Dequeue</b> turns on, the value at the front is taken out and shown on <b>Output</b>. With the default <b>Order</b>, that is the smallest value. Turn <b>Dequeue</b> off and on again to take the next one.",
		);
		article.addBody("Equal values come out in the order they went in.");
	}
	article.addPage("Order");
	{
		article.addHeader("Ascending or Descending");
		article.addBody(
			"<b>Ascending</b> gives the smallest value first. <b>Descending</b> gives the largest value first. <b>Order</b> is set with the Configuring tool, not wired.",
		);
		article.addBody("<b>Input</b> takes numbers, bytes, text and vectors. Vectors are sorted by length.");
		article.addBody("Text is sorted by character code, so every uppercase letter comes before any lowercase one.");
	}
	article.addPage("Limits");
	{
		article.addHeader("Size, Clear and burning");
		article.addBody("<b>Size</b> is the number of values held. The queue holds at most 255 values.");
		article.addBody(
			"Adding more than 255 values burns the block. Dequeuing when the queue is empty also burns it.",
		);
		article.addBody(
			"When <b>Clear</b> turns on, everything is erased and <b>Output</b> has no value (AVAILABLELATER). In one logic tick, <b>Dequeue</b> happens first, then <b>Enqueue</b>, then <b>Clear</b>.",
		);
		article.addBody("The queue is empty each time you enter ride mode.");
	}
});

export const SortedQueueBlock = {
	...BlockCreation.defaults,
	id: "sortedqueue",
	displayName: "Sorted Queue",
	description: `Like Queue, but values come out sorted: numbers, text by character code, and vectors by length. Holds ${capacity} values`,
	page,

	logic: { definition, ctor: Logic },
	search: {
		partialAliases: ["priority", "sort", "heap"],
	},
} as const satisfies BlockBuilder;
