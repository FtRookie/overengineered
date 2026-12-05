import { Objects } from "engine/shared/fixes/Objects";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { BlockBuilder } from "shared/blocks/Block";

const randomAccessMemoryDefinition = {
	stateful: true,
	inputOrder: ["read", "write", "address", "value", "clear"],
	outputOrder: ["result", "size"],
	input: {
		read: {
			displayName: "Read",
			types: {
				bool: {
					config: false,
				},
			},
			configHidden: true,
		},
		write: {
			displayName: "Write",
			types: {
				bool: {
					config: false,
				},
			},
			configHidden: true,
		},
		address: {
			displayName: "Address",
			types: {
				number: {
					config: 0,
				},
			},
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

const dualPortRandomAccessMemoryBlockDefinition = {
	stateful: true,
	inputOrder: ["read", "write", "writeAddress", "readAddress", "value", "clear"],
	outputOrder: ["result", "size"],

	input: {
		read: {
			displayName: "Read",
			types: {
				bool: {
					config: false,
				},
			},
			configHidden: true,
		},
		write: {
			displayName: "Write",
			types: {
				bool: {
					config: false,
				},
			},
			configHidden: true,
		},
		writeAddress: {
			displayName: "Write Address",
			types: {
				number: { config: 0 },
			},
		},
		readAddress: {
			displayName: "Read Address",
			types: {
				number: { config: 0 },
			},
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
		...randomAccessMemoryDefinition.output,
	},
} satisfies BlockLogicFullBothDefinitions;

export const size = 0xffff;

type PrimitiveKeys = keyof BlockLogicTypes.Primitives;

abstract class LogicShared<TDef extends BlockLogicFullBothDefinitions> extends BlockLogic<TDef> {
	protected readonly internalMemory: {
		[k in number]: { readonly value: unknown; readonly type: PrimitiveKeys };
	} = {};

	constructor(definition: TDef, block: BlockLogicArgs) {
		super(definition, block);
		this.output.size.set("number", 0);
		this.onk(["clear"], ({ clear, clearChanged }) => {
			if (clearChanged && clear) {
				asMap(this.internalMemory).clear();

				this.output.result.unset();
				this.output.size.set("number", 0);
			}
		});
	}

	isReady(address: number) {
		const isInRange = address <= size && address >= 0;
		if (!isInRange) {
			this.disableAndBurn();
		}

		return isInRange;
	}

	readValue(address: number) {
		if (!this.isReady(address)) return;

		const value = this.internalMemory[address];
		if (value === undefined) {
			this.output.result.unset();
			return;
		}

		this.output.result.set(value.type as "string", value.value as string);
	}

	writeValue(address: number, value: unknown, valueType: PrimitiveKeys) {
		if (!this.isReady(address)) return;

		this.internalMemory[address] = { value, type: valueType };
		this.output.size.set("number", asMap(this.internalMemory).size());
	}
}

class RandomAccessMemoryBlock extends LogicShared<typeof randomAccessMemoryDefinition> {
	constructor(block: BlockLogicArgs) {
		super(randomAccessMemoryDefinition, block);
		this.onk(["read", "write", "address", "value"], ({ read, write, address, value, valueType }) => {
			if (write) this.writeValue(address, value, valueType);
			if (read) this.readValue(address);
		});
	}
}

class DualPortRandomAccessMemoryBlock extends LogicShared<typeof dualPortRandomAccessMemoryBlockDefinition> {
	constructor(block: BlockLogicArgs) {
		super(dualPortRandomAccessMemoryBlockDefinition, block);
		this.onk(
			["read", "readAddress", "write", "writeAddress", "value"],
			({ read, readAddress, write, writeAddress, value, valueType }) => {
				if (write) this.writeValue(writeAddress, value, valueType);
				if (read) this.readValue(readAddress);
			},
		);
	}
}

const ramPage = BlockCreation.page((article) => {
	article.addPage("Writing and reading");
	{
		article.addHeader("Write");
		article.addBody("When Write turns on, Input is stored at Address.");
		article.addBody("While Write stays on, every change to Address or Input stores Input again.");
		article.addHeader("Read");
		article.addBody(
			"When Read turns on, Output shows the value at Address. While Read stays on, Output follows Address.",
		);
	}
	article.addPage("Addresses");
	{
		article.addHeader("0 to 65535");
		article.addBody("Addresses start at 0 and go up to 65535. Any other address burns the block.");
		article.addBody("Reading an address that holds nothing leaves Output without a value (AVAILABLELATER).");
		article.addBody(
			"If Read and Write are both on, the write happens first, so Output shows the value just written.",
		);
	}
	article.addPage("Size and Clear");
	{
		article.addHeader("Starting empty");
		article.addBody("Size is the number of addresses holding a value.");
		article.addBody(
			"When Clear turns on, everything is erased, Output loses its value and Size goes to 0. Writes in the same logic tick happen after the clear.",
		);
		article.addBody(
			"Every ride starts empty. Input needs a wire or a configured value, or nothing is written or read.",
		);
	}
});

const dpramPage = BlockCreation.page((article) => {
	article.addPage("Two addresses");
	{
		article.addHeader("Write Address and Read Address");
		article.addBody("Works like RAM, but writing and reading each have their own address.");
		article.addBody(
			"When Write turns on, Input is stored at Write Address. While Write stays on, every change to Write Address or Input stores Input again.",
		);
		article.addBody(
			"When Read turns on, Output shows the value at Read Address. While Read stays on, Output follows Read Address.",
		);
	}
	article.addPage("Addresses");
	{
		article.addHeader("0 to 65535");
		article.addBody("Addresses start at 0 and go up to 65535. Any other address burns the block.");
		article.addBody("Reading an address that holds nothing leaves Output without a value (AVAILABLELATER).");
		article.addBody(
			"Writes happen before reads in the same logic tick, so writing to Read Address while Read is on updates Output right away.",
		);
	}
	article.addPage("Size and Clear");
	{
		article.addHeader("Starting empty");
		article.addBody("Size is the number of addresses holding a value.");
		article.addBody(
			"When Clear turns on, everything is erased, Output loses its value and Size goes to 0. Writes in the same logic tick happen after the clear.",
		);
		article.addBody(
			"Every ride starts empty. Input needs a wire or a configured value, or nothing is written or read.",
		);
	}
});

export const RandomAccessMemoryBlocks = [
	{
		...BlockCreation.defaults,
		id: "randomaccessmemory",
		displayName: "RAM",
		description: `An addressed memory. Allows you to store up to ${size + 1} values`,
		search: {
			partialAliases: ["random access memory"],
		},
		page: ramPage,

		logic: { definition: randomAccessMemoryDefinition, ctor: RandomAccessMemoryBlock },
	},
	{
		...BlockCreation.defaults,
		id: "dualportrandomaccessmemory",
		displayName: "DPRAM",
		description: `A dual-ported addressed memory. Allows you to store up to ${size + 1} values`,
		search: {
			partialAliases: ["dual port random access memory"],
		},
		page: dpramPage,
		logic: { definition: dualPortRandomAccessMemoryBlockDefinition, ctor: DualPortRandomAccessMemoryBlock },
	},
] as const satisfies BlockBuilder[];
