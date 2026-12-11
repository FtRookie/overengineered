import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { dataToString } from "shared/blocks/blocks/ScreenBlock";
import type { PonderScope } from "client/ponders/Ponder";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";
import type { ScreenBlockModel } from "shared/blocks/blocks/ScreenBlock";

/** Reads shared by both widths; only the stored array and the output type differ. */
const sharedInput = {
	read: {
		displayName: "Read",
		types: {
			bool: {
				config: false,
			},
		},
	},
	address: {
		displayName: "Address",
		types: {
			number: {
				config: 0,
			},
		},
	},
} as const;

const order = {
	inputOrder: ["read", "address", "data"],
	outputOrder: ["size", "output1", "output2", "output3", "output4"],
} as const;

const definition8 = {
	...order,
	input: {
		...sharedInput,
		data: {
			displayName: "Byte Array",
			types: {
				bytearray: {
					config: [],
					lengthLimit: 4096,
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		size: { displayName: "Size", types: ["number"] },
		output1: { displayName: "Output 1", types: ["byte"] },
		output2: { displayName: "Output 2", types: ["byte"] },
		output3: { displayName: "Output 3", types: ["byte"] },
		output4: { displayName: "Output 4", types: ["byte"] },
	},
} satisfies BlockLogicFullBothDefinitions;

const definition16 = {
	...order,
	input: {
		...sharedInput,
		data: {
			displayName: "Word Array",
			types: {
				bytearray: {
					config: [],
					lengthLimit: 2048,
					valueLimit: 0xffff,
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		size: { displayName: "Size", types: ["number"] },
		output1: { displayName: "Output 1", types: ["number"] },
		output2: { displayName: "Output 2", types: ["number"] },
		output3: { displayName: "Output 3", types: ["number"] },
		output4: { displayName: "Output 4", types: ["number"] },
	},
} satisfies BlockLogicFullBothDefinitions;

/** Undefined means the address is out of range and the block should burn. */
const resolveAddress = (address: number, limit: number): number | undefined => {
	// a wired address can be fractional, and a non-integer table index reads nil instead of the value
	const addr = math.floor(address);
	if (addr >= limit || addr < 0) return undefined;

	return addr;
};

export type { Logic8 as ReadonlyMemoryBlockLogic };
class Logic8 extends BlockLogic<typeof definition8> {
	constructor(block: BlockLogicArgs) {
		super(definition8, block);

		const limit = definition8.input.data.types.bytearray.lengthLimit;
		const outputs = [this.output.output1, this.output.output2, this.output.output3, this.output.output4] as const;

		this.onRecalcInputs(({ read, address, data, dataChanged }) => {
			if (dataChanged) {
				this.output.size.set("number", data.size());
			}

			if (!read) return;

			const addr = resolveAddress(address, limit);
			if (addr === undefined) {
				this.disableAndBurn();
				return;
			}

			for (let i = 0; i < outputs.size(); i++) {
				outputs[i].set("byte", data[addr + i] ?? 0);
			}
		});
	}
}

export type { Logic16 as ReadonlyMemoryBlock16Logic };
class Logic16 extends BlockLogic<typeof definition16> {
	constructor(block: BlockLogicArgs) {
		super(definition16, block);

		const limit = definition16.input.data.types.bytearray.lengthLimit;
		const outputs = [this.output.output1, this.output.output2, this.output.output3, this.output.output4] as const;

		this.onRecalcInputs(({ read, address, data, dataChanged }) => {
			if (dataChanged) {
				this.output.size.set("number", data.size());
			}

			if (!read) return;

			const addr = resolveAddress(address, limit);
			if (addr === undefined) {
				this.disableAndBurn();
				return;
			}

			for (let i = 0; i < outputs.size(); i++) {
				outputs[i].set("number", data[addr + i] ?? 0);
			}
		});
	}
}

/** Both ROMs read the same way, so one ponder shows each, with its own data and words for it */
const romPonder = (id: BlockId, title: string, data: readonly number[], arrayName: string, items: string) =>
	BlockCreation.ponder((p) => {
		const logicRotation = CFrame.Angles(0, -math.pi / 2, 0);
		const screenRotation = CFrame.Angles(0, math.rad(-35), 0);
		const outputs = ["output1", "output2", "output3", "output4"] as const;
		const sources = { read: new Vector3(-5, 0, -1.5), address: new Vector3(-5, 0, 1.5) };
		let address = 0;
		let read = false;

		const show = (s: PonderScope, uid: string, value: number) =>
			(s.model<ScreenBlockModel>(uid).Part.SurfaceGui.TextLabel.Text = dataToString(value));
		/** Reads as the logic does: while Read is on, the 4 outputs show the data from Address on, 0 past its end */
		const change = (s: PonderScope, text: string, callouts: readonly [keyof typeof sources, string][]) => {
			s.text(text, new Vector2(0.5, 0.2));
			for (const [source, label] of callouts) s.text(label, sources[source].add(new Vector3(0, 1, 0)));
			if (!read) return;
			for (let i = 0; i < outputs.size(); i++) show(s, outputs[i], data[address + i] ?? 0);
		};

		p.setTitle(title, `Reading ${items} by address`)
			.step(5, (s) => {
				address = 0;
				read = false;
				s.placeBlock("rom", id, logicRotation, {
					data: { type: "bytearray", config: [...data] },
				}).highlightBlock(
					"rom",
					`Fill in ${arrayName} with the Configuring tool: here it holds ${data.size()} ${items}`,
				);
			})
			.step(5, (s) => {
				s.placeBlock("read", "keysensor", new CFrame(sources.read))
					.placeBlock("address", "counter", new CFrame(sources.address).mul(logicRotation))
					.createMarker("readOut", "read", "output", "result")
					.createMarker("addressOut", "address", "output", "value")
					.createMarker("readIn", "rom", "input", "read")
					.createMarker("addressIn", "rom", "input", "address")
					.connectMarkers("readOut", "readIn")
					.connectMarkers("addressOut", "addressIn");

				for (let i = 0; i < outputs.size(); i++) {
					const screen = outputs[i];
					s.placeBlock(screen, "screen", new CFrame(4, 0, 4.5 - i * 3).mul(screenRotation))
						.createMarker(`${screen}Out`, "rom", "output", screen)
						.createMarker(`${screen}In`, screen, "input", "data")
						.connectMarkers(`${screen}Out`, `${screen}In`);
					s.model<ScreenBlockModel>(screen).Part.SurfaceGui.TextLabel.Text = "";
				}
				s.text(
					"A Key drives Read, a Counter gives Address, and each Output goes to a screen",
					new Vector2(0.5, 0.2),
				);
			})
			.step(5, (s) => {
				read = true;
				change(s, `Read turns on: Output 1 to Output 4 show the ${items} from address 0 on`, [
					["read", "Read on"],
				]);
			})
			.step(5, (s) => {
				address = 2;
				change(s, "While Read stays on, the outputs follow Address", [["address", "Address 2"]]);
			})
			.step(5, (s) => {
				read = false;
				address = 6;
				change(s, `With Read off, the outputs keep the last ${items} read`, [
					["read", "Read off"],
					["address", "Address 6"],
				]);
			})
			.step(5, (s) => {
				read = true;
				change(s, `Read turns on at address 6: past the end of the ${items}, the outputs read 0`, [
					["read", "Read on"],
				]);
			});
	});

const romPage = BlockCreation.page(
	(article) => {
		article.addPage("Reading bytes");
		{
			article.addHeader("Four bytes at a time");
			article.addBody(
				"Fill in <b>Byte Array</b> with the Configuring tool. It holds up to 4096 bytes and cannot be wired.",
			);
			article.addBody("A byte is a whole number from 0 to 255.");
			article.addBody(
				"When <b>Read</b> turns on, <b>Output 1</b> shows the byte at <b>Address</b>. <b>Output 2</b> to <b>Output 4</b> show the 3 bytes after it. While <b>Read</b> stays on, the outputs follow <b>Address</b>.",
			);
			article.addBody("When <b>Read</b> is off, the outputs keep the last bytes read.");
		}
		article.addPage("Addresses");
		{
			article.addHeader("0 to 4095");
			article.addBody("Address 0 is the first byte. Fractional addresses are rounded down.");
			article.addBody(
				"Any address below 0 or above 4095 burns the block. Past the end of your data, the outputs read 0.",
			);
			article.addBody("<b>Size</b> shows how many bytes <b>Byte Array</b> holds.");
			article.addBody("ROM and ROM 16 share one limit: you can place 1 of either, not 1 of each.");
		}
	},
	{ related: ["readonlymemory16"] },
);

export const ReadonlyMemoryBlock = {
	...BlockCreation.defaults,
	id: "readonlymemory",
	displayName: "ROM",
	description: "A programmable memory. Allows you to read values you've written in",
	page: romPage,
	ponder: romPonder("readonlymemory", "ROM", [10, 20, 30, 40, 50, 60, 70, 80], "Byte Array", "bytes"),
	search: { partialAliases: ["readonly memory"] },
	limit: 1,
	limitFamily: "rom",

	logic: { definition: definition8, ctor: Logic8 },
} as const satisfies BlockBuilder;

const rom16Page = BlockCreation.page(
	(article) => {
		article.addPage("Reading numbers");
		{
			article.addHeader("Four numbers at a time");
			article.addBody(
				"Fill in <b>Word Array</b> with the Configuring tool. It holds up to 2048 numbers from 0 to 65535 and cannot be wired.",
			);
			article.addBody(
				"When <b>Read</b> turns on, <b>Output 1</b> shows the number at <b>Address</b>. <b>Output 2</b> to <b>Output 4</b> show the 3 numbers after it. While <b>Read</b> stays on, the outputs follow <b>Address</b>.",
			);
			article.addBody("When <b>Read</b> is off, the outputs keep the last numbers read.");
		}
		article.addPage("Addresses");
		{
			article.addHeader("0 to 2047");
			article.addBody("Address 0 is the first number. Fractional addresses are rounded down.");
			article.addBody(
				"Any address below 0 or above 2047 burns the block. Past the end of your data, the outputs read 0.",
			);
			article.addBody("<b>Size</b> shows how many numbers <b>Word Array</b> holds.");
			article.addBody("ROM and ROM 16 share one limit: you can place 1 of either, not 1 of each.");
		}
	},
	{ related: ["readonlymemory"] },
);

export const ReadonlyMemoryBlock16 = {
	...BlockCreation.defaults,
	id: "readonlymemory16",
	displayName: "ROM 16",
	description: "Regular ROM but cooler, allows to store up to 2048 16 bit values",
	page: rom16Page,
	ponder: romPonder(
		"readonlymemory16",
		"ROM 16",
		[1000, 2000, 3000, 4000, 50000, 60000, 65000, 65535],
		"Word Array",
		"numbers",
	),
	search: { partialAliases: ["readonly memory"] },
	limit: 1,
	limitFamily: "rom",

	logic: { definition: definition16, ctor: Logic16 },
} as const satisfies BlockBuilder;
