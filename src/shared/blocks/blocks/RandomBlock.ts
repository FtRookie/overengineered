import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockLogicValueResults } from "shared/blockLogic/BlockLogicValueStorage";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: ["min", "max"],
	input: {
		min: {
			displayName: "Min",
			types: {
				number: { config: 0 },
				vector3: { config: Vector3.zero },
			},
			group: "0",
		},
		max: {
			displayName: "Max",
			types: {
				number: { config: 1 },
				vector3: { config: Vector3.one },
			},
			group: "0",
		},
	},
	output: {
		result: {
			displayName: "Result",
			types: ["number", "vector3"],
			group: "0",
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as RandomBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		this.onAlwaysInputs(({ min, max }) => {
			if (typeIs(min, "number") && typeIs(max, "number")) {
				if (max <= min) {
					this.disableAndBurn();
					return BlockLogicValueResults.garbage;
				}

				this.output.result.set("number", math.random() * (max - min) + min);
			} else if (typeIs(min, "Vector3") && typeIs(max, "Vector3")) {
				if (max.X <= min.X || max.Y <= min.Y || max.Z <= min.Z) {
					this.disableAndBurn();
					return BlockLogicValueResults.garbage;
				}

				this.output.result.set(
					"vector3",
					new Vector3(
						math.random() * (max.X - min.X) + min.X,
						math.random() * (max.Y - min.Y) + min.Y,
						math.random() * (max.Z - min.Z) + min.Z,
					),
				);
			}
		});
	}
}

const page = BlockCreation.page(
	(article) => {
		article.addPage("Random numbers");
		{
			article.addHeader("A new number every logic tick");
			article.addBody(
				"Each logic tick, <b>Result</b> is a new random number from <b>Min</b> up to, but not including, <b>Max</b>.",
			);
			article.addBody(
				"To keep one result, wire Result into the <b>Value</b> of a Memory Cell, and turn on its <b>Set</b> for one tick when you want a new one. Read the number from the Memory Cell's Result.",
			);
			article.addBody(
				"Result can have decimals. For a whole number from 1 to 6, set Min to 1 and Max to 7, then wire Result into a Floor block.",
			);
			article.addBody("Max must be above Min. If Max is equal to Min or below it, the block burns.");
			article.addBody(
				"With vectors, each axis gets its own random number. For example, X is between the X of <b>Min</b> and the X of <b>Max</b>. Every axis of <b>Max</b> must be above the same axis of <b>Min</b>, or the block burns.",
			);
		}
	},
	{ related: ["logicmemory"] },
);

export const RandomBlock = {
	...BlockCreation.defaults,
	id: "rand",
	displayName: "Random",
	description: `Returns a "random" number between min and max (excluding maximum)`,
	page,
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("DoubleGenericLogicBlockPrefab", "RAND"),
		category: () => BlockCreation.Categories.math,
	},

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
