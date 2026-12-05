import { Colors } from "engine/shared/Colors";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { CursorService } from "client/CursorService";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	input: {
		touch_visible: {
			displayName: "Touch Point Visibility",
			types: {
				bool: {
					config: true,
				},
			},
		},
		touch_color: {
			displayName: "Touch Point Color",
			types: {
				color: {
					config: Colors.red,
				},
			},
		},
	},
	output: {
		position: {
			displayName: "Touch Position",
			tooltip: "Position on the screen face, 0 to 1 on each axis",
			types: ["vector3"],
		},

		press: {
			displayName: "Touch",
			tooltip: "True while the screen is touched",
			types: ["bool"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

type TouchscreenBlockModel = BlockModel & {
	TouchSpot: BasePart;
	Screen: BasePart & {
		TextBack: SurfaceGui;
		TextFront: SurfaceGui;
	};
};

const half = new Vector3(0.5, 0.5, 0.5);

export type { Logic as TouchscreenBlockLogic };
@injectable
class Logic extends InstanceBlockLogic<typeof definition, TouchscreenBlockModel> {
	constructor(block: InstanceBlockLogicArgs, @inject cursor: CursorService) {
		super(definition, block);

		this.onEnable(() => {
			this.instance.Screen.TextBack.Enabled = false;
			this.instance.Screen.TextFront.Enabled = false;
			this.output.press.set("bool", false);
		});

		this.onk(["touch_visible", "touch_color"], ({ touch_visible, touch_color }) => {
			this.instance.TouchSpot.Transparency = touch_visible ? 0.4 : 1;
			this.instance.TouchSpot.Color = touch_color;
		});

		const screen = this.instance.Screen;
		this.event.subscribe(cursor.pressed, ({ part, position }) => {
			if (part !== screen) return;

			this.instance.TouchSpot.Position = position;
			this.output.position.set("vector3", screen.CFrame.PointToObjectSpace(position).div(screen.Size).add(half));
			this.output.press.set("bool", true);
		});

		this.event.subscribe(cursor.released, () => {
			this.output.press.set("bool", false);
		});

		this.unsetOutputsOnDisable();
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Pressing the screen");
	article.addHeader("Click or tap it in ride mode");
	article.addBody(
		"Touch is true from the moment you press on the screen until you let go, wherever you let go. Only your own presses count.",
	);
	article.addBody(
		"Touch Position is where the press started. It does not follow a drag, and it keeps its value after you let go. Before the first press, it has no value.",
	);
	article.addBody("The dot shows where you pressed. Touch Point Visibility and Touch Point Color change it.");

	article.addPage("Touch Position");
	article.addHeader("0 to 1 across the screen");
	article.addBody(
		"X runs across the screen and Z runs down it, each from 0 to 1. Z is 0 at the top edge and 1 at the bottom edge when the block is placed without turning it.",
	);
	article.addBody(
		"Y tells the two faces apart: it is 1 on one face and 0 on the other. On the face where Y is 1, X is 0 at the left edge and 1 at the right edge.",
	);
});

export const TouchscreenBlock = {
	...BlockCreation.defaults,
	id: "touchscreen",
	displayName: "Touchscreen",
	description: "Registers your presses. Returns normalized position.",
	page,
	search: {
		partialAliases: ["touch", "button", "screen"],
	},

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
