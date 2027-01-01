import { RunService } from "@rbxts/services";
import { Colors } from "engine/shared/Colors";
import { MathUtils } from "engine/shared/fixes/MathUtils";
import { CalculatableBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockLogicValueResults } from "shared/blockLogic/BlockLogicValueStorage";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { GameDefinitions } from "shared/data/GameDefinitions";
import type {
	BlockLogicBothDefinitions,
	BlockLogicArgs,
	AllInputKeysToObject,
	AllOutputKeysToObject,
	BlockLogicFullBothDefinitions,
	BlockLogicFullInputDef,
} from "shared/blockLogic/BlockLogic";
import type {
	BlockBuildersWithoutIdAndDefaults,
	BlockCategoryPath,
	BlockLogicInfo,
	BlockModelSource,
} from "shared/blocks/Block";

type CalcFunc<TDef extends BlockLogicBothDefinitions> = (
	inputs: AllInputKeysToObject<TDef["input"]>,
	block: AutoCalculatableBlock<TDef>,
) => AllOutputKeysToObject<TDef["output"]> | BlockLogicValueResults;

class AutoCalculatableBlock<TDef extends BlockLogicBothDefinitions> extends CalculatableBlockLogic<TDef> {
	constructor(
		definition: TDef,
		args: BlockLogicArgs,
		private readonly calcfunc: CalcFunc<TDef>,
	) {
		super(definition, args);
	}

	protected override calculate(
		inputs: AllInputKeysToObject<TDef["input"]>,
	): AllOutputKeysToObject<TDef["output"]> | BlockLogicValueResults {
		return this.calcfunc(inputs, this);
	}
}

const isFiniteValue = (value: number | Vector3): boolean =>
	typeIs(value, "Vector3")
		? math.isfinite(value.X) && math.isfinite(value.Y) && math.isfinite(value.Z)
		: math.isfinite(value);

const logic = <TDef extends BlockLogicFullBothDefinitions>(definition: TDef, calcfunc: CalcFunc<TDef>) => {
	class ctor extends AutoCalculatableBlock<TDef> {
		constructor(args: BlockLogicArgs) {
			super(definition, args, calcfunc);
		}
	}

	return { definition, ctor } satisfies BlockLogicInfo;
};

const autoModel = (prefab: BlockCreation.Model.PrefabName, text: string, category: BlockCategoryPath) => {
	return {
		model: BlockCreation.Model.fAutoCreated(prefab, text),
		category: () => category,
	} satisfies BlockModelSource;
};

const categories = BlockCreation.Categories;

//

type BLFID = Partial<Omit<BlockLogicFullInputDef, "displayName" | "types">>;
const defpartsf = {
	any: (name: string, rest?: BLFID) => ({
		displayName: name,
		types: BlockConfigDefinitions.any,
		...(rest ?? {}),
	}),
	number: (name: string, rest?: BLFID) => ({
		displayName: name,
		types: BlockConfigDefinitions.number,
		...(rest ?? {}),
	}),
	string: (name: string, rest?: BLFID) => ({
		displayName: name,
		types: BlockConfigDefinitions.string,
		...(rest ?? {}),
	}),
	bool: (name: string, rest?: BLFID) => ({
		displayName: name,
		types: BlockConfigDefinitions.bool,
		...(rest ?? {}),
	}),
	byte: (name: string, rest?: BLFID) => ({
		displayName: name,
		types: BlockConfigDefinitions.byte,
		...(rest ?? {}),
	}),
	vector3: (name: string, rest?: BLFID) => ({
		displayName: name,
		types: BlockConfigDefinitions.vector3,
		...(rest ?? {}),
	}),
	color: (name: string, rest?: BLFID) => ({
		displayName: name,
		types: BlockConfigDefinitions.color,
		...(rest ?? {}),
	}),
	numberOrByte: (name: string, rest?: BLFID) => ({
		displayName: name,
		types: {
			...BlockConfigDefinitions.number,
			...BlockConfigDefinitions.byte,
		},
		...(rest ?? {}),
	}),
} as const satisfies {
	readonly [k in string]: (name: string, rest?: BLFID) => BlockLogicFullInputDef;
};
const defs = {
	equality: {
		inputOrder: ["value1", "value2"],
		input: {
			value1: {
				displayName: "Value 1",
				types: {
					number: { config: 0 },
					bool: { config: false },
					byte: { config: 0 },
					string: { config: "" },
					vector3: { config: Vector3.zero },
					color: { config: new Color3() },
				},
				group: "0",
			},
			value2: {
				displayName: "Value 2",
				types: {
					number: { config: 0 },
					bool: { config: false },
					byte: { config: 0 },
					string: { config: "" },
					vector3: { config: Vector3.zero },
					color: { config: new Color3() },
				},
				group: "0",
			},
		},
		output: {
			result: {
				displayName: "Result",
				types: ["bool"],
			},
		},
	},
	num2_bool: {
		inputOrder: ["value1", "value2"],
		input: {
			value1: defpartsf.number("Value 1"),
			value2: defpartsf.number("Value 2"),
		},
		output: {
			result: {
				displayName: "Result",
				types: ["bool"],
			},
		},
	},
	num1_num: {
		input: {
			value: defpartsf.number("Value"),
		},
		output: {
			result: {
				displayName: "Result",
				types: ["number"],
			},
		},
	},
	numOrVec1_numOrVec: {
		input: {
			value: {
				displayName: "Value",
				group: "1",
				types: {
					vector3: {
						config: Vector3.zero,
					},
					number: {
						config: 0,
					},
				},
			},
		},
		output: {
			result: {
				displayName: "Result",
				group: "1",
				types: ["number", "vector3"],
			},
		},
	},
	num2_num: {
		inputOrder: ["value1", "value2"],
		input: {
			value1: defpartsf.number("Value 1"),
			value2: defpartsf.number("Value 2"),
		},
		output: {
			result: {
				displayName: "Result",
				types: ["number"],
			},
		},
	},
	numvec2_numvec: {
		inputOrder: ["value1", "value2"],
		input: {
			value1: {
				displayName: "Value 1",
				types: {
					number: { config: 0 },
					vector3: { config: Vector3.zero },
				},
				group: "0",
			},
			value2: {
				displayName: "Value 2",
				types: {
					number: { config: 0 },
					vector3: { config: Vector3.zero },
				},
				group: "0",
			},
		},
		output: {
			result: {
				displayName: "Result",
				types: ["number", "vector3"],
				group: "0",
			},
		},
	},
	byte1_byte: {
		input: {
			value: defpartsf.byte("Value"),
		},
		output: {
			result: {
				displayName: "Result",
				types: ["byte"],
			},
		},
	},
	byte2_byte: {
		inputOrder: ["value1", "value2"],
		input: {
			value1: defpartsf.byte("Value 1"),
			value2: defpartsf.byte("Value 2"),
		},
		output: {
			result: {
				displayName: "Result",
				types: ["byte"],
			},
		},
	},
	byteshift: {
		inputOrder: ["value1", "value2"],
		input: {
			value1: defpartsf.byte("Value"),
			value2: defpartsf.byte("Shift"),
		},
		output: {
			result: {
				displayName: "Result",
				types: ["byte"],
			},
		},
	},
	constnum: {
		input: {},
		output: {
			value: {
				displayName: "Value",
				types: ["number"],
			},
		},
	},
} as const satisfies { readonly [k in string]: BlockLogicFullBothDefinitions };

//

const constants = {
	constant: {
		displayName: "Constant",
		description: "Returns the configured value, forever",
		modelSource: autoModel("ConstLogicBlockPrefab", "CONST", BlockCreation.Categories.other),
		logic: logic(
			{
				input: {
					value: {
						displayName: "Value",
						group: "0",
						types: BlockConfigDefinitions.any,
						connectorHidden: true,
					},
				},
				output: {
					result: {
						displayName: "Result",
						group: "0",
						types: asMap(BlockConfigDefinitions.any).keys(),
					},
				},
			},
			(input) => ({ result: { type: input.valueType, value: input.value } }),
		),
	},
	volatileconstant: {
		displayName: "Volatile Constant",
		description: "A constant that is not saved, with no limit on the length of its text",
		modelSource: autoModel("ConstLogicBlockPrefab", "VCONST", BlockCreation.Categories.other),
		volatile: true,
		search: { aliases: ["vconst"] },
		logic: logic(
			{
				input: {
					value: {
						displayName: "Value",
						tooltip: "Not saved: empty again when you load the build.",
						group: "0",
						types: {
							...BlockConfigDefinitions.any,
							string: { ...BlockConfigDefinitions.any.string, unlimited: true },
						},
						connectorHidden: true,
					},
				},
				output: {
					result: {
						displayName: "Result",
						group: "0",
						types: asMap(BlockConfigDefinitions.any).keys(),
					},
				},
			},
			(input) => ({ result: { type: input.valueType, value: input.value } }),
		),
	},
	pi: {
		displayName: "Pi",
		description: '"Free thinkers" make a thousand Pie jokes as soon as they see Pi..',
		modelSource: autoModel("ConstLogicBlockPrefab", "π", BlockCreation.Categories.other),
		logic: logic(defs.constnum, () => ({ value: { type: "number", value: math.pi } })),
	},
	e: {
		displayName: "Euler's number (e)",
		description: "A constant you'll never use if you don't already know what it is",
		modelSource: autoModel("ConstLogicBlockPrefab", "e", BlockCreation.Categories.other),
		logic: logic(defs.constnum, () => ({ value: { type: "number", value: MathUtils.e } })),
	},
} as const satisfies BlockBuildersWithoutIdAndDefaults;

const roundPage = BlockCreation.page((article) => {
	article.addPage("Rounding");
	{
		article.addHeader("Precision");
		article.addBody("<b>Result</b> is <b>Value</b> rounded to the nearest multiple of <b>Precision</b>.");
		article.addBody(
			"Precision 1 gives whole numbers, 0.1 gives one decimal place, and 5 gives the nearest multiple of 5. Precision 0 leaves Value as it is.",
		);
		article.addBody("Halves round away from zero: 2.5 gives 3 and -2.5 gives -3.");
		article.addBody("A vector is rounded on each axis.");
	}
});

const sqrtPage = BlockCreation.page((article) => {
	article.addPage("Square root");
	{
		article.addHeader("Negative numbers");
		article.addBody(
			"A negative <b>Value</b> has no square root. Then <b>Result</b> has no value (AVAILABLELATER).",
		);
		article.addBody(
			"A vector is worked out on each axis. If any axis is below 0, the whole Result has no value (AVAILABLELATER).",
		);
	}
});

const lerpPage = BlockCreation.page((article) => {
	article.addPage("Blending two values");
	{
		article.addHeader("Alpha");
		article.addBody(
			"<b>Alpha</b> 0 gives <b>Value 1</b>, Alpha 1 gives <b>Value 2</b>, and 0.5 gives the point halfway between them.",
		);
		article.addBody(
			"For numbers and vectors, Alpha can also be above 1 or below 0. For example, with Value 1 at 0 and Value 2 at 10, Alpha 2 gives 20 and Alpha -1 gives -10.",
		);
		article.addBody("For colors, keep Alpha from 0 to 1.");
		article.addBody("Vectors are blended on each axis.");
	}
});

const mulPage = BlockCreation.page((article) => {
	article.addPage("Multiplying vectors");
	{
		article.addHeader("Axis by axis");
		article.addBody(
			"Two vectors are multiplied on each axis: X times X, Y times Y and Z times Z. (1, 2, 3) times (2, 2, 0) gives (2, 4, 0).",
		);
	}
});

const divPage = BlockCreation.page((article) => {
	article.addPage("Dividing");
	{
		article.addHeader("Never divide by zero");
		article.addBody("A <b>Divider</b> of 0 burns the block.");
		article.addBody(
			"Two vectors are divided on each axis: X by X, Y by Y and Z by Z. If any axis of the Divider is 0, the block burns.",
		);
	}
});

const modPage = BlockCreation.page((article) => {
	article.addPage("Remainder");
	{
		article.addHeader("The remainder");
		article.addBody(
			"<b>Result</b> is what is left over when you divide <b>Value</b> by <b>Modulo</b>. 7 mod 3 gives 1, and 5.5 mod 2 gives 1.5.",
		);
		article.addBody("Result always has the same sign as Modulo. -7 mod 3 gives 2, and 7 mod -3 gives -2.");
		article.addBody("This keeps a value in a range. For example, -1 mod 360 gives 359.");
		article.addBody("A Modulo of 0 burns the block.");
		article.addBody("Two vectors work on each axis. If any axis of Modulo is 0, the block burns.");
	}
});

const nsqrtPage = BlockCreation.page((article) => {
	article.addPage("Roots");
	{
		article.addHeader("Degree");
		article.addBody("<b>Degree</b> 2 is a square root and 3 is a cube root.");
		article.addBody(
			"When there is no real answer, <b>Result</b> has no value (AVAILABLELATER). This includes any negative <b>Value</b> with a Degree like 2 or 3.",
		);
		article.addBody("A Degree of 0 does not make a root, so do not use it.");
	}
});

const powPage = BlockCreation.page((article) => {
	article.addPage("Powers");
	{
		article.addHeader("Value raised to Power");
		article.addBody("<b>Result</b> is <b>Value</b> raised to <b>Power</b>.");
		article.addBody(
			"For a whole Power, this is Value multiplied by itself: Value 2 with Power 3 gives 2 × 2 × 2 = 8.",
		);
		article.addHeader("When there is no answer");
		article.addBody(
			"If the answer is not a real number, or is too large to store, Result has no value (AVAILABLELATER).",
		);
		article.addBody("This happens with 0 to a negative Power, or a negative Value to a fractional Power.");
	}
});

const clampPage = BlockCreation.page((article) => {
	article.addPage("Clamping");
	{
		article.addHeader("Keeping a value in range");
		article.addBody("<b>Result</b> is <b>Value</b>, but never below <b>Min</b> and never above <b>Max</b>.");
		article.addBody("Min must not be above Max, or the block burns.");
		article.addBody(
			"With vectors, each axis is clamped between the same axis of Min and Max. The block burns if any axis of Min is above that axis of Max.",
		);
	}
});

const betweenPage = BlockCreation.page((article) => {
	article.addPage("Range check");
	{
		article.addHeader("Is a value in range");
		article.addBody("<b>Result</b> is true when <b>Value</b> is above <b>Min</b> and below <b>Max</b>.");
		article.addBody(
			"With <b>Allow Equal</b> on, a Value equal to Min or Max also counts as between. With it off, it does not.",
		);
		article.addBody("When Min is above Max, no value is between them, so Result is false.");
	}
});

const equalityPage = BlockCreation.page(
	(article) => {
		article.addPage("Comparing values");
		{
			article.addHeader("Exact comparison");
			article.addBody(
				"<b>Equals</b> gives true when <b>Value 1</b> and <b>Value 2</b> are exactly the same. <b>Not Equals</b> gives the opposite.",
			);
			article.addBody("Vectors and colors are equal only when every part matches.");
			article.addBody(
				"Numbers that come out of math can differ by a tiny fraction: 0.1 + 0.2 is not exactly 0.3. Round them first, or compare with Less Than and Greater Than.",
			);
		}
	},
	{ family: "Equals and Not Equals", related: ["round"] },
);

const logPage = BlockCreation.page((article) => {
	article.addPage("Logarithm");
	{
		article.addHeader("What a logarithm is");
		article.addBody(
			"<b>Result</b> is the power you raise <b>Base</b> to in order to get <b>Value</b>. For example, Value 8 with Base 2 gives 3, because 2 × 2 × 2 = 8.",
		);
		article.addHeader("Which numbers work");
		article.addBody("Value must be above 0. Otherwise Result has no value (AVAILABLELATER).");
		article.addBody("A Base of 1, or a Base below 0, also gives Result no value.");
		article.addBody("A Base of 0 always gives 0. Base starts at 0, so set it before you use the block.");
	}
});

const logFixedBasePage = BlockCreation.page(
	(article) => {
		article.addPage("Logarithm");
		{
			article.addHeader("What a logarithm is");
			article.addBody("<b>Result</b> is the power you raise the base to in order to get <b>Value</b>.");
			article.addBody(
				"Logarithm (10 base) uses 10 as the base, so Value 1000 gives 3. Logarithm (Natural) uses the number e, about 2.718, as the base.",
			);
			article.addHeader("Which numbers work");
			article.addBody("Value must be above 0. Otherwise Result has no value (AVAILABLELATER).");
			article.addBody(
				"A vector is worked out on each axis. If any axis is 0 or below, the whole Result has no value (AVAILABLELATER).",
			);
		}
	},
	{ family: "Logarithm (10 base and Natural)" },
);

const maths = {
	negate: {
		displayName: "Negate",
		description: "Converts negative numbers to positive and vice versa",
		modelSource: autoModel("GenericLogicBlockPrefab", "NEG", categories.math),
		search: {
			partialAliases: ["inverse", "reverse", "opposite"],
		},
		logic: logic(
			{
				input: {
					value: {
						displayName: "Value",
						types: {
							number: { config: 0 },
							vector3: { config: Vector3.zero },
						},
						group: "0",
					},
				},
				output: {
					result: {
						displayName: "Result",
						types: ["number", "vector3"],
						group: "0",
					},
				},
			},
			({ value, valueType }) => ({
				result: { type: valueType, value: typeIs(value, "number") ? -value : value.mul(-1) },
			}),
		),
	},
	abs: {
		displayName: "Absolute",
		description: "Removes the minus from your number",
		search: { aliases: ["||"] },
		modelSource: autoModel("GenericLogicBlockPrefab", "ABS", categories.math),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value: valueType === "number" ? math.abs(value as number) : (value as Vector3).Abs(),
			},
		})),
	},
	round: {
		displayName: "Round",
		description: "Returns rounded value with a given precision",
		page: roundPage,
		modelSource: autoModel("GenericLogicBlockPrefab", "ROUND", categories.math),
		logic: logic(
			{
				inputOrder: ["value", "precision"],
				input: {
					value: {
						displayName: "Value",
						group: "1",
						types: {
							number: {
								config: 1,
							},
							vector3: {
								config: new Vector3(),
							},
						},
					},
					precision: {
						displayName: "Precision",
						types: {
							number: {
								config: 1,
							},
						},
					},
				},
				output: {
					result: {
						displayName: "Result",
						group: "1",
						types: ["number", "vector3"],
					},
				},
			},
			({ value, precision }) => {
				if (typeIs(value, "number")) {
					return { result: { type: "number", value: MathUtils.round(value, precision) } };
				}
				return { result: { type: "vector3", value: value.apply((v) => MathUtils.round(v, precision)) } };
			},
		),
	},
	floor: {
		displayName: "Floor",
		description: "Rounds down the input number",
		modelSource: autoModel("GenericLogicBlockPrefab", "FLOOR", categories.math),
		logic: logic(defs.numOrVec1_numOrVec, ({ value }) => {
			if (typeIs(value, "number")) {
				return { result: { type: "number", value: math.floor(value) } };
			}

			return { result: { type: "vector3", value: value.apply(math.floor) } };
		}),
	},
	ceil: {
		displayName: "Ceil",
		description: "Rounds up the input number",
		modelSource: autoModel("GenericLogicBlockPrefab", "CEIL", categories.math),
		logic: logic(defs.numOrVec1_numOrVec, ({ value }) => {
			if (typeIs(value, "number")) {
				return { result: { type: "number", value: math.ceil(value) } };
			}

			return { result: { type: "vector3", value: value.apply(math.ceil) } };
		}),
	},
	sign: {
		displayName: "Sign",
		description: "Returns -1 if the value is under 0, 1 if it is over 0, and 0 if it is 0",
		modelSource: autoModel("GenericLogicBlockPrefab", "SIGN", categories.math),
		logic: logic(defs.numOrVec1_numOrVec, ({ value }) => {
			if (typeIs(value, "number")) {
				return { result: { type: "number", value: math.sign(value) } };
			}

			return { result: { type: "vector3", value: value.apply(math.sign) } };
		}),
	},
	sqrt: {
		displayName: "Square Root",
		description: "Returns the square root of the input value",
		page: sqrtPage,
		search: { aliases: ["sqrt"] },
		modelSource: autoModel("GenericLogicBlockPrefab", "SQRT", categories.math),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => {
			const result = valueType === "number" ? math.sqrt(value as number) : (value as Vector3).apply(math.sqrt);
			if (!isFiniteValue(result)) return BlockLogicValueResults.availableLater;

			return { result: { type: valueType, value: result } };
		}),
	},

	lerp: {
		displayName: "Lerp",
		description: "Applies a linear gradient between two values using alpha",
		page: lerpPage,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "LERP", categories.math),
		logic: logic(
			{
				inputOrder: ["value1", "value2", "alpha"],
				input: {
					value1: {
						displayName: "Value 1",
						types: {
							number: { config: 0 },
							vector3: { config: Vector3.zero },
							color: { config: Colors.white },
						},
						group: "0",
					},
					value2: {
						displayName: "Value 2",
						types: {
							number: { config: 1 },
							vector3: { config: Vector3.one },
							color: { config: Colors.black },
						},
						group: "0",
					},
					alpha: {
						displayName: "Alpha",
						unit: "0-1",
						types: {
							number: { config: 0 },
						},
					},
				},
				output: {
					result: {
						displayName: "Result",
						types: ["number", "vector3", "color"],
						group: "0",
					},
				},
			},
			({ value1, value2, alpha }, logic) => {
				if (typeIs(value1, "number") && typeIs(value2, "number")) {
					return {
						result: { type: "number", value: new Vector3(value1).Lerp(new Vector3(value2), alpha).X },
					};
				}
				if (typeIs(value1, "Vector3") && typeIs(value2, "Vector3")) {
					return { result: { type: "vector3", value: value1.Lerp(value2, alpha) } };
				}
				if (typeIs(value1, "Color3") && typeIs(value2, "Color3")) {
					return { result: { type: "color", value: value1.Lerp(value2, alpha) } };
				}

				logic.disableAndBurn();
				return BlockLogicValueResults.garbage;
			},
		),
	},

	add: {
		displayName: "Addition",
		description: "What does this block do? I don't know, you guess.",
		search: { aliases: ["+"], partialAliases: ["+="] },
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "ADD", categories.math),
		logic: logic(
			{
				inputOrder: ["value1", "value2"],
				input: {
					value1: {
						displayName: "Value 1",
						types: {
							number: { config: 0 },
							vector3: { config: Vector3.zero },
						},
						group: "0",
					},
					value2: {
						displayName: "Value 2",
						types: {
							number: { config: 0 },
							vector3: { config: Vector3.zero },
						},
						group: "0",
					},
				},
				output: {
					result: {
						displayName: "Result",
						types: ["number", "vector3"],
						group: "0",
					},
				},
			},
			({ value1, value2 }, logic) => {
				if (typeIs(value1, "Vector3") && typeIs(value2, "Vector3")) {
					return { result: { type: "vector3", value: value1.add(value2) } };
				}
				if (typeIs(value1, "Vector3") || typeIs(value2, "Vector3")) {
					logic.disableAndBurn();
					return BlockLogicValueResults.garbage;
				}

				return { result: { type: "number", value: value1 + value2 } };
			},
		),
	},
	sub: {
		displayName: "Subtraction",
		description: "do you realy not know what subtraction is? bruh",
		search: { aliases: ["-", "-="] },
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "SUB", categories.math),
		logic: logic(
			{
				inputOrder: ["value1", "value2"],
				input: {
					value1: {
						displayName: "Value",
						types: {
							number: { config: 0 },
							vector3: { config: Vector3.zero },
						},
						group: "0",
					},
					value2: {
						displayName: "Subtrahend",
						types: {
							number: { config: 0 },
							vector3: { config: Vector3.zero },
						},
						group: "0",
					},
				},
				output: {
					result: {
						displayName: "Result",
						types: ["number", "vector3"],
						group: "0",
					},
				},
			},
			({ value1, value2 }, logic) => {
				if (typeIs(value1, "Vector3") && typeIs(value2, "Vector3")) {
					return { result: { type: "vector3", value: value1.sub(value2) } };
				}
				if (typeIs(value1, "Vector3") || typeIs(value2, "Vector3")) {
					logic.disableAndBurn();
					return BlockLogicValueResults.garbage;
				}

				return { result: { type: "number", value: value1 - value2 } };
			},
		),
	},
	mul: {
		displayName: "Multiplication",
		description: "Returns the result of multiplication of two given values",
		page: mulPage,
		search: { aliases: ["*"] },
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "MUL", categories.math),
		logic: logic(
			{
				inputOrder: ["value1", "value2"],
				input: {
					value1: {
						displayName: "Value 1",
						types: {
							number: { config: 0 },
							vector3: { config: Vector3.zero },
						},
						group: "0",
					},
					value2: {
						displayName: "Value 2",
						types: {
							number: { config: 0 },
							vector3: { config: Vector3.zero },
						},
						group: "0",
					},
				},
				output: {
					result: {
						displayName: "Result",
						types: ["number", "vector3"],
						group: "0",
					},
				},
			},
			({ value1, value2 }) => {
				if (typeIs(value1, "Vector3")) {
					return { result: { type: "vector3", value: value1.mul(value2) } };
				}
				if (typeIs(value2, "Vector3")) {
					return { result: { type: "vector3", value: value2.mul(value1) } };
				}

				return { result: { type: "number", value: value1 * value2 } };
			},
		),
	},
	div: {
		displayName: "Division",
		description: "Returns the result of division of two given values",
		page: divPage,
		search: { aliases: ["/"], partialAliases: ["frac"] },
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "DIV", categories.math),
		logic: logic(
			{
				inputOrder: ["value1", "value2"],
				input: {
					value1: {
						displayName: "Value",
						types: {
							number: { config: 0 },
							vector3: { config: Vector3.zero },
						},
						group: "0",
					},
					value2: {
						displayName: "Divider",
						types: {
							number: { config: 0 },
							vector3: { config: Vector3.zero },
						},
						group: "0",
					},
				},
				output: {
					result: {
						displayName: "Result",
						types: ["number", "vector3"],
						group: "0",
					},
				},
			},
			({ value1, value2 }, logic) => {
				if (value2 === 0) {
					logic.disableAndBurn();
					return BlockLogicValueResults.garbage;
				}
				if (typeIs(value2, "Vector3") && (value2.X === 0 || value2.Y === 0 || value2.Z === 0)) {
					logic.disableAndBurn();
					return BlockLogicValueResults.garbage;
				}

				if (typeIs(value1, "Vector3")) {
					return { result: { type: "vector3", value: value1.div(value2) } };
				}

				// while we can't mix types easily
				assert(!typeIs(value2, "Vector3"));

				return { result: { type: "number", value: value1 / value2 } };
			},
		),
	},
	mod: {
		displayName: "Mod",
		description: "Returns the remainder of a division",
		page: modPage,
		search: { aliases: ["%"] },
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "MOD", categories.math),
		logic: logic(
			{
				inputOrder: ["value1", "value2"],
				input: {
					value1: {
						displayName: "Value",
						types: {
							number: { config: 0 },
							vector3: { config: Vector3.zero },
						},
						group: "0",
					},
					value2: {
						displayName: "Modulo",
						types: {
							number: { config: 0 },
							vector3: { config: Vector3.zero },
						},
						group: "0",
					},
				},
				output: {
					result: {
						displayName: "Result",
						types: ["number", "vector3"],
						group: "0",
					},
				},
			},
			({ value1, value2 }, logic) => {
				if (value2 === 0) {
					logic.disableAndBurn();
					return BlockLogicValueResults.garbage;
				}
				if (typeIs(value2, "Vector3") && (value2.X === 0 || value2.Y === 0 || value2.Z === 0)) {
					logic.disableAndBurn();
					return BlockLogicValueResults.garbage;
				}
				if (typeIs(value1, "Vector3") && typeIs(value2, "Vector3")) {
					return { result: { type: "vector3", value: value1.apply((n, ax) => n % value2[ax]) } };
				}
				if (typeIs(value1, "number") && typeIs(value2, "number")) {
					return { result: { type: "number", value: value1 % value2 } };
				}
				logic.disableAndBurn();
				return BlockLogicValueResults.garbage;
			},
		),
	},

	nsqrt: {
		displayName: "Custom Degree Root",
		description: "Same as the square root but you're allowed to change the degree of it",
		page: nsqrtPage,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "NSQRT", categories.math),
		logic: logic(
			{
				inputOrder: ["value", "root"],
				input: {
					value: defpartsf.number("Value"),
					root: defpartsf.number("Degree"),
				},
				output: {
					result: {
						displayName: "Result",
						types: ["number"],
					},
				},
			},
			({ value, root }) => {
				const result = value ** (1 / root);
				if (!isFiniteValue(result)) return BlockLogicValueResults.availableLater;

				return { result: { type: "number", value: result } };
			},
		),
	},
	pow: {
		displayName: "Power",
		description: "Raises the value to the given power",
		page: powPage,
		search: { aliases: ["^"] },
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "POW", categories.math),
		logic: logic(
			{
				inputOrder: ["value", "power"],
				input: {
					value: defpartsf.number("Value"),
					power: defpartsf.number("Power"),
				},
				output: {
					result: {
						displayName: "Result",
						types: ["number"],
					},
				},
			},
			({ value, power }) => {
				const result = math.pow(value, power);
				if (!isFiniteValue(result)) return BlockLogicValueResults.availableLater;

				return { result: { type: "number", value: result } };
			},
		),
	},
	clamp: {
		displayName: "Clamp",
		description: "Limits the output between min and max.",
		page: clampPage,
		search: { aliases: ["><"] },
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "CLAMP", categories.math),
		logic: logic(
			{
				inputOrder: ["value", "min", "max"],
				input: {
					value: {
						displayName: "Value",
						types: {
							number: { config: 0 },
							vector3: { config: Vector3.zero },
						},
						group: "0",
					},
					min: {
						displayName: "Min",
						types: {
							number: { config: 0 },
							vector3: { config: Vector3.zero },
						},
						group: "0",
					},
					max: {
						displayName: "Max",
						types: {
							number: { config: 0 },
							vector3: { config: Vector3.zero },
						},
						group: "0",
					},
				},
				output: {
					result: {
						displayName: "Result",
						types: ["number", "vector3"],
						group: "0",
					},
				},
			},
			({ value, min, max }) => {
				if (typeIs(min, "number") && typeIs(max, "number")) {
					if (min > max) {
						return BlockLogicValueResults.garbage;
					}
				} else if (typeIs(min, "Vector3") && typeIs(max, "Vector3")) {
					if (min.X > max.X || min.Y > max.Y || min.Z > max.Z) {
						return BlockLogicValueResults.garbage;
					}
				} else if (typeIs(min, "number") && typeIs(max, "Vector3")) {
					if (min > max.X || min > max.Y || min > max.Z) {
						return BlockLogicValueResults.garbage;
					}
				} else if (typeIs(min, "Vector3") && typeIs(max, "number")) {
					if (min.X > max || min.Y > max || min.Z > max) {
						return BlockLogicValueResults.garbage;
					}
				}

				if (typeIs(value, "number")) {
					if (!typeIs(min, "number") || !typeIs(max, "number")) {
						return BlockLogicValueResults.garbage;
					}

					return { result: { type: "number", value: math.clamp(value, min, max) } };
				}

				let ret = value;
				if (typeIs(min, "number")) {
					ret = ret.apply((n) => math.max(n, min));
				} else {
					ret = ret.apply((n, ax) => math.max(n, min[ax]));
				}

				if (typeIs(max, "number")) {
					ret = ret.apply((n) => math.min(n, max));
				} else {
					ret = ret.apply((n, ax) => math.min(n, max[ax]));
				}

				return { result: { type: "vector3", value: ret } };
			},
		),
	},

	min: {
		displayName: "Min",
		description: "Outputs the smallest input from the two given ones.",
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "MIN", categories.math),
		logic: logic(
			{
				inputOrder: ["value", "min"],
				input: {
					value: {
						displayName: "Value",
						types: { number: { config: 0 }, vector3: { config: Vector3.zero } },
						group: "0",
					},
					min: {
						displayName: "Minimum",
						types: { number: { config: 0 }, vector3: { config: Vector3.zero } },
						group: "0",
					},
				},
				output: {
					result: {
						displayName: "Result",
						types: ["number", "vector3"],
						group: "0",
					},
				},
			},
			({ value, min }) => {
				if (typeIs(value, "number") && typeIs(min, "number")) {
					return { result: { type: "number", value: math.min(value, min) } };
				}

				if (typeIs(value, "Vector3") && typeIs(min, "Vector3")) {
					return { result: { type: "vector3", value: value.apply((n, ax) => math.min(n, min[ax])) } };
				}

				if (typeIs(value, "Vector3") && typeIs(min, "number")) {
					return { result: { type: "vector3", value: value.apply((n) => math.min(n, min)) } };
				}

				return BlockLogicValueResults.garbage;
			},
		),
	},
	max: {
		displayName: "Max",
		description: "Outputs the biggest input from the two given ones.",
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "MAKS", categories.math),
		logic: logic(
			{
				inputOrder: ["value", "max"],
				input: {
					value: {
						displayName: "Value",
						types: { number: { config: 0 }, vector3: { config: Vector3.zero } },
						group: "0",
					},
					max: {
						displayName: "Maximum",
						types: { number: { config: 0 }, vector3: { config: Vector3.zero } },
						group: "0",
					},
				},
				output: {
					result: {
						displayName: "Result",
						types: ["number", "vector3"],
						group: "0",
					},
				},
			},
			({ value, max }) => {
				if (typeIs(value, "number") && typeIs(max, "number")) {
					return { result: { type: "number", value: math.max(value, max) } };
				}

				if (typeIs(value, "Vector3") && typeIs(max, "Vector3")) {
					return { result: { type: "vector3", value: value.apply((n, ax) => math.max(n, max[ax])) } };
				}

				if (typeIs(value, "Vector3") && typeIs(max, "number")) {
					return { result: { type: "vector3", value: value.apply((n) => math.max(n, max)) } };
				}

				return BlockLogicValueResults.garbage;
			},
		),
	},

	equals: {
		displayName: "Equals",
		description: "Returns true if inputs are the same",
		page: equalityPage,
		search: { aliases: ["="] },
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "=", categories.math),
		logic: logic(defs.equality, ({ value1, value2 }) => ({
			result: { type: "bool", value: value1 === value2 },
		})),
	},
	notequals: {
		displayName: "Not Equals",
		description: "Returns true if inputs are not the same",
		page: equalityPage,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "≠", categories.math),
		search: { aliases: ["!=", "!==", "~="] },
		logic: logic(defs.equality, ({ value1, value2 }) => ({
			result: { type: "bool", value: value1 !== value2 },
		})),
	},

	greaterthan: {
		displayName: "Greater Than",
		description: "Returns true if first value is greater than second",
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", ">", categories.math),
		search: {
			aliases: [">"],
			partialAliases: ["more"],
		},
		logic: logic(defs.num2_bool, ({ value1, value2 }) => ({
			result: { type: "bool", value: value1 > value2 },
		})),
	},
	lessthan: {
		displayName: "Less Than",
		description: "Returns true if first value lesser than second",
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "<", categories.math),
		search: {
			aliases: ["<"],
			partialAliases: ["under"],
		},
		logic: logic(defs.num2_bool, ({ value1, value2 }) => ({
			result: { type: "bool", value: value1 < value2 },
		})),
	},
	greaterthanorequals: {
		displayName: "Greater Than or Equals",
		description: "Returns true if first value is greater than or equals to second",
		search: {
			aliases: [">="],
			partialAliases: ["more"],
		},
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "≥", categories.math),
		logic: logic(defs.num2_bool, ({ value1, value2 }) => ({
			result: { type: "bool", value: value1 >= value2 },
		})),
	},
	lessthanorequals: {
		displayName: "Less Than or Equals",
		description: "Returns true if first value lesser than or equals to second",
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "≤", categories.math),
		search: {
			aliases: ["<="],
			partialAliases: ["under"],
		},
		logic: logic(defs.num2_bool, ({ value1, value2 }) => ({
			result: { type: "bool", value: value1 <= value2 },
		})),
	},
	between: {
		displayName: "Between",
		description: "Returns true if the value is between Min and Max",
		page: betweenPage,
		search: { partialAliases: ["range", "within", "inside"] },
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "BETWEEN", categories.math),
		logic: logic(
			{
				inputOrder: ["value", "min", "max", "allowEqual"],
				input: {
					value: defpartsf.number("Value"),
					min: defpartsf.number("Min"),
					max: defpartsf.number("Max"),
					allowEqual: {
						displayName: "Allow Equal",
						types: { bool: { config: true } },
						connectorHidden: true,
					},
				},
				output: {
					result: {
						displayName: "Result",
						types: ["bool"],
					},
				},
			},
			({ value, min, max, allowEqual }) => ({
				result: {
					type: "bool",
					value: allowEqual ? value >= min && value <= max : value > min && value < max,
				},
			}),
		),
	},
	increment: {
		displayName: "Increment",
		description: "Adds 1 to the number",
		modelSource: autoModel("GenericLogicBlockPrefab", "INC", categories.math),
		search: { aliases: ["++", "+="] },
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value: valueType === "number" ? (value as number) + 1 : (value as Vector3).add(Vector3.one),
			},
		})),
	},
	decrement: {
		displayName: "Decrement",
		description: "Subtracts 1 from the number",
		search: { aliases: ["--", "-="] },
		modelSource: autoModel("GenericLogicBlockPrefab", "DEC", categories.math),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value: valueType === "number" ? (value as number) - 1 : (value as Vector3).sub(Vector3.one),
			},
		})),
	},

	log: {
		displayName: "Logarithm",
		description: "Calculates a logarithm of the input value with selected base",
		page: logPage,
		modelSource: autoModel("GenericLogicBlockPrefab", "LOG", categories.math),
		logic: logic(
			{
				input: {
					value: defpartsf.number("Value"),
					base: defpartsf.number("Base"),
				},
				output: {
					result: {
						displayName: "Result",
						types: ["number"],
					},
				},
			},
			({ value, base }) => {
				const result = math.log(value, base);
				if (!isFiniteValue(result)) return BlockLogicValueResults.availableLater;

				return { result: { type: "number", value: result } };
			},
		),
	},
	log10: {
		displayName: "Logarithm (10 base)",
		description: "Calculates a base 10 logarithm of the input value",
		page: logFixedBasePage,
		modelSource: autoModel("GenericLogicBlockPrefab", "LOG(10)", categories.math),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => {
			const result = valueType === "number" ? math.log10(value as number) : (value as Vector3).apply(math.log10);
			if (!isFiniteValue(result)) return BlockLogicValueResults.availableLater;

			return { result: { type: valueType, value: result } };
		}),
	},
	loge: {
		displayName: "Logarithm (Natural)",
		description: "Returns the natural logarithm. Unlike its evil artificial counterparts..",
		page: logFixedBasePage,
		modelSource: autoModel("GenericLogicBlockPrefab", "LOG(E)", categories.math),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => {
			const result =
				valueType === "number" ? math.log(value as number) : (value as Vector3).apply((n) => math.log(n));
			if (!isFiniteValue(result)) return BlockLogicValueResults.availableLater;

			return { result: { type: valueType, value: result } };
		}),
	},
} as const satisfies BlockBuildersWithoutIdAndDefaults;

const inverseSinCosPage = BlockCreation.page(
	(article) => {
		article.addPage("Inverse sine and cosine");
		{
			article.addHeader("Value from -1 to 1");
			article.addBody(
				"<b>Value</b> must be from -1 to 1. Outside that, <b>Result</b> has no value (AVAILABLELATER).",
			);
			article.addBody("Result is an angle in radians. Use the To degrees block to turn it into degrees.");
			article.addBody(
				"A vector is worked out on each axis. If any axis is outside -1 to 1, the whole Result has no value (AVAILABLELATER).",
			);
		}
	},
	{ family: "Arcsine and Arccosine" },
);

const atan2Page = BlockCreation.page((article) => {
	article.addPage("Slope to Angle");
	{
		article.addHeader("The angle of a point");
		article.addBody(
			"<b>Result</b> is the angle of the point (<b>X</b>, <b>Y</b>), measured from the positive X direction, in radians.",
		);
		article.addBody(
			"Unlike Arctangent, it uses the signs of X and Y, so (1, 1) and (-1, -1) give different angles.",
		);
		article.addBody("Result is from -π to π: (1, 0) gives 0, (0, 1) gives π/2, and (-1, 0) gives π.");
		article.addBody("Note the input order: Y is the first input and X the second.");
	}
});

const inverseLawOfCosinesPage = BlockCreation.page((article) => {
	article.addPage("Angle of a triangle");
	{
		article.addHeader("Three sides give an angle");
		article.addBody("<b>a</b>, <b>b</b> and <b>c</b> are the lengths of the three sides of a triangle.");
		article.addBody("<b>C</b> is the angle opposite side c, between sides a and b, in radians.");
		article.addBody(
			"If the sides cannot make a triangle, for example when c is longer than a and b together, C gives AVAILABLELATER. So does a or b being 0.",
		);
	}
});

const signedAnglePage = BlockCreation.page((article) => {
	article.addPage("Signed angle");
	{
		article.addHeader("From -180 to 180");
		article.addBody(
			"<b>Value</b> is an angle in degrees. <b>Result</b> is the same direction as an angle from -180 to 180.",
		);
		article.addBody("For example, 270 gives -90, 190 gives -170, and -190 gives 170.");
		article.addBody("A vector is worked out on each axis.");
	}
});

const unsignedAnglePage = BlockCreation.page((article) => {
	article.addPage("Unsigned angle");
	{
		article.addHeader("From 0 to 360");
		article.addBody(
			"<b>Value</b> is an angle in degrees. <b>Result</b> is the same direction as an angle from 0 up to, but not including, 360.",
		);
		article.addBody("For example, -90 gives 270, -10 gives 350, and 370 gives 10.");
		article.addBody("A vector is worked out on each axis.");
	}
});

const trigonometry = {
	sin: {
		displayName: "Sine",
		description: "Calculates a sine of input",
		modelSource: autoModel("GenericLogicBlockPrefab", "SIN", categories.trigonometry),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value: valueType === "number" ? math.sin(value as number) : (value as Vector3).apply(math.sin),
			},
		})),
	},
	cos: {
		displayName: "Cosine",
		description: "Calculates a cosine of input",
		modelSource: autoModel("GenericLogicBlockPrefab", "COS", categories.trigonometry),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value: valueType === "number" ? math.cos(value as number) : (value as Vector3).apply(math.cos),
			},
		})),
	},
	tan: {
		displayName: "Tangent",
		description: "Calculates a tangent of input",
		modelSource: autoModel("GenericLogicBlockPrefab", "TAN", categories.trigonometry),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value: valueType === "number" ? math.tan(value as number) : (value as Vector3).apply(math.tan),
			},
		})),
	},
	asin: {
		displayName: "Arcsine",
		description: "The inverse of Sine",
		page: inverseSinCosPage,
		modelSource: autoModel("GenericLogicBlockPrefab", "ASIN", categories.trigonometry),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => {
			const result = valueType === "number" ? math.asin(value as number) : (value as Vector3).apply(math.asin);
			if (!isFiniteValue(result)) return BlockLogicValueResults.availableLater;

			return { result: { type: valueType, value: result } };
		}),
	},
	acos: {
		displayName: "Arccosine",
		description: "The inverse of Cosine",
		page: inverseSinCosPage,
		modelSource: autoModel("GenericLogicBlockPrefab", "ACOS", categories.trigonometry),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => {
			const result = valueType === "number" ? math.acos(value as number) : (value as Vector3).apply(math.acos);
			if (!isFiniteValue(result)) return BlockLogicValueResults.availableLater;

			return { result: { type: valueType, value: result } };
		}),
	},
	atan: {
		displayName: "Arctangent",
		description: "The inverse of Tangent",
		modelSource: autoModel("GenericLogicBlockPrefab", "ATAN", categories.trigonometry),
		search: { partialAliases: ["atan"] },
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value: valueType === "number" ? math.atan(value as number) : (value as Vector3).apply(math.atan),
			},
		})),
	},
	deg: {
		displayName: "To degrees",
		description: "Converts input value given in radians, into degrees",
		modelSource: autoModel("GenericLogicBlockPrefab", "DEG", categories.trigonometry),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value: valueType === "number" ? math.deg(value as number) : (value as Vector3).apply(math.deg),
			},
		})),
	},
	rad: {
		displayName: "To radians",
		description: "Converts input value given in degrees, into radians",
		modelSource: autoModel("GenericLogicBlockPrefab", "RAD", categories.trigonometry),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value: valueType === "number" ? math.rad(value as number) : (value as Vector3).apply(math.rad),
			},
		})),
	},

	atan2: {
		displayName: "Arctangent 2",
		description: "No way they made a sequel",
		page: atan2Page,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "ATAN2", categories.trigonometry),
		search: {
			partialAliases: ["atan2"],
		},
		logic: logic(
			{
				inputOrder: ["y", "x"],
				input: {
					y: defpartsf.number("Y"),
					x: defpartsf.number("X"),
				},
				output: {
					result: {
						displayName: "Result",
						types: ["number"],
					},
				},
			},
			({ y, x }) => ({
				result: { type: "number", value: math.atan2(y, x) },
			}),
		),
	},
	ilcos: {
		displayName: "Inverse Law of Cosines",
		description: "Angle C of triangle abc, AVAILABLELATER if the triangle is invalid",
		page: inverseLawOfCosinesPage,
		search: {
			aliases: ["ik", "arm", "leg", "ilcos"],
		},
		logic: logic(
			{
				inputOrder: ["a", "b", "c"],
				input: {
					a: defpartsf.number("a"),
					b: defpartsf.number("b"),
					c: defpartsf.number("c"),
				},
				output: {
					result: {
						displayName: "C",
						types: ["number"],
					},
				},
			},
			({ a, b, c }) => {
				const [a2, b2, c2] = [a ** 2, b ** 2, c ** 2];
				const check = (a2 + b2 - c2) / (2 * a * b);
				if (math.abs(check) > 1 || check !== check) return BlockLogicValueResults.availableLater;
				return {
					result: { type: "number", value: math.acos(check) },
				};
			},
		),
	},
	signedangle: {
		displayName: "To signed",
		description: "Converts 0-360° to ±180°",
		page: signedAnglePage,
		search: { aliases: ["180", "360", "azimuth"] },
		modelSource: autoModel("GenericLogicBlockPrefab", "±180°", categories.trigonometry),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => {
			const toSignedAngle = (n: number) => {
				const deg = math.fmod(n, 360);
				return deg > 180 ? deg - 360 : deg < -180 ? deg + 360 : deg;
			};
			return {
				result: {
					type: valueType,
					value:
						valueType === "number"
							? toSignedAngle(value as number)
							: (value as Vector3).apply(toSignedAngle),
				},
			};
		}),
	},
	unsignedangle: {
		displayName: "To unsigned",
		description: "Converts ±180° to 0-360°",
		page: unsignedAnglePage,
		modelSource: autoModel("GenericLogicBlockPrefab", "360°", categories.trigonometry),
		search: { aliases: ["180", "360", "heading", "reflex"] },
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => {
			const toUnsignedAngle = (n: number) => {
				const deg = math.fmod(n, 360);
				return deg < 0 ? deg + 360 : deg;
			};
			return {
				result: {
					type: valueType,
					value:
						valueType === "number"
							? toUnsignedAngle(value as number)
							: (value as Vector3).apply(toUnsignedAngle),
				},
			};
		}),
	},
} as const satisfies BlockBuildersWithoutIdAndDefaults;

const objectWorldTransformerPage = BlockCreation.page((article) => {
	article.addPage("World and object space");
	{
		article.addHeader("An origin to measure from");
		article.addImage(108157563060629, undefined, { aspect: 1024 / 612 });
		article.addBody(
			"<b>Origin position</b> and <b>Origin rotation</b> place an origin in the world. The rotation is in radians around X, Y and Z.",
		);
		article.addBody(
			"With <b>To object?</b> true, <b>Position</b> is a world position, and <b>Result</b> is the same point measured from the origin, along the origin's own axes.",
		);
		article.addBody(
			"With To object? false, Position is measured from the origin, and Result is the world position it lands on.",
		);
	}
});

const orientationToDirectionPage = BlockCreation.page(
	(article) => {
		article.addPage("Orientation to direction");
		{
			article.addHeader("Which way it faces");
			article.addBody("<b>Orientation</b> is a rotation in radians around X, Y and Z.");
			article.addBody(
				"<b>Direction</b> is the way the front of an object faces after that rotation. It is always 1 long.",
			);
			article.addBody("An Orientation of (0, 0, 0) gives a Direction of (0, 0, -1).");
			article.addBody("Direction To Orientation does the reverse.");
		}
	},
	{ related: ["vec3directiontorot"] },
);

const directionToOrientationPage = BlockCreation.page(
	(article) => {
		article.addPage("Direction to orientation");
		{
			article.addHeader("A rotation that faces a direction");
			article.addBody("<b>Direction</b> can be any length; only the way it points matters.");
			article.addBody(
				"<b>Orientation</b> is the rotation in radians around X, Y and Z that turns the front of an object toward Direction.",
			);
			article.addBody("The object is not tilted to the side: its top stays as close to world up as it can.");
			article.addBody("Orientation To Direction does the reverse.");
		}
	},
	{ related: ["vec3rottodirection"] },
);

const normalizePage = BlockCreation.page((article) => {
	article.addPage("Unit vector");
	{
		article.addHeader("A length of 1");
		article.addBody("<b>Normalized</b> points the same way as <b>Value</b> but is always 1 long.");
		article.addBody("A zero vector has no direction, so every axis of Normalized comes out as NaN (not a number).");
	}
});

const vec3 = {
	vec3combiner: {
		displayName: "Vector3 Combiner",
		description: "Returns a vector combined from input values",
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "VEC3 COMB", categories.converterVector),
		logic: logic(
			{
				inputOrder: ["value_x", "value_y", "value_z"],
				input: {
					value_x: defpartsf.number("X"),
					value_y: defpartsf.number("Y"),
					value_z: defpartsf.number("Z"),
				},
				output: {
					result: {
						displayName: "Result",
						types: ["vector3"],
					},
				},
			},
			({ value_x, value_y, value_z }) => ({
				result: { type: "vector3", value: new Vector3(value_x, value_y, value_z) },
			}),
		),
	},
	vec3splitter: {
		displayName: "Vector3 Splitter",
		description: "Splits a vector into three numbers",
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "VEC3 SPLIT", categories.converterVector),
		logic: logic(
			{
				outputOrder: ["result_x", "result_y", "result_z"],
				input: {
					value: defpartsf.vector3("Value"),
				},
				output: {
					result_x: {
						displayName: "X",
						types: ["number"],
					},
					result_y: {
						displayName: "Y",
						types: ["number"],
					},
					result_z: {
						displayName: "Z",
						types: ["number"],
					},
				},
			},
			({ value }) => ({
				result_x: { type: "number", value: value.X },
				result_y: { type: "number", value: value.Y },
				result_z: { type: "number", value: value.Z },
			}),
		),
	},

	vec3magnitude: {
		displayName: "Vector3 Magnitude",
		description: "Returns length of the given vector",
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "VEC3 MAG", categories.converterVector),
		logic: logic(
			{
				input: {
					value: defpartsf.vector3("Value"),
				},
				output: {
					result: {
						displayName: "Magnitude",
						types: ["number"],
					},
				},
			},
			({ value }) => ({
				result: { type: "number", value: value.Magnitude },
			}),
		),
	},
	vec3normalize: {
		displayName: "Vector3 Normalize",
		description: "Creates a unit vector with the direction of the given vector",
		page: normalizePage,
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "VEC3 NORM", categories.converterVector),
		search: {
			aliases: ["unit"],
		},
		logic: logic(
			{
				input: {
					value: defpartsf.vector3("Value"),
				},
				output: {
					result: {
						displayName: "Normalized",
						types: ["vector3"],
					},
				},
			},
			({ value }) => ({
				result: { type: "vector3", value: value.Unit },
			}),
		),
	},

	vec3objectworldtransformer: {
		displayName: "Vector3 Object/World Transformer",
		description: "Converts a vector to the world or object space of the other vector",
		page: objectWorldTransformerPage,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "VEC3 OBJ/WLD", categories.converterVector),
		logic: logic(
			{
				inputOrder: ["toobject", "originpos", "originrot", "inposition"],
				input: {
					toobject: {
						displayName: "To object?",
						types: BlockConfigDefinitions.bool,
					},
					originpos: {
						displayName: "Origin position",
						types: BlockConfigDefinitions.vector3,
					},
					originrot: {
						displayName: "Origin rotation",
						types: BlockConfigDefinitions.vector3,
					},
					inposition: {
						displayName: "Position",
						types: BlockConfigDefinitions.vector3,
					},
				},
				output: {
					position: {
						displayName: "Result",
						types: ["vector3"],
					},
				},
			},
			({ toobject, originpos, originrot, inposition }) => {
				const origin = new CFrame(originpos).mul(CFrame.fromOrientation(originrot.X, originrot.Y, originrot.Z));
				const result = toobject ? origin.PointToObjectSpace(inposition) : origin.PointToWorldSpace(inposition);

				return { position: { type: "vector3", value: result } };
			},
		),
	},

	vec3crossproduct: {
		displayName: "Vector3 Cross product",
		description: "Calculates the cross product of the two vectors",
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "VEC3 CROSS", categories.converterVector),
		search: {
			aliases: ["unit"],
		},
		logic: logic(
			{
				input: {
					value1: defpartsf.vector3("Value 1"),
					value2: defpartsf.vector3("Value 2"),
				},
				output: {
					result: {
						displayName: "Cross",
						types: ["vector3"],
					},
				},
			},
			({ value1, value2 }) => ({
				result: { type: "vector3", value: value1.Cross(value2) },
			}),
		),
	},

	vec3dotproduct: {
		displayName: "Vector3 Dot product",
		description: "Calculates the dot product of the two given vectors",
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "VEC3 DOT", categories.converterVector),
		search: {
			aliases: ["unit"],
		},
		logic: logic(
			{
				input: {
					value1: defpartsf.vector3("Value 1"),
					value2: defpartsf.vector3("Value 2"),
				},
				output: {
					result: {
						displayName: "Dot",
						types: ["number"],
					},
				},
			},
			({ value1, value2 }) => ({
				result: { type: "number", value: value1.Dot(value2) },
			}),
		),
	},

	vec3rottodirection: {
		displayName: "Orientation To Direction",
		description: "Calculates the direction vector from an orientation",
		page: orientationToDirectionPage,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "ROT->DIR", categories.converterVector),
		search: {
			partialAliases: ["rotation"],
		},
		logic: logic(
			{
				input: {
					rotation: defpartsf.vector3("Orientation", { unit: "Radians" }),
				},
				output: {
					result: {
						displayName: "Direction",
						types: ["vector3"],
					},
				},
			},
			({ rotation }) => ({
				result: {
					type: "vector3",
					value: CFrame.fromOrientation(rotation.X, rotation.Y, rotation.Z).LookVector,
				},
			}),
		),
	},

	vec3directiontorot: {
		displayName: "Direction To Orientation",
		description: "Calculates the orientation vector from a direction",
		page: directionToOrientationPage,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "DIR->ROT", categories.converterVector),
		search: {
			partialAliases: ["rotation"],
		},
		logic: logic(
			{
				input: {
					direction: defpartsf.vector3("Direction", { unit: "Normal Vector" }),
				},
				output: {
					result: {
						displayName: "Orientation",
						types: ["vector3"],
					},
				},
			},
			({ direction }) => {
				const [x, y, z] = CFrame.lookAlong(new Vector3(), direction).ToOrientation();
				return { result: { type: "vector3", value: new Vector3(x, y, z) } };
			},
		),
	},
	vec3distance: {
		displayName: "Vector3 Distance",
		description: "Calculates the numeric distance between two vectors",
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "VEC3 DISTANCE", categories.converterVector),
		search: { partialAliases: ["far", "range", "magnitude"] },
		logic: logic(
			{
				input: {
					p1: defpartsf.vector3("P1"),
					p2: defpartsf.vector3("P2"),
				},
				output: {
					result: {
						displayName: "Distance",
						types: ["number"],
					},
				},
			},
			({ p1, p2 }) => {
				return { result: { type: "number", value: p1.sub(p2).Magnitude } };
			},
		),
	},
	vec3rearrange: {
		displayName: "Vector3 Rearrange",
		description: "Converts XYZ to ZYX, or any other configured form",
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "VEC3 REARRANGE", categories.converterVector),
		search: { partialAliases: ["shuffle"] },
		logic: logic(
			{
				input: {
					input: defpartsf.vector3("Input", { unit: "XYZ" }),
					order: {
						displayName: "Axis Order",
						tooltip: "Output structure",
						types: {
							enum: {
								config: "xyz",
								elementOrder: ["xyz", "xzy", "yxz", "yzx", "zxy", "zyx"],
								elements: {
									xyz: { displayName: "XYZ" },
									xzy: { displayName: "XZY" },
									yxz: { displayName: "YXZ" },
									yzx: { displayName: "YZX" },
									zxy: { displayName: "ZXY" },
									zyx: { displayName: "ZYX" },
								},
							},
						},
						connectorHidden: true,
					},
				},
				output: {
					result: {
						displayName: "Result",
						types: ["vector3"],
					},
				},
			},
			({ input, order }) => {
				const axes: Record<string, number> = { x: input.X, y: input.Y, z: input.Z };
				return {
					result: {
						type: "vector3",
						value: new Vector3(axes[order.sub(1, 1)], axes[order.sub(2, 2)], axes[order.sub(3, 3)]),
					},
				};
			},
		),
	},
	vec3fromnum: {
		displayName: "Vector3 From Number",
		description: "Returns a vector constructed from the given number (n, n, n)",
		modelSource: autoModel("GenericLogicBlockPrefab", "FROM NUM", categories.converterVector),
		search: {
			partialAliases: ["zero", "one", "number to vector3"],
		},
		logic: logic(
			{
				input: {
					value: defpartsf.number("Value"),
				},
				output: {
					result: {
						displayName: "Result",
						types: ["vector3"],
					},
				},
			},
			({ value }) => {
				return { result: { type: "vector3", value: new Vector3(value, value, value) } };
			},
		),
	},
} as const satisfies BlockBuildersWithoutIdAndDefaults;

const colorCombinerPage = BlockCreation.page((article) => {
	article.addPage("Mixing a color");
	{
		article.addHeader("Red, green and blue");
		article.addBody("<b>R</b>, <b>G</b> and <b>B</b> are the red, green and blue amounts, each from 0 to 255.");
		article.addBody("Numbers below 0 count as 0, and numbers above 255 count as 255.");
		article.addBody("Color Splitter does the reverse.");
	}
});

const colorFromVectorPage = BlockCreation.page((article) => {
	article.addPage("Vector to color");
	{
		article.addHeader("X, Y and Z are red, green and blue");
		article.addBody("X is red, Y is green and Z is blue, each from 0 to 255.");
		article.addBody("Numbers below 0 count as 0, and numbers above 255 count as 255.");
		article.addBody("Color To Vector3 does the reverse.");
	}
});

const colorFromHexPage = BlockCreation.page((article) => {
	article.addPage("Color from text");
	{
		article.addHeader("Writing a HEX code");
		article.addBody(
			"<b>HEX</b> is a web color code: six characters like FFAA00, or the three-character short form FA0, which means the same.",
		);
		article.addBody("A # in front is allowed, and upper or lower case both work.");
		article.addBody("Any other text, including an empty HEX, is not a code, and the block burns.");
	}
});

const colorToHexPage = BlockCreation.page(
	(article) => {
		article.addPage("Color to text");
		{
			article.addHeader("The HEX code");
			article.addBody("<b>Result</b> is the color as six characters, like FFAA00, with no # in front.");
			article.addBody("Color From HEX String turns it back into the same color.");
		}
	},
	{ related: ["colorfromhex"] },
);

const colorFromHsvPage = BlockCreation.page((article) => {
	article.addPage("Hue, saturation, value");
	{
		article.addHeader("Each part from 0 to 1");
		article.addBody("X is the hue, Y the saturation and Z the value (brightness), each from 0 to 1.");
		article.addBody("Numbers below 0 count as 0, and numbers above 1 count as 1.");
		article.addBody("Color To HSV Vector does the reverse, giving each part from 0 to 1.");
	}
});

const color = {
	colorcombiner: {
		displayName: "Color Combiner",
		description: "Returns a color combined from three numbers (0-255)",
		page: colorCombinerPage,
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "CLR COMB", categories.converterColor),
		logic: logic(
			{
				inputOrder: ["value_r", "value_g", "value_b"],
				input: {
					value_r: defpartsf.numberOrByte("R"),
					value_g: defpartsf.numberOrByte("G"),
					value_b: defpartsf.numberOrByte("B"),
				},
				output: {
					result: {
						displayName: "Result",
						types: ["color"],
					},
				},
			},
			({ value_r, value_g, value_b }) => ({
				result: {
					type: "color",
					value: Color3.fromRGB(
						math.clamp(value_r, 0, 255),
						math.clamp(value_g, 0, 255),
						math.clamp(value_b, 0, 255),
					),
				},
			}),
		),
	},
	colorfromvec: {
		displayName: "Color From Vector3",
		description: "Converts a vector (0-255) to color",
		page: colorFromVectorPage,
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "VEC3->CLR", categories.converterColor),
		search: { partialAliases: ["vector3 to color"] },
		logic: logic(
			{
				input: {
					input: defpartsf.vector3("Input"),
				},
				output: {
					result: {
						displayName: "Result",
						types: ["color"],
					},
				},
			},
			({ input }) => ({
				result: {
					type: "color",
					value: Color3.fromRGB(
						math.clamp(input.X, 0, 255),
						math.clamp(input.Y, 0, 255),
						math.clamp(input.Z, 0, 255),
					),
				},
			}),
		),
	},

	colorsplitter: {
		displayName: "Color Splitter",
		description: "Splits a color into three numbers (0-255)",
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "CLR SPLIT", categories.converterColor),
		logic: logic(
			{
				outputOrder: ["result_r", "result_g", "result_b"],
				input: {
					value: defpartsf.color("Value"),
				},
				output: {
					result_r: {
						displayName: "R",
						types: ["number"],
					},
					result_g: {
						displayName: "G",
						types: ["number"],
					},
					result_b: {
						displayName: "B",
						types: ["number"],
					},
				},
			},
			({ value }) => ({
				result_r: { type: "number", value: math.floor(value.R * 255) },
				result_g: { type: "number", value: math.floor(value.G * 255) },
				result_b: { type: "number", value: math.floor(value.B * 255) },
			}),
		),
	},
	colortovec: {
		displayName: "Color To Vector3",
		description: "Convert a color to vector (0-255)",
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "CLR->VEC3", categories.converterColor),
		logic: logic(
			{
				input: {
					value: defpartsf.color("Value"),
				},
				output: {
					result: {
						displayName: "Result",
						types: ["vector3"],
					},
				},
			},
			({ value }) => ({
				result: {
					type: "vector3",
					value: new Vector3(math.floor(value.R * 255), math.floor(value.G * 255), math.floor(value.B * 255)),
				},
			}),
		),
	},

	colorfromhex: {
		displayName: "Color From HEX String",
		description: "Converts a HEX string (#FA1298) to color",
		page: colorFromHexPage,
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "HEX->CLR", categories.converterColor),
		logic: logic(
			{
				input: {
					input: defpartsf.string("HEX"),
				},
				output: {
					result: {
						displayName: "Result",
						types: ["color"],
					},
				},
			},
			({ input }) => ({
				result: { type: "color", value: Color3.fromHex(input) },
			}),
		),
	},
	colortohex: {
		displayName: "Color To HEX String",
		description: "Converts a color to a HEX string (FA1298)",
		page: colorToHexPage,
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "CLR->HEX", categories.converterColor),
		logic: logic(
			{
				input: {
					input: defpartsf.color("HEX"),
				},
				output: {
					result: {
						displayName: "Result",
						types: ["string"],
					},
				},
			},
			({ input }) => ({
				result: { type: "string", value: input.ToHex() },
			}),
		),
	},

	colorfromhsvvec: {
		displayName: "Color From HSV Vector",
		description: "Converts an HSV vector (0-1) to color",
		page: colorFromHsvPage,
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "HSV->CLR", categories.converterColor),
		logic: logic(
			{
				input: {
					input: defpartsf.vector3("Input"),
				},
				output: {
					result: {
						displayName: "Result",
						types: ["color"],
					},
				},
			},
			({ input }) => ({
				result: {
					type: "color",
					value: Color3.fromHSV(
						math.clamp(input.X, 0, 1),
						math.clamp(input.Y, 0, 1),
						math.clamp(input.Z, 0, 1),
					),
				},
			}),
		),
	},
	colortohsvvec: {
		displayName: "Color To HSV Vector",
		description: "Converts a color to an HSV vector (0-1)",
		modelSource: autoModel("TripleGenericLogicBlockPrefab", "CLR->HSV", categories.converterColor),
		logic: logic(
			{
				input: {
					input: defpartsf.color("Input"),
				},
				output: {
					result: {
						displayName: "Result",
						types: ["vector3"],
					},
				},
			},
			({ input }) => {
				const [h, s, v] = input.ToHSV();
				return {
					result: { type: "vector3", value: new Vector3(h, s, v) },
				};
			},
		),
	},
} as const satisfies BlockBuildersWithoutIdAndDefaults;

const boolToNumberPage = BlockCreation.page((article) => {
	article.addPage("Bool to number");
	{
		article.addHeader("Choosing the true number");
		article.addBody("When <b>Value</b> is false, <b>Result</b> is 0.");
		article.addBody("When Value is true, Result is <b>True Value</b>, which is 1 unless you change it.");
	}
});

const bool = {
	numbertobool: {
		displayName: "Number to Bool",
		description: "Converts 0 into false and everything else into true",
		modelSource: autoModel("GenericLogicBlockPrefab", "NUM -> BOOL", categories.converter),
		logic: logic(
			{
				input: {
					value: defpartsf.number("Value"),
				},
				output: {
					result: {
						displayName: "Result",
						types: ["bool"],
					},
				},
			},
			({ value }) => ({
				result: { type: "bool", value: value !== 0 },
			}),
		),
	},
	booltonumber: {
		displayName: "Bool to Number",
		description: "Converts true into 1 and false into 0",
		page: boolToNumberPage,
		modelSource: autoModel("GenericLogicBlockPrefab", "BOOL -> NUM", categories.converter),
		logic: logic(
			{
				input: {
					value: defpartsf.bool("Value"),
					trueValue: {
						displayName: "True Value",
						types: { number: { config: 1 } },
					},
				},
				output: {
					result: {
						displayName: "Result",
						types: ["number"],
					},
				},
			},
			({ value, trueValue }) => ({
				result: { type: "number", value: value ? trueValue : 0 },
			}),
		),
	},
} as const satisfies BlockBuildersWithoutIdAndDefaults;

const byteMakerPage = BlockCreation.page(
	(article) => {
		article.addPage("Building a byte");
		{
			article.addHeader("Adding up bits");
			article.addBody(
				"Each input is one bit, worth the number in its name: 1, 2, 4, 8, 16, 32, 64 or 128. <b>Result</b> is the sum of the inputs that are true, from 0 to 255.",
			);
			article.addBody("For example, inputs 1 and 4 true give 5.");
			article.addBody("Byte Splitter does the reverse.");
		}
	},
	{ related: ["bytesplitter"] },
);

const byteSplitterPage = BlockCreation.page(
	(article) => {
		article.addPage("Splitting a byte");
		{
			article.addHeader("One output per bit");
			article.addBody(
				"Each output is named for the bit it shows: 1, 2, 4, 8, 16, 32, 64 and 128. It is true when that bit is part of <b>Byte</b>.",
			);
			article.addBody("For example, 5 turns on 1 and 4, and 255 turns on all eight.");
			article.addBody("Byte Maker does the reverse.");
		}
	},
	{ related: ["bytemaker"] },
);

const numberToBytePage = BlockCreation.page((article) => {
	article.addPage("Number to byte");
	{
		article.addHeader("Wrapping around");
		article.addBody(
			"A byte holds 0 to 255. Whole numbers outside that wrap around instead of stopping at the edge.",
		);
		article.addBody(
			"256 gives 0, 300 gives 44, and -1 gives 255. Decimals are rounded down first, so 2.5 gives 2.",
		);
	}
});

const byteNegatePage = BlockCreation.page((article) => {
	article.addPage("Negating a byte");
	{
		article.addHeader("256 minus the value");
		article.addBody("<b>Result</b> is 256 minus <b>Value</b>, so 1 gives 255 and 255 gives 1. 0 stays 0.");
	}
});

const byteRotateRightPage = BlockCreation.page((article) => {
	article.addPage("Rotating right");
	{
		article.addHeader("Bits wrap around");
		article.addBody(
			"Every bit moves <b>Shift</b> places to the right. Bits that fall off the right end come back in on the left.",
		);
		article.addBody("For example, 1 rotated right by 1 gives 128. A Shift of 8 gives Value back unchanged.");
		article.addBody("A Shift above 8 counts around again, so 9 does the same as 1.");
	}
});

const byteRotateLeftPage = BlockCreation.page((article) => {
	article.addPage("Rotating left");
	{
		article.addHeader("Bits wrap around");
		article.addBody(
			"Every bit moves <b>Shift</b> places to the left. Bits that fall off the left end come back in on the right.",
		);
		article.addBody("For example, 128 rotated left by 1 gives 1. A Shift of 8 gives Value back unchanged.");
		article.addBody("A Shift above 8 counts around again, so 9 does the same as 1.");
	}
});

const byte = {
	numbertobyte: {
		displayName: "Number to Byte",
		description: "Converts a number to a byte. Wraps past 0 to 255, so 256 becomes 0",
		page: numberToBytePage,
		modelSource: autoModel("ByteLogicBlockPrefab", "NUM TO BYTE", categories.converterByte),
		logic: logic(
			{
				input: {
					value: defpartsf.number("Value"),
				},
				output: {
					result: {
						displayName: "Result",
						types: ["byte"],
					},
				},
			},
			({ value }) => ({
				result: { type: "byte", value: math.floor(value) % 256 },
			}),
		),
	},
	bytetonumber: {
		displayName: "Byte To Number",
		description: "Numbers the bytes! Oh, wait.. no.. It converts Bytes to numbers!",
		modelSource: autoModel("ByteLogicBlockPrefab", "BYTE TO NUM", categories.converterByte),
		logic: logic(
			{
				input: {
					value: defpartsf.byte("Value"),
				},
				output: {
					result: {
						displayName: "Result",
						types: ["number"],
					},
				},
			},
			({ value }) => ({
				result: { type: "number", value: value },
			}),
		),
	},
	bytemaker: {
		displayName: "Byte Maker",
		description: "Makes bytes from bits and pieces",
		page: byteMakerPage,
		logic: logic(
			{
				inputOrder: ["1", "2", "4", "8", "16", "32", "64", "128"],
				input: {
					"1": defpartsf.bool("1"),
					"2": defpartsf.bool("2"),
					"4": defpartsf.bool("4"),
					"8": defpartsf.bool("8"),
					"16": defpartsf.bool("16"),
					"32": defpartsf.bool("32"),
					"64": defpartsf.bool("64"),
					"128": defpartsf.bool("128"),
				},
				output: {
					value: {
						displayName: "Result",
						types: ["byte"],
					},
				},
			},
			(inputs) => {
				const byte =
					((inputs["1"] ? 1 : 0) << 0) |
					((inputs["2"] ? 1 : 0) << 1) |
					((inputs["4"] ? 1 : 0) << 2) |
					((inputs["8"] ? 1 : 0) << 3) |
					((inputs["16"] ? 1 : 0) << 4) |
					((inputs["32"] ? 1 : 0) << 5) |
					((inputs["64"] ? 1 : 0) << 6) |
					((inputs["128"] ? 1 : 0) << 7);

				return {
					value: { type: "byte", value: byte },
				};
			},
		),
	},
	bytesplitter: {
		displayName: "Byte Splitter",
		description: "Another one bytes to bits",
		page: byteSplitterPage,
		logic: logic(
			{
				outputOrder: ["1", "2", "4", "8", "16", "32", "64", "128"],
				input: {
					value: defpartsf.byte("Byte"),
				},
				output: {
					"1": {
						displayName: "1",
						types: ["bool"],
					},
					"2": {
						displayName: "2",
						types: ["bool"],
					},
					"4": {
						displayName: "4",
						types: ["bool"],
					},
					"8": {
						displayName: "8",
						types: ["bool"],
					},
					"16": {
						displayName: "16",
						types: ["bool"],
					},
					"32": {
						displayName: "32",
						types: ["bool"],
					},
					"64": {
						displayName: "64",
						types: ["bool"],
					},
					"128": {
						displayName: "128",
						types: ["bool"],
					},
				},
			},
			({ value }) => {
				return {
					"1": { type: "bool", value: ((value >> 0) & 1) === 1 },
					"2": { type: "bool", value: ((value >> 1) & 1) === 1 },
					"4": { type: "bool", value: ((value >> 2) & 1) === 1 },
					"8": { type: "bool", value: ((value >> 3) & 1) === 1 },
					"16": { type: "bool", value: ((value >> 4) & 1) === 1 },
					"32": { type: "bool", value: ((value >> 5) & 1) === 1 },
					"64": { type: "bool", value: ((value >> 6) & 1) === 1 },
					"128": { type: "bool", value: ((value >> 7) & 1) === 1 },
				};
			},
		),
	},

	bytenot: {
		displayName: "Byte NOT",
		description: "It's the same NOT operation but for each bit of input bytes.",
		modelSource: autoModel("DoubleByteLogicBlockPrefab", "BNOT", categories.byte),
		logic: logic(defs.byte1_byte, ({ value }) => ({
			result: { type: "byte", value: ~value & 0xff },
		})),
	},
	byteneg: {
		displayName: "Byte NEGATE",
		description: "Negates the input byte.",
		page: byteNegatePage,
		modelSource: autoModel("ByteLogicBlockPrefab", "BNEG", categories.byte),
		logic: logic(defs.byte1_byte, ({ value }) => ({
			result: { type: "byte", value: -value & 0xff },
		})),
	},

	bytexor: {
		displayName: "Byte XOR",
		description: "It's the same XOR operation but for each bit of input bytes.",
		modelSource: autoModel("DoubleByteLogicBlockPrefab", "BXOR", categories.byte),
		logic: logic(defs.byte2_byte, ({ value1, value2 }) => ({
			result: { type: "byte", value: value1 ^ value2 },
		})),
	},
	bytexnor: {
		displayName: "Byte XNOR",
		description: "It's the same XNOR operation but for each bit of input bytes.",
		modelSource: autoModel("DoubleByteLogicBlockPrefab", "BXNOR", categories.byte),
		logic: logic(defs.byte2_byte, ({ value1, value2 }) => ({
			result: { type: "byte", value: ~(value1 ^ value2) & 0xff },
		})),
	},
	byteand: {
		displayName: "Byte AND",
		description: "It's the same AND operation but for each bit of input bytes.",
		modelSource: autoModel("DoubleByteLogicBlockPrefab", "BAND", categories.byte),
		logic: logic(defs.byte2_byte, ({ value1, value2 }) => ({
			result: { type: "byte", value: value1 & value2 },
		})),
	},
	bytenand: {
		displayName: "Byte NAND",
		description: "It's the same NAND operation but for each bit of input bytes.",
		modelSource: autoModel("DoubleByteLogicBlockPrefab", "BNAND", categories.byte),
		logic: logic(defs.byte2_byte, ({ value1, value2 }) => ({
			result: { type: "byte", value: ~(value1 & value2) & 0xff },
		})),
	},
	byteor: {
		displayName: "Byte OR",
		description: "It's the same OR operation but for each bit of input bytes.",
		modelSource: autoModel("DoubleByteLogicBlockPrefab", "BOR", categories.byte),
		logic: logic(defs.byte2_byte, ({ value1, value2 }) => ({
			result: { type: "byte", value: value1 | value2 },
		})),
	},
	bytenor: {
		displayName: "Byte NOR",
		description: "It's the same NOR operation but for each bit of input bytes.",
		modelSource: autoModel("DoubleByteLogicBlockPrefab", "BNOR", categories.byte),
		logic: logic(defs.byte2_byte, ({ value1, value2 }) => ({
			result: { type: "byte", value: ~(value1 | value2) & 0xff },
		})),
	},
	byterotateright: {
		displayName: "Byte Rotate Right",
		description: "Moves every bit right. Bits that fall off come back on the left",
		page: byteRotateRightPage,
		modelSource: autoModel("DoubleByteLogicBlockPrefab", "BRR", categories.byte),
		logic: logic(defs.byteshift, ({ value1: num, value2: shift }) => ({
			result: { type: "byte", value: ((num >>> (shift % 8)) | (num << (8 - (shift % 8)))) & 0xff },
		})),
	},
	byterotateleft: {
		displayName: "Byte Rotate Left",
		description: "Moves every bit left. Bits that fall off come back on the right",
		page: byteRotateLeftPage,
		modelSource: autoModel("DoubleByteLogicBlockPrefab", "BRL", categories.byte),
		logic: logic(defs.byteshift, ({ value1: num, value2: shift }) => ({
			result: { type: "byte", value: ((num << (shift % 8)) | (num >>> (8 - (shift % 8)))) & 0xff },
		})),
	},
	byteshiftright: {
		displayName: "Byte Shift Right",
		description: "Shifts bits to right!",
		modelSource: autoModel("DoubleByteLogicBlockPrefab", "BSHR", categories.byte),
		logic: logic(defs.byteshift, ({ value1: num, value2: shift }) => ({
			result: { type: "byte", value: (num >> shift) & 0xff },
		})),
	},
	byteshiftleft: {
		displayName: "Byte Shift Left",
		description: "Shifts bits to left!",
		modelSource: autoModel("DoubleByteLogicBlockPrefab", "BSHL", categories.byte),
		logic: logic(defs.byteshift, ({ value1: num, value2: shift }) => ({
			result: { type: "byte", value: (num << shift) & 0xff },
		})),
	},
	bytearithmeticshiftright: {
		displayName: "Byte Arithmetic Shift Right",
		description: "Honestly, I have ZERO idea what it does, Maks made it.",
		modelSource: autoModel("DoubleByteLogicBlockPrefab", "BASHR", categories.byte),
		logic: logic(defs.byteshift, ({ value1: num, value2: shift }) => ({
			result: {
				type: "byte",
				value: ((num >> shift) | ((num & 0x80) !== 0 ? 0xff << math.max(8 - shift, 0) : 0)) & 0xff,
			},
		})),
	},
} as const satisfies BlockBuildersWithoutIdAndDefaults;

const units = {
	studstometers: {
		displayName: "Studs to Meters",
		description: "Converts studs to meters.",
		modelSource: autoModel("ConstLogicBlockPrefab", "ST -> M", categories.converterUnits),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value:
					valueType === "number"
						? (value as number) * GameDefinitions.STUDS_TO_METERS
						: (value as Vector3).mul(GameDefinitions.STUDS_TO_METERS),
			},
		})),
	},
	meterstostuds: {
		displayName: "Meters to Studs",
		description: "Converts meters to studs.",
		modelSource: autoModel("ConstLogicBlockPrefab", "M -> ST", categories.converterUnits),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value:
					valueType === "number"
						? (value as number) / GameDefinitions.STUDS_TO_METERS
						: (value as Vector3).div(GameDefinitions.STUDS_TO_METERS),
			},
		})),
	},
	rmustokg: {
		displayName: "RMU to KG",
		description: "Converts Roblox Mass Units to Kilogramms.",
		modelSource: autoModel("ConstLogicBlockPrefab", "RMU -> KG", categories.converterUnits),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value:
					valueType === "number"
						? (value as number) * GameDefinitions.RMU_TO_KG
						: (value as Vector3).mul(GameDefinitions.RMU_TO_KG),
			},
		})),
	},
	kgtormu: {
		displayName: "KG to RMU",
		description: "Converts Kilogramms to Roblox Mass Units.",
		modelSource: autoModel("ConstLogicBlockPrefab", "KG -> RMU", categories.converterUnits),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value:
					valueType === "number"
						? (value as number) / GameDefinitions.RMU_TO_KG
						: (value as Vector3).div(GameDefinitions.RMU_TO_KG),
			},
		})),
	},
	radtorpm: {
		displayName: "Radians to RPM",
		description: "Converts Radians to Revolutions Per Minute",
		modelSource: autoModel("ConstLogicBlockPrefab", "RAD -> RPM", categories.converterUnits),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value:
					valueType === "number"
						? (value as number) * GameDefinitions.RADIANS_TO.rpm
						: (value as Vector3).mul(GameDefinitions.RADIANS_TO.rpm),
			},
		})),
	},
	rpmtorad: {
		displayName: "RPM to Radians",
		description: "Converts Revolutions Per Minute to Radians",
		modelSource: autoModel("ConstLogicBlockPrefab", "RPM -> RAD", categories.converterUnits),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value:
					valueType === "number"
						? (value as number) / GameDefinitions.RADIANS_TO.rpm
						: (value as Vector3).div(GameDefinitions.RADIANS_TO.rpm),
			},
		})),
	},
	studstofeet: {
		displayName: "Studs to Feet",
		description: "Converts studs to feet.",
		search: { aliases: ["ft"] },
		modelSource: autoModel("ConstLogicBlockPrefab", "ST -> FT", categories.converterUnits),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value:
					valueType === "number"
						? (value as number) * GameDefinitions.STUDS_TO_FEET
						: (value as Vector3).mul(GameDefinitions.STUDS_TO_FEET),
			},
		})),
	},
	studstomph: {
		displayName: "Studs/s to MPH",
		description: "Converts studs per second to miles per hour.",
		search: { aliases: ["freedom"], partialAliases: ["miles"] },
		modelSource: autoModel("ConstLogicBlockPrefab", "ST/S -> MPH", categories.converterUnits),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value:
					valueType === "number"
						? (value as number) * GameDefinitions.STUDS_TO_MPH
						: (value as Vector3).mul(GameDefinitions.STUDS_TO_MPH),
			},
		})),
	},
	studstokmh: {
		displayName: "Studs/s to KM/H",
		description: "Converts studs per second to kilometers per hour.",
		search: { aliases: ["kmh"], partialAliases: ["kilometer"] },
		modelSource: autoModel("ConstLogicBlockPrefab", "ST/S -> KM/H", categories.converterUnits),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value:
					valueType === "number"
						? (value as number) * GameDefinitions.STUDS_TO_KMH
						: (value as Vector3).mul(GameDefinitions.STUDS_TO_KMH),
			},
		})),
	},
	torquetonm: {
		displayName: "Torque to Newton-Meter",
		description: "Converts Roblox torque to Newton-Meter.",
		search: { aliases: ["nm", "n-m", "n/m"] },
		modelSource: autoModel("ConstLogicBlockPrefab", "TRQ -> NM", categories.converterUnits),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value:
					valueType === "number"
						? (value as number) * GameDefinitions.TORQUE_TO_NM
						: (value as Vector3).mul(GameDefinitions.TORQUE_TO_NM),
			},
		})),
	},
	torquetolbft: {
		displayName: "Torque to Pound-Feet",
		description: "Converts Roblox torque to Pound-Feet.",
		search: { aliases: ["lbft", "lb-ft", "lb/ft"] },
		modelSource: autoModel("ConstLogicBlockPrefab", "TRQ -> LB-FT", categories.converterUnits),
		logic: logic(defs.numOrVec1_numOrVec, ({ value, valueType }) => ({
			result: {
				type: valueType,
				value:
					valueType === "number"
						? (value as number) * GameDefinitions.TORQUE_TO_LBFT
						: (value as Vector3).mul(GameDefinitions.TORQUE_TO_LBFT),
			},
		})),
	},
} as const satisfies BlockBuildersWithoutIdAndDefaults;

const switchPage = BlockCreation.page((article) => {
	article.addPage("Passing a value through");
	{
		article.addHeader("Enabled");
		article.addBody("While <b>Enabled</b> is true, <b>Result</b> gives <b>Value</b> as it is.");
		article.addBody("While Enabled is false, Result has no value (AVAILABLELATER).");
	}
});

const other = {
	buffer: {
		displayName: "Buffer",
		description: "Returns input value as output, useful for logic organization",
		logic: logic(
			{
				input: {
					value: defpartsf.any("Value", { group: "1", configHidden: true }),
				},
				output: {
					result: {
						displayName: "Result",
						types: asMap(BlockConfigDefinitions.any).keys(),
						group: "1",
					},
				},
			},
			({ value, valueType }) => ({
				result: { type: valueType, value },
			}),
		),
	},
	switch: {
		displayName: "Switch",
		description: "Toggleable buffer",
		page: switchPage,
		modelSource: autoModel("GenericLogicBlockPrefab", "SWITCH", categories.other),
		logic: logic(
			{
				inputOrder: ["value", "enable"],
				input: {
					enable: defpartsf.bool("Enabled"),
					value: defpartsf.any("Value", { group: "1" }),
				},
				output: {
					result: {
						displayName: "Result",
						types: asMap(BlockConfigDefinitions.any).keys(),
						group: "1",
					},
				},
			},
			({ value, valueType, enable }) =>
				enable ? { result: { type: valueType, value: value } } : BlockLogicValueResults.availableLater,
		),
	},
	unixtime: {
		displayName: "UNIX Time",
		description: "Returns the amount of seconds since January 1st, 1970 at 00:00 UTC",
		modelSource: autoModel("ConstLogicBlockPrefab", "UNIX", BlockCreation.Categories.other),
		logic: logic(
			{
				input: {},
				output: {
					result: {
						displayName: "Time",
						types: ["number"],
					},
				},
			},
			() => ({
				result: { type: "number", value: DateTime.now().UnixTimestampMillis / 1000 },
			}),
		),
	},
} as const satisfies BlockBuildersWithoutIdAndDefaults;

const test: {} = !RunService.IsStudio()
	? {}
	: ({
			testblock: {
				displayName: "TEST BLOCK",
				description: "Test block to test the block; Studio only",
				modelSource: {
					model: BlockCreation.Model.fAutoCreated("DoubleGenericLogicBlockPrefab", "TEST"),
					category: () => [],
				},
				logic: logic(
					{
						input: {
							value: {
								displayName: "Value",
								types: {
									number: {
										config: 0,
										control: {
											min: 0.15,
											max: 10,
											config: {
												enabled: true,
												startValue: 0,
												mode: {
													type: "smooth",
													instant: {
														mode: "onRelease",
													},
													smooth: {
														speed: 1,
														mode: "stopOnRelease",
													},
												},
												keys: [
													{ key: "R", value: 10 },
													{ key: "F", value: 0.15 },
												],
											},
										},
									},
								},
							},
						},
						output: {
							result: {
								displayName: "Result",
								types: ["number"],
							},
						},
					},
					({ value, valueType }) => ({
						result: { type: valueType, value },
					}),
				),
			},
		} as const satisfies BlockBuildersWithoutIdAndDefaults);

//

const list: BlockBuildersWithoutIdAndDefaults = {
	...maths,
	...constants,
	...trigonometry,
	...vec3,
	...color,
	...bool,
	...byte,
	...other,
	...units,
	...test,
};
export const BasicOperationBlocks = BlockCreation.arrayFromObject(list);
