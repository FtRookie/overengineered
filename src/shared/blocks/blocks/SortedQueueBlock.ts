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

export const SortedQueueBlock = {
	...BlockCreation.defaults,
	id: "sortedqueue",
	displayName: "Sorted Queue",
	description: `Like Queue, but values come out sorted: numbers, text A to Z, and vectors by length. Holds ${capacity} values`,

	logic: { definition, ctor: Logic },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("DoubleGenericLogicBlockPrefab", "SORTED\nQUEUE"),
		category: () => BlockCreation.Categories.memory,
	},
	search: {
		partialAliases: ["priority", "sort", "heap"],
	},
} as const satisfies BlockBuilder;
