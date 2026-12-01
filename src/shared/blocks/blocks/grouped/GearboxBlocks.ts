import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuildersWithoutIdAndDefaults, BlockLogicInfo } from "shared/blocks/Block";

const definition = {
	input: {},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type CornerGearboxModel = BlockModel & {
	Box: BasePart & {
		Hinge1: Attachment;
		Hinge2: Attachment;
	};
	Rotator1: BasePart & {
		Joint: Attachment;
	};
	Rotator2: BasePart & {
		Joint: Attachment;
	};
	Link: BasePart & {
		Joint1: Attachment;
		Joint2: Attachment;
	};
};

/** Distance from the corner to each universal joint in the unscaled model */
const jointDistance = 0.5;

export type { Logic as CornerGearboxLogic };
class Logic extends InstanceBlockLogic<typeof definition, CornerGearboxModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		// the scaler stretches the joint offsets per axis, and the double universal joint is only 1:1 while both
		// joints bend by the same angle, so put them back at an equal distance from the corner
		const scale = BlockManager.manager.scale.get(this.instance) ?? Vector3.one;
		const { Box, Rotator1, Rotator2, Link } = this.instance;

		const hinge1 = Box.Hinge1.WorldPosition;
		const axis1 = Box.Hinge1.WorldAxis;
		const corner = hinge1.add(axis1.mul(Box.Hinge2.WorldPosition.sub(hinge1).Dot(axis1)));

		const distance = jointDistance * math.min(scale.X, scale.Z);
		const joint1 = corner.add(hinge1.sub(corner).Unit.mul(distance));
		const joint2 = corner.add(Box.Hinge2.WorldPosition.sub(corner).Unit.mul(distance));

		Rotator1.Joint.WorldPosition = joint1;
		Link.Joint1.WorldPosition = joint1;
		Link.Joint2.WorldPosition = joint2;
		Rotator2.Joint.WorldPosition = joint2;
	}
}

const logic: BlockLogicInfo = { definition, ctor: Logic };
const list: BlockBuildersWithoutIdAndDefaults = {
	gearboxcorner: {
		displayName: "Corner Gearbox",
		description: "Transmits torque at a 90° angle",
		search: {
			partialAliases: ["gear", "transmission", "angle", "bevel"],
		},

		logic,
	},
};

export const GearboxBlocks = BlockCreation.arrayFromObject(list);
