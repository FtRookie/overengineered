import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import { AirHeating } from "shared/data/AirHeating";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: ["heatRemoval", "laserRemoval"],
	input: {
		heatRemoval: {
			displayName: "Heat Removal",
			unit: "Studs per second",
			tooltip: "How fast it wears away per 1000 studs/s past the heating speed",
			types: {
				number: {
					config: 0.02,
					clamp: { showAsSlider: true, min: 0.01, max: 1 },
				},
			},
			connectorHidden: true,
		},
		laserRemoval: {
			displayName: "Laser Removal",
			unit: "Studs per second",
			tooltip: "How fast your Laser pointer at transparency 0 removes it. 0 is never",
			types: {
				number: {
					config: 0.5,
					clamp: { showAsSlider: true, min: 0, max: 10 },
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		remaining: {
			displayName: "Remaining",
			unit: "Percentage",
			tooltip: "How much of the coating is left, from 0 to 100",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

type AblatorModel = BlockModel & {
	readonly ColBox: BasePart;
	readonly Layer: BasePart;
};

/** The coating's share of the block's height, the rest being the metal base under it */
const layerShare = 0.8;
/** Fraction of the coating that stays once it has worn away, protecting nothing */
const spentLayer = 0.05;

/**
 * Thins the coating from its top to the fraction left, its bottom staying on the base. As the Solid Rocket Motor's
 * Body, the asset's Layer has RootPriority -1, so that resizing it on the clients only cannot change the assembly's root
 */
const shape = (model: AblatorModel, left: number) => {
	const { ColBox: colbox, Layer: layer } = model;
	const height = colbox.Size.Y;
	const thickness = height * layerShare * math.max(left, spentLayer);
	const offset = height * (0.5 - layerShare) + thickness / 2;

	layer.Size = new Vector3(layer.Size.X, thickness, layer.Size.Z);
	// Position, unlike CFrame, moves only this part within its welds
	layer.Position = colbox.Position.add(colbox.CFrame.UpVector.mul(offset));
};

const wornType = t.interface({
	block: t.instance("Model").nominal("blockModel"),
	// not numberWithBounds, which lets NaN through
	left: t.custom((value): value is number => typeIs(value, "number") && value >= 0 && value <= 1),
});
const receiveWorn = ({ block, left }: t.Infer<typeof wornType>) => {
	if (BlockManager.manager.id.get(block) !== AblatorBlock.id) return;
	if (!block.FindFirstChild("ColBox") || !block.FindFirstChild("Layer")) return;

	shape(block as AblatorModel, left);
};
const events = {
	worn: new BlockSynchronizer("b_ablator_worn", wornType, receiveWorn),
} as const;

/** Seconds between relayed updates of the coating */
const relayInterval = 0.1;
/** What a laser on each coating of this client's own build does to it for a number of seconds */
const lasers = new Map<Instance, (seconds: number) => void>();
/** @client Removes coating where the player's own laser hits their own Ablator */
export const laseAblator = (part: Instance, seconds: number) => lasers.get(part)?.(seconds);

export type { Logic as AblatorBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, AblatorModel> {
	static readonly events = events;

	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		let playerData: PlayerDataStorage | undefined;
		this.$onInjectAuto((data?: PlayerDataStorage) => (playerData = data));

		const { ColBox: colbox, Layer: layer } = this.instance;
		const thickness = colbox.Size.Y * layerShare;

		let heatRemoval = 0;
		let laserRemoval = 0;
		this.onkFirstInputs(["heatRemoval", "laserRemoval"], (inputs) => {
			heatRemoval = inputs.heatRemoval;
			laserRemoval = inputs.laserRemoval;
		});

		let left = 1;
		let shaped = 1;
		let sent = 1;
		let sentAt = 0;
		const wear = (studs: number) => (left = math.max(0, left - studs / thickness));

		lasers.set(layer, (seconds) => wear(laserRemoval * seconds));
		this.onDisable(() => lasers.delete(layer));

		this.onTicc(({ dt }) => {
			if (left > 0) {
				const excess = AirHeating.excessOf(colbox, playerData?.config.get().environment.physics);
				if (excess > 0) wear(excess * AirHeating.facing(colbox) * heatRemoval * dt);
			}
			this.output.remaining.set("number", left * 100);

			// in steps of a hundredth: each one resizes a welded part
			if (shaped - left >= 0.01 || (left === 0 && shaped !== 0)) {
				shaped = left;
				shape(this.instance, left);
			}
			if (sent !== shaped && os.clock() - sentAt >= relayInterval) {
				sent = shaped;
				sentAt = os.clock();
				events.worn.sendOrBurn({ block: this.instance, left: shaped }, this);
			}
		});
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Heat shield");
	{
		article.addHeader("What it protects");
		article.addBody(
			`Flying faster than ${AirHeating.startSpeed.simplified} studs per second heats wings until they catch fire, or ${AirHeating.startSpeed.realistic} with realistic aerodynamics. An Ablator in front of a wing, within ${AirHeating.shieldReach} studs in the direction you fly, takes the heat instead.`,
		);
		article.addBody(
			"The heat wears the coating thinner from its top, so point the top at the air. Once it is worn down to a thin skin, it protects nothing. The block itself stays.",
		);
		article.addHeader("How long it lasts");
		article.addBody(
			"<b>Heat Removal</b> is how much coating it loses each second for every 1000 studs per second past the speed heating starts at. Thinner air wears it away slower. Scale the block taller for a thicker coating.",
		);
	}
	article.addPage("Laser");
	{
		article.addHeader("Removing it yourself");
		article.addBody(
			"The beam of your own Laser pointer, with its <b>Transparency</b> at 0, removes the coating it hits. <b>Laser Removal</b> sets how fast, in studs per second. At 0, lasers do nothing to it.",
		);
		article.addBody(
			"<b>Remaining</b> gives how much coating is left, from 0 to 100. It all comes back when you leave ride mode.",
		);
	}
});

export const AblatorBlock = {
	...BlockCreation.defaults,
	id: "ablator",
	displayName: "Ablator",
	description: "A heat shield that wears away in place of the wings behind it",
	page,
	search: { partialAliases: ["heat", "shield", "tile", "reentry", "hypersonic"] },

	logic: { definition, ctor: Logic, events },
} as const satisfies BlockBuilder;
