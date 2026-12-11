import { RunService } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { GameDefinitions } from "shared/data/GameDefinitions";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	input: {},
	output: {
		result: {
			displayName: "Altitude",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as AltimeterBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		this.event.subscribe(RunService.PostSimulation, () => {
			const result = this.instance.GetPivot().Y - GameDefinitions.HEIGHT_OFFSET;
			this.output.result.set("number", result);
		});
		this.unsetOutputsOnDisable();
	}
}

const page = BlockCreation.page(
	(article) => {
		article.addPage("Altimeter");
		article.addHeader("Height in studs");
		article.addBody(
			"Altitude is the height of the block's center in studs. It is the same number as the Y of a GPS set to Studs.",
		);
		article.addBody(
			"Gravity gets weaker as Altitude goes up, and the Gravity Sensor works from this same height. It updates every frame.",
		);
	},
	{ related: ["gpssensor", "gravitysensor"] },
);

export const AltimeterBlock = {
	...BlockCreation.defaults,
	id: "altimeter",
	displayName: "Altimeter",
	description: "Returns current height",

	logic: { definition, ctor: Logic },
	page,
	search: { partialAliases: ["height sensor"] },
} as const satisfies BlockBuilder;
