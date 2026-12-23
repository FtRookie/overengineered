import { RunService } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { SharedPlots } from "shared/building/SharedPlots";
import { GameDefinitions } from "shared/data/GameDefinitions";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	input: {
		unit: {
			displayName: "Unit",
			types: {
				enum: {
					config: "radian",
					elementOrder: ["radian", "degree"],
					elements: {
						radian: { displayName: "Radians", tooltip: "The default unit of 180°/π" },
						degree: { displayName: "Degrees", tooltip: "Degrees" },
					},
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		result: {
			displayName: "Angle",
			unit: "Radians",
			types: ["vector3"],
		},
		normal: {
			displayName: "Normal",
			unit: "Unit vector",
			types: ["vector3"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as AngleSensorBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const spawnTurn = SharedPlots.instance.tryGetPlotComponentByDescendant(this.instance)?.spawnTurn;
		const initialRotation = (spawnTurn ?? CFrame.identity).Inverse().mul(this.instance.GetPivot().Rotation);
		// unit is config-only, so resolve the multiplier once instead of re-reading it every tick
		let unitMul = GameDefinitions.RADIANS_TO.radian;
		this.onkFirstInputs(["unit"], ({ unit }) => (unitMul = GameDefinitions.RADIANS_TO[unit as "rpm"]));
		const applyUnit = (v: number) => v * unitMul;

		this.event.subscribe(RunService.PostSimulation, () => {
			const pivot = this.instance.GetPivot();
			const objSpace = initialRotation.ToObjectSpace(pivot.Rotation);
			const [x, y, z] = objSpace.ToEulerAnglesYXZ();
			const normal = pivot.LookVector.mul(-1);
			const result = new Vector3(x, y, z);
			this.output.result.set("vector3", result.apply(applyUnit));
			this.output.normal.set("vector3", normal);
		});
		this.unsetOutputsOnDisable();
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Angle");
	article.addHeader("Turned from the plot");
	article.addBody(
		"Angle is how far the block has turned from how it stands on your plot. On the plot it begins at (0, 0, 0), no matter how the block was placed. At a spawn position that turns your build, it begins at that turn.",
	);
	article.addBody(
		"X, Y and Z are turns around the block's own X, Y and Z axes as they are on the plot. They are worked out in Y, X, Z order. Because of this, X stays between -90° and 90°, while Y and Z go from -180° to 180°.",
	);
	article.addBody(
		"Unit switches Angle between radians and degrees. One full turn is 360 degrees, or about 6.28 radians.",
	);

	article.addPage("Normal");
	article.addHeader("Where the block faces");
	article.addBody(
		"Normal is a direction of length 1, along one of the block's axes, given in world axes. It turns with the block and does not depend on how the block was placed at the start. Unit does not change it.",
	);
});

export const AngleSensorBlock = {
	...BlockCreation.defaults,
	id: "anglesensor",
	displayName: "Angle Sensor",
	description: "Returns its angle",

	logic: { definition, ctor: Logic },
	page,
} as const satisfies BlockBuilder;
