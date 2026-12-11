import { Players, RunService } from "@rbxts/services";
import { t } from "engine/shared/t";
import { BlockLogic, CalculatableBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockLogicValueResults } from "shared/blockLogic/BlockLogicValueStorage";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type {
	AllInputKeysToObject,
	AllOutputKeysToObject,
	BlockLogicArgs,
	BlockLogicFullBothDefinitions,
	BlockLogicInputDef,
	BlockLogicOutputDef,
	BlockLogicOutputDefs,
	BlockLogicTickContext,
	InstanceBlockLogicArgs,
} from "shared/blockLogic/BlockLogic";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { LogicValueStorageContainer } from "shared/blockLogic/BlockLogicValueStorage";
import type { BlockBuilder, BlockCategoryPath, BlockModelSource } from "shared/blocks/Block";

const autoModel = (prefab: BlockCreation.Model.PrefabName, text: string, category: BlockCategoryPath) => {
	return {
		model: BlockCreation.Model.fAutoCreated(prefab, text),
		category: () => category,
	} satisfies BlockModelSource;
};
const defs = {
	bool1_bool: {
		input: {
			value: {
				displayName: "Value",
				types: BlockConfigDefinitions.bool,
			},
		},
		output: {
			result: {
				displayName: "Result",
				types: ["bool"],
			},
		},
	},
	bool2_bool: {
		inputOrder: ["value1", "value2"],
		input: {
			value1: {
				displayName: "Value 1",
				types: BlockConfigDefinitions.bool,
			},
			value2: {
				displayName: "Value 2",
				types: BlockConfigDefinitions.bool,
			},
		},
		output: {
			result: {
				displayName: "Result",
				types: ["bool"],
			},
		},
	},
} as const satisfies { readonly [k in string]: BlockLogicFullBothDefinitions };

namespace And {
	const definition = defs.bool2_bool;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			const value1cache = this.initializeRecalcInputCache("value1");
			const value2cache = this.initializeRecalcInputCache("value2");

			this.onkRecalcInputs(
				[],
				() => {
					const value1 = value1cache.tryGet();
					const value2 = value2cache.tryGet();

					if (value1 === false || value2 === false) {
						return this.output.result.set("bool", false);
					}

					if (value1 === undefined || value2 === undefined) {
						return this.output.result.unset();
					}

					this.output.result.set("bool", value1 && value2);
				},
				(result) => {
					if (result !== BlockLogicValueResults.availableLater) return;
					this.output.result.unset();
				},
			);
		}
	}

	export const block = {
		...BlockCreation.defaults,
		id: "and",
		displayName: "AND Gate",
		description: "Returns true when both inputs are true",
		search: { aliases: ["&"] },
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "AND", BlockCreation.Categories.bool),

		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}

namespace Or {
	const definition = defs.bool2_bool;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			const value1cache = this.initializeRecalcInputCache("value1");
			const value2cache = this.initializeRecalcInputCache("value2");

			this.onkRecalcInputs(
				[],
				() => {
					const value1 = value1cache.tryGet();
					const value2 = value2cache.tryGet();

					if (value1 === true || value2 === true) {
						return this.output.result.set("bool", true);
					}

					if (value1 === undefined || value2 === undefined) {
						return this.output.result.unset();
					}

					this.output.result.set("bool", value1 || value2);
				},
				(result) => {
					if (result !== BlockLogicValueResults.availableLater) return;
					this.output.result.unset();
				},
			);
		}
	}

	export const block = {
		...BlockCreation.defaults,
		id: "or",
		displayName: "OR Gate",
		description: "Returns true when either input is true",
		search: { aliases: ["|"] },
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "OR", BlockCreation.Categories.bool),

		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}

namespace Nand {
	const definition = defs.bool2_bool;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			const value1cache = this.initializeRecalcInputCache("value1");
			const value2cache = this.initializeRecalcInputCache("value2");

			this.onkRecalcInputs(
				[],
				() => {
					const value1 = value1cache.tryGet();
					const value2 = value2cache.tryGet();

					if (value1 === false || value2 === false) {
						return this.output.result.set("bool", true);
					}

					if (value1 === undefined || value2 === undefined) {
						return this.output.result.unset();
					}

					this.output.result.set("bool", !(value1 && value2));
				},
				(result) => {
					if (result !== BlockLogicValueResults.availableLater) return;
					this.output.result.unset();
				},
			);
		}
	}

	export const block = {
		...BlockCreation.defaults,
		id: "nand",
		displayName: "NAND Gate",
		description: "Returns true while any input is false",
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "NAND", BlockCreation.Categories.bool),

		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}

namespace Nor {
	const definition = defs.bool2_bool;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			const value1cache = this.initializeRecalcInputCache("value1");
			const value2cache = this.initializeRecalcInputCache("value2");

			this.onkRecalcInputs(
				[],
				() => {
					const value1 = value1cache.tryGet();
					const value2 = value2cache.tryGet();

					if (value1 === true || value2 === true) {
						return this.output.result.set("bool", false);
					}

					if (value1 === undefined || value2 === undefined) {
						return this.output.result.unset();
					}

					this.output.result.set("bool", !(value1 || value2));
				},
				(result) => {
					if (result !== BlockLogicValueResults.availableLater) return;
					this.output.result.unset();
				},
			);
		}
	}

	export const block = {
		...BlockCreation.defaults,
		id: "nor",
		displayName: "NOR Gate",
		description: "Returns true when none of the inputs are true",
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "NOR", BlockCreation.Categories.bool),

		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}

namespace Imply {
	const definition = defs.bool2_bool;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			const value1cache = this.initializeRecalcInputCache("value1");
			const value2cache = this.initializeRecalcInputCache("value2");

			this.onkRecalcInputs(
				[],
				() => {
					const value1 = value1cache.tryGet();
					const value2 = value2cache.tryGet();

					if (value1 === false || value2 === true) {
						return this.output.result.set("bool", true);
					}

					if (value1 === undefined || value2 === undefined) {
						return this.output.result.unset();
					}

					this.output.result.set("bool", false);
				},
				(result) => {
					if (result !== BlockLogicValueResults.availableLater) return;
					this.output.result.unset();
				},
			);
		}
	}

	export const block = {
		...BlockCreation.defaults,
		id: "imply",
		displayName: "IMPLY Gate",
		description: "Returns false only when Value 1 is true and Value 2 is false",
		search: { aliases: ["->", "implication"] },
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "IMPLY", BlockCreation.Categories.bool),

		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}

namespace Nimply {
	const definition = defs.bool2_bool;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			const value1cache = this.initializeRecalcInputCache("value1");
			const value2cache = this.initializeRecalcInputCache("value2");

			this.onkRecalcInputs(
				[],
				() => {
					const value1 = value1cache.tryGet();
					const value2 = value2cache.tryGet();

					if (value1 === false || value2 === true) {
						return this.output.result.set("bool", false);
					}

					if (value1 === undefined || value2 === undefined) {
						return this.output.result.unset();
					}

					this.output.result.set("bool", true);
				},
				(result) => {
					if (result !== BlockLogicValueResults.availableLater) return;
					this.output.result.unset();
				},
			);
		}
	}

	export const block = {
		...BlockCreation.defaults,
		id: "nimply",
		displayName: "NIMPLY Gate",
		description: "Returns true only when Value 1 is true and Value 2 is false",
		search: { aliases: ["abjunction"] },
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "NIMPLY", BlockCreation.Categories.bool),

		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}

namespace Xor {
	const definition = defs.bool2_bool;

	class Logic extends CalculatableBlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);
		}

		protected override calculate(
			{ value1, value2 }: AllInputKeysToObject<(typeof definition)["input"]>,
			ctx: BlockLogicTickContext,
		): AllOutputKeysToObject<(typeof definition)["output"]> | BlockLogicValueResults {
			return { result: { type: "bool", value: value1 !== value2 } };
		}
	}

	export const block = {
		...BlockCreation.defaults,
		id: "xor",
		displayName: "XOR Gate",
		description: "Returns true when only one of the inputs is true",
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "XOR", BlockCreation.Categories.bool),

		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}

namespace Xnor {
	const definition = defs.bool2_bool;

	class Logic extends CalculatableBlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);
		}

		protected override calculate(
			{ value1, value2 }: AllInputKeysToObject<(typeof definition)["input"]>,
			ctx: BlockLogicTickContext,
		): AllOutputKeysToObject<(typeof definition)["output"]> | BlockLogicValueResults {
			return { result: { type: "bool", value: !(value1 !== value2) } };
		}
	}

	export const block = {
		...BlockCreation.defaults,
		id: "xnor",
		displayName: "XNOR Gate",
		description: "Returns true when both of the inputs are the same",
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "XNOR", BlockCreation.Categories.bool),

		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}

namespace Not {
	const definition = defs.bool1_bool;

	class Logic extends CalculatableBlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);
		}

		protected override calculate(
			{ value }: AllInputKeysToObject<(typeof definition)["input"]>,
			ctx: BlockLogicTickContext,
		): AllOutputKeysToObject<(typeof definition)["output"]> | BlockLogicValueResults {
			return { result: { type: "bool", value: !value } };
		}
	}

	export const block = {
		...BlockCreation.defaults,
		id: "not",
		displayName: "NOT Gate",
		description: "Returns true when input is false, and vice versa",
		search: { aliases: ["!"] },
		modelSource: autoModel("GenericLogicBlockPrefab", "NOT", BlockCreation.Categories.bool),

		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}

namespace Mux {
	const definitionMuxSmall = {
		inputOrder: ["value", "falsevalue", "truevalue"] as const,
		input: {
			value: {
				displayName: "State/Index",
				types: {
					number: {
						config: 0,
					},
					byte: {
						config: 0,
					},
					bool: {
						config: false,
					},
				},
			},
			truevalue: {
				displayName: "True Input",
				types: BlockConfigDefinitions.any,
				group: "1",
			},
			falsevalue: {
				displayName: "False Input",
				types: BlockConfigDefinitions.any,
				group: "1",
			},
		},
		output: {
			result: {
				displayName: "Output",
				types: asMap(BlockConfigDefinitions.any).keys(),
				group: "1",
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	const definitionMuxBig = {
		inputOrder: ["value", "value1", "value2", "value3", "value4", "value5", "value6", "value7", "value8"] as const,
		input: {
			value: {
				displayName: "State/Index",
				types: {
					number: {
						config: 0,
					},
					byte: {
						config: 0,
					},
					bool: {
						config: false,
					},
				},
			},
			value1: {
				displayName: "Input 1",
				types: BlockConfigDefinitions.any,
				group: "1",
			},
			value2: {
				displayName: "Input 2",
				types: BlockConfigDefinitions.any,
				group: "1",
			},
			value3: {
				displayName: "Input 3",
				types: BlockConfigDefinitions.any,
				group: "1",
			},
			value4: {
				displayName: "Input 4",
				types: BlockConfigDefinitions.any,
				group: "1",
			},
			value5: {
				displayName: "Input 5",
				types: BlockConfigDefinitions.any,
				group: "1",
			},
			value6: {
				displayName: "Input 6",
				types: BlockConfigDefinitions.any,
				group: "1",
			},
			value7: {
				displayName: "Input 7",
				types: BlockConfigDefinitions.any,
				group: "1",
			},
			value8: {
				displayName: "Input 8",
				types: BlockConfigDefinitions.any,
				group: "1",
			},
		},
		output: {
			result: {
				displayName: "Output",
				types: asMap(BlockConfigDefinitions.any).keys(),
				group: "1",
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	const activeColor = Color3.fromRGB(0, 255, 255);
	// const activeColor = Color3.fromRGB(0, 255, 0);
	const baseColor = Color3.fromRGB(59, 59, 59);
	const neonMaterial = Enum.Material.Neon;
	const baseMaterial = Enum.Material.Glass;

	const update = ({ block, lamps, index, color, sender, locallyEnabled }: UpdateData) => {
		if (sender === Players.LocalPlayer && !locallyEnabled) return;
		if (!lamps) return;

		for (let i = 0; i < lamps.size(); i++) {
			const part = lamps[i];
			// the sender names the parts, so only the block's own are recoloured
			if (!part.IsDescendantOf(block)) continue;

			if (i === index) {
				part.Color = color;
				part.Material = neonMaterial;
				continue;
			}

			part.Color = baseColor;
			part.Material = baseMaterial;
		}
	};

	const updateEventType = t.interface({
		sender: t.instance("Player"),
		block: t.instance("Model").nominal("blockModel").as<BlockModel>(),
		lamps: t.array(t.instance("BasePart")),
		index: t.number,
		color: t.color,
		locallyEnabled: t.boolean,
	});
	type UpdateData = t.Infer<typeof updateEventType>;

	const events = {
		update: new BlockSynchronizer("mux_lamp_update", updateEventType, update),
	} as const;

	type MuxLamp = BasePart & {
		lamp: BasePart;
	};

	const muxValue = (
		result: LogicValueStorageContainer<BlockLogicTypes.IdListOfType<typeof BlockConfigDefinitions.any>>,
		index: number,
		values: [unknown, type: string | undefined][],
	) => {
		const len = values.size();
		if (len === 0) return;
		index = math.clamp(index, 0, len - 1);

		//set value
		if (!values[index]) {
			result.unset();
			return;
		}

		const [v, t] = values[index];
		if (v === undefined || t === undefined) {
			result.unset();
			return;
		}

		result.set(t as never, v as never);
	};

	type MuxDefinitionTypes = typeof definitionMuxBig;
	class LogicMux extends BlockLogic<MuxDefinitionTypes> {
		constructor(def: typeof definitionMuxBig, block: BlockLogicArgs, playerSettings?: PlayerDataStorage) {
			super(def, block);

			const allMuxLampInstances = this.instance?.FindFirstChild("Leds") as
				(Folder & Record<`${number}`, MuxLamp>) | undefined;
			if (!allMuxLampInstances) {
				this.disableAndBurn();
				return;
			}

			const muxLamps: BasePart[] = [];
			allMuxLampInstances.GetChildren().forEach((v) => {
				const i = tonumber(v.Name)!;
				muxLamps[i] = (v as MuxLamp).lamp;
			});
			const inp: [string, `${string}Type`][] = [];
			for (const k of this.definition.inputOrder) {
				if (k === "value") continue;
				inp.push([k, `${k}Type`]);
			}

			this.onkRecalcInputsAny(this.definition.inputOrder, (inputs) => {
				if (inputs.value === undefined) return;
				let value = inputs.value;
				if (inputs.valueType === "bool") value = value ? 1 : 0;
				else value = math.floor(value as number);

				//set color
				// LocalPlayer is nil on the server, and `sender` is validated as a Player — an unguarded send
				// there fails its own type check and burns the block
				if (RunService.IsClient() && !muxLamps.isEmpty() && inputs.valueChanged) {
					events.update.sendOrBurn(
						{
							sender: Players.LocalPlayer,
							block: this.instance!,
							lamps: muxLamps,
							index: value as number,
							color: activeColor,
							locallyEnabled: playerSettings?.config.get().graphics.logicEffects ?? true,
						},
						this,
					);
				}

				muxValue(
					this.output.result,
					value,
					inp.map((v) => [inputs[v[0] as never], inputs[v[1] as never]]),
				);
			});
		}
	}

	@injectable
	class BigMux extends LogicMux {
		constructor(block: BlockLogicArgs, @tryInject playerDataStorage?: PlayerDataStorage) {
			super(definitionMuxBig, block, playerDataStorage);
		}
	}
	@injectable
	class SmallMux extends LogicMux {
		constructor(block: BlockLogicArgs, @tryInject playerDataStorage?: PlayerDataStorage) {
			super(definitionMuxSmall as never, block, playerDataStorage);
		}
	}

	const multiplexerPage = BlockCreation.page((article) => {
		article.addPage("Choosing an input");
		{
			article.addHeader("State/Index picks the input");
			article.addBody("When <b>State/Index</b> is false or 0, <b>Output</b> gives <b>False Input</b>.");
			article.addBody("When State/Index is true or 1, Output gives <b>True Input</b>.");
			article.addBody("Numbers below 0 count as 0, numbers above 1 count as 1, and fractions are rounded down.");
		}
		article.addPage("Missing values");
		{
			article.addHeader("When something has no value");
			article.addBody("If the chosen input has no value, <b>Output</b> has no value either (AVAILABLELATER).");
			article.addBody("If <b>State/Index</b> has no value, Output keeps the last value it gave.");
		}
	});

	const bigMultiplexerPage = BlockCreation.page((article) => {
		article.addPage("Choosing an input");
		{
			article.addHeader("State/Index counts from 0");
			article.addBody(
				"<b>State/Index</b> picks which input <b>Output</b> gives. 0 picks <b>Input 1</b>, 1 picks <b>Input 2</b>, and so on up to 7, which picks <b>Input 8</b>.",
			);
			article.addBody("False counts as 0 and true as 1. Fractions are rounded down.");
			article.addBody("Numbers below 0 pick Input 1, and numbers above 7 pick Input 8.");
		}
		article.addPage("Missing values");
		{
			article.addHeader("When something has no value");
			article.addBody("If the chosen input has no value, <b>Output</b> has no value either (AVAILABLELATER).");
			article.addBody("If <b>State/Index</b> has no value, Output keeps the last value it gave.");
		}
	});

	export const blocks = [
		{
			...BlockCreation.defaults,
			id: "multiplexer",
			displayName: "Multiplexer",
			description: "Outputs values depending on 'State' input",
			page: multiplexerPage,
			search: {
				aliases: ["mux", "if", "?"],
			},

			logic: { definition: definitionMuxSmall, ctor: SmallMux, events },
		},
		{
			...BlockCreation.defaults,
			id: "bigmultiplexer",
			displayName: "Multiplexer x8",
			description: "Outputs values depending on 'State' input",
			page: bigMultiplexerPage,
			search: {
				aliases: ["mux", "if", "?"],
			},

			logic: { definition: definitionMuxBig, ctor: BigMux, events },
		},
	] as const satisfies BlockBuilder[];
}

namespace Demux {
	const definitionDemuxSmall = {
		inputOrder: ["value", "input", "defval"],
		outputOrder: ["falsevalue", "truevalue"],
		input: {
			value: {
				displayName: "State/Index",
				types: {
					number: {
						config: 0,
					},
					byte: {
						config: 0,
					},
					bool: {
						config: false,
					},
				},
			},

			input: {
				displayName: "Input",
				types: BlockConfigDefinitions.any,
				group: "1",
			},

			defval: {
				displayName: "Default",
				types: BlockConfigDefinitions.any,
				group: "1",
			},
		},
		output: {
			truevalue: {
				displayName: "True Output",
				types: asMap(BlockConfigDefinitions.any).keys(),
				group: "1",
			},
			falsevalue: {
				displayName: "False Output",
				types: asMap(BlockConfigDefinitions.any).keys(),
				group: "1",
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	const demuxBigOutputs: Writable<BlockLogicOutputDefs> = {};
	for (let i = 1; i <= 8; i++) {
		demuxBigOutputs[`value${i}`] = {
			displayName: `Output ${i}`,
			types: asMap(BlockConfigDefinitions.any).keys(),
			group: "1",
		};
	}

	const definitionDemuxBig = {
		inputOrder: ["value", "input", "defval"],
		outputOrder: ["value1", "value2", "value3", "value4", "value5", "value6", "value7", "value8"],
		input: {
			value: {
				displayName: "State/Index",
				types: {
					number: {
						config: 0,
					},
					byte: {
						config: 0,
					},
					bool: {
						config: false,
					},
				},
			},

			input: {
				displayName: "Input",
				types: BlockConfigDefinitions.any,
				group: "1",
			},

			defval: {
				displayName: "Default",
				types: BlockConfigDefinitions.any,
				group: "1",
			},
		},
		output: demuxBigOutputs,
	} satisfies BlockLogicFullBothDefinitions;

	const activeColor = Color3.fromRGB(0, 255, 0);
	const baseColor = Color3.fromRGB(59, 59, 59);
	const neonMaterial = Enum.Material.Neon;
	const baseMaterial = Enum.Material.Glass;

	const update = ({ block, lamps, index, color, sender, locallyEnabled }: UpdateData) => {
		if (sender === Players.LocalPlayer && !locallyEnabled) return;
		if (!lamps) return;

		for (let i = 0; i < lamps.size(); i++) {
			const part = lamps[i];
			// the sender names the parts, so only the block's own are recoloured
			if (!part.IsDescendantOf(block)) continue;

			if (i === index) {
				part.Color = color;
				part.Material = neonMaterial;
				continue;
			}

			part.Color = baseColor;
			part.Material = baseMaterial;
		}
	};

	const updateEventType = t.interface({
		sender: t.instance("Player"),
		block: t.instance("Model").nominal("blockModel").as<BlockModel>(),
		lamps: t.array(t.instance("BasePart")),
		index: t.number,
		color: t.color,
		locallyEnabled: t.boolean,
	});
	type UpdateData = t.Infer<typeof updateEventType>;

	const events = {
		update: new BlockSynchronizer("demux_lamp_update", updateEventType, update),
	} as const;

	type MuxLamp = BasePart & {
		lamp: BasePart;
	};

	abstract class LogicDemux extends BlockLogic<typeof definitionDemuxBig> {
		constructor(def: typeof definitionDemuxBig, block: BlockLogicArgs, playerSettings?: PlayerDataStorage) {
			super(def, block);
			const allMuxLampInstances = this.instance?.FindFirstChild("Leds") as
				(Folder & Record<`${number}`, MuxLamp>) | undefined;
			if (!allMuxLampInstances) {
				this.disableAndBurn();
				return;
			}

			const muxLamps: BasePart[] = [];
			allMuxLampInstances.GetChildren().forEach((v) => {
				const i = tonumber(v.Name)!;
				muxLamps[i] = (v as MuxLamp).lamp;
			});

			const outputs = this.definition.outputOrder.map((v) => this.output[v as keyof typeof this.output]);

			const demuxValue = (
				index: number,
				value: unknown,
				outputType: BlockLogicTypes.IdListOfType<typeof BlockConfigDefinitions.any> | undefined,
				defval: unknown,
				defvalType: BlockLogicTypes.IdListOfType<typeof BlockConfigDefinitions.any> | undefined,
			) => {
				const len = outputs.size();
				if (len === 0) return;
				index = math.clamp(index, 0, len - 1);

				//set value
				for (let i = 0; i !== len; i++) {
					const out = outputs[i];
					if (i !== index || value === undefined || outputType === undefined) {
						if (defval !== undefined && defvalType !== undefined) {
							out.set(defvalType, defval as typeof defvalType);
						} else {
							out.unset();
						}
						continue;
					}
					out.set(outputType, value as typeof outputType);
				}
			};

			this.onkRecalcInputsAny(
				["value", "input", "defval"],
				({ value, valueType, valueChanged, input, inputType, defval, defvalType }) => {
					if (value === undefined) return;
					if (valueType === "bool") value = value ? 1 : 0;
					else value = math.floor(value as number);

					// see the mux: LocalPlayer is nil on the server and would burn the block
					if (RunService.IsClient() && !muxLamps.isEmpty() && valueChanged) {
						events.update.sendOrBurn(
							{
								sender: Players.LocalPlayer,
								block: this.instance!,
								lamps: muxLamps,
								index: value as number,
								color: activeColor,
								locallyEnabled: playerSettings?.config.get().graphics.logicEffects ?? true,
							},
							this,
						);
					}

					demuxValue(value, input, inputType, defval, defvalType);
				},
			);
		}
	}

	@injectable
	class BigDemux extends LogicDemux {
		constructor(block: BlockLogicArgs, @tryInject playerDataStorage?: PlayerDataStorage) {
			super(definitionDemuxBig, block, playerDataStorage);
		}
	}
	@injectable
	class SmallDemux extends LogicDemux {
		constructor(block: BlockLogicArgs, @tryInject playerDataStorage?: PlayerDataStorage) {
			super(definitionDemuxSmall, block, playerDataStorage);
		}
	}

	const demultiplexerPage = BlockCreation.page((article) => {
		article.addPage("Choosing an output");
		{
			article.addHeader("State/Index picks where Input goes");
			article.addBody(
				"When <b>State/Index</b> is false or 0, <b>False Output</b> gives the value of <b>Input</b>.",
			);
			article.addBody("When State/Index is true or 1, <b>True Output</b> gives the value of Input.");
			article.addBody("Numbers below 0 count as 0, numbers above 1 count as 1, and fractions are rounded down.");
		}
		article.addPage("The other output");
		{
			article.addHeader("The output that is not picked gives Default");
			article.addBody("The output that is not picked gives the value of <b>Default</b>.");
			article.addBody("Give Default the same type of value as Input, such as a number when Input is a number.");
			article.addBody(
				"If Default has no value, the output that is not picked has no value either (AVAILABLELATER).",
			);
			article.addBody("If <b>State/Index</b> has no value, both outputs keep their last values.");
		}
	});

	const bigDemultiplexerPage = BlockCreation.page((article) => {
		article.addPage("Choosing an output");
		{
			article.addHeader("State/Index counts from 0");
			article.addBody(
				"<b>State/Index</b> picks which output gives the value of <b>Input</b>. 0 picks <b>Output 1</b>, 1 picks <b>Output 2</b>, and so on up to 7, which picks <b>Output 8</b>.",
			);
			article.addBody("False counts as 0 and true as 1. Fractions are rounded down.");
			article.addBody("Numbers below 0 pick Output 1, and numbers above 7 pick Output 8.");
		}
		article.addPage("The other outputs");
		{
			article.addHeader("The outputs that are not picked give Default");
			article.addBody("Every output that is not picked gives the value of <b>Default</b>.");
			article.addBody("Give Default the same type of value as Input, such as a number when Input is a number.");
			article.addBody(
				"If Default has no value, the outputs that are not picked have no value either (AVAILABLELATER).",
			);
			article.addBody("If <b>State/Index</b> has no value, all outputs keep their last values.");
		}
	});

	export const blocks = [
		{
			...BlockCreation.defaults,
			id: "demultiplexer",
			displayName: "Demultiplexer",
			description:
				"Selects output depending on 'State/Index' input, non-indexed outputs are set to default, or have no value if no default is set",
			page: demultiplexerPage,
			search: {
				aliases: ["mux", "demux", ":"],
			},

			logic: { definition: definitionDemuxSmall, ctor: SmallDemux, events },
		},
		{
			...BlockCreation.defaults,
			id: "bigdemultiplexer",
			displayName: "Demultiplexer x8",
			description:
				"Selects output depending on 'State/Index' input, non-indexed outputs are set to default, or have no value if no default is set",
			page: bigDemultiplexerPage,
			search: {
				aliases: ["mux", "demux", ":"],
			},

			logic: { definition: definitionDemuxBig, ctor: BigDemux, events },
		},
	] as const satisfies BlockBuilder[];
}

namespace ShiftRegisterOutput {
	const possibleTypes = asMap(BlockConfigDefinitions.any).keys();
	const outputsGenerator = (outputsAmount: number) => {
		const res: Partial<Record<`output${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7}`, BlockLogicOutputDef>> = {};
		for (let i = 0; i < outputsAmount; i++) {
			res[`output${i as 0}`] = {
				displayName: `Output ${i}`,
				types: possibleTypes,
				group: "1",
			};
		}
		return res;
	};

	const outputAmount = 8;
	const outps = outputsGenerator(outputAmount);
	const definition = {
		stateful: true,
		inputOrder: ["shift", "lockOutput", "inputValue"],
		outputOrder: [...new Array(outputAmount, "output").map((v, i) => v + i), "extender"],
		input: {
			shift: {
				displayName: "Shift",
				types: BlockConfigDefinitions.bool,
			},
			lockOutput: {
				displayName: "Lock Outputs",
				types: {
					bool: {
						config: false,
					},
				},
			},
			inputValue: {
				displayName: "Input",
				types: BlockConfigDefinitions.any,
				group: "1",
			},
		},
		output: {
			...(outps as { [x: string]: BlockLogicOutputDef }),
			extender: {
				displayName: `Extender Output`,
				types: possibleTypes,
				group: "1",
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: InstanceBlockLogicArgs) {
			super(definition, block);

			const values: (string | number | boolean | Vector3 | Color3 | BlockLogicTypes.SoundValue)[] = [];

			const shift = this.initializeInputCache("shift");
			const lockOutput = this.initializeInputCache("lockOutput");
			const val = this.initializeInputCache("inputValue");

			const updateOutputs = () => {
				const arr_len = values.size();
				const len = math.min(arr_len, outputAmount);
				if (!lockOutput.get()) {
					for (let i = 0; i < len; i++) this.output[`output${i}` as "extender"].set(val.getType(), values[i]);
				}

				if (arr_len > outputAmount) this.output.extender.set(val.getType(), values[outputAmount]);
			};

			this.onk(["lockOutput"], ({ lockOutput }) => {
				if (lockOutput) return;
				updateOutputs();
			});

			// we do shiftin' here
			this.onTicc(() => {
				if (!shift.get()) return;

				const value = val.tryGet();
				if (value === undefined) return;
				values.unshift(value);

				updateOutputs();

				if (values.size() > outputAmount) values.pop();
			});
		}
	}

	const shiftRegisterOutputPage = BlockCreation.page(
		(article) => {
			article.addPage("Shifting");
			{
				article.addHeader("One step every logic tick");
				article.addBody(
					"While <b>Shift</b> is true, the register takes the value of <b>Input</b> once every logic tick.",
				);
				article.addBody(
					"The new value appears on <b>Output 0</b>. Every stored value moves to the next output, toward <b>Output 7</b>.",
				);
				article.addBody("Until a value reaches an output, that output has no value (AVAILABLELATER).");
				article.addBody("Keep Input to one type of value, such as always a number.");
			}
			article.addPage("Locking and chaining");
			{
				article.addHeader("Lock Outputs");
				article.addBody(
					"While <b>Lock Outputs</b> is true, <b>Output 0</b> to <b>Output 7</b> keep their values.",
				);
				article.addBody(
					"The register still takes a value from <b>Input</b> on every shift, and <b>Extender Output</b> still changes.",
				);
				article.addBody(
					"When Lock Outputs turns false, Output 0 to Output 7 show the values stored at that moment.",
				);
				article.addHeader("More than 8 outputs");
				article.addBody("The value pushed out past Output 7 goes to Extender Output.");
				article.addBody(
					"Wire Extender Output into the Input of another Shift Register (Output), and give both the same <b>Shift</b> signal.",
				);
			}
			article.addPage("One step per press");
			{
				article.addHeader("Holding Shift keeps shifting");
				article.addBody(
					"To shift once per button press, put a Signal Edge Detector between the button and <b>Shift</b>.",
				);
			}
		},
		{ related: ["singleimpulse"] },
	);

	export const block = {
		...BlockCreation.defaults,
		id: "shiftregisteroutput",
		displayName: "Shift Register (Output)",
		description: "Shifts input values while 'Shift' input is active. Can be connected serially to extends inputs",
		page: shiftRegisterOutputPage,
		search: {
			aliases: ["extend", "bit"],
		},

		logic: { definition: definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}

namespace ShiftRegisterInput {
	const inputsGenerator = (outputsAmount: number) => {
		const res: Partial<Record<`input${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7}`, BlockLogicInputDef>> = {};
		for (let i = 0; i < outputsAmount; i++) {
			res[`input${i as 0}`] = {
				displayName: `input ${i}`,
				types: BlockConfigDefinitions.any,
				group: "1",
			};
		}

		return res as Required<typeof res>;
	};

	const inputAmount = 8;
	const inpts = inputsGenerator(inputAmount);

	const definition = {
		stateful: true,
		inputOrder: ["shift", "lockInputs", ...new Array(inputAmount, "input").map((v, i) => v + i), "extender"],
		outputOrder: ["output"],
		input: {
			shift: {
				displayName: "Shift",
				types: BlockConfigDefinitions.bool,
			},
			lockInputs: {
				displayName: "Lock Inputs",
				types: {
					bool: {
						config: false,
					},
				},
			},
			...inpts,
			extender: {
				displayName: `Extender Input`,
				tooltip: `Not affected by the 'lock' input signal`,
				types: BlockConfigDefinitions.any,
				group: "1",
			},
		},
		output: {
			output: {
				displayName: `Extender Output`,
				types: asMap(BlockConfigDefinitions.any).keys(),
				group: "1",
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: InstanceBlockLogicArgs) {
			super(definition, block);

			type t = BlockLogicTypes.IdListOfType<typeof BlockConfigDefinitions.any> | undefined;
			type t2 = string | number | boolean | Vector3 | Color3 | BlockLogicTypes.SoundValue;
			// init values here

			const filler = {};
			//fill array with crap because lua arrays can't store nils
			const values: (t2 | typeof filler)[] = new Array(inputAmount, filler);
			const shift = this.initializeRecalcInputCache("shift");
			const lockInputs = this.initializeRecalcInputCache("lockInputs");

			this.onkRecalcInputsAny([...asMap(inpts).keys(), "extender"], (data) => {
				//get first type
				let ttt: t;
				for (let i = 0; i < inputAmount; i++) {
					if (ttt) break;
					ttt = data[`input${i as 0}Type`] as t;
				}
				ttt ??= data.extenderType;

				if (!lockInputs.get()) {
					values.clear();
					for (let i = 0; i < inputAmount; i++) values.push((data[`input${i as 0}`] ?? filler) as t2);
				}

				//shift values here
				if (!ttt) return;
				if (!shift.get()) return;

				const v = values.shift();
				values.push((data.extender ?? filler) as t2);

				if (v === undefined || v === filler) return;
				this.output.output.set(ttt, v as t2);
			});
		}
	}

	const shiftRegisterInputPage = BlockCreation.page((article) => {
		article.addPage("Sending values out");
		{
			article.addHeader("Storing and sending values");
			article.addBody(
				"Give <b>input 0</b> to <b>input 7</b> their values, then turn <b>Lock Inputs</b> on to store them.",
			);
			article.addBody(
				"While <b>Shift</b> is true, every logic tick sends the next stored value to <b>Extender Output</b>: input 0 first, then <b>input 1</b>, up to input 7.",
			);
			article.addBody("Give every input the same type of value, such as all numbers.");
			article.addHeader("More than 8 inputs");
			article.addBody(
				"Each shift also stores the value of <b>Extender Input</b> at the back, so it comes out 8 shifts later.",
			);
			article.addBody(
				"Wire the Extender Output of another Shift Register (Input) into Extender Input. Give both blocks the same Shift and Lock Inputs.",
			);
			article.addBody("After this block sends its 8 values, it sends the 8 values of the other block.");
		}
		article.addPage("Without the lock and missing values");
		{
			article.addHeader("Without the lock");
			article.addBody(
				"While <b>Lock Inputs</b> is false, the block reads <b>input 0</b> to <b>input 7</b> again every logic tick, so each shift sends input 0.",
			);
			article.addHeader("Missing values");
			article.addBody("Before the first shift, <b>Extender Output</b> has no value (AVAILABLELATER).");
			article.addBody(
				"If the next stored value is from an input with no value, the shift still happens, but Extender Output keeps its previous value for that tick.",
			);
		}
	});

	export const block = {
		...BlockCreation.defaults,
		id: "shiftregisterinput",
		displayName: "Shift Register (Input)",
		description: "Shifts input values while 'Shift' input is active. Can be connected serially to extends inputs",
		page: shiftRegisterInputPage,
		search: {
			aliases: ["extend", "bit", "input"],
		},

		logic: { definition: definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}

namespace Latches {
	const TFFdefinition = { ...defs.bool1_bool, stateful: true } satisfies BlockLogicFullBothDefinitions;
	const SRdefinition = {
		stateful: true,
		inputOrder: ["set", "reset", "startingState"] as const,
		input: {
			set: {
				displayName: "Set",
				types: BlockConfigDefinitions.bool,
			},
			reset: {
				displayName: "Reset",
				types: BlockConfigDefinitions.bool,
			},
			startingState: {
				displayName: "Start state",
				types: BlockConfigDefinitions.bool,
				connectorHidden: true,
			},
		},
		outputOrder: ["latchSet", "latchUnset"] as const,
		output: {
			latchSet: {
				displayName: "Set (Q)",
				types: ["bool"],
			},
			latchUnset: {
				displayName: "Unset (Q')",
				types: ["bool"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	const JKdefinition = {
		stateful: true,
		inputOrder: ["j", "k", "startingState"] as const,
		input: {
			j: {
				displayName: "J (Set)",
				types: BlockConfigDefinitions.bool,
			},
			k: {
				displayName: "K (Reset)",
				types: BlockConfigDefinitions.bool,
			},
			startingState: {
				displayName: "Start state",
				types: BlockConfigDefinitions.bool,
				connectorHidden: true,
			},
		},
		outputOrder: ["latchSet", "latchUnset"] as const,
		output: {
			latchSet: {
				displayName: "Set (Q)",
				types: ["bool"],
			},
			latchUnset: {
				displayName: "Unset (Q')",
				types: ["bool"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class TFFLogic extends BlockLogic<typeof TFFdefinition> {
		constructor(block: BlockLogicArgs) {
			super(TFFdefinition, block);
			let state = false;
			this.onEnable(() => this.output.result.set("bool", state));
			this.onkRecalcInputs(["value"], ({ value }) => {
				if (!value) return;
				state = !state;
				this.output.result.set("bool", state);
			});
		}
	}

	class SRLogic extends BlockLogic<typeof SRdefinition> {
		constructor(block: BlockLogicArgs) {
			super(SRdefinition, block);
			const setOutput = (o: boolean) => {
				this.output.latchSet.set("bool", o);
				this.output.latchUnset.set("bool", !o);
			};
			this.onFirstInputs(({ startingState }) => setOutput(startingState));
			this.onkRecalcInputs(["set", "reset"], ({ set, reset }) => {
				if (set) setOutput(true);
				if (reset) setOutput(false);
				if (set && reset) {
					this.output.latchSet.unset();
					this.output.latchUnset.unset();
				}
			});
		}
	}

	class JKLogic extends BlockLogic<typeof JKdefinition> {
		constructor(block: BlockLogicArgs) {
			super(JKdefinition, block);
			let state = false;
			let prevJ = false;
			let prevK = false;
			const setOutput = (o: boolean) => {
				state = o;
				this.output.latchSet.set("bool", o);
				this.output.latchUnset.set("bool", !o);
			};
			this.onFirstInputs(({ startingState }) => setOutput(startingState));
			this.onkRecalcInputs(["j", "k"], ({ j, k }) => {
				const rose = (j && !prevJ) || (k && !prevK);
				prevJ = j;
				prevK = k;
				if (!rose) return;

				if (j && k) setOutput(!state);
				else setOutput(j);
			});
		}
	}

	const tFlipFlopPage = BlockCreation.page((article) => {
		article.addPage("Toggling");
		{
			article.addHeader("Flips when Value turns true");
			article.addBody(
				"<b>Result</b> starts as false. Each time <b>Value</b> changes from false to true, Result flips.",
			);
			article.addBody(
				"Holding Value true does nothing more. Turn Value false and then true again to flip Result again.",
			);
			article.addBody("If Value is already true on the first logic tick, Result flips to true right away.");
		}
	});

	const srLatchPage = BlockCreation.page((article) => {
		article.addPage("Set and reset");
		{
			article.addHeader("Set and Reset");
			article.addBody("Turning <b>Set</b> true makes <b>Set (Q)</b> true and <b>Unset (Q')</b> false.");
			article.addBody("Turning <b>Reset</b> true makes Set (Q) false and Unset (Q') true.");
			article.addBody("The latch keeps its state after both go back to false.");
			article.addHeader("Both at once");
			article.addBody("When Set and Reset are both true, both outputs have no value (AVAILABLELATER).");
			article.addBody(
				"The outputs get a value again only when one of Set or Reset is true and the other is false. Turning both false does not give them a value.",
			);
		}
		article.addPage("Start state");
		{
			article.addHeader("The state at the start");
			article.addBody(
				"<b>Start state</b> is the value <b>Set (Q)</b> has when you enter ride mode. You set it with the Configuring tool. It cannot be wired.",
			);
			article.addBody(
				"If <b>Set</b> or <b>Reset</b> is true on the first logic tick, it decides the outputs instead of Start state.",
			);
		}
	});

	const jkLatchPage = BlockCreation.page((article) => {
		article.addPage("J and K");
		{
			article.addHeader("Acts when an input turns true");
			article.addBody("When <b>J (Set)</b> turns true, <b>Set (Q)</b> becomes true and <b>Unset (Q')</b> false.");
			article.addBody("When <b>K (Reset)</b> turns true, Set (Q) becomes false and Unset (Q') true.");
			article.addBody(
				"Only the change from false to true counts. Holding J or K true does nothing more, and the latch keeps its state after both go back to false.",
			);
			article.addHeader("Both at once");
			article.addBody(
				"When J and K are both true after one of them turns true, the outputs flip. Turn one of them false and true again to flip again.",
			);
		}
		article.addPage("Start state");
		{
			article.addHeader("The state at the start");
			article.addBody(
				"<b>Start state</b> is the value <b>Set (Q)</b> has when you enter ride mode. You set it with the Configuring tool. It cannot be wired.",
			);
			article.addBody("If J or K is true on the first logic tick, it counts as turning true.");
		}
	});

	export const blocks = [
		{
			...BlockCreation.defaults,
			id: "tflipflop",
			displayName: "T Flip-Flop",
			description: "Flips state one time when true",
			page: tFlipFlopPage,
			modelSource: autoModel("GenericLogicBlockPrefab", "TOGGLE", BlockCreation.Categories.bool),
			search: { partialAliases: ["toggle", "tflip"] },
			logic: { definition: TFFdefinition, ctor: TFFLogic },
		},
		{
			...BlockCreation.defaults,
			id: "srlatch",
			displayName: "SR Latch",
			description:
				"Set turns the output true and Reset turns it false. It keeps its state until one of them changes it.", // Should this be added?
			//"Sets state to true, or resets to false, if both S and R are true, returns AVAILATER for both outputs",
			page: srLatchPage,
			modelSource: autoModel("DoubleGenericLogicBlockPrefab", "SR LATCH", BlockCreation.Categories.bool),
			search: { partialAliases: ["rs", "norlatch"] },
			logic: { definition: SRdefinition, ctor: SRLogic },
		},
		{
			...BlockCreation.defaults,
			id: "jklatch",
			displayName: "JK Latch",
			description: "J sets, K resets, both together flip the state. Acts only when an input turns true",
			page: jkLatchPage,
			modelSource: autoModel("DoubleGenericLogicBlockPrefab", "JK LATCH", BlockCreation.Categories.bool),
			search: { partialAliases: ["jk", "flipflop"] },
			logic: { definition: JKdefinition, ctor: JKLogic },
		},
	] as const satisfies BlockBuilder[];
}

export const BasicLogicGateBlocks: readonly BlockBuilder[] = [
	And.block,
	Or.block,
	Nand.block,
	Nor.block,
	Imply.block,
	Nimply.block,
	Xor.block,
	Xnor.block,
	Not.block,
	...Mux.blocks,
	...Demux.blocks,
	ShiftRegisterOutput.block,
	ShiftRegisterInput.block,
	...Latches.blocks,
];
