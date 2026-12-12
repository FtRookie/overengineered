import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuildersWithoutIdAndDefaults, BlockLogicInfo } from "shared/blocks/Block";

const definition = {
	input: {},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type GearboxModel = BlockModel & {
	readonly Box: BasePart;
	readonly Rotator1: BasePart & {
		readonly Hinge: Attachment;
	};
};

/** Distance from the corner to each universal joint in the unscaled model */
const jointDistance = 0.5;

/** A 90° turn between two rotators: a Link part joined to each by a universal joint */
type Turn = { readonly rotator: Attachment; readonly link: Attachment; readonly hinge: Attachment };

const turnsOf = (link: BasePart): Turn[] =>
	link.GetChildren().mapFiltered((constraint) => {
		if (!constraint.IsA("UniversalConstraint")) return;

		const [a0, a1] = [constraint.Attachment0, constraint.Attachment1];
		if (!a0 || !a1) return;

		const [rotator, linkSide] = a0.Parent === link ? [a1, a0] : [a0, a1];
		const hinge = rotator.Parent?.FindFirstChild("Hinge");
		if (!hinge?.IsA("Attachment")) return;

		return { rotator, link: linkSide, hinge };
	});

export type { Logic as GearboxLogic };
class Logic extends InstanceBlockLogic<typeof definition, GearboxModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		// the scaler stretches the joint offsets per axis, and a double universal joint is only 1:1 while both
		// joints bend by the same angle, so put them back at an equal distance from the corner
		const scale = BlockManager.manager.scale.get(this.instance) ?? Vector3.one;
		const distance = jointDistance * math.min(scale.X, scale.Z);

		for (const link of this.instance.GetChildren()) {
			if (!link.IsA("BasePart") || link.Name.sub(1, 4) !== "Link") continue;

			const turns = turnsOf(link);
			if (turns.size() !== 2) continue;

			const [first, second] = [turns[0].hinge, turns[1].hinge];
			const axis = first.WorldAxis;
			const corner = first.WorldPosition.add(axis.mul(second.WorldPosition.sub(first.WorldPosition).Dot(axis)));

			for (const turn of turns) {
				const joint = corner.add(turn.hinge.WorldPosition.sub(corner).Unit.mul(distance));
				turn.rotator.WorldPosition = joint;
				turn.link.WorldPosition = joint;
			}
		}
	}
}

const logic: BlockLogicInfo = { definition, ctor: Logic };
const list: BlockBuildersWithoutIdAndDefaults = {
	gearboxcorner: {
		lagWeight: 1,
		displayName: "Corner Gearbox",
		description: "Transmits torque at a 90° angle",
		search: {
			partialAliases: ["gear", "transmission", "angle", "bevel"],
		},

		logic,
	},
	gearboxstraight: {
		displayName: "Straight Gearbox",
		description: "Passes rotation straight through: the two sides turn in opposite directions",
		search: {
			partialAliases: ["gear", "transmission", "shaft", "through"],
		},

		logic,
	},
	gearboxt: {
		displayName: "T Gearbox",
		description: "Splits rotation three ways: the two opposite sides turn in opposite directions",
		search: {
			partialAliases: ["gear", "transmission", "bevel", "split", "tee"],
		},

		logic,
	},
	gearboxcross: {
		displayName: "Cross Gearbox",
		description: "Links rotation on all four sides: opposite sides turn in opposite directions",
		search: {
			partialAliases: ["gear", "transmission", "bevel", "split", "four"],
		},

		logic,
	},
};

export const GearboxBlocks = BlockCreation.arrayFromObject(list);
