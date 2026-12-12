import { CalculatableBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type {
	AllInputKeysToObject,
	AllOutputKeysToObject,
	BlockLogicArgs,
	BlockLogicFullBothDefinitions,
} from "shared/blockLogic/BlockLogic";
import type { BlockBuilder, BlockCategoryPath, BlockModelSource } from "shared/blocks/Block";

const autoModel = (prefab: BlockCreation.Model.PrefabName, text: string, category: BlockCategoryPath) => {
	return {
		model: BlockCreation.Model.fAutoCreated(prefab, text),
		category: () => category,
	} satisfies BlockModelSource;
};
const definition = {
	input: {
		normalized: {
			displayName: "Normalized Input",
			tooltip: "The normalized value",
			types: {
				vector3: {
					config: new Vector3(),
				},
			},
		},
		offset: {
			displayName: "Normalized Offset",
			tooltip: "Added to the input",
			types: {
				vector3: {
					config: new Vector3(),
				},
			},
		},
		size: {
			displayName: "Size",
			types: {
				vector3: {
					config: Vector3.one,
				},
			},
		},
	},
	outputOrder: ["result", "x", "y", "z"],
	output: {
		result: {
			displayName: "Result Position",
			types: ["vector3"],
		},
		x: {
			displayName: "X component",
			types: ["number"],
		},
		y: {
			displayName: "Y component",
			types: ["number"],
		},
		z: {
			displayName: "Z component",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as NormalizedToAbsoluteBlockLogic };
class Logic extends CalculatableBlockLogic<typeof definition> {
	protected override readonly missingInputs = "hold";

	constructor(block: BlockLogicArgs) {
		super(definition, block);
	}

	protected override calculate({
		size,
		offset,
		normalized,
	}: AllInputKeysToObject<(typeof definition)["input"]>): AllOutputKeysToObject<(typeof definition)["output"]> {
		const res = normalized.add(offset).mul(size);
		return {
			result: { type: "vector3", value: res },
			x: { type: "number", value: res.X },
			y: { type: "number", value: res.Y },
			z: { type: "number", value: res.Z },
		};
	}
}
const page = BlockCreation.page((article) => {
	article.addPage("Scaling a position");
	{
		article.addHeader("How Result is worked out");
		article.addBody("<b>Normalized Offset</b> is added to <b>Normalized Input</b> first.");
		article.addBody(
			"The sum is then multiplied by <b>Size</b> on each axis: X by X, Y by Y and Z by Z. That gives <b>Result Position</b>.",
		);
		article.addBody("For example, an input of (0.5, 0.5, 0) with a Size of (200, 100, 0) gives (100, 50, 0).");
		article.addBody(
			"<b>X component</b>, <b>Y component</b> and <b>Z component</b> give the three parts of Result Position.",
		);
	}
});

export const NormalizedToAbsoluteBlock = {
	...BlockCreation.defaults,
	displayName: "Normalized To Absolute",
	id: "normalizedtoabsolute",
	description: "Converts a given normalized vector into a sized vector with offset. Goes well with a Touchscreen.",
	page,
	modelSource: autoModel("DoubleGenericLogicBlockPrefab", "Norm->Abs", BlockCreation.Categories.converterVector),
	search: { aliases: ["crosshair", "ptss"], partialAliases: ["gui"] },
	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
