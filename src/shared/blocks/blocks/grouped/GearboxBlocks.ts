import { RunService } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { GearTrain } from "shared/blocks/GearTrain";
import { BlockManager } from "shared/building/BlockManager";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuildersWithoutIdAndDefaults, BlockLogicInfo } from "shared/blocks/Block";
import type { GearEnd } from "shared/blocks/GearTrain";

const definition = {
	input: {
		infiniteTorque: {
			displayName: "Infinite torque",
			tooltip: "Carries any torque without losing it. Use it on all gearboxes of a build",
			types: {
				bool: {
					config: false,
				},
			},
			connectorHidden: true,
		},
	},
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

/** The gearbox's shafts in the order its links join them; each link is a 90° turn, which reverses the way out */
const endsOf = (model: GearboxModel): GearEnd[] => {
	const ways = new Map<BasePart, number>([[model.Rotator1, 1]]);
	const links = model.GetChildren().filter((child) => child.Name.sub(1, 4) === "Link") as BasePart[];
	const order: BasePart[] = [model.Rotator1];
	// not a counting loop: compiled, its end is read once, and the order grows
	let checked = 0;
	while (checked < order.size()) {
		const from = order[checked++];
		for (const link of links) {
			const joined = turnsOf(link).map((turn) => turn.rotator.Parent as BasePart);
			if (joined.size() !== 2 || !joined.includes(from)) continue;

			const other = joined[0] === from ? joined[1] : joined[0];
			if (ways.has(other)) continue;
			ways.set(other, -ways.get(from)!);
			order.push(other);
		}
	}

	const center = model.GetPivot().Position;
	const hinges = model.Box.GetChildren().filter((child) => child.IsA("HingeConstraint"));
	return order.mapFiltered((part): GearEnd | undefined => {
		// Middle only turns the Straight Gearbox's rotation around
		if (part.Name.sub(1, 7) !== "Rotator") return;

		const hinge = hinges.find((h) => h.Attachment1?.Parent === part);
		if (!hinge?.Attachment0) return;

		const outwards = math.sign(hinge.Attachment0.WorldAxis.Dot(part.Position.sub(center)));
		return { part, hinge, ratio: ways.get(part)! * outwards };
	});
};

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

		let disconnect: (() => void) | undefined;
		this.onkFirstInputs(["infiniteTorque"], ({ infiniteTorque }) => {
			if (!infiniteTorque || disconnect || !RunService.IsClient()) return;

			const ends = endsOf(this.instance);
			this.setLinked(false);
			disconnect = GearTrain.add({ housing: this.instance.Box, ends });
		});
		this.onDisable(() => {
			if (!disconnect) return;

			disconnect();
			disconnect = undefined;
			if (!this.isDestroying()) this.setLinked(true);
		});
	}

	/** The links between the shafts; without their joints they are held still in the housing */
	private setLinked(linked: boolean) {
		for (const link of this.instance.GetChildren()) {
			if (!link.IsA("BasePart") || link.Name.sub(1, 4) !== "Link") continue;

			for (const joint of link.GetChildren()) {
				if (joint.IsA("UniversalConstraint")) joint.Enabled = linked;
			}
			link.FindFirstChildOfClass("WeldConstraint")?.Destroy();
			if (linked) continue;

			const weld = new Instance("WeldConstraint");
			weld.Part0 = this.instance.Box;
			weld.Part1 = link;
			weld.Parent = link;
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
		description: "Passes rotation straight through. The two sides turn opposite ways",
		search: {
			partialAliases: ["gear", "transmission", "shaft", "through"],
		},

		logic,
	},
	gearboxt: {
		displayName: "T Gearbox",
		description: "Splits rotation three ways. The opposite sides turn opposite ways",
		search: {
			partialAliases: ["gear", "transmission", "bevel", "split", "tee"],
		},

		logic,
	},
	gearboxcross: {
		displayName: "Cross Gearbox",
		description: "Links rotation on all four sides. Opposite sides turn opposite ways",
		search: {
			partialAliases: ["gear", "transmission", "bevel", "split", "four"],
		},

		logic,
	},
};

export const GearboxBlocks = BlockCreation.arrayFromObject(list);
