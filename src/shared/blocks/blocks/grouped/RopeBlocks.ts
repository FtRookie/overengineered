import { Instances } from "engine/shared/fixes/Instances";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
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
						max: 200,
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

const lengthClamp = definition.input.length.types.number.clamp;
const thicknessClamp = definition.input.thickness.types.number.clamp;
const ropeType = t.interface({
	block: t.instance("Model").nominal("blockModel"),
	thickness: t.numberWithBounds(thicknessClamp.min, thicknessClamp.max),
	color: t.color,
	/** Only from the logic in ride mode; the build mode rope keeps the model's own */
	length: t.numberWithBounds(lengthClamp.min, lengthClamp.max).orUndefined(),
});

type RopeLook = t.Infer<typeof ropeType>;

const showLook = ({ block, thickness, color, length }: RopeLook) => {
	const rope = block.FindFirstChild("RopeSide")?.FindFirstChild("RopeConstraint");
	if (!rope?.IsA("RopeConstraint")) return;

	rope.Thickness = thickness;
	rope.Color = new BrickColor(color);
	if (length !== undefined) rope.Length = length;
};

const events = {
	look: new BlockSynchronizer("b_rope_look", ropeType, showLook),
} as const;

/** Minimum seconds between sends; a wired Length can change every tick */
const sendInterval = 0.1;

export type { Logic as RopeBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, RopeModel> {
	static readonly events = events;

	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		let pending: RopeLook | undefined;
		let lastSend = -math.huge;
		const send = () => {
			if (!pending || !this.isEnabled()) return;

			lastSend = time();
			events.look.sendOrBurn(pending, this);
			pending = undefined;
		};

		this.on(({ length, thickness, color }) => {
			// NaN passes the input's clamp and would burn the block
			if (length !== length || thickness !== thickness) return;

			const look = { block: this.instance, thickness, color, length };
			showLook(look);

			// the latest look waits out the interval rather than being dropped
			const waiting = pending !== undefined;
			pending = look;
			const waitSeconds = lastSend + sendInterval - time();
			if (waitSeconds <= 0) send();
			else if (!waiting) task.delay(waitSeconds, send);
		});
	}
}

const immediate = BlockCreation.immediate(definition, (block: RopeModel, config) => {
	Instances.waitForChild(block, "RopeSide", "RopeConstraint");

	events.look.send({
		block,
		thickness: BlockCreation.defaultIfWiredUnset(config?.thickness, definition.input.thickness.types.number.config),
		color: BlockCreation.defaultIfWiredUnset(config?.color, definition.input.color.types.color.config),
		length: undefined,
	});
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
		logic: { definition, ctor: Logic, events, immediate },
	},
	baselessrope: {
		lagWeight: 1,
		displayName: "Baseless Rope",
		description: "A very VERY robust rope, except without a base",
		page,
		limitFamily: "rope",
		logic: { definition, ctor: Logic, events, immediate },
	},
};
export const RopeBlocks = BlockCreation.arrayFromObject(list);
