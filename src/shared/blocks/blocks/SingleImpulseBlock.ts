import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { inferEnumLogicType } from "shared/blockLogic/BlockLogicTypes";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	stateful: true,
	input: {
		impulse: {
			displayName: "Impulse",
			types: {
				bool: {
					config: false,
				},
			},
			configHidden: true, // Because why
		},
		type: {
			displayName: "Type",
			types: {
				enum: inferEnumLogicType({
					config: "rtrig",
					elementOrder: ["rtrig", "ftrig", "both"],
					elements: {
						rtrig: { displayName: "Rise", tooltip: "Detects a rising edge of the input" },
						ftrig: { displayName: "Fall", tooltip: "Detects a falling edge of the input" },
						both: { displayName: "Both", tooltip: "Detects both edges of the input" },
					},
				}),
			},
			connectorHidden: true,
		},
	},
	output: {
		value: {
			displayName: "Output",
			types: ["bool"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as SingleImpulseBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);

		let wasImpulsedLastTick = false;
		this.onTicc(() => {
			if (!wasImpulsedLastTick) return;
			wasImpulsedLastTick = false;
			this.output.value.set("bool", false);
		});
		this.output.value.set("bool", false);

		let last: boolean | undefined;
		this.on(({ impulse, type: trig_side }) => {
			const prev = last;
			last = impulse;
			if (prev === undefined || prev === impulse) return;

			if (trig_side === "both" || (impulse && trig_side === "rtrig") || (!impulse && trig_side === "ftrig")) {
				wasImpulsedLastTick = true;
				this.output.value.set("bool", true);
			}
		});
	}
}
//
const page = BlockCreation.page(
	(article) => {
		article.addPage("Edges");
		{
			article.addHeader("One tick of true");
			article.addBody(
				"Wire a true/false signal into <b>Impulse</b>. <b>Type</b> picks which change to react to. When that change happens, <b>Output</b> is true for 1 logic tick, then false again.",
			);
			article.addBody(
				"<b>Rise</b> reacts to false turning true, <b>Fall</b> to true turning false, and <b>Both</b> to either.",
			);
			article.addBody(
				"<b>Output</b> starts as false. The first value <b>Impulse</b> gets does not count as a change.",
			);
		}
		article.addPage("Using it");
		{
			article.addHeader("Once per press");
			article.addBody(
				"Counter and Shift Register (Output) step every logic tick while their input is true. Put this block in front of them to step once per press.",
			);
		}
	},
	{ related: ["counter", "shiftregisteroutput"] },
);

export const SingleImpulseBlock = {
	...BlockCreation.defaults,
	id: "singleimpulse",
	displayName: "Signal Edge Detector",
	description: "Generates a single tick pulse from input boolean",
	page,
	search: {
		partialAliases: ["edge", "rise", "single", "impulse", "edging", "ambusin"],
	},

	logic: { definition, ctor: Logic },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("GenericLogicBlockPrefab", "Edge Detector"),
		category: () => BlockCreation.Categories.other,
	},
} as const satisfies BlockBuilder;
