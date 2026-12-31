import { Workspace } from "@rbxts/services";
import { Component } from "engine/shared/component/Component";
import { ComponentInstance } from "engine/shared/component/ComponentInstance";
import { Element } from "engine/shared/Element";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { ReplicatedAssets } from "shared/ReplicatedAssets";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { BlockLogicTickContext, DebugInfo, GenericBlockLogic } from "shared/blockLogic/BlockLogic";
import type { BlockLogicRunner } from "shared/blockLogic/BlockLogicRunner";

/** How much of the block shows through its highlight at the color's full opacity */
const HIGHLIGHT_TRANSPARENCY = { GARBAGE: 0.45, AVAILABLELATER: 0.8 } as const;
type HighlightedType = keyof typeof HIGHLIGHT_TRANSPARENCY;

type LogicLabel = BillboardGui & { readonly Label: TextLabel };
export const createLogicLabel = (
	block: GenericBlockLogic,
	parent: Instance,
	config: PlayerConfig["visuals"]["logicDebug"],
): LogicLabel => {
	const label = ReplicatedAssets.waitForAsset<LogicLabel>("Wires", "MarkerValue").Clone();
	label.AlwaysOnTop = true;
	label.Name = block.instance!.Name;
	label.Adornee = block.instance!;
	label.Parent = parent;
	label.Label.TextStrokeColor3 = config.textStroke.color;
	label.Label.TextStrokeTransparency = 1 - config.textStroke.alpha;
	label.Label.TextSize = config.fontSize;

	return label;
};

/** A box around the block: Roblox draws only a limited number of Highlights at once */
export const createBlockBox = (block: GenericBlockLogic, parent: Instance): BoxHandleAdornment | undefined => {
	const part = block.instance?.PrimaryPart;
	if (!part) return;

	const [center, size] = block.instance.GetBoundingBox();
	return Element.create("BoxHandleAdornment", {
		Name: "Highlight",
		Adornee: part,
		CFrame: part.CFrame.ToObjectSpace(center),
		Size: size.add(Vector3.one.mul(0.05)),
		Parent: parent,
	});
};

@injectable
export class LogicVisualizer extends Component {
	constructor(runner: BlockLogicRunner, blocks: readonly GenericBlockLogic[], @inject playerData: PlayerDataStorage) {
		super();

		const parent = new Instance("Folder");
		parent.Parent = Workspace;
		parent.Name = "LogicVisualizer";
		ComponentInstance.init(this, parent);

		const labelMap = new Map<GenericBlockLogic, LogicLabel>();

		const setLabelsEnabled = (enabled: boolean) => {
			for (const [, label] of labelMap) {
				label.Enabled = enabled;
			}
		};
		this.onEnable(() => setLabelsEnabled(true));
		this.onDisable(() => setLabelsEnabled(false));

		const config = playerData.config.get().visuals.logicDebug;

		const highlights = new Map<GenericBlockLogic, { readonly box: BoxHandleAdornment; shown?: HighlightedType }>();
		const setHighlight = (block: GenericBlockLogic, shown: HighlightedType | undefined) => {
			let highlight = highlights.get(block);
			if (highlight?.shown === shown) return;

			if (!highlight) {
				const box = createBlockBox(block, parent);
				if (!box) return;

				highlights.set(block, (highlight = { box }));
			}

			highlight.shown = shown;
			highlight.box.Visible = shown !== undefined;
			if (!shown) return;

			const { color, alpha } = shown === "GARBAGE" ? config.GARBAGE : config.AVAILATER;
			highlight.box.Color3 = color;
			highlight.box.Transparency = 1 - alpha * (1 - HIGHLIGHT_TRANSPARENCY[shown]);
		};
		this.onDisable(() => {
			for (const [block] of highlights) setHighlight(block, undefined);
		});

		const color = "FFFFFF";
		const applyColor = (val: string, color: string) => {
			return `<font color = "#${color}">${val}</font>`;
		};
		const colorNumber = (val: number): string => {
			if (!val) return color;
			if (val !== val) return config.nan.color.ToHex();
			return val === 0
				? config.numberZero.color.ToHex()
				: val > 0
					? config.numberPositive.color.ToHex()
					: config.numberNegative.color.ToHex();
		};
		// a TextLabel's Text must stay under 200000 characters or the assignment throws
		const maxValueLength = 20_000;
		const maxLabelLength = 199_000;
		const formatDebugInfo = (info: DebugInfo) => {
			// The sentinels carry no value; the type name is the text.
			switch (info.type) {
				case "disabled":
					return `${info.label} ${applyColor("!DISABLED!", config.DISABLED.color.ToHex())}`;
				case "GARBAGE":
					return `${info.label} ${applyColor("GARBAGE", config.GARBAGE.color.ToHex())}`;
				case "AVAILABLELATER":
					return `${info.label} ${applyColor("AVAILABLELATER", config.AVAILATER.color.ToHex())}`;
			}

			const value = info.value;
			if (value === undefined) return info.label;

			let formatted = tostring(value);
			if (formatted.size() > maxValueLength) {
				formatted = `${formatted.sub(1, maxValueLength)}... (${formatted.size()} characters)`;
			}
			if (typeIs(value, "string")) formatted = Strings.sanitizeRichText(formatted);
			switch (info.type) {
				case "bool":
					formatted = applyColor(formatted, (value === true ? config.true : config.false).color.ToHex());
					break;
				// a config curve stores a NumberSequence or ColorSequence under these types, shown uncolored
				case "number": {
					if (!typeIs(value, "number")) break;
					formatted = applyColor(formatted, colorNumber(value));
					break;
				}
				case "color": {
					if (!config.colorAsColor || !typeIs(value, "Color3")) break;
					formatted = applyColor(formatted, value.ToHex());
					break;
				}
				case "vector3": {
					const { X: x, Y: y, Z: z } = value as Vector3;
					formatted = `${applyColor(tostring(x), colorNumber(x))}, ${applyColor(tostring(y), colorNumber(y))}, ${applyColor(tostring(z), colorNumber(z))}`;
					break;
				}
			}

			return `${info.label} ${formatted}`;
		};
		const tick = (ctx: BlockLogicTickContext) => {
			for (const block of blocks) {
				const label = labelMap.getOrSet(block, () => createLogicLabel(block, parent, config));

				const info = block.getDebugInfo(ctx);
				const isOutputting = (kind: HighlightedType) => info.any((i) => i.kind === "output" && i.type === kind);
				setHighlight(
					block,
					isOutputting("GARBAGE") ? "GARBAGE" : isOutputting("AVAILABLELATER") ? "AVAILABLELATER" : undefined,
				);

				const text = info.map((i) => formatDebugInfo(i)).join("\n");
				label.Label.Text = text.size() > maxLabelLength ? text.sub(1, maxLabelLength) : text;
			}
		};
		this.event.subscribeRegistration(() => runner.onAfterTick(tick));
		this.onEnable(() => tick(runner.getContext(false)));
	}
}
