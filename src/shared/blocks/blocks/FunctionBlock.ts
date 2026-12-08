import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { Modules } from "shared/Modules";
import { FunctionEnvironment } from "shared/utils/FunctionEnvironment";
import { ImplicitMultiplication } from "shared/utils/ImplicitMultiplication";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const inputVars = ["a", "b", "c", "d", "e", "f", "g", "h"];
const definition = {
	inputOrder: ["expression", "input1", "input2", "input3", "input4", "input5", "input6", "input7", "input8"],
	input: {
		expression: {
			displayName: "Expression",
			tooltip: "The expression in string format",
			// the same string either way; `expression` only exists to open the math editor instead of a plain
			// box. `string` stays declared so a string output can still be wired in and drive the formula at
			// runtime — the cost is that a fresh block starts unset, since an input offering a choice has no
			// single default to take
			types: {
				expression: {
					config: "a + (b - c)",
				},
				string: {
					config: "a + (b - c)",
				},
			},
		},

		input1: {
			displayName: inputVars[0],
			types: {
				number: { config: 0 },
			},
		},
		input2: {
			displayName: inputVars[1],
			types: {
				number: { config: 1 },
			},
		},
		input3: {
			displayName: inputVars[2],
			types: {
				number: { config: 2 },
			},
		},
		input4: {
			displayName: inputVars[3],
			types: {
				number: { config: 3 },
			},
		},
		input5: {
			displayName: inputVars[4],
			types: {
				number: { config: 4 },
			},
		},
		input6: {
			displayName: inputVars[5],
			types: {
				number: { config: 5 },
			},
		},
		input7: {
			displayName: inputVars[6],
			types: {
				number: { config: 6 },
			},
		},
		input8: {
			displayName: inputVars[7],
			types: {
				number: { config: 7 },
			},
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

		let func:
			| ((a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => number)
			| undefined;
		this.onkFirstInputs(["expression"], ({ expression }) => {
			if (expression.trim().contains("\n")) {
				this.disableAndBurn();
				return;
			}

			expression = `
				return function(${inputVars.join(", ")})
					return ${ImplicitMultiplication.expand(expression, FunctionEnvironment.baseEnv)}
				end
			`;

			try {
				const [bytecode] = Modules.vLuau().luau_execute(expression, FunctionEnvironment.createSafeEnv());
				func = bytecode() as unknown as typeof func;
			} catch (err) {
				this.disableAndBurn();
				return;
			}
		});

		this.onRecalcInputs(({ input1, input2, input3, input4, input5, input6, input7, input8 }) => {
			if (!func) return;

			const res = func(input1, input2, input3, input4, input5, input6, input7, input8);
			this.output.result.set("number", res);
		});
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Writing an expression");
	{
		article.addHeader("Variables a to h");
		article.addBody(
			"Write a formula in <b>Expression</b> using the variables <b>a</b> to <b>h</b>, one for each input. <b>Result</b> is its value.",
		);
		article.addBody(
			"A variable you do not wire uses its configured value. On a new block, a is 0, b is 1, and so on up to h, which is 7.",
		);
		article.addBody("You can leave out the multiplication sign: 2a, 3(b - c), (a + b)(c - d) and ab all multiply.");
	}
	article.addPage("Operators and functions");
	{
		article.addHeader("What you can write");
		article.addBody(
			"Use + - * / for arithmetic, ^ for powers and % for the remainder. Parentheses group parts of the formula.",
		);
		article.addBody(
			"Math functions are called by name: sin, cos, tan, sqrt, abs, floor, ceil, min, max, clamp, log, exp and more, plus pi. Angles are in radians. Use deg and rad to convert them.",
		);
		article.addBody(
			"The expression must fit on 1 line. The block reads it once, when you enter ride mode. If the block cannot read it, the block burns and stops working. Blocks wired to it then get GARBAGE, which is an error value.",
		);
	}
	article.addPage("Sums and integrals");
	{
		article.addHeader("Adding up many terms");
		article.addBody(
			"<b>sum(function(i) return a*i end, 1, 10)</b> adds the term for i from 1 to 10, counting by 1. <b>prod</b> multiplies them instead. Both allow up to 10,000 terms.",
		);
		article.addBody(
			"<b>integral(function(x) return x^2 end, 0, 3)</b> estimates the area under the curve from 0 to 3 in 100 steps. A fourth number sets the steps, up to 10,000.",
		);
	}
});

export const FunctionBlock = {
	...BlockCreation.defaults,
	id: "functionblock",
	displayName: "Function Block",
	description: "Solves the given expression using the provided variables.",
	page,

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
