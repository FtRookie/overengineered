import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	input: {
		input: {
			displayName: "Input",
			types: {
				number: {
					config: 0,
					clamp: {
						showAsSlider: false,
						min: -1000,
						max: 1000,
					},
					control: {
						config: {
							enabled: true,
							startValue: 0,
							mode: {
								type: "smooth",
								instant: {
									mode: "onRelease",
								},
								smooth: {
									speed: 20,
									mode: "stopOnRelease",
								},
							},
							keys: [
								{ key: "W", value: 100 },
								{ key: "S", value: 0 },
							],
						},
					},
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		value: {
			displayName: "Output",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as ControllerBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);
		this.onRecalcInputs(({ input, inputType }) => this.output.value.set(inputType, input));
	}
}

const control = definition.input.input.types.number.control.config;
const [upKey, downKey] = control.keys;

const page = BlockCreation.page(
	(article) => {
		article.addPage("Controller");
		{
			article.addHeader("A number set by keys");
			article.addBody(
				"<b>Output</b> gives a number that you change with keys in ride mode. Each key in <b>Input</b> has a value, and pressing it sends the number toward that value.",
			);
			article.addBody(
				`By default, ${upKey.key} sends it toward ${upKey.value} and ${downKey.key} toward ${downKey.value}, starting from ${control.startValue}. Input can only be set by keys, not wired.`,
			);
		}
		article.addPage("Smooth and instant");
		{
			article.addHeader("How the number moves");
			article.addBody(
				`In smooth mode the number changes by <b>Speed</b> each second until it reaches the key's value. Speed is ${control.mode.smooth.speed} by default. At a Speed of 0, pressing a key does not move the number.`,
			);
			article.addBody("In instant mode the number jumps to the key's value as soon as you press it.");
			article.addBody(
				"The mode also decides what happens when you let go of the key or press it again. The number can stop where it is, go back to the start value, or do nothing. A double press means pressing the same key a second time, at any later moment. It does not have to be quick.",
			);
		}
		article.addPage("Seat and touch");
		{
			article.addHeader("When the keys work");
			article.addBody(
				"If your build has a Driver seat, the keys stop working once you leave the seat, and work again when you sit back in it.",
			);
			article.addBody(
				"On a touch device, a button for each key appears on screen in ride mode. Blocks that use the same key share one button.",
			);
		}
	},
	{ related: ["vehicleseat"] },
);

export const ControllerBlock = {
	...BlockCreation.defaults,
	id: "controller",
	displayName: "Controller",
	description: "Like a rocket, but without the rocket. Controls your stuff through logic.",
	page,

	logic: { definition, ctor: Logic },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("ConstLogicBlockPrefab", "CONTROLLER"),
		category: () => BlockCreation.Categories.sensor,
	},
} as const satisfies BlockBuilder;
