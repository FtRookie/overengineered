import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	outputOrder: ["up", "front", "right"],
	input: {},
	output: {
		up: {
			displayName: "Up",
			types: ["vector3"],
		},
		front: {
			displayName: "Front",
			types: ["vector3"],
		},
		right: {
			displayName: "Right",
			types: ["vector3"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as RelativeVectorBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		this.onTicc(() => {
			const pivo = block.instance.GetPivot();
			this.output.up.set("vector3", pivo.UpVector);
			this.output.front.set("vector3", Vector3.zero.sub(pivo.RightVector));
			this.output.right.set("vector3", pivo.LookVector);
		});
	}
}

const page = BlockCreation.page(
	(article) => {
		article.addPage("The block's directions");
		{
			article.addHeader("Up, Front and Right");
			article.addBody(
				"<b>Up</b>, <b>Front</b> and <b>Right</b> are the block's own directions. Each is one unit long. They update every logic tick as the block turns.",
			);
			article.addBody(
				"They are given in world space, which means measured along the world's X, Y and Z axes, not the block's. For example, when the block's front points along the world's X axis, <b>Front</b> is (1, 0, 0).",
			);
			article.addBody(
				"Wire them into the matching inputs of Self Vector To Target to measure angles from the block's point of view.",
			);
		}
	},
	{ related: ["selfvectortotarget"] },
);

export const RelativeVectorBlock = {
	...BlockCreation.defaults,
	id: "RelativeVectorblock",
	displayName: "Relative Vector",
	description: "Returns the relative rotation vectors in space",
	page,
	logic: { definition, ctor: Logic },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("TripleGenericLogicBlockPrefab", "REL-VEC"),
		category: () => BlockCreation.Categories.other,
	},
} as const satisfies BlockBuilder;
