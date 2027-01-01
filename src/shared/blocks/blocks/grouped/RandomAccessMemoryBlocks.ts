import { Objects } from "engine/shared/fixes/Objects";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { dataToString } from "shared/blocks/blocks/ScreenBlock";
import type { PonderScope } from "client/ponders/Ponder";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { BlockBuilder } from "shared/blocks/Block";
import type { ScreenBlockModel } from "shared/blocks/blocks/ScreenBlock";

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
		const isInRange = address <= size && address >= 0 && address % 1 === 0;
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

const ramPonder = BlockCreation.ponder((p) => {
	const logicRotation = CFrame.Angles(0, -math.pi / 2, 0);
	const screenRotation = CFrame.Angles(0, math.rad(-35), 0);
	const sources = {
		write: new Vector3(-5, 0, -4.5),
		read: new Vector3(-5, 0, -1.5),
		address: new Vector3(-5, 0, 1.5),
		value: new Vector3(-5, 0, 4.5),
	};
	/** What the scene has stored, by address, as the logic stores it */
	const memory = new Map<number, number>();
	let address = 0;
	let value = 0;
	let write = false;
	let read = false;

	const show = (s: PonderScope, uid: string, data: number | undefined) =>
		(s.model<ScreenBlockModel>(uid).Part.SurfaceGui.TextLabel.Text = data === undefined ? "" : dataToString(data));
	/** Applies the inputs the way the logic does: a write first, then a read */
	const runTick = (s: PonderScope) => {
		if (write) {
			memory.set(address, value);
			show(s, "size", memory.size());
		}
		if (read) show(s, "output", memory.get(address));
	};
	const change = (s: PonderScope, text: string, callouts: readonly [keyof typeof sources, string][]) => {
		s.text(text, new Vector2(0.5, 0.2));
		for (const [source, label] of callouts) s.text(label, sources[source].add(new Vector3(0, 1, 0)));
		runTick(s);
	};

	p.setTitle("RAM", "Writing and reading by address")
		.step(4, (s) => {
			memory.clear();
			address = value = 0;
			write = read = false;
			s.placeBlock("ram", "randomaccessmemory", logicRotation).highlightBlock(
				"ram",
				`RAM stores a value at each address, from 0 to ${size}`,
			);
		})
		.step(5, (s) => {
			s.placeBlock("write", "keysensor", new CFrame(sources.write))
				.placeBlock("read", "keysensor", new CFrame(sources.read))
				.placeBlock("address", "counter", new CFrame(sources.address).mul(logicRotation))
				.placeBlock("value", "counter", new CFrame(sources.value).mul(logicRotation))
				.placeBlock("output", "screen", new CFrame(4, 0, -1.5).mul(screenRotation))
				.placeBlock("size", "screen", new CFrame(4, 0, 1.5).mul(screenRotation))
				.createMarker("writeOut", "write", "output", "result")
				.createMarker("readOut", "read", "output", "result")
				.createMarker("addressOut", "address", "output", "value")
				.createMarker("valueOut", "value", "output", "value")
				.createMarker("writeIn", "ram", "input", "write")
				.createMarker("readIn", "ram", "input", "read")
				.createMarker("addressIn", "ram", "input", "address")
				.createMarker("valueIn", "ram", "input", "value")
				.createMarker("resultOut", "ram", "output", "result")
				.createMarker("sizeOut", "ram", "output", "size")
				.createMarker("outputIn", "output", "input", "data")
				.createMarker("sizeIn", "size", "input", "data")
				.connectMarkers("writeOut", "writeIn")
				.connectMarkers("readOut", "readIn")
				.connectMarkers("addressOut", "addressIn")
				.connectMarkers("valueOut", "valueIn")
				.connectMarkers("resultOut", "outputIn")
				.connectMarkers("sizeOut", "sizeIn")
				.text("Keys drive Write and Read, Counters give Address and Input", new Vector2(0.5, 0.2));
			show(s, "output", undefined);
			show(s, "size", 0);
		})
		.step(4, (s) => {
			address = 3;
			value = 42;
			change(s, "With Write and Read off, nothing happens yet", [
				["address", "Address 3"],
				["value", "Input 42"],
			]);
		})
		.step(5, (s) => {
			write = true;
			change(s, "Write turns on: 42 is stored at address 3, and Size counts 1 address", [["write", "Write on"]]);
		})
		.step(5, (s) => {
			address = 7;
			value = 15;
			change(s, "While Write stays on, each change stores Input again: 15 at address 7", [
				["address", "Address 7"],
				["value", "Input 15"],
			]);
		})
		.step(4, (s) => {
			write = false;
			address = 3;
			change(s, "Write turns off, and Address goes back to 3", [
				["write", "Write off"],
				["address", "Address 3"],
			]);
		})
		.step(5, (s) => {
			read = true;
			change(s, "Read turns on: Output shows 42, the value at address 3", [["read", "Read on"]]);
		})
		.step(5, (s) => {
			address = 7;
			change(s, "While Read stays on, Output follows Address: 15 at address 7", [["address", "Address 7"]]);
		})
		.step(5, (s) => {
			address = 5;
			change(s, "Address 5 holds nothing, so Output has no value", [["address", "Address 5"]]);
		});
});

const ramPage = BlockCreation.page((article) => {
	article.addPage("Writing and reading");
	{
		article.addHeader("Write");
		article.addBody("When <b>Write</b> turns on, <b>Input</b> is stored at <b>Address</b>.");
		article.addBody(
			"While <b>Write</b> stays on, every change to <b>Address</b> or <b>Input</b> stores <b>Input</b> again.",
		);
		article.addHeader("Read");
		article.addBody(
			"When <b>Read</b> turns on, <b>Output</b> shows the value at <b>Address</b>. While <b>Read</b> stays on, <b>Output</b> follows <b>Address</b>.",
		);
	}
	article.addPage("Addresses");
	{
		article.addHeader(`0 to ${size}`);
		article.addBody(`Addresses are whole numbers from 0 to ${size}. Any other address burns the block.`);
		article.addBody("Reading an address that holds nothing leaves <b>Output</b> with no value (AVAILABLELATER).");
		article.addBody(
			"If <b>Read</b> and <b>Write</b> are both on, the write happens first, so <b>Output</b> shows the value just written.",
		);
	}
	article.addPage("Size and Clear");
	{
		article.addHeader("Starting empty");
		article.addBody("<b>Size</b> is the number of addresses holding a value.");
		article.addBody(
			"When <b>Clear</b> turns on, everything is erased, <b>Output</b> loses its value and <b>Size</b> goes to 0. Writes in the same logic tick happen after the clear.",
		);
		article.addBody(
			"The memory is empty each time you enter ride mode. <b>Input</b> needs a wire or a configured value, or nothing is written or read.",
		);
	}
});

const dpramPage = BlockCreation.page(
	(article) => {
		article.addPage("Two addresses");
		{
			article.addHeader("Write Address and Read Address");
			article.addBody("Works like RAM, but writing and reading each have their own address.");
			article.addBody(
				"When <b>Write</b> turns on, <b>Input</b> is stored at <b>Write Address</b>. While <b>Write</b> stays on, every change to <b>Write Address</b> or <b>Input</b> stores <b>Input</b> again.",
			);
			article.addBody(
				"When <b>Read</b> turns on, <b>Output</b> shows the value at <b>Read Address</b>. While <b>Read</b> stays on, <b>Output</b> follows <b>Read Address</b>.",
			);
		}
		article.addPage("Addresses");
		{
			article.addHeader(`0 to ${size}`);
			article.addBody(`Addresses are whole numbers from 0 to ${size}. Any other address burns the block.`);
			article.addBody(
				"Reading an address that holds nothing leaves <b>Output</b> with no value (AVAILABLELATER).",
			);
			article.addBody(
				"Writes happen before reads in the same logic tick. So writing to <b>Read Address</b> while <b>Read</b> is on updates <b>Output</b> right away.",
			);
		}
		article.addPage("Size and Clear");
		{
			article.addHeader("Starting empty");
			article.addBody("<b>Size</b> is the number of addresses holding a value.");
			article.addBody(
				"When <b>Clear</b> turns on, everything is erased, <b>Output</b> loses its value and <b>Size</b> goes to 0. Writes in the same logic tick happen after the clear.",
			);
			article.addBody(
				"The memory is empty each time you enter ride mode. <b>Input</b> needs a wire or a configured value, or nothing is written or read.",
			);
		}
	},
	{ related: ["randomaccessmemory"] },
);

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
		ponder: ramPonder,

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
