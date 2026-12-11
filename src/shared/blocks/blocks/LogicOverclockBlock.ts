import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { SharedMachine } from "shared/blockLogic/SharedMachine";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: ["type", "multiplier"],
	input: {
		type: {
			displayName: "Type",
			connectorHidden: true,
			types: {
				enum: {
					config: "speedup",
					elementOrder: ["speedup", "slowdown"],
					elements: {
						speedup: { displayName: "Speedup" },
						slowdown: { displayName: "Slowdown" },
					},
				},
			},
		},
		multiplier: {
			displayName: "Multiplier",
			types: {
				number: {
					config: 1,
					clamp: {
						showAsSlider: false,
						min: 1,
						max: 1000000,
						step: 1,
					},
				},
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as LogicOverclockBlockLogic };
@injectable
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs, @inject machine: SharedMachine) {
		super(definition, block);

		let overclockType: "speedup" | "slowdown" = "speedup";
		this.onkFirstInputs(["type"], ({ type: t }) => (overclockType = t as "speedup" | "slowdown"));
		this.onk(["multiplier"], ({ multiplier }) => {
			machine.runner.overclock.set({ type: overclockType, multiplier });
		});
	}
}

const page = BlockCreation.page(
	(article) => {
		article.addPage("Logic speed");
		{
			article.addHeader("Faster or slower logic");
			article.addBody(
				"A logic tick normally happens once every frame. This block changes that for your whole build.",
			);
			article.addBody(
				"<b>Speedup</b> runs <b>Multiplier</b> logic ticks every frame. <b>Slowdown</b> runs 1 logic tick every <b>Multiplier</b> frames.",
			);
			article.addBody(
				"<b>Multiplier</b> is kept between 1 and 1,000,000. At 1, logic runs at normal speed. Use a whole number: a wired value is not rounded.",
			);
		}
		article.addPage("What it changes");
		{
			article.addHeader("Ticks and seconds");
			article.addBody(
				"Anything counted in logic ticks runs faster with <b>Speedup</b> and slower with <b>Slowdown</b>. For example, a Delay Block or Impulse Generator set to ticks.",
			);
			article.addBody("When those blocks are set to seconds, their timing keeps its real length.");
			article.addHeader("Setting it up");
			article.addBody(
				"<b>Type</b> is set with the Configuring tool. <b>Multiplier</b> can be wired to change the speed in ride mode. You can place only 1 Logic overclock in a build.",
			);
		}
	},
	{ related: ["delayblock", "impulsegenerator"] },
);

export const LogicOverclockBlock = {
	...BlockCreation.defaults,
	id: "logicoverclock",
	displayName: "Logic overclock",
	description: "Speeds up or slows down the logic processing",
	page,
	limit: 1,

	logic: { definition, ctor: Logic },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("DoubleGenericLogicBlockPrefab", "OVER"),
		category: () => BlockCreation.Categories.other,
	},
} as const satisfies BlockBuilder;
