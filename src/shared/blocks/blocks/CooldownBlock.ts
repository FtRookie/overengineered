import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder, BlockModelSource } from "shared/blocks/Block";

const definition = {
	stateful: true,
	inputOrder: ["value", "length", "tickBased"],
	input: {
		value: {
			displayName: "Value",
			types: {
				bool: {
					config: false,
				},
			},
		},
		length: {
			displayName: "Pulse length",
			tooltip: "How long the output stays true",
			types: {
				number: {
					config: 2,
				},
			},
		},
		tickBased: {
			displayName: "Length in ticks",
			tooltip: "Controls whether the length is measured in ticks (true) or seconds (false)",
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
			displayName: "Pulse",
			types: ["bool"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as CooldownBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);

		const value = this.initializeInputCache("value");
		const length = this.initializeInputCache("length");
		let tickBased = true;
		this.onkFirstInputs(["tickBased"], ({ tickBased: v }) => (tickBased = v));

		let pulsing = false;
		let ticksLeft = 0;
		let endTime = 0;

		this.onTicc(() => {
			if (pulsing) {
				pulsing = tickBased ? --ticksLeft > 0 : time() < endTime;
				this.output.result.set("bool", pulsing);
				return;
			}

			if (!value.get()) {
				this.output.result.set("bool", false);
				return;
			}

			const len = length.tryGet() ?? 0;
			pulsing = true;
			ticksLeft = math.max(1, len);
			endTime = time() + len;
			this.output.result.set("bool", true);
		});
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Pulsing");
	{
		article.addHeader("A pulse, then a reset");
		article.addBody(
			"When <b>Value</b> is true, <b>Pulse</b> turns true for <b>Pulse length</b>, then false for one logic tick.",
		);
		article.addBody(
			"If Value is still true after that tick, the next pulse starts. So holding Value true makes a steady train of pulses.",
		);
		article.addBody(
			"Value turning false during a pulse does not cut it short. The pulse length is read when the pulse starts.",
		);
	}
	article.addPage("Ticks or seconds");
	{
		article.addHeader("Length in ticks");
		article.addBody(
			"Pulse length is counted in logic ticks. A logic tick happens once every frame. Turn off Length in ticks to count seconds instead.",
		);
		article.addBody("A pulse lasts at least one logic tick.");
	}
});

export const CooldownBlock = {
	...BlockCreation.defaults,
	id: "cooldown",
	displayName: "Cooldown",
	description: "While Value is true, outputs true for the set length, then false for one tick, and repeats",
	page,
	search: { partialAliases: ["pulse", "repeat", "timer"] },

	modelSource: {
		model: BlockCreation.Model.fAutoCreated("GenericLogicBlockPrefab", "COOLDOWN"),
		category: () => BlockCreation.Categories.other,
	} satisfies BlockModelSource,
	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
