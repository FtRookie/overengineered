import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder, BlockCategoryPath, BlockModelSource } from "shared/blocks/Block";

const autoModel = (prefab: BlockCreation.Model.PrefabName, text: string, category: BlockCategoryPath) => {
	return {
		model: BlockCreation.Model.fAutoCreated(prefab, text),
		category: () => category,
	} satisfies BlockModelSource;
};
namespace StringUpperCase {
	const definition = {
		input: {
			value: {
				displayName: "Text",
				types: BlockConfigDefinitions.string,
			},
		},
		output: {
			result: {
				displayName: "Result",
				types: ["string"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			this.on(({ value }) => this.output.result.set("string", value.fullUpper()));
		}
	}

	const page = BlockCreation.page((article) => {
		article.addPage("Upper case");
		{
			article.addHeader("Capitals");
			article.addBody("Lower case letters in <b>Text</b> become capitals. Everything else stays as it is.");
			article.addBody("This works for letters outside English too, such as Cyrillic and accented letters.");
		}
	});

	export const block = {
		...BlockCreation.defaults,
		id: "stringuppercase",
		displayName: "String upper case",
		description: "Returns the given string but converted to the upper case.",
		page,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "strucase", BlockCreation.Categories.string),
		search: { aliases: ["text", "size", "big"] },
		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}
namespace StringLowerCase {
	const definition = {
		input: {
			value: {
				displayName: "Text",
				types: BlockConfigDefinitions.string,
			},
		},
		output: {
			result: {
				displayName: "Result",
				types: ["string"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			this.on(({ value }) => this.output.result.set("string", value.fullLower()));
		}
	}

	const page = BlockCreation.page((article) => {
		article.addPage("Lower case");
		{
			article.addHeader("Lower case");
			article.addBody("Capital letters in <b>Text</b> become lower case. Everything else stays as it is.");
			article.addBody("This works for letters outside English too, such as Cyrillic and accented letters.");
		}
	});

	export const block = {
		...BlockCreation.defaults,
		id: "stringlowercase",
		displayName: "String lower case",
		description: "Returns the given string but converted to the lower case.",
		page,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "strlcase", BlockCreation.Categories.string),
		search: { aliases: ["text", "size"] },
		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}
namespace StringConcat {
	const definition = {
		inputOrder: ["string1", "string2"],
		input: {
			string1: {
				displayName: "Text 1",
				types: BlockConfigDefinitions.string,
			},
			string2: {
				displayName: "Text 2",
				types: BlockConfigDefinitions.string,
			},
		},
		output: {
			result: {
				displayName: "Result",
				types: ["string"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			this.on(({ string1, string2 }) => this.output.result.set("string", string1 + string2));
		}
	}

	export const block = {
		...BlockCreation.defaults,
		id: "stringconcat",
		displayName: "String concatenation",
		description: 'Adds two given strings together. Example: "Ab" + "Cd" = "AbCd".',
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "concat", BlockCreation.Categories.string),
		search: { aliases: ["text", "join", "add"] },
		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}
namespace StringLength {
	const definition = {
		input: {
			value: {
				displayName: "Text",
				types: BlockConfigDefinitions.string,
			},
		},
		output: {
			result: {
				displayName: "Result",
				types: ["number"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			this.on(({ value }) => this.output.result.set("number", value.size()));
		}
	}

	const page = BlockCreation.page((article) => {
		article.addPage("Length");
		{
			article.addHeader("Counting bytes");
			article.addBody(
				"<b>Result</b> is how many bytes <b>Text</b> takes, which is its number of characters for plain English text.",
			);
			article.addBody(
				"Letters outside English, such as Cyrillic or accented letters, take two or more bytes each, so they count more than once.",
			);
		}
	});

	export const block = {
		...BlockCreation.defaults,
		id: "stringlength",
		displayName: "String length",
		description: "Returns the length of the given string.",
		page,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "strlen", BlockCreation.Categories.string),
		search: { aliases: ["text", "size"] },
		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}
namespace StringSub {
	const definition = {
		inputOrder: ["value", "fromIndex", "toIndex"],
		input: {
			value: {
				displayName: "Text",
				types: BlockConfigDefinitions.string,
			},
			fromIndex: {
				displayName: "Start index",
				types: BlockConfigDefinitions.number,
			},
			toIndex: {
				displayName: "End index",
				types: BlockConfigDefinitions.number,
			},
		},
		output: {
			result: {
				displayName: "Result",
				types: ["string"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			const r = () => this.output.result.set("string", "");

			this.on(({ fromIndex, toIndex, value }) => {
				const len = value.size();
				if (len <= 0) return r();
				fromIndex = math.floor(fromIndex);
				toIndex = math.floor(toIndex);
				this.output.result.set("string", value.sub(fromIndex + 1, toIndex + 1));
			});
		}
	}

	const page = BlockCreation.page((article) => {
		article.addPage("Cutting out text");
		{
			article.addHeader("Positions count from 0");
			article.addBody("The first character of <b>Text</b> is at position 0, the second at 1, and so on.");
			article.addBody(
				"<b>Result</b> is the text from <b>Start index</b> to <b>End index</b>, both included. For Hello, 1 to 3 gives ell.",
			);
			article.addBody(
				"Fractions are rounded down. An End index past the end of Text stops at the end. If Start index is after End index, Result is empty.",
			);
			article.addBody("Use positions of 0 or more. Negative positions do not count from 0.");
			article.addBody(
				"Positions count bytes, so letters outside English, such as Cyrillic, take two or more positions each.",
			);
		}
	});

	export const block = {
		...BlockCreation.defaults,
		id: "stringsub",
		displayName: "Substring",
		description: "Returns a string of the given string at specific start and end indexes.",
		page,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "strsub", BlockCreation.Categories.string),
		search: { aliases: ["text", "char", "index"] },
		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}
namespace StringChar {
	const definition = {
		input: {
			value: {
				displayName: "Text",
				types: BlockConfigDefinitions.string,
				tooltip: "The input text in which you're looking for a character",
			},
			index: {
				displayName: "Index",
				types: BlockConfigDefinitions.number,
				tooltip: "Index of the character you're looking for",
			},
		},
		output: {
			result: {
				displayName: "Result",
				types: ["string"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			this.on(({ index, value }) => {
				index = math.floor(index) + 1;
				this.output.result.set("string", value.sub(index, index));
			});
		}
	}

	const page = BlockCreation.page((article) => {
		article.addPage("One character");
		{
			article.addHeader("Positions count from 0");
			article.addBody(
				"<b>Result</b> is the character of <b>Text</b> at <b>Index</b>. The first character is at 0, so Index 1 of Hello gives e.",
			);
			article.addBody(
				"Fractions are rounded down. An Index past the end of Text gives empty text. Use an Index of 0 or more.",
			);
			article.addBody(
				"Positions count bytes, so letters outside English, such as Cyrillic, take two or more positions each.",
			);
		}
	});

	export const block = {
		...BlockCreation.defaults,
		id: "stringchar",
		displayName: "String character",
		description: "Returns a character of the given string at specified index.",
		page,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "strchar", BlockCreation.Categories.string),
		search: { aliases: ["text", "char", "find", "index", "symbol"] },
		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}
namespace StringIncludes {
	const definition = {
		inputOrder: ["value", "lookingFor"],
		input: {
			value: {
				displayName: "Text",
				types: BlockConfigDefinitions.string,
				tooltip: "The input text in which you're looking for a string",
			},
			lookingFor: {
				displayName: "Searched",
				types: BlockConfigDefinitions.string,
				tooltip: "The text you're looking for",
			},
		},
		output: {
			result: {
				displayName: "Result",
				types: ["bool"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			this.on(({ lookingFor, value }) => {
				this.output.result.set("bool", value.contains(lookingFor));
			});
		}
	}

	const page = BlockCreation.page((article) => {
		article.addPage("Finding text");
		{
			article.addHeader("Exact match");
			article.addBody("<b>Result</b> is true when <b>Searched</b> appears anywhere in <b>Text</b>.");
			article.addBody("Upper and lower case count as different, so Hello does not include h.");
			article.addBody("An empty Searched is always found.");
		}
	});

	export const block = {
		...BlockCreation.defaults,
		id: "stringincludes",
		displayName: "String includes",
		description: "Returns true if the given text contains the string you're looking for.",
		page,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "strincl", BlockCreation.Categories.string),
		search: {
			aliases: ["text", "search", "has", "find"],
			partialAliases: ["contains"],
		},
		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}
namespace StringSearch {
	const definition = {
		inputOrder: ["value", "lookingFor"],
		input: {
			value: {
				displayName: "Text",
				types: BlockConfigDefinitions.string,
				tooltip: "The input text in which you're looking for a string",
			},
			lookingFor: {
				displayName: "Searched",
				types: BlockConfigDefinitions.string,
				tooltip: "The text you're looking for",
			},
		},
		output: {
			startIndex: {
				displayName: "Start index",
				types: ["number"],
			},
			endIndex: {
				displayName: "End index",
				types: ["number"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			const f = () => {
				this.output.startIndex.set("number", -1);
				this.output.endIndex.set("number", -1);
			};

			this.on(({ lookingFor, value }) => {
				if (value.size() < lookingFor.size()) return f();
				const [i1, i2] = value.find(lookingFor, 1, true); // plain, not regex pattern
				if (i1 === undefined || i2 === undefined) return f();
				this.output.startIndex.set("number", i1 - 1);
				this.output.endIndex.set("number", i2 - 1);
			});
		}
	}

	const page = BlockCreation.page((article) => {
		article.addPage("Where text is");
		{
			article.addHeader("Positions count from 0");
			article.addBody(
				"<b>Start index</b> is where the first match of <b>Searched</b> begins in <b>Text</b>, and <b>End index</b> is where it ends. The first character of Text is 0.",
			);
			article.addBody("For example, searching Hello for ll gives 2 and 3.");
			article.addBody("If Searched is not in Text, both give -1. Upper and lower case count as different.");
			article.addBody("An empty Searched gives a Start index of 0 and an End index of -1.");
		}
	});

	export const block = {
		...BlockCreation.defaults,
		id: "stringsearch",
		displayName: "String search",
		description: "Returns the index where the searched string begins, or -1 if not found.",
		page,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "strfind", BlockCreation.Categories.string),
		search: {
			aliases: ["text", "has", "find"],
			partialAliases: ["includes", "contains", "index"],
		},
		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}

namespace StringCast {
	const definition = {
		input: {
			value: {
				displayName: "Value",
				types: BlockConfigDefinitions.any,
				tooltip: "The input data that will be converted to text string",
			},
		},
		output: {
			result: {
				displayName: "Result",
				types: ["string"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			this.on(({ value }) => this.output.result.set("string", `${value}`));
		}
	}

	const page = BlockCreation.page(
		(article) => {
			article.addPage("Value to text");
			{
				article.addHeader("Any value as text");
				article.addBody(
					"<b>Result</b> is <b>Value</b> written out as text. For example, the number 5 becomes the text 5, and the value true becomes the text true.",
				);
				article.addBody(
					"Numbers are written with all their decimal places: 1 divided by 3 becomes 0.3333333333333333. Use the Round block first for a shorter number.",
				);
			}
		},
		{ related: ["round"] },
	);

	export const block = {
		...BlockCreation.defaults,
		id: "tostring",
		displayName: "To String",
		description: "Returns the given value represented as a text string",
		page,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "tostr", BlockCreation.Categories.string),
		search: {
			aliases: ["text", "str"],
			partialAliases: ["tostring"],
		},
		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}

namespace StringToNumber {
	const definition = {
		input: {
			value: {
				displayName: "Value",
				types: BlockConfigDefinitions.string,
			},
		},
		output: {
			result: {
				displayName: "Result",
				types: ["number"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			this.on(({ value }) => {
				const result = tonumber(value);
				if (!result) this.output.result.unset();
				else this.output.result.set("number", result);
			});
		}
	}

	const page = BlockCreation.page((article) => {
		article.addPage("Text to number");
		{
			article.addHeader("Reading a number");
			article.addBody("<b>Result</b> is the number written in <b>Value</b>. Spaces around it are fine.");
			article.addBody("It also reads 1e3 as 1000 and 0x10 as 16.");
			article.addBody(
				"If Value is not a number, such as abc or 1,5, Result has no value (AVAILABLELATER). Use a dot for decimals: 1.5.",
			);
		}
	});

	export const block = {
		...BlockCreation.defaults,
		id: "stringtonumber",
		displayName: "String To Number",
		description: "Converts the given string into a number",
		page,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "tonum", BlockCreation.Categories.string),
		search: {
			aliases: ["text", "num"],
			partialAliases: ["tonumber"],
		},
		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}
namespace StringToVector3 {
	const definition = {
		input: {
			value: {
				displayName: "Value",
				types: BlockConfigDefinitions.string,
			},
		},
		output: {
			result: {
				displayName: "Result",
				types: ["vector3"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			this.on(({ value }) => {
				const parts = value.split(",");
				if (parts.size() !== 3) return this.disableAndBurn();

				const [x, y, z] = [tonumber(parts[0]), tonumber(parts[1]), tonumber(parts[2])];
				if (x === undefined || y === undefined || z === undefined) return this.output.result.unset();
				// tonumber reads the text nan as NaN
				if (x !== x || y !== y || z !== z) return this.output.result.unset();

				this.output.result.set("vector3", new Vector3(x, y, z));
			});
		}
	}

	const page = BlockCreation.page(
		(article) => {
			article.addPage("Text to vector");
			{
				article.addHeader("Three numbers");
				article.addBody("Write X, Y and Z in <b>Value</b> with commas between: 1, 2.5, -3.");
				article.addBody("Spaces are fine. Do not add brackets.");
				article.addBody("Text from a To String block given a vector works too.");
				article.addBody("If a piece is not a number, Result has no value (AVAILABLELATER).");
				article.addHeader("It can burn");
				article.addBody("Fewer or more than three pieces burns the block.");
				article.addBody("Empty text burns it too.");
			}
		},
		{ related: ["tostring", "stringtonumber"] },
	);

	export const block = {
		...BlockCreation.defaults,
		id: "stringtovector3",
		displayName: "String To Vector3",
		description: "Converts three numbers separated by commas into a vector",
		page,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "tovec3", BlockCreation.Categories.string),
		search: {
			aliases: ["text", "vec", "position"],
			partialAliases: ["tovector"],
		},
		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}
namespace StringSplit {
	const definition = {
		inputOrder: ["value", "split", "index"],
		input: {
			value: {
				displayName: "Text",
				types: BlockConfigDefinitions.string,
			},
			split: {
				displayName: "Split",
				types: BlockConfigDefinitions.string,
			},
			index: {
				displayName: "Index",
				types: BlockConfigDefinitions.number,
			},
		},
		output: {
			result: {
				displayName: "Result",
				types: ["string"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			const r = () => this.output.result.set("string", "");

			this.on(({ value, split, index }) => {
				const len = value.size();
				if (len <= 0) return r();
				const splitArr = value.split(split);
				if (index > splitArr.size() - 1) return r();
				this.output.result.set("string", splitArr[index]);
			});
		}
	}

	const page = BlockCreation.page((article) => {
		article.addPage("Splitting text");
		{
			article.addHeader("Pieces count from 0");
			article.addBody(
				"<b>Text</b> is cut wherever <b>Split</b> appears, and <b>Result</b> is the piece at <b>Index</b>. The first piece is 0.",
			);
			article.addBody("For example, a,b,c split by a comma gives a at 0, b at 1 and c at 2.");
			article.addBody(
				"When Split appears twice with nothing between, the piece between them is empty text. For example, a,,b split by a comma gives a, empty text and b.",
			);
			article.addBody("An empty Split cuts after every character.");
			article.addBody("An Index past the last piece, or an empty Text, gives empty text.");
			article.addBody("Use a whole number of 0 or more for Index.");
		}
	});

	export const block = {
		...BlockCreation.defaults,
		id: "stringsplit",
		displayName: "String Split",
		description: "Splits a string by a separator and returns one piece, counting from 0",
		page,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "strsplit", BlockCreation.Categories.string),
		search: {
			aliases: ["text", "index"],
		},
		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}

namespace StringRandom {
	const maxLength = 1000;

	const charactersOf = (text: string): readonly string[] => {
		const result: string[] = [];
		for (let i = 1; i <= text.size(); i++) result.push(text.sub(i, i));
		return result;
	};
	const itemsOf = (text: string): readonly string[] => {
		const result: string[] = [];
		for (const [item] of text.gmatch("%S+")) result.push(tostring(item));
		return result;
	};

	const alphabets: { readonly [k in string]?: readonly string[] } = {
		hex: charactersOf("0123456789abcdef"),
		base64: charactersOf("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"),
		alphanumeric: charactersOf("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"),
		letters: charactersOf("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"),
		digits: charactersOf("0123456789"),
	};

	const definition = {
		inputOrder: ["minLength", "maxLength", "characters", "selection", "separator"],
		input: {
			minLength: {
				displayName: "Min length",
				types: { number: { config: 8 } },
			},
			maxLength: {
				displayName: "Max length",
				types: { number: { config: 16 } },
			},
			characters: {
				displayName: "Characters",
				types: {
					enum: {
						config: "hex",
						elementOrder: ["hex", "base64", "alphanumeric", "letters", "digits", "custom"],
						elements: {
							hex: { displayName: "Hexadecimal" },
							base64: { displayName: "Base64" },
							alphanumeric: { displayName: "Letters and digits" },
							letters: { displayName: "Letters" },
							digits: { displayName: "Digits" },
							custom: { displayName: "Selection" },
						},
					},
				},
				connectorHidden: true,
			},
			selection: {
				displayName: "Selection",
				tooltip: "Words or characters to pick from, separated by spaces. For Selection",
				types: { string: { config: "0 1" } },
			},
			separator: {
				displayName: "Separator",
				tooltip: "Text put between picks, such as a space between words",
				types: { string: { config: "" } },
			},
		},
		output: {
			result: {
				displayName: "Result",
				types: ["string"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends BlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);

			const picked: string[] = [];
			let selectionText: string | undefined;
			let selectionItems: readonly string[] = [];
			this.onAlwaysInputs(({ minLength, maxLength: maxLen, characters, selection, separator }) => {
				const min = math.clamp(math.floor(minLength), 0, maxLength);
				const max = math.clamp(math.floor(maxLen), 0, maxLength);
				if (max < min) return this.disableAndBurn();

				let alphabet = alphabets[characters];
				if (!alphabet) {
					if (selection !== selectionText) {
						selectionText = selection;
						selectionItems = itemsOf(selection);
					}
					alphabet = selectionItems;
				}

				const size = alphabet.size();
				if (size === 0) return this.output.result.set("string", "");

				const length = math.random(min, max);

				table.clear(picked);
				for (let i = 0; i < length; i++) {
					picked.push(alphabet[math.random(0, size - 1)]);
				}

				this.output.result.set("string", picked.join(separator));
			});
		}
	}

	const page = BlockCreation.page(
		(article) => {
			article.addPage("Random text");
			{
				article.addHeader("A new text every logic tick");
				article.addBody(
					"Each logic tick, <b>Result</b> is new random text. Every tick it changes, even when nothing else does.",
				);
				article.addBody(
					"To keep one result, wire Result into the <b>Value</b> of a Memory Cell, and turn on its <b>Set</b> for one tick when you want a new one. Read the text from the Memory Cell's Result.",
				);
			}
			{
				article.addHeader("Length");
				article.addBody(
					"The length is a random whole number from <b>Min length</b> to <b>Max length</b>, both included. With Min length 4 and Max length 6, the text is 4, 5 or 6 long.",
				);
				article.addBody("Set both to the same number for text that is always that long.");
				article.addBody(
					`Fractions are rounded down. Lengths below 0 count as 0, which gives empty text, and lengths above ${maxLength} count as ${maxLength}.`,
				);
				article.addBody("If Max length is below Min length, the block burns.");
			}
			{
				article.addHeader("Characters");
				article.addBody(
					"<b>Characters</b> picks what the text is made of. It is set in the block's settings and cannot be wired.",
				);
				article.addBody("<b>Hexadecimal</b>: 0 to 9 and a to f, such as 3f9a0c.");
				article.addBody("<b>Base64</b>: A to Z, a to z, 0 to 9, + and /.");
				article.addBody("<b>Letters and digits</b>: A to Z, a to z and 0 to 9.");
				article.addBody("<b>Letters</b>: A to Z and a to z.");
				article.addBody("<b>Digits</b>: 0 to 9. The text can start with 0, so it is text, not a number.");
				article.addBody("<b>Selection</b>: your own list, typed into the <b>Selection</b> input.");
				article.addBody("For capital letters only, wire Result into a String upper case block.");
			}
			{
				article.addHeader("Your own list");
				article.addBody(
					"<b>Selection</b> is only used when Characters is set to Selection. Type the entries with spaces between them.",
				);
				article.addBody(
					"An entry can be one character or a whole word. 0 1 gives binary, and red green blue picks whole words.",
				);
				article.addBody(
					"Here the lengths count picks, not letters: a length of 3 with red green blue can give redbluered.",
				);
				article.addBody(
					"An entry typed twice comes up twice as often. Entries cannot contain spaces. If Selection is empty, Result is empty text.",
				);
				article.addBody("Selection can be wired, so the list can change while you play.");
			}
			{
				article.addHeader("Separator");
				article.addBody(
					"<b>Separator</b> is put between picks. It starts empty, so picks are joined with nothing between them.",
				);
				article.addBody(
					"Type a space to get red blue red instead of redbluered, or a dash to split hexadecimal into a-3-f. The separator does not count toward the length.",
				);
			}
		},
		{ related: ["logicmemory", "stringuppercase"] },
	);

	export const block = {
		...BlockCreation.defaults,
		id: "strrand",
		displayName: "Random string",
		description: "Returns random text between min and max long, from the chosen characters",
		page,
		modelSource: autoModel("DoubleGenericLogicBlockPrefab", "strrand", BlockCreation.Categories.string),
		search: {
			aliases: ["text", "random", "hex", "base64"],
			partialAliases: ["password", "id"],
		},
		logic: { definition, ctor: Logic },
	} as const satisfies BlockBuilder;
}

export const StringOperationBlocks = [
	StringSub.block,
	StringChar.block,
	StringLength.block,
	StringConcat.block,
	StringIncludes.block,
	StringSearch.block,
	StringUpperCase.block,
	StringLowerCase.block,
	StringCast.block,
	StringToNumber.block,
	StringToVector3.block,
	StringSplit.block,
	StringRandom.block,
];
