import { Objects } from "engine/shared/fixes/Objects";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { dataToString } from "shared/blocks/blocks/ScreenBlock";
import type { PonderBuilder, PonderScope } from "client/ponders/Ponder";
import type { AllInputKeysToObject, BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";
import type { ScreenBlockModel } from "shared/blocks/blocks/ScreenBlock";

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

export type { Logic as LogicMemoryBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);

		let defaults: AllInputKeysToObject<(typeof definition)["input"], "defaultValue"> | undefined;
		this.onkFirstInputs(["defaultValue"], (inputs) => {
			defaults = inputs;
			this.output.result.set(inputs.defaultValueType, inputs.defaultValue);
		});
		this.onk(["value", "set"], ({ value, valueType, set }) => {
			if (!set) return;
			this.output.result.set(valueType, value);
		});

		this.onk(["reset"], ({ reset, resetChanged }) => {
			if (!defaults || !resetChanged || !reset) return;
			this.output.result.set(defaults.defaultValueType, defaults.defaultValue);
		});
	}
}

/**
 * A memory cell storing a value with Set and going back to its default with Reset, the way both cells do; `after` adds
 * steps that continue from there, with the cell holding `held` and its Result screen named "result"
 */
export const memoryCellPonder = (
	id: BlockId,
	title: string,
	after?: (p: PonderBuilder, show: (s: PonderScope, value: number | undefined) => void, held: number) => void,
) =>
	BlockCreation.ponder((p) => {
		const logicRotation = CFrame.Angles(0, -math.pi / 2, 0);
		const sources = {
			set: new Vector3(-5, 0, -3),
			value: new Vector3(-5, 0, 0),
			reset: new Vector3(-5, 0, 3),
		};
		const defaultValue = 0;
		const held = 9;

		const show = (s: PonderScope, value: number | undefined) =>
			(s.model<ScreenBlockModel>("result").Part.SurfaceGui.TextLabel.Text =
				value === undefined ? "" : dataToString(value));
		const change = (s: PonderScope, text: string, callouts: readonly [keyof typeof sources, string][]) => {
			s.text(text, new Vector2(0.5, 0.2));
			for (const [source, label] of callouts) s.text(label, sources[source].add(new Vector3(0, 1, 0)));
		};

		p.setTitle(title, "Holding a value")
			.step(4, (s) =>
				s
					.placeBlock("cell", id, logicRotation, {
						defaultValue: { type: "number", config: defaultValue },
					})
					.highlightBlock("cell", `The ${title} keeps a value until it is told to change it`),
			)
			.step(5, (s) => {
				s.placeBlock("set", "keysensor", new CFrame(sources.set))
					.placeBlock("value", "counter", new CFrame(sources.value).mul(logicRotation))
					.placeBlock("reset", "keysensor", new CFrame(sources.reset))
					.placeBlock("result", "screen", new CFrame(4, 0, 0).mul(CFrame.Angles(0, math.rad(-35), 0)))
					.createMarker("setOut", "set", "output", "result")
					.createMarker("valueOut", "value", "output", "value")
					.createMarker("resetOut", "reset", "output", "result")
					.createMarker("setIn", "cell", "input", "set")
					.createMarker("valueIn", "cell", "input", "value")
					.createMarker("resetIn", "cell", "input", "reset")
					.createMarker("resultOut", "cell", "output", "result")
					.createMarker("resultIn", "result", "input", "data")
					.connectMarkers("setOut", "setIn")
					.connectMarkers("valueOut", "valueIn")
					.connectMarkers("resetOut", "resetIn")
					.connectMarkers("resultOut", "resultIn")
					.text(`Result starts at Default value, ${defaultValue} here`, new Vector2(0.5, 0.2));
				show(s, defaultValue);
			})
			.step(5, (s) =>
				change(s, "Value changes to 5, but Set is off, so Result stays the same", [["value", "Value 5"]]),
			)
			.step(5, (s) => {
				change(s, "Set turns on: the cell stores Value, and Result shows 5", [["set", "Set on"]]);
				show(s, 5);
			})
			.step(5, (s) => {
				change(s, `While Set is on, Result follows Value as it changes`, [["value", `Value ${held}`]]);
				show(s, held);
			})
			.step(6, (s) =>
				change(s, `Set turns off: Result keeps ${held}, whatever Value does next`, [
					["set", "Set off"],
					["value", "Value 2"],
				]),
			)
			.step(5, (s) => {
				change(s, `Reset turns on: Result goes back to Default value, ${defaultValue}`, [
					["reset", "Reset on"],
				]);
				show(s, defaultValue);
			});

		after?.(p, show, held);
	});

const page = BlockCreation.page(
	(article) => {
		article.addPage("Storing a value");
		{
			article.addHeader("Set and Value");
			article.addBody(
				"While <b>Set</b> is on, the cell stores <b>Value</b>, and <b>Result</b> follows it as it changes.",
			);
			article.addBody("When <b>Set</b> turns off, <b>Result</b> keeps the last value it stored.");
			article.addBody("<b>Value</b> needs a wire or a configured value, or <b>Set</b> stores nothing.");
		}
		article.addPage("Default value and Reset");
		{
			article.addHeader("Where it starts");
			article.addBody(
				"Each time you enter ride mode, <b>Result</b> starts at <b>Default value</b>. Nothing is kept from the last time. To keep a value, use the Non-Volatile Memory Cell instead.",
			);
			article.addBody(
				"<b>Reset</b> puts <b>Result</b> back to <b>Default value</b> once, in the logic tick it turns on. If <b>Set</b> is also on in that tick, <b>Reset</b> takes priority.",
			);
			article.addBody("<b>Default value</b> can only be set with the Configuring tool, not wired.");
		}
	},
	{ related: ["nonvolatilememory"] },
);

export const LogicMemoryBlock = {
	...BlockCreation.defaults,
	id: "logicmemory",
	displayName: "Memory Cell",
	description: "Stores the value you gave it",
	page,
	ponder: memoryCellPonder("logicmemory", "Memory Cell"),
	logic: { definition, ctor: Logic },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("DoubleGenericLogicBlockPrefab", "MEMORY"),
		category: () => BlockCreation.Categories.memory,
	},
	search: {
		partialAliases: ["d flip-flop", "d-latch", "d latch"],
	},
} as const satisfies BlockBuilder;
