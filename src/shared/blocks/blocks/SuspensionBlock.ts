import { Instances } from "engine/shared/fixes/Instances";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import { BuildingManager } from "shared/building/BuildingManager";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: ["damping", "stiffness", "free_length", "max_force", "constraint", "color"],
	input: {
		damping: {
			displayName: "Damping",
			types: {
				number: {
					config: 150,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 100_000,
						step: 0.01,
					},
				},
			},
		},
		stiffness: {
			displayName: "Stiffness",
			types: {
				number: {
					config: 5_000,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 100_000,
						step: 0.01,
					},
				},
			},
		},
		free_length: {
			displayName: "Free Length",
			types: {
				number: {
					config: 2,
					clamp: {
						showAsSlider: true,
						min: 0.1,
						max: 10,
						step: 0.01,
					},
				},
			},
		},
		max_force: {
			displayName: "Force",
			types: {
				number: {
					config: 25_000,
					clamp: {
						showAsSlider: true,
						min: 1,
						max: 800000,
					},
				},
			},
		},
		constraint: {
			displayName: "Constraint",
			types: {
				enum: {
					config: "linear",
					elementOrder: ["linear", "flexible"],
					elements: {
						linear: { displayName: "Linear", tooltip: "Can only along the Y-axis" },
						flexible: { displayName: "Flexible", tooltip: "Can bend in any direction" },
					},
				},
			},
			connectorHidden: true,
		},
		color: {
			displayName: "Color",
			tooltip: "Spring cannot take Color3, finds the closest BrickColor",
			types: {
				color: {
					config: new BrickColor("Smoky grey").Color,
				},
			},
			connectorHidden: true,
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type SuspensionModel = BlockModel & {
	readonly SpringSide: BasePart & {
		readonly SpringConstraint: SpringConstraint;
		readonly PrismaticConstraint: PrismaticConstraint;
	};
};

const coilRadius = (blockScale: Vector3) => math.min(blockScale.X, blockScale.Z) * 0.6; // the asset's Radius

const lookType = t.interface({
	block: t.instance("Model").nominal("blockModel"),
	color: t.color,
	radius: t.numberWithBounds(0, BuildingManager.MaxScale),
	thickness: t.numberWithBounds(0, BuildingManager.MaxScale),
});

const events = {
	look: new BlockSynchronizer("b_spring_look", lookType, ({ block, color, radius, thickness }) => {
		const spring = block.FindFirstChild("SpringSide")?.FindFirstChild("SpringConstraint");
		if (!spring?.IsA("SpringConstraint")) return;

		spring.Color = new BrickColor(color);
		spring.Radius = radius;
		spring.Thickness = thickness;
	}),
} as const;

export type { Logic as SuspensionBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, SuspensionModel> {
	static readonly events = events;

	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const springSide = this.instance.SpringSide;
		if (!springSide) return;
		const spring = springSide.SpringConstraint;

		const blockScale = BlockManager.manager.scale.get(block.instance) ?? Vector3.one;
		const scale = math.max(blockScale.X * blockScale.Y * blockScale.Z, 1);

		const radius = coilRadius(blockScale);
		const thickness = spring.Thickness * blockScale.findMin();

		this.onkFirstInputs(["constraint", "color"], ({ constraint, color }) => {
			events.look.sendOrBurn({ block: this.instance, color, radius, thickness }, this);
			springSide.PrismaticConstraint.Enabled = constraint === "linear";
		});
		this.onk(
			["max_force", "damping", "stiffness", "free_length"],
			({ max_force, damping, stiffness, free_length }) => {
				const len = free_length * blockScale.Y;
				spring.MaxForce = max_force * scale;
				spring.Damping = damping * scale;
				spring.Stiffness = stiffness * scale;
				spring.FreeLength = len;
				spring.MaxLength = len * 2;
				spring.MinLength = len * 0.1;
			},
		);
	}
}

const immediate = BlockCreation.immediate(definition, (block: SuspensionModel, config) => {
	Instances.waitForChild(block, "SpringSide", "SpringConstraint");
	const blockScale = BlockManager.manager.scale.get(block) ?? Vector3.one;

	events.look.send({
		block,
		color: BlockCreation.defaultIfWiredUnset(config?.color, definition.input.color.types.color.config),
		radius: coilRadius(blockScale),
		thickness: block.SpringSide.SpringConstraint.Thickness,
	});
});

const page = BlockCreation.page((article) => {
	article.addPage("The spring");
	{
		article.addHeader("Length");
		article.addBody(
			"<b>Free Length</b> is the spring's resting length in studs. It stretches to at most twice that, and compresses down to a tenth of it.",
		);
		article.addHeader("Strength");
		article.addBody("<b>Stiffness</b> sets how hard the spring pushes back when it is squeezed or stretched.");
		article.addBody("<b>Damping</b> slows the spring's movement, so it bounces less.");
		article.addBody("<b>Force</b> is the most force the spring can apply.");
		article.addBody(
			"Scaling the block up multiplies Stiffness, Damping and Force by how much its volume grew. Scaling it down does not lower them. Free Length follows the block's height scale.",
		);
	}
	article.addPage("Settings");
	{
		article.addHeader("Constraint and Color");
		article.addBody(
			"<b>Constraint</b>: Linear keeps the spring moving straight along its length. Flexible lets it bend in any direction.",
		);
		article.addBody("<b>Color</b> is rounded to the nearest BrickColor.");
	}
});

export const SuspensionBlock = {
	...BlockCreation.defaults,
	id: "suspensionblock",
	lagWeight: 1,
	displayName: "Suspension",
	description: "Sus pension spring",
	page,

	search: {
		aliases: ["sus", "spring"],
		partialAliases: ["coil"],
	},

	logic: { definition, ctor: Logic, events, immediate },
} as const satisfies BlockBuilder;
