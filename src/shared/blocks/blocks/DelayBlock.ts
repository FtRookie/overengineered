import { Strings } from "engine/shared/fixes/String.propmacro";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type {
	BlockLogicArgs,
	BlockLogicFullBothDefinitions,
	BlockLogicTickContext,
	DebugInfo,
} from "shared/blockLogic/BlockLogic";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	stateful: true,
	inputOrder: ["value", "duration", "tickBased", "waitDelay"],
	input: {
		value: {
			displayName: "Value",
			types: BlockConfigDefinitions.any,
			group: "0",
			configHidden: true,
		},
		duration: {
			displayName: "Duration",
			types: {
				number: {
					config: 1,
				},
			},
		},
		tickBased: {
			displayName: "Delaying in ticks",
			tooltip: "Controls whether the duration is measured in ticks (true) or seconds (false)",
			types: BlockConfigDefinitions.bool,
			connectorHidden: true,
		},
		waitDelay: {
			displayName: "Wait for delay",
			tooltip: "Whether to wait for delay completion before starting new one",
			types: BlockConfigDefinitions.bool,
			connectorHidden: true,
		},
	},
	output: {
		result: {
			displayName: "Result",
			types: asMap(BlockConfigDefinitions.any).keys(),
			group: "0",
		},
	},
} satisfies BlockLogicFullBothDefinitions;

type Wait = {
	left: number;
	readonly value: BlockLogicTypes.TypeListOfType<typeof definition.input.value.types>;
	readonly valueType: BlockLogicTypes.IdListOfType<typeof definition.input.value.types>;
	readonly tickBased: boolean;
};

export type { Logic as DelayBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	private readonly tickWaits: Wait[] = [];

	constructor(block: BlockLogicArgs) {
		super(definition, block);

		this.on(({ value, valueType, valueChanged, duration, tickBased, waitDelay }) => {
			// should delay only when the value is changed
			if (!valueChanged) return;
			if (waitDelay && !this.tickWaits.isEmpty()) return;

			this.tickWaits.push({ left: duration, value, valueType, tickBased });
		});

		const toRemove: Wait[] = [];
		this.onTicc(({ dt }) => {
			for (const wait of this.tickWaits) {
				if (wait.left <= 0) {
					toRemove.push(wait);
					this.output.result.set(wait.valueType, wait.value);
					continue;
				}

				if (wait.tickBased) {
					wait.left--;
				} else {
					wait.left -= dt;

					if (wait.left <= 0) {
						toRemove.push(wait);
						this.output.result.set(wait.valueType, wait.value);
					}
				}
			}

			for (const wait of toRemove) {
				this.tickWaits.remove(this.tickWaits.indexOf(wait));
			}
			toRemove.clear();
		});
	}

	getWaits(): readonly Wait[] {
		return this.tickWaits;
	}

	getDebugInfo(ctx: BlockLogicTickContext): readonly DebugInfo[] {
		const minBy = <T>(arr: T[], func: (value: T) => number) => {
			let min: T | undefined = undefined;
			for (const value of arr) {
				if (min === undefined) {
					min = value;
					continue;
				}

				if (func(min) > func(value)) {
					min = value;
				}
			}

			return min;
		};

		return [
			...super.getDebugInfo(ctx),
			{ kind: "info", label: "Waiting ", type: "", value: `${this.tickWaits.size()} waits` },
			{
				kind: "info",
				label: "Closest wait:",
				type: "",
				value: `${Strings.pretty(minBy(this.tickWaits, (t) => t.left))}`,
			},
		];
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Delaying");
	{
		article.addHeader("Delaying each change");
		article.addBody(
			"Wire the value you want to delay to <b>Value</b>. When it changes, <b>Result</b> gives the new value after <b>Duration</b>.",
		);
		article.addBody(
			"Each change waits on its own. So with the same <b>Duration</b>, a series of changes comes out in the order it went in.",
		);
		article.addBody("Until the first value comes out, <b>Result</b> has no value (AVAILABLELATER).");
	}
	article.addPage("Settings");
	{
		article.addHeader("Ticks or seconds");
		article.addBody(
			"<b>Duration</b> is in seconds. Turn on <b>Delaying in ticks</b> to count logic ticks instead. A logic tick happens once every frame.",
		);
		article.addBody("Changing <b>Duration</b> does not affect values that are already waiting.");
		article.addHeader("Wait for delay");
		article.addBody(
			"When <b>Wait for delay</b> is on, a change that arrives while a value is still waiting is skipped, not delayed.",
		);
	}
});

export const DelayBlock = {
	...BlockCreation.defaults,
	id: "delayblock",
	displayName: "Delay Block",
	description: "Returns your value, but later",
	page,
	search: {
		partialAliases: ["wait"],
	},

	logic: { definition, ctor: Logic },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("DoubleGenericLogicBlockPrefab", "DELAY"),
		category: () => BlockCreation.Categories.other,
	},
} as const satisfies BlockBuilder;
