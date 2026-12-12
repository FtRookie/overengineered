import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import { RemoteEvents } from "shared/RemoteEvents";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuildersWithoutIdAndDefaults, BlockLogicInfo } from "shared/blocks/Block";

const definition = {
	inputOrder: ["enableLimits", "lowerAngleLimit", "upperAngleLimit", "restitution"],
	input: {
		enableLimits: {
			displayName: "Angles Limited",
			tooltip: "Enable limits",
			types: {
				bool: { config: false },
			},
		},
		lowerAngleLimit: {
			displayName: "Lower Angle",
			types: {
				number: {
					config: -45,
					clamp: {
						min: -180,
						max: 180,
						showAsSlider: true,
					},
				},
			},
			connectorHidden: true,
		},
		upperAngleLimit: {
			displayName: "Upper Angle",
			types: {
				number: {
					config: 45,
					clamp: {
						min: -180,
						max: 180,
						showAsSlider: true,
					},
				},
			},
			connectorHidden: true,
		},
		restitution: {
			displayName: "Restitution",
			types: {
				number: {
					config: 0,
					clamp: {
						min: 0,
						max: 1,
						showAsSlider: true,
					},
				},
			},
			connectorHidden: true,
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type HingeBlock = BlockModel & {
	readonly Base: UnionOperation & {
		readonly HingeConstraint: HingeConstraint;
	};
};

export type { Logic as HingeBlockLogic };
export class Logic extends InstanceBlockLogic<typeof definition, HingeBlock> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const hinge = this.instance.Base.HingeConstraint;
		this.onkFirstInputs(["lowerAngleLimit", "upperAngleLimit", "restitution"], (inputs) => {
			hinge.LowerAngle = inputs.lowerAngleLimit;
			hinge.UpperAngle = inputs.upperAngleLimit;
			hinge.Restitution = inputs.restitution;
		});
		this.onk(["enableLimits"], ({ enableLimits }) => (hinge.LimitsEnabled = enableLimits));

		// extra logic to break hinges if too much stress is applied
		const blockScale = BlockManager.manager.scale.get(this.instance) ?? Vector3.one;
		const base = this.instance.FindFirstChild("BottomPart") as BasePart | undefined;
		const attach = this.instance.FindFirstChild("TopPart") as BasePart | undefined;
		this.onTicc(() => {
			if (!attach || !base || attach.Parent === undefined || base.Parent === undefined) {
				this.disableAndBurn();
				return;
			}

			if (attach.Position.sub(base.Position).Magnitude > 3 * blockScale.Y) {
				RemoteEvents.ImpactBreak.send([base]);
				this.disable();
			}
		});
	}
}

const page = BlockCreation.page(
	(article) => {
		article.addPage("Swinging");
		{
			article.addHeader("Angle limits");
			article.addBody(
				"The hinge swings freely. With <b>Angles Limited</b> on, it stops at <b>Lower Angle</b> and <b>Upper Angle</b>, in degrees.",
			);
			article.addBody(
				"<b>Restitution</b> sets how much it bounces back off a limit, from 0 for no bounce to 1 for a full bounce.",
			);
			article.addHeader("Breaking");
			article.addBody(
				"The hinge breaks if its two halves are forced more than 3 studs apart. Scaling its height scales that distance.",
			);
		}
	},
	{ family: "Hinges" },
);

const logic: BlockLogicInfo = { definition, ctor: Logic };
const list: BlockBuildersWithoutIdAndDefaults = {
	hingeblock: {
		lagWeight: 1,
		limitFamily: "hinge",
		displayName: "Hinge",
		description: "A simple hinge. Allows things to rotate in one plane",
		page,

		logic,
	},
	smallhingeblock: {
		lagWeight: 1,
		limitFamily: "hinge",
		displayName: "Small hinge",
		description: "Smaller hinge. La rotación compacta",
		page,

		logic,
	},
};

export const HingeBlocks = BlockCreation.arrayFromObject(list);
