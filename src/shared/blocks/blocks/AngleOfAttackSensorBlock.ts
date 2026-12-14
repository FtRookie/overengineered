import { RunService } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { GameDefinitions } from "shared/data/GameDefinitions";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

/** Studs per second below which the direction of travel is too uncertain to measure against */
const MIN_SPEED = 1;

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
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as AngleOfAttackSensorBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		let unitMul = GameDefinitions.RADIANS_TO.radian;
		this.onkFirstInputs(["unit"], ({ unit }) => (unitMul = GameDefinitions.RADIANS_TO[unit as "rpm"]));

		this.event.subscribe(RunService.PostSimulation, () => {
			const velocity = this.instance.PrimaryPart?.AssemblyLinearVelocity ?? Vector3.zero;
			if (velocity.Magnitude < MIN_SPEED) {
				this.output.result.set("vector3", Vector3.zero);
				return;
			}

			const pivot = this.instance.GetPivot();
			const direction = velocity.Unit;
			// lookAt has no roll to give a path pointing straight up or down; the block's own up stands in
			const up = math.abs(direction.Y) > 0.999 ? pivot.UpVector : Vector3.yAxis;
			const path = CFrame.lookAt(Vector3.zero, direction, up);
			const [x, y, z] = path.ToObjectSpace(pivot.Rotation).ToEulerAnglesYXZ();
			this.output.result.set("vector3", new Vector3(x * unitMul, y * unitMul, z * unitMul));
		});
		this.unsetOutputsOnDisable();
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Angle");
	article.addHeader("Turned against the direction of travel");
	article.addBody(
		"Angle is how far the block's front is turned away from the direction it is moving. Flying straight along its front, level, it reads (0, 0, 0).",
	);
	article.addBody(
		"X is the angle of attack: above 0 when the front points above the path, below 0 when it points below. Y is the sideslip: above 0 when the front points left of the path. Z is the roll against the horizon: above 0 when rolled to the left.",
	);
	article.addBody(
		`Below ${MIN_SPEED} stud per second there is no clear direction of travel, so Angle reads (0, 0, 0).`,
	);
	article.addBody(
		"Unit switches Angle between radians and degrees. One full turn is 360 degrees, or about 6.28 radians.",
	);
});

export const AngleOfAttackSensorBlock = {
	...BlockCreation.defaults,
	id: "aoasensor",
	displayName: "Angle of Attack",
	description: "Returns its angle against the direction it is moving",
	search: { partialAliases: ["aoa", "sideslip", "slip", "attack"] },

	logic: { definition, ctor: Logic },
	page,
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("DoubleGenericLogicBlockPrefab", "AoA"),
		category: () => BlockCreation.Categories.sensor,
	},
} as const satisfies BlockBuilder;
