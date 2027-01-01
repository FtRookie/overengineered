import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { PonderScope } from "client/ponders/Ponder";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	input: {
		value: {
			displayName: "Value",
			types: {
				byte: {
					config: 0,
				},
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

const segmentIds = ["A", "B", "C", "D", "E", "F", "G"] as const;
const segmentLetters: { readonly [k in string]: readonly string[] } = {
	"0": ["A", "B", "C", "D", "E", "F"],
	"1": ["E", "F"],
	"2": ["A", "F", "G", "C", "D"],
	"3": ["A", "G", "D", "E", "F"],
	"4": ["B", "F", "G", "E"],
	"5": ["A", "B", "G", "E", "D"],
	"6": ["A", "B", "G", "E", "D", "C"],
	"7": ["E", "F", "A"],
	"8": ["A", "B", "C", "D", "E", "F", "G"],
	"9": ["A", "B", "D", "E", "F", "G"],
	A: ["A", "B", "C", "E", "F", "G"],
	B: ["B", "C", "D", "E", "G"],
	C: ["A", "B", "C", "D"],
	D: ["C", "D", "E", "F", "G"],
	E: ["A", "B", "C", "D", "G"],
	F: ["A", "B", "C", "G"],
};
const litColor = Color3.fromRGB(150, 150, 150);
const unlitColor = Color3.fromRGB(70, 67, 69);

const updateEventType = t.interface({
	block: t.instance("Model").nominal("blockModel"),
	code: t.numberWithBounds(0, 255, 1),
});
type UpdateData = t.Infer<typeof updateEventType>;

const update = ({ block, code }: UpdateData) => {
	const letters = string.format("%02X", code).split("");

	for (let i = 0; i < 2; i++) {
		const segments = block.FindFirstChild(`Segments${i === 0 ? "L" : "R"}`);
		if (!segments) continue;

		const lit = segmentLetters[letters[i]];
		for (const id of segmentIds) {
			const segment = segments.FindFirstChild(id) as BasePart | undefined;
			if (segment) segment.Color = lit.includes(id) ? litColor : unlitColor;
		}
	}
};

const events = {
	update: new BlockSynchronizer("sevensegmentdisplay_update", updateEventType, update),
} as const;

export type { Logic as SevenSegmentDisplayBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	static readonly events = events;

	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		this.on(({ value }) => events.update.sendOrBurn({ block: this.instance, code: value }, this));
	}
}

const ponder = BlockCreation.ponder((p) => {
	/** Sets the display's configured Value and shows it, as the display's synchronizer does */
	const show = (s: PonderScope, value: number) => {
		s.configure("display", { value: { type: "byte", config: value } });
		update({ block: s.model<BlockModel>("display"), code: value });
	};
	const value = (seconds: number, code: number, text: string) =>
		p.step(seconds, (s) => {
			show(s, code);
			s.highlightBlock("display", text);
		});

	p.setTitle("7-Segment Display", "A byte as two hex digits").step(4, (s) => {
		s.placeBlock("display", "sevensegmentdisplay", CFrame.identity).highlightBlock(
			"display",
			"The 7-Segment Display shows its Value, a byte from 0 to 255, as two hexadecimal digits",
		);
		update({ block: s.model<BlockModel>("display"), code: 0 });
	});
	value(5, 9, "Value is set in its config, or wired: 1 + 8 is 9, shown as 09");
	value(5, 10, "2 + 8 is 10: digits 10 to 15 show as A to F");
	value(5, 16, "16 shows as 10: the left digit counts sixteens");
	value(6, 200, "8 + 64 + 128 is 200: 200 ÷ 16 is 12, remainder 8, so it shows C8");
	value(4, 255, "Every bit on is 255, displayed as the largest hexadecimal, FF");
	/** Counts up by one every `every` seconds from `from` to `to`, starting at once */
	const count = (s: PonderScope, from: number, to: number, every: number) => {
		let elapsed = 0;
		let shown = -1;
		s.loop((dt) => {
			elapsed += dt;
			const code = math.min(from + math.floor(elapsed / every), to);
			if (code === shown) return;
			shown = code;
			show(s, code);
		});
	};
	p.step(6, (s) => {
		s.highlightBlock("display").text("Counting up, the right digit runs 0 to F");
		count(s, 7, 15, 0.6);
	});
	p.step(6, (s) => {
		s.highlightBlock(
			"display",
			"After F, the right digit goes back to 0 and the left one goes up by 1: 0F + 1 is 10",
		);
		count(s, 16, 19, 1.5);
	});
});

const page = BlockCreation.page((article) => {
	article.addPage("7-Segment Display");
	article.addHeader("A byte as two hex digits");
	article.addBody(
		"Value is a byte, from 0 to 255. It is shown as two hexadecimal digits, from 00 to FF. Digits 10 to 15 show as A to F.",
	);
	article.addBody("The left digit is Value divided by 16, rounded down. The right digit is the remainder.");
	article.addBody("For example, 200 ÷ 16 is 12, remainder 8. 12 shows as C, so 200 shows C8.");
	article.addBody("Every player sees it.");
});

export const SevenSegmentDisplayBlock = {
	...BlockCreation.defaults,
	id: "sevensegmentdisplay",
	displayName: "7-Segment Display",
	description: "Simple 7-Segment display. Opcode viewer? OwO",
	page,
	ponder,

	logic: { definition, ctor: Logic, events },
} as const satisfies BlockBuilder;
