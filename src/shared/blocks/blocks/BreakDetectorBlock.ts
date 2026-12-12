import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";
import type { ImpactSoundEffect } from "shared/effects/ImpactSoundEffect";

const definition = {
	input: {
		radius: {
			displayName: "Radius",
			tooltip: "How far from the detector's center a breaking block counts",
			unit: "Studs",
			types: {
				number: {
					config: 20,
					clamp: { showAsSlider: true, min: 1, max: 500, step: 1 },
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		detected: {
			displayName: "Detected",
			types: ["bool"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as BreakDetectorBlockLogic };
@injectable
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs, @inject impactSound: ImpactSoundEffect) {
		super(definition, block);

		// the server sends the impact sound for every block that breaks loose, by impact or by blast
		let broke = false;
		const radius = this.initializeConfigCache("radius");
		this.event.subscribe(impactSound.event.s2c.invoked, ({ blocks }) => {
			if (broke) return;

			const origin = this.instance.GetPivot().Position;
			const reach = radius.get();
			for (const part of blocks) {
				if (part.Position.sub(origin).Magnitude > reach) continue;

				broke = true;
				return;
			}
		});

		this.onTicc(() => {
			this.output.detected.set("bool", broke);
			broke = false;
		});
		this.unsetOutputsOnDisable();
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Detecting breaks");
	article.addHeader("Blocks breaking nearby");
	article.addBody(
		"Detected is true for one logic tick when a block breaks loose within <b>Radius</b> studs of the detector's center, from a crash or a blast, and false otherwise.",
	);
	article.addBody(
		"Blocks of other players count only if you see their effects: with Others effects turned off in Settings, Graphics, it detects only your own blocks breaking.",
	);
});

export const BreakDetectorBlock = {
	...BlockCreation.defaults,
	id: "breakdetector",
	displayName: "Break Detector",
	description: "Returns true for a tick when a block breaks within its radius",

	logic: { definition, ctor: Logic },
	page,
} as const satisfies BlockBuilder;
