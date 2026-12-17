import { Players, RunService } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { PerspectiveService } from "shared/PerspectiveService";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";
import type { DistanceUnit, RadialUnit } from "shared/data/GameDefinitions";

const definition = {
	outputOrder: ["linear", "angular"],
	input: {
		ulinear: {
			displayName: "Distance Unit",
			types: {
				enum: {
					config: "studs",
					elementOrder: ["studs", "meters"],
					elements: {
						studs: { displayName: "Studs", tooltip: "The default unit of Roblox" },
						meters: { displayName: "Meters", tooltip: "The standard metric unit of length" },
						feet: { displayName: "Feet", tooltip: "About a third of a meter" },
						miles: { displayName: "Miles", tooltip: "5280 feet" },
					},
				},
			},
			connectorHidden: true,
		},
		uradial: {
			displayName: "Radial Unit",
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
		linear: {
			displayName: "Offset",
			unit: "Studs, relative",
			types: ["vector3"],
		},
		angular: {
			displayName: "Angular offset",
			unit: "Radians, relative",
			types: ["vector3"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as OwnerLocatorBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		// both units are config-only, so resolve the multipliers once instead of re-reading them every tick
		let linearMul = GameDefinitions.STUDS_TO.studs;
		let radialMul = GameDefinitions.RADIANS_TO.radian;
		this.onkFirstInputs(
			["ulinear"],
			({ ulinear }) => (linearMul = GameDefinitions.STUDS_TO[ulinear as DistanceUnit]),
		);
		this.onkFirstInputs(
			["uradial"],
			({ uradial }) => (radialMul = GameDefinitions.RADIANS_TO[uradial as RadialUnit]),
		);
		const applyLinear = (v: number) => v * linearMul;
		const applyRadial = (v: number) => v * radialMul;

		this.event.subscribe(RunService.PostSimulation, () => {
			if (!this.instance.PrimaryPart) return;

			const playerPart = PerspectiveService.rootOf(Players.LocalPlayer);
			if (!playerPart) return;

			const localPosition = this.instance
				.GetPivot()
				.mul(CFrame.Angles(-math.pi / 2, 0, math.pi / 2))
				.PointToObjectSpace(playerPart.Position);

			const xa = Vector3.yAxis.Angle(localPosition.mul(new Vector3(0, 1, 1)), Vector3.xAxis);
			const ya = Vector3.zAxis.Angle(localPosition.mul(new Vector3(1, 0, 1)), Vector3.yAxis);
			const za = Vector3.xAxis.Angle(localPosition.mul(new Vector3(1, 1, 0)), Vector3.zAxis);
			const comb = new Vector3(xa, ya, za);

			this.output.angular.set("vector3", comb.apply(applyRadial));
			this.output.linear.set("vector3", localPosition.apply(applyLinear));
		});
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Owner Locator");
	{
		article.addHeader("Where you are from the block");
		article.addBody(
			"<b>Offset</b> is where your character is, measured from the block along the block's own axes. It changes when the block turns, even if you stand still.",
		);
		article.addBody(
			"<b>Angular offset</b> gives, for each axis, the angle around that axis from the block to your character, from -180 to 180 degrees (-π to π radians).",
		);
		article.addBody(
			`<b>Distance Unit</b> and <b>Radial Unit</b> pick the units. One stud is ${GameDefinitions.STUDS_TO_METERS} meters.`,
		);
		article.addBody(
			"It always tracks the owner of the build, never other players. While you have no character, the outputs keep their last values.",
		);
	}
});

export const OwnerLocatorBlock = {
	...BlockCreation.defaults,
	id: "ownerlocator",
	displayName: "Owner Locator",
	description: "IT WILL FIND YOU",
	page,

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
