import { Instances } from "engine/shared/fixes/Instances";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuildersWithoutIdAndDefaults } from "shared/blocks/Block";

const definition = {
	input: {
		length: {
			displayName: "Length",
			types: {
				number: {
					config: 15,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 50,
					},
				},
			},
		},
		thickness: {
			displayName: "Thickness",
			types: {
				number: {
					config: 0.1,
					clamp: {
						showAsSlider: true,
						min: 0.01,
						max: 10,
					},
				},
			},
		},
		color: {
			displayName: "Color",
			tooltip: "Rope cannot take Color3, finds the closest BrickColor",
			types: {
				color: {
					config: new BrickColor("Dark taupe").Color,
				},
			},
			connectorHidden: true,
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type RopeModel = BlockModel & {
	readonly RopeSide: BasePart & {
		readonly RopeConstraint: RopeConstraint;
	};
};

export type { Logic as RopeBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, RopeModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const ropeConstraint = this.instance.RopeSide.RopeConstraint;
		this.on(({ length, thickness, color }) => {
			ropeConstraint.Length = length;
			ropeConstraint.Thickness = thickness;
			ropeConstraint.Color = new BrickColor(color);
		});
	}
}

const immediate = BlockCreation.immediate(definition, (block: RopeModel, config) => {
	Instances.waitForChild(block, "RopeSide", "RopeConstraint");

	const rope = block.RopeSide.RopeConstraint;
	rope.Thickness = BlockCreation.defaultIfWiredUnset(
		config?.thickness,
		definition.input.thickness.types.number.config,
	);
	rope.Color = new BrickColor(
		BlockCreation.defaultIfWiredUnset(config?.color, definition.input.color.types.color.config),
	);
});

const page = BlockCreation.page(
	(article) => {
		article.addPage("The rope");
		{
			article.addHeader("Length");
			article.addBody(
				`<b>Length</b> is how long the rope is, in studs, up to ${definition.input.length.types.number.clamp.max}. Its two ends can come closer together, but never further apart than that. It can be wired and changed in ride mode.`,
			);
			article.addBody(
				"<b>Thickness</b> and <b>Color</b> only change how the rope looks. A rope can only use the colors in Roblox's fixed BrickColor list, so <b>Color</b> changes to the closest color in that list.",
			);
		}
	},
	{ family: "Ropes" },
);

const list: BlockBuildersWithoutIdAndDefaults = {
	rope: {
		lagWeight: 1,
		displayName: "Rope",
		description: "A very VERY robust rope",
		page,
		limitFamily: "rope",
		logic: { definition, ctor: Logic, immediate },
	},
	baselessrope: {
		lagWeight: 1,
		displayName: "Baseless Rope",
		description: "A very VERY robust rope, except without a base",
		page,
		limitFamily: "rope",
		logic: { definition, ctor: Logic, immediate },
	},
};
export const RopeBlocks = BlockCreation.arrayFromObject(list);
