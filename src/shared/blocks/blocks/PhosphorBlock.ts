import { RunService } from "@rbxts/services";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { forEachLaserOn } from "shared/blocks/blocks/LaserBlock";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

/** Steps of glow that are shown and sent; finer changes are invisible */
const glowSteps = 64;
/** Minimum seconds between replicated updates */
const sendInterval = 0.1;
const maxLightBrightness = 2;

const definition = {
	inputOrder: ["glowColor", "chargeTime", "fadeTime"],
	input: {
		glowColor: {
			displayName: "Glow color",
			types: { color: { config: Color3.fromRGB(110, 255, 140) } },
			connectorHidden: true,
		},
		chargeTime: {
			displayName: "Charge time",
			tooltip: "How long one laser takes to make it glow fully",
			unit: "seconds",
			types: { number: { config: 4, clamp: { showAsSlider: true, min: 0.1, max: 60 } } },
			connectorHidden: true,
		},
		fadeTime: {
			displayName: "Afterglow",
			tooltip: "How long a full glow takes to fade once no laser hits it",
			unit: "seconds",
			types: { number: { config: 8, clamp: { showAsSlider: true, min: 0, max: 120 } } },
			connectorHidden: true,
		},
	},
	output: {
		glow: {
			displayName: "Glow",
			tooltip: "How brightly it glows, from 0 to 1",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

type PhosphorModel = BlockModel & {
	Glow: BasePart & { Light: PointLight };
};

const updateType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<PhosphorModel>(),
	glow: t.numberWithBounds(0, 1),
	color: t.color,
});
type UpdateData = t.Infer<typeof updateType>;

const show = ({ block, glow, color }: UpdateData) => {
	const part = block.FindFirstChild("Glow");
	if (!part?.IsA("BasePart")) return;

	part.Transparency = 1 - glow;
	part.Color = color;

	const light = part.FindFirstChild("Light");
	if (!light?.IsA("PointLight")) return;

	light.Color = color;
	light.Brightness = glow * maxLightBrightness;
	light.Enabled = glow > 0;
};

const events = {
	update: new BlockSynchronizer("b_phosphor_update", updateType, show),
} as const;

export type { Logic as PhosphorBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, PhosphorModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		let color: Color3 | undefined;
		let chargeTime = 1;
		let fadeTime = 0;
		this.onkFirstInputs(["glowColor", "chargeTime", "fadeTime"], (inputs) => {
			color = inputs.glowColor;
			chargeTime = inputs.chargeTime;
			fadeTime = inputs.fadeTime;
		});

		if (!RunService.IsClient()) return;

		const reach = this.instance.GetExtentsSize().Magnitude / 2;
		let lasers = 0;
		const count = () => lasers++;

		let glow = 0;
		let shown = 0;
		let sent = 0;
		let lastSend = -math.huge;
		this.onTicc((ctx) => {
			if (!color) return;

			lasers = 0;
			forEachLaserOn(this.instance, this.instance.GetPivot().Position, reach, count);

			if (lasers > 0) glow = math.min(1, glow + (lasers * ctx.dt) / chargeTime);
			else glow = fadeTime > 0 ? math.max(0, glow - ctx.dt / fadeTime) : 0;
			this.output.glow.set("number", glow);

			const level = math.round(glow * glowSteps) / glowSteps;
			if (level !== shown) {
				shown = level;
				show({ block: this.instance, glow: level, color });
			}

			const now = time();
			if (shown === sent || now - lastSend < sendInterval) return;

			lastSend = now;
			sent = shown;
			events.update.sendOrBurn({ block: this.instance, glow: shown, color }, this);
		});
	}
}

const page = BlockCreation.page(
	(article) => {
		article.addPage("Phosphor");
		article.addHeader("Charging it with a laser");
		article.addBody(
			"It glows while the beam of a Laser pointer ends on it, your own or another player's, even when the beam is not drawn. The longer the beam stays on it, the brighter it glows. A beam that bounces off mirrors counts where it finally lands.",
		);
		article.addBody(
			"<b>Charge time</b> is how long one laser takes to bring it to full glow. Two lasers charge it twice as fast.",
		);
		article.addHeader("Afterglow");
		article.addBody(
			"Once no laser hits it, the glow fades. <b>Afterglow</b> is how long a full glow takes to fade out; at 0 it goes dark at once.",
		);
		article.addBody(
			"<b>Glow</b> is how brightly it glows, from 0 to 1, and <b>Glow color</b> is the color of the light. Everyone in the server sees it glow.",
		);
	},
	{ related: ["laser", "laserwarningsensor"] },
);

export const PhosphorBlock = {
	...BlockCreation.defaults,
	id: "phosphor",
	displayName: "Phosphor",
	description: "Glows when a laser hits it, brighter the longer it is hit, and fades slowly after.",
	weldRegionsSource: BlockCreation.WeldRegions.fAutomatic("cube"),
	page,
	search: { partialAliases: ["glow", "light", "laser"] },
	logic: { definition, ctor: Logic, events },
} as const satisfies BlockBuilder;
