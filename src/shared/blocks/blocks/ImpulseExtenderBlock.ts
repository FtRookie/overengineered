import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder, BlockModelSource } from "shared/blocks/Block";

const definition = {
	stateful: true,
	input: {
		input: {
			displayName: "Input",
			tooltip: "Wire source impulse here",
			types: {
				bool: {
					config: false,
				},
			},
		},
		length: {
			displayName: "New impulse length",
			tooltip: "Length of the new impulse",
			types: {
				number: {
					config: 2,
				},
			},
		},
		tickBased: {
			displayName: "Delaying in ticks",
			tooltip: "Controls whether the duration is measured in ticks (true) or seconds (false)",
			types: {
				bool: {
					config: true,
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		result: {
			displayName: "Extended impulse",
			types: ["bool"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as ImpulseExtenderBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		let lenLeft = 0;
		let goalTime = time();
		const len = this.initializeInputCache("length");
		const state = this.initializeInputCache("input");
		let tickBased = false;
		this.onkFirstInputs(["tickBased"], ({ tickBased: value }) => (tickBased = value));

		this.onTicc(() => {
			if (state.tryGet()) {
				lenLeft = math.max(1, len.tryGet() ?? 0);
				if (!tickBased) {
					goalTime = time() + (len.tryGet() ?? 0);
				}
			}
			const aboveTime = goalTime - time() > 0;
			this.output.result.set("bool", lenLeft-- > 0 || aboveTime);
		});
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Extending");
	{
		article.addHeader("Make a short pulse longer");
		article.addBody(
			"When <b>Input</b> is true, <b>Extended impulse</b> is true. Each logic tick that <b>Input</b> is true starts the count again from <b>New impulse length</b>. <b>Extended impulse</b> turns false once the count runs out.",
		);
		article.addBody("Before <b>Input</b> first turns true, <b>Extended impulse</b> is false.");
	}
	article.addPage("Ticks or seconds");
	{
		article.addHeader("Delaying in ticks");
		article.addBody(
			"New impulse length is counted in logic ticks. A logic tick happens once every frame. Turn off Delaying in ticks to count seconds instead.",
		);
		article.addBody(
			"In seconds, Extended impulse stays true until New impulse length seconds have passed since Input was last true.",
		);
	}
});

export const ImpulseExtenderBlock = {
	...BlockCreation.defaults,
	id: "impulseextender",
	displayName: "Impulse Extender",
	description: "Extends pulse to specified amount of ticks or seconds.",
	page,

	modelSource: {
		model: BlockCreation.Model.fAutoCreated("GenericLogicBlockPrefab", "ImpExt"),
		category: () => BlockCreation.Categories.other,
	} satisfies BlockModelSource,
	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
