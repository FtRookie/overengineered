import { RunService } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { GameEnvironment } from "shared/data/GameEnvironment";
import { Physics } from "shared/Physics";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	input: {},
	output: {
		result: {
			displayName: "Acceleration (stud/s²)",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as GravitySensorBlockLogic };
@injectable
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs, @tryInject playerData?: PlayerDataStorage) {
		super(definition, block);

		this.event.subscribe(RunService.PostSimulation, () => {
			this.output.result.set(
				"number",
				Physics.GetGravityOnHeight(
					Physics.LocalHeight.fromGlobal(this.instance.GetPivot().Y),
					playerData?.config.get().environment.physics.customGravity,
				),
			);
		});
		this.unsetOutputsOnDisable();
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Gravity");
	article.addHeader("Weaker with height");
	article.addBody(
		"<b>Acceleration (stud/s²)</b> is the gravity at the block's height. It updates every frame. At Altitude 0, it equals the Gravity in your physics settings.",
	);
	article.addBody(
		`It drops by ${GameEnvironment.EarthGravity / GameEnvironment.ZeroGravityHeight} stud/s² for every stud of Altitude, and never goes below 0. At the default ${GameEnvironment.EarthGravity} stud/s², it reaches 0 at Altitude ${GameEnvironment.ZeroGravityHeight}.`,
	);
});

export const GravitySensorBlock = {
	...BlockCreation.defaults,
	id: "gravitysensor",
	displayName: "Gravity Sensor",
	description: "Returns the current gravity acceleration in stud/s²",

	logic: { definition, ctor: Logic },
	page,
} as const satisfies BlockBuilder;
