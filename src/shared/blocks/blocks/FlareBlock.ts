import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import { Colors } from "shared/Colors";
import { heatWorkAttribute } from "shared/HeatSources";
import { Sound } from "shared/Sound";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

/** Seconds a flare 1 stud long burns at Heat 100 */
const baseBurnTime = 10;

const definition = {
	inputOrder: ["ignite", "heat", "flameColor"],
	outputOrder: ["burning", "fuel"],
	input: {
		ignite: {
			displayName: "Ignite",
			types: {
				bool: {
					config: false,
					control: {
						config: {
							enabled: true,
							key: "X",
							switch: false,
							reversed: false,
						},
						canBeSwitch: false,
						canBeReversed: false,
					},
				},
			},
		},
		heat: {
			displayName: "Heat",
			tooltip: "Hotter is brighter to heat sensors, but burns out sooner",
			unit: "Percentage",
			connectorHidden: true,
			types: {
				number: {
					config: 100,
					clamp: {
						showAsSlider: true,
						min: 20,
						max: 100,
						step: 1,
					},
				},
			},
		},
		flameColor: {
			displayName: "Flame Color",
			types: {
				color: {
					config: Color3.fromRGB(255, 90, 60),
				},
			},
		},
	},
	output: {
		burning: {
			displayName: "Burning",
			types: ["bool"],
		},
		fuel: {
			displayName: "Fuel",
			unit: "Percentage",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

type FlareModel = BlockModel & {
	readonly ColBox: Part;
	readonly EffectEmitter: Part & {
		readonly Fire: ParticleEmitter;
		readonly Smoke: ParticleEmitter;
		readonly Light: PointLight;
		readonly Sound: Sound;
	};
};

const flameSize = [0.5, 0.9, 0] as const;
const smokeSize = [0.4, 1.5, 3] as const;
const lightBrightness = 6;
const lightRange = 30;
const maxSoundVolume = 0.2;

const sizes = ([first, middle, last]: readonly [number, number, number], scale: number) =>
	new NumberSequence([
		new NumberSequenceKeypoint(0, first * scale),
		new NumberSequenceKeypoint(0.4, middle * scale),
		new NumberSequenceKeypoint(1, last * scale),
	]);

type UpdateData = {
	readonly block: BlockModel;
	/** Heat given off, 0 while not burning */
	readonly heat: number;
	readonly color: Color3;
};
const updateType = t.interface({
	block: t.instance("Model").nominal("blockModel"),
	// not numberWithBounds, which lets NaN through
	heat: t.custom((value): value is number => typeIs(value, "number") && value >= 0 && value <= 1),
	color: t.color,
});
const update = ({ block, heat, color }: UpdateData) => {
	if (BlockManager.manager.id.get(block) !== FlareBlock.id) return;

	const emitter = (block as FlareModel).FindFirstChild("EffectEmitter") as FlareModel["EffectEmitter"] | undefined;
	if (!emitter) return;

	const burning = heat > 0;
	const scale = math.sqrt(BlockManager.manager.scale.get(block)?.findMin() ?? 1);

	emitter.Fire.Color = new ColorSequence(Colors.white, color);
	emitter.Fire.Size = sizes(flameSize, scale);
	emitter.Smoke.Size = sizes(smokeSize, scale);
	emitter.Light.Color = color;
	emitter.Light.Brightness = lightBrightness * heat;
	emitter.Light.Range = math.min(60, lightRange * scale);
	emitter.Sound.Volume = maxSoundVolume * Sound.getWorldVolume(emitter.Position.Y);

	emitter.Fire.Enabled = burning;
	emitter.Smoke.Enabled = burning;
	emitter.Light.Enabled = burning;
	emitter.Sound.Playing = burning;
	block.SetAttribute(heatWorkAttribute, heat);
};

const events = {
	update: new BlockSynchronizer<UpdateData>("b_flare_update", updateType, update),
} as const;

export type { Logic as FlareBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, FlareModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		let heat = 1;
		let color = definition.input.flameColor.types.color.config;
		let state: "unlit" | "burning" | "spent" = "unlit";
		let elapsed = 0; // fraction of the burn time
		let burnTime = 0;

		this.output.burning.set("bool", false);
		this.output.fuel.set("number", 100);

		const send = () =>
			events.update.sendOrBurn({ block: this.instance, heat: state === "burning" ? heat : 0, color }, this);

		this.onkFirstInputs(["heat"], (inputs) => (heat = inputs.heat / 100));

		this.onk(["flameColor"], ({ flameColor }) => {
			color = flameColor;
			if (state === "burning") send();
		});

		this.onk(["ignite"], ({ ignite }) => {
			if (!ignite || state !== "unlit") return;

			burnTime = (baseBurnTime * this.instance.ColBox.Size.Y) / heat;
			state = "burning";
			this.output.burning.set("bool", true);
			send();
		});

		this.onTicc(({ dt }) => {
			if (state !== "burning") return;

			elapsed = math.min(1, elapsed + dt / burnTime);
			this.output.fuel.set("number", (1 - elapsed) * 100);
			if (elapsed < 1) return;

			state = "spent";
			this.output.burning.set("bool", false);
			send();
		});

		this.onDisable(() => {
			if (this.isDestroying() || state !== "burning") return;

			state = "spent";
			send();
		});
	}
}

const ponder = BlockCreation.ponder((p) => {
	p.setTitle("Flare", "A hot light that draws heat seekers away")
		.step(5, (s) =>
			s
				.placeBlock("flare", "flare", CFrame.identity)
				.highlightBlock("flare", "The flame comes out of its top. Its bottom and sides weld"),
		)
		.step(5, (s) => s.text("Ignite, X by default, lights it once. Nothing can put it out"))
		.step(5, (s) => s.text("At Heat 100 a Thermal Seeker sees it like a Rocket Engine"))
		.step(5, (s) => s.text("Lower Heat burns longer: 10 seconds at 100, 20 seconds at 50"))
		.step(5, (s) => s.text("Scale it taller to burn longer. Drop it behind you as a decoy"));
});

export const FlareBlock = {
	...BlockCreation.defaults,
	id: "flare",
	displayName: "Flare",
	description: "Burns once, bright and hot, to draw heat seekers away",
	search: { partialAliases: ["countermeasure", "decoy"] },
	limit: 100,
	heat: { kind: "work", generation: 1, max: 1 },

	logic: { definition, ctor: Logic, events },
	ponder,
} as const satisfies BlockBuilder;
