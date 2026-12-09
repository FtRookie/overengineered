import { Objects } from "engine/shared/fixes/Objects";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { memoryCellPonder } from "shared/blocks/blocks/LogicMemoryBlock";
import { BlockManager } from "shared/building/BlockManager";
import type { RideToBuildModeSlotScheduler } from "client/modes/ride/RideToBuildModeSlotScheduler";
import type { AllInputKeysToObject, BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	stateful: true,
	inputOrder: ["set", "value", "defaultValue", "reset"],
	input: {
		set: {
			displayName: "Set",
			types: {
				bool: {
					config: false,
				},
			},
		},
		value: {
			displayName: "Value",
			types: BlockConfigDefinitions.any,
			group: "1",
		},
		defaultValue: {
			displayName: "Default value",
			types: BlockConfigDefinitions.any,
			group: "1",
			connectorHidden: true,
		},
		reset: {
			displayName: "Reset",
			tooltip: "Reset the value to the default one",
			types: BlockConfigDefinitions.bool,
			configHidden: true,
		},
	},
	output: {
		result: {
			displayName: "Result",
			types: Objects.keys(BlockConfigDefinitions.any),
			group: "1",
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as NonVolatileMemoryBlockLogic };
@injectable
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs, @inject s: RideToBuildModeSlotScheduler) {
		super(definition, block);

		// get
		let storedValue = (
			BlockManager.manager.customData.get(block.instance!) as { storedValue?: unknown } | undefined
		)?.storedValue as BlockLogicTypes.TypeListOfType<typeof definition.input.value.types>;

		let dataType = (
			BlockManager.manager.customData.get(block.instance!) as
				{ dataType?: BlockLogicTypes.IdListOfType<typeof definition.input.value.types> | undefined } | undefined
		)?.dataType;

		// scheule a function to be executed after build mode load
		s.schedule((building, plot) => {
			building.updateCustomData({
				plot,
				datas: [
					{
						block: block.instance!,
						data: {
							...(BlockManager.manager.customData.get(block.instance!) ?? {}),
							storedValue,
							dataType,
						},
					},
				],
			});
		});

		let defaults: AllInputKeysToObject<(typeof definition)["input"], "defaultValue"> | undefined;
		this.onkFirstInputs(["defaultValue"], (inputs) => {
			defaults = inputs;
			this.output.result.set(inputs.defaultValueType, inputs.defaultValue);
		});

		this.onkFirstInputs([], () => {
			if (dataType !== undefined) this.output.result.set(dataType, storedValue);
		});
		this.onk(["value", "set"], ({ value, valueType, set }) => {
			if (!set) return;
			dataType = valueType;
			this.output.result.set(valueType, (storedValue = value));
		});

		this.onk(["reset"], ({ reset, resetChanged }) => {
			if (!defaults || !resetChanged || !reset) return;
			this.output.result.set(defaults.defaultValueType, defaults.defaultValue);
		});
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Storing a value");
	{
		article.addHeader("Set and Value");
		article.addBody("While Set is on, the cell stores Value and Result follows it as it changes.");
		article.addBody("When Set turns off, Result keeps the last value it stored.");
		article.addBody("Value needs a wire or a configured value, or Set stores nothing.");
	}
	article.addPage("What is saved");
	{
		article.addHeader("Kept after the ride");
		article.addBody(
			"When you go back to build mode, the last value stored with Set is saved into the block, so saving your build keeps it too.",
		);
		article.addBody(
			"The next ride starts with Result at that saved value. Until something has been saved, it starts at Default value.",
		);
		article.addBody(
			"Reset puts Result back to Default value once, in the logic tick it turns on. It does not change the saved value.",
		);
	}
});

export const NonVolatileMemoryBlock = {
	...BlockCreation.defaults,
	id: "nonvolatilememory",
	displayName: "Non-Volatile Memory Cell",
	description: "Saves the given value. This value will be available even in new sessions and after mode switching.",
	page,
	ponder: memoryCellPonder("nonvolatilememory", "Non-Volatile Memory Cell", (p, show, held) =>
		p
			.step(6, (s) => {
				s.text(
					`Back in build mode, the last value stored with Set, ${held}, is saved into the block. Reset does not change it`,
					new Vector2(0.5, 0.2),
				);
				show(s, undefined);
			})
			.step(6, (s) => {
				s.text(
					`The next ride starts with Result at the saved ${held}, not at Default value`,
					new Vector2(0.5, 0.2),
				);
				show(s, held);
			}),
	),

	logic: { definition, ctor: Logic },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("DoubleGenericLogicBlockPrefab", "NVMC"),
		category: () => BlockCreation.Categories.memory,
	},
	search: {
		partialAliases: ["nvmc", "memory", "nonvolatile"],
	},
	limit: 128,
} as const satisfies BlockBuilder;
