import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { lampDefinition } from "shared/blocks/blocks/grouped/LampBlocks";
import { irBrightnessAttribute, irLitAttribute, irRangeAttribute } from "shared/HeatSources";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	input: {
		enabled: {
			displayName: "Enabled",
			tooltip: "Turns the infrared light on and off",
			types: BlockConfigDefinitions.bool,
		},
		brightness: lampDefinition.input.brightness,
		lightRange: {
			...lampDefinition.input.lightRange,
			types: { number: { ...lampDefinition.input.lightRange.types.number, config: 70 } },
		},
	},
	output: {
		overheated: {
			displayName: "Overheated",
			tooltip: "True while it is burnt out from being switched too often",
			types: ["bool"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

const litLens = Color3.fromRGB(70, 0, 0);
const unlitLens = Color3.fromRGB(40, 10, 10);
const burntLens = Color3.fromRGB(8, 8, 8);

/** `switches` on or off within `window` seconds burn it out for `duration` seconds; jamming takes 8 a second (HeatSources) */
const burnout = { switches: 40, window: 5, duration: 5 } as const;

const update = ({ block, lit, burnt, brightness, range }: UpdateData) => {
	const lens = block.FindFirstChild("GlowingPart");
	if (!lens?.IsA("BasePart")) return;

	lens.Color = burnt ? burntLens : lit ? litLens : unlitLens;
	lens.Material = lit ? Enum.Material.Neon : Enum.Material.SmoothPlastic;
	lens.SetAttribute(irLitAttribute, lit);
	lens.SetAttribute(irBrightnessAttribute, brightness);
	lens.SetAttribute(irRangeAttribute, range);
};

const updateEventType = t.interface({
	block: t.instance("Model").nominal("blockModel"),
	lit: t.boolean,
	burnt: t.boolean,
	brightness: t.numberWithBounds(0, 100),
	range: t.numberWithBounds(0, 100),
});
type UpdateData = t.Infer<typeof updateEventType>;

const events = {
	update: new BlockSynchronizer("b_irspotlight_update", updateEventType, update),
} as const;

export type { Logic as IRSpotlightBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(args: InstanceBlockLogicArgs) {
		super(definition, args);

		let on = false;
		let light = { brightness: 0, range: 0 };
		const switches: number[] = [];
		let recovery: thread | undefined;

		const send = () => {
			const burnt = recovery !== undefined;
			this.output.overheated.set("bool", burnt);
			events.update.sendOrBurn({ block: this.instance, lit: on && !burnt, burnt, ...light }, this);
		};
		const countSwitch = () => {
			const now = time();
			switches.push(now);
			while (now - switches[0] > burnout.window) switches.remove(0);
			if (switches.size() < burnout.switches) return;

			switches.clear();
			recovery = task.delay(burnout.duration, () => {
				recovery = undefined;
				send();
			});
		};

		this.output.overheated.set("bool", false);
		this.onk(["enabled", "brightness", "lightRange"], ({ enabled, brightness, lightRange }) => {
			const switched = enabled !== on;
			on = enabled;
			// as the lamps scale them
			light = { brightness: brightness * 0.2, range: lightRange * 0.6 };

			if (recovery) return;
			if (switched) countSwitch();
			send();
		});
		this.onDisable(() => {
			if (recovery) task.cancel(recovery);
			if (this.isDestroying()) return;

			this.output.overheated.set("bool", false);
			// not `light`: what burned the block may have been an invalid one
			events.update.send({ block: this.instance, lit: false, burnt: false, brightness: 0, range: 0 });
		});
	}
}

const page = BlockCreation.page(
	(article) => {
		article.addPage("Infrared light");
		{
			article.addHeader("A light only heat sensors see");
			article.addBody(
				"The IR Spotlight gives off no light you can see. While it is on, only its lens glows a faint dark red. To a Thermal Seeker or a Thermal Camera, it is as hot as a rocket engine at full throttle.",
			);
			article.addBody("<b>Enabled</b> turns it on and off.");
			article.addBody(
				"Through a Thermal Camera it lights up what it points at, like a Spotlight. <b>Brightness</b> sets how bright that light is, and <b>Range</b> how far it and its beam reach: 100 is 60 studs.",
			);
		}
		article.addPage("Countermeasures");
		{
			article.addHeader("Jamming seekers");
			article.addBody(
				"Switch it on or off 8 times or more within 1 second to jam Thermal Seekers. Every Thermal Seeker that has it in its cone and range then reports a random position in its cone, whatever it was tracking.",
			);
			article.addBody(
				"A Thermal Camera shows a steady beam as a cone. If the spotlight switches on and off this fast and points at a Thermal Camera, the camera's picture fills with its hot color.",
			);
			article.addHeader("Burning out");
			article.addBody(
				`Switching it on or off ${burnout.switches} times within ${burnout.window} seconds burns it out. Its lens turns black and it stays off for ${burnout.duration} seconds, then works again. At 8 times a second you can jam for ${burnout.window} seconds; switching faster burns it out sooner. <b>Overheated</b> is true while it is burnt out.`,
			);
		}
	},
	{ related: ["thermalseeker", "rocketengine"] },
);

export const IRSpotlightBlock = {
	...BlockCreation.defaults,
	id: "irspotlight",
	displayName: "IR Spotlight",
	description: "An infrared light that heat sensors see and eyes do not",
	limitFamily: "lamp",
	heat: { kind: "infrared", generation: 1, max: 1 },
	page,
	search: { partialAliases: ["infrared", "ircm"] },

	logic: { definition, ctor: Logic, events },
} as const satisfies BlockBuilder;
