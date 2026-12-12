import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { RemoteEvents } from "shared/RemoteEvents";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	input: {
		ignite: {
			displayName: "Ignite",
			types: {
				bool: {
					config: false,
					control: {
						config: {
							enabled: true,
							key: "F",
							switch: false,
							reversed: false,
						},
						canBeSwitch: false,
						canBeReversed: false,
					},
				},
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as IgniterBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		this.on(({ ignite }) => {
			if (!ignite) return;

			const pp = this.instance.PrimaryPart;
			if (pp) RemoteEvents.Burn.send([pp]);

			this.disable();
		});
	}
}

const ponder = BlockCreation.ponder((p) => {
	p.setTitle("Igniter", "Starting a fire")
		.step(4, (s) =>
			s
				.placeBlock("igniter", "igniter", CFrame.identity)
				.placeBlock("left", "block", new CFrame(-2, 0, 0))
				.placeBlock("right", "block", new CFrame(2, 0, 0))
				.highlightBlock("igniter", "The Igniter sets itself on fire"),
		)
		.step(5, (s) => {
			s.burn("igniter");
			s.text("Press its key, F by default: it catches fire once, and then does nothing more");
		})
		.step(5, (s) => {
			s.burn("left").burn("right");
			s.text("Like any fire, it spreads to the blocks it is welded to");
		});
});

export const IgniterBlock = {
	...BlockCreation.defaults,
	id: "igniter",
	displayName: "Igniter",
	description: "Sets itself on fire once when Ignite turns true; the fire spreads to what it is welded to.",
	search: { partialAliases: ["fire"] },
	limit: 100,

	logic: { definition, ctor: Logic },
	ponder,
} as const satisfies BlockBuilder;
