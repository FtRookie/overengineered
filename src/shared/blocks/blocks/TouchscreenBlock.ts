import { Colors } from "engine/shared/Colors";
import { Element } from "engine/shared/Element";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { dataToString } from "shared/blocks/blocks/ScreenBlock";
import type { CursorService } from "client/CursorService";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";
import type { ScreenBlockModel } from "shared/blocks/blocks/ScreenBlock";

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

const ponder = BlockCreation.ponder((p) => {
	/** Where each press lands on the screen, in the screen part's own studs across its face */
	const presses = [new Vector2(-0.5, -0.5), new Vector2(0.6, 0.2), new Vector2(-0.2, 0.6)];
	const approach = 0.6;
	const held = 1;
	const retreat = 0.8;
	const cycle = approach + held + retreat;
	/** Turns the block's +X face, the screen's, toward the camera as the ponder opens */
	const facing = CFrame.Angles(0, math.rad(55), 0);
	const screenText = facing.mul(CFrame.Angles(0, -math.pi / 2, 0));

	p.setTitle("Touchscreen", "Pressing a screen")
		.step(4, (s) => {
			s.placeBlock("touchscreen", "touchscreen", facing).highlightBlock(
				"touchscreen",
				"The Touchscreen registers your clicks and taps in ride mode",
			);
			// hidden by the logic as it starts
			const screen = s.model<TouchscreenBlockModel>("touchscreen").Screen;
			screen.TextBack.Enabled = false;
			screen.TextFront.Enabled = false;
		})
		.step(4, (s) =>
			s
				.placeBlock("position", "screen", new CFrame(3.5, 0, 0.5).mul(screenText))
				.placeBlock("touch", "screen", new CFrame(-2, 0, -3.5).mul(screenText))
				.createMarker("positionOut", "touchscreen", "output", "position")
				.createMarker("touchOut", "touchscreen", "output", "press")
				.createMarker("positionIn", "position", "input", "data")
				.createMarker("touchIn", "touch", "input", "data")
				.connectMarkers("positionOut", "positionIn")
				.connectMarkers("touchOut", "touchIn")
				.text("Touch Position goes to one screen, Touch to the other"),
		)
		.step(cycle * presses.size(), (s) => {
			s.text(
				"Touch is true while you press. Touch Position is where the press started, from 0 to 1 across the screen",
			);

			const model = s.model<TouchscreenBlockModel>("touchscreen");
			const screen = model.Screen;
			const spot = model.TouchSpot;
			// as the logic shows it with Touch Point Visibility on
			spot.Transparency = 0.4;
			spot.Color = definition.input.touch_color.types.color.config;
			const face = s.at("touchscreen", screen);
			const side = face.UpVector.Dot(s.at("touchscreen").RightVector) > 0 ? 1 : -1;
			const normal = face.UpVector.mul(side);

			const positionLabel = s.model<ScreenBlockModel>("position").Part.SurfaceGui.TextLabel;
			const touchLabel = s.model<ScreenBlockModel>("touch").Part.SurfaceGui.TextLabel;
			touchLabel.Text = dataToString(false);

			let position: Vector3 | undefined;
			let down = false;
			s.readout("Touch", () => tostring(down)).readout("Touch Position", () =>
				position ? string.format("%.2f, %.2f, %.2f", position.X, position.Y, position.Z) : "no value yet",
			);

			const finger = Element.create("Part", {
				Shape: Enum.PartType.Ball,
				Size: Vector3.one.mul(0.5),
				Anchored: true,
				CanCollide: false,
				CanQuery: false,
				CanTouch: false,
				Material: Enum.Material.Neon,
				Color: Color3.fromRGB(255, 255, 255),
				Parent: s.ponder.world,
			});
			s.step.onDestroy(() => finger.Destroy());

			let elapsed = 0;
			let pressed = -1;
			s.loop((dt) => {
				elapsed += dt;
				const index = math.min(math.floor(elapsed / cycle), presses.size() - 1);
				const within = elapsed - index * cycle;
				const at = face.PointToWorldSpace(
					new Vector3(presses[index].X, (side * screen.Size.Y) / 2, presses[index].Y),
				);

				const away =
					within < approach
						? 1 - within / approach
						: within < approach + held
							? 0
							: (within - approach - held) / retreat;
				finger.Position = at.add(normal.mul(0.25 + away * 2));

				down = within >= approach && within < approach + held;
				if (down && pressed !== index) {
					pressed = index;
					spot.Position = at;
					position = face.PointToObjectSpace(at).div(screen.Size).add(half);
					positionLabel.Text = dataToString(position);
				}
				touchLabel.Text = dataToString(down);
			});
		});
});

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
	ponder,
	search: {
		partialAliases: ["touch", "button", "screen"],
	},

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
