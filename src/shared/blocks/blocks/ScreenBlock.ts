import { Instances } from "engine/shared/fixes/Instances";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { t } from "engine/shared/t";
import { InstanceBlockLogic as InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	input: {
		data: {
			displayName: "Data",
			types: BlockConfigDefinitions.any,
		},
		textColor: {
			displayName: "Text Color",
			types: {
				color: {
					config: new Color3(1, 1, 1),
				},
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type ScreenBlock = BlockModel & {
	readonly Part: BasePart & {
		readonly SurfaceGui: SurfaceGui & {
			readonly TextLabel: TextLabel;
		};
	};
};

const updateEventType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<ScreenBlock>(),
	color: t.color,
	data: BlockLogicTypes.T.fromBlockConfigDefinition(definition.input.data.types),
});

const rescaleEventType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<ScreenBlock>(),
});

type UpdateData = t.Infer<typeof updateEventType>;
type RescaleData = t.Infer<typeof rescaleEventType>;

const update = ({ block, color, data }: UpdateData) => {
	if (!block.FindFirstChild("Part")) {
		return;
	}

	block.Part.SurfaceGui.TextLabel.Text = dataToString(data);
	block.Part.SurfaceGui.TextLabel.TextColor3 = color;
};

/** How far away a screen lying on the block's top is drawn, in studs, growing with its area */
export const screenRange = (block: BlockModel): number => {
	const scale = BlockManager.manager.scale.get(block) ?? Vector3.one;
	return Logic.defaultMaxDistance * math.max(scale.X * scale.Z, 1);
};

const rescale = ({ block }: RescaleData) => {
	if (!block.FindFirstChild("Part")) return;

	const blockScale = BlockManager.manager.scale.get(block) ?? Vector3.one;
	const xz = blockScale.X * blockScale.Z;
	block.Part.SurfaceGui.PixelsPerStud = Logic.defaultPixelDensity / math.sqrt(xz);
	block.Part.SurfaceGui.MaxDistance = screenRange(block);
};

const events = {
	update: new BlockSynchronizer("b_screen_update", updateEventType, update),
	rescale: new BlockSynchronizer("b_screen_rescaled", rescaleEventType, rescale),
} as const;
events.update.sendBackToOwner = true;

export const dataToString = (data: t.Infer<typeof updateEventType.props.data>): string => {
	if (typeIs(data, "string")) {
		if (data.size() <= Logic.maxTextLength) return data;
		return data.sub(1, Strings.utf8SafeEnd(data, Logic.maxTextLength));
	}
	if (typeIs(data, "Vector3")) {
		return `${dataToString(data.X)}x\n${dataToString(data.Y)}y\n${dataToString(data.Z)}z`;
	}
	if (typeIs(data, "Color3")) {
		return `${dataToString(data.R)}r\n${dataToString(data.G)}g\n${dataToString(data.B)}b`;
	}
	if (typeIs(data, "number")) {
		const isHighPrecision = data % 0.001 !== 0;
		if (isHighPrecision) {
			return `${Strings.prettyNumber(data, 0.001)}..`;
		}
	}
	if (typeIs(data, "table") && "id" in data) {
		return `Sound ${data.id}\n[${data.effects?.size() ?? 0} effects]`;
	}

	return tostring(data);
};

/** Minimum seconds between sends: each waits for the server's text filter, one after another */
const sendInterval = 0.1;

export type { Logic as ScreenBlockLogic };
export type ScreenBlockModel = ScreenBlock;
class Logic extends InstanceBlockLogic<typeof definition, ScreenBlock> {
	static readonly dataToString = dataToString;
	static readonly defaultPixelDensity = 80;
	static readonly defaultMaxDistance = 100;
	// a TextLabel's Text must stay under 200000 characters, and the whole text is sent to every player
	static readonly maxTextLength = 20_000;
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		let pending: t.Infer<typeof updateEventType> | undefined;
		let lastSend = -math.huge;
		const send = () => {
			if (!pending || !this.isEnabled()) return;

			lastSend = time();
			events.update.sendOrBurn(pending, this);
			pending = undefined;
		};

		this.on(({ data, textColor }) => {
			if (typeIs(data, "string") && data.size() > Logic.maxTextLength) {
				data = dataToString(data);
			}
			const shown = { block: this.instance, color: textColor, data };
			update(shown);

			// the latest text waits out the interval rather than being dropped
			const waiting = pending !== undefined;
			pending = shown;
			const waitSeconds = lastSend + sendInterval - time();
			if (waitSeconds <= 0) send();
			else if (!waiting) task.delay(waitSeconds, send);
		});

		this.onEnable(() => {
			events.rescale.sendOrBurn({ block: this.instance }, this);
		});
	}
}

const immediate = BlockCreation.immediate(definition, (block: ScreenBlock, config) => {
	Instances.waitForChild(block, "Part", "SurfaceGui", "TextLabel");

	events.update.send({
		block,
		color: BlockCreation.defaultIfWiredUnset(config?.textColor, definition.input.textColor.types.color.config),
		data: BlockCreation.defaultIfWiredUnset(config?.data, "Screen"),
	});

	events.rescale.send({
		block,
	});
});

const page = BlockCreation.page((article) => {
	article.addPage("Screen");
	article.addHeader("Showing a value to everyone");
	article.addBody(
		"Data is shown as text in Text Color, and every player sees it. It updates when Data or Text Color changes.",
	);
	article.addBody("Text goes through Roblox's text filter before it is shown.");
	article.addBody("Only the first 20000 characters of a long text are shown.");

	article.addPage("How values look");
	article.addHeader("Each type of value");
	article.addBody(
		"A vector shows X, Y and Z on three lines. A color shows R, G and B, each from 0 to 1. A sound shows its id and its number of effects.",
	);
	article.addBody("A number with more than three digits after the point is cut to three and ends with two dots.");
});

export const ScreenBlock = {
	...BlockCreation.defaults,
	id: "screen",
	lagWeight: 1,
	displayName: "Screen",
	description: "Display all your data for everyone to see!",
	page,

	logic: { definition, ctor: Logic, events, immediate },
	search: { partialAliases: ["display"] },
} as const satisfies BlockBuilder;
