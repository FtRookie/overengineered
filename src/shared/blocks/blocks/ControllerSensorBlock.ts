import { RunService, UserInputService } from "@rbxts/services";
import { PerFrame } from "engine/shared/PerFrame";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";

import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

function applySquareMapping(x: number, y: number): Vector2 {
	if (x === 0 && y === 0) return Vector2.zero;

	const rawInput = new Vector2(x, y);
	const direction = rawInput.Unit;

	const maxAxis = math.max(math.abs(direction.X), math.abs(direction.Y));
	const squareBoundaryVector = direction.div(maxAxis);

	const inputMagnitude = math.min(rawInput.Magnitude, 1);
	const mappedResult = squareBoundaryVector.mul(inputMagnitude);

	return new Vector2(math.clamp(mappedResult.X, -1, 1), math.clamp(mappedResult.Y, -1, 1));
}

const definition = {
	outputOrder: [
		"LeftStick",
		"LeftStickButton",
		"LeftTrigger",
		"RightStick",
		"RightStickButton",
		"RightTrigger",
		"DPadUp",
		"DPadDown",
		"DPadLeft",
		"DPadright",
		"LeftBumper",
		"RightBumper",
		"A",
		"B",
		"X",
		"Y",
	],
	input: {
		squareMode: {
			displayName: "Square Stick Mode",
			tooltip: "Remaps circular thumbstick ranges to square outputs",
			types: {
				bool: {
					config: false,
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		LeftStick: { displayName: "Left Stick", types: ["vector3"] },
		LeftStickButton: { displayName: "Left Stick Button", types: ["bool"] },
		LeftTrigger: { displayName: "Left Trigger", types: ["number"] },

		RightStick: { displayName: "Right Stick", types: ["vector3"] },
		RightStickButton: { displayName: "Right Stick Button", types: ["bool"] },
		RightTrigger: { displayName: "Right Trigger", types: ["number"] },

		DPadUp: { displayName: "D-Pad Up", types: ["bool"] },
		DPadDown: { displayName: "D-Pad Down", types: ["bool"] },
		DPadLeft: { displayName: "D-Pad Left", types: ["bool"] },
		DPadright: { displayName: "D-Pad Right", types: ["bool"] },

		LeftBumper: { displayName: "Left Bumper", types: ["bool"] },
		RightBumper: { displayName: "Right Bumper", types: ["bool"] },

		A: { displayName: "A", types: ["bool"] },
		B: { displayName: "B", types: ["bool"] },
		X: { displayName: "X", types: ["bool"] },
		Y: { displayName: "Y", types: ["bool"] },
	},
} satisfies BlockLogicFullBothDefinitions;

// Gamepad mappings
const buttonOutputs = [
	[Enum.KeyCode.DPadUp, "DPadUp"],
	[Enum.KeyCode.DPadDown, "DPadDown"],
	[Enum.KeyCode.DPadLeft, "DPadLeft"],
	[Enum.KeyCode.DPadRight, "DPadright"],
	[Enum.KeyCode.ButtonL1, "LeftBumper"],
	[Enum.KeyCode.ButtonR1, "RightBumper"],
	[Enum.KeyCode.ButtonL3, "LeftStickButton"],
	[Enum.KeyCode.ButtonR3, "RightStickButton"],
	[Enum.KeyCode.ButtonA, "A"],
	[Enum.KeyCode.ButtonB, "B"],
	[Enum.KeyCode.ButtonX, "X"],
	[Enum.KeyCode.ButtonY, "Y"],
] as const;

/** Every sensor reads the same gamepad, so the state is read and parsed once per frame and shared. */
const gamepad = new PerFrame(() => {
	let leftStick = Vector2.zero;
	let rightStick = Vector2.zero;
	let leftTrigger = 0;
	let rightTrigger = 0;
	const pressed = new Set<Enum.KeyCode>();

	for (const input of UserInputService.GetGamepadState(Enum.UserInputType.Gamepad1)) {
		const key = input.KeyCode;
		if (key === Enum.KeyCode.Thumbstick1) {
			leftStick = new Vector2(input.Position.X, input.Position.Y);
			continue;
		}

		if (key === Enum.KeyCode.Thumbstick2) {
			rightStick = new Vector2(input.Position.X, input.Position.Y);
			continue;
		}

		if (key === Enum.KeyCode.ButtonL2) {
			leftTrigger = input.Position.Z;
			continue;
		}

		if (key === Enum.KeyCode.ButtonR2) {
			rightTrigger = input.Position.Z;
			continue;
		}

		if (input.UserInputState === Enum.UserInputState.Begin || input.UserInputState === Enum.UserInputState.Change) {
			pressed.add(key);
		}
	}

	return { leftStick, rightStick, leftTrigger, rightTrigger, pressed: pressed as ReadonlySet<Enum.KeyCode> };
});

export type { Logic as ControllerSensorBlockLogic };

@injectable
class Logic extends BlockLogic<typeof definition> {
	private squareMode = false;

	constructor(block: BlockLogicArgs) {
		super(definition, block);

		this.onkFirstInputs(["squareMode"], ({ squareMode }) => {
			this.squareMode = squareMode;
		});

		const stick = (v: Vector2) => {
			const mapped = this.squareMode ? applySquareMapping(v.X, v.Y) : v;
			return new Vector3(mapped.X, mapped.Y, 0);
		};

		this.onTicc(() => {
			if (!RunService.IsClient()) return;
			const pad = gamepad.get();

			this.output.LeftStick.set("vector3", stick(pad.leftStick));
			this.output.RightStick.set("vector3", stick(pad.rightStick));
			this.output.LeftTrigger.set("number", pad.leftTrigger);
			this.output.RightTrigger.set("number", pad.rightTrigger);

			for (const [key, out] of buttonOutputs) {
				this.output[out].set("bool", pad.pressed.has(key));
			}
		});
		this.unsetOutputsOnDisable();
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Controller Sensor");
	article.addHeader("Sticks, triggers and buttons");
	article.addBody("It reads the first controller connected to your device, each logic tick.");
	article.addBody(
		"Left Stick and Right Stick give the stick's position in X and Y, from -1 to 1. Z is always 0. Left Trigger and Right Trigger give how far each trigger is pressed. Each button is true while held.",
	);
	article.addBody(
		"Square Stick Mode stretches the round stick range to a square, so a full diagonal push gives 1 on both axes instead of about 0.7.",
	);
});

export const ControllerSensorBlock = {
	...BlockCreation.defaults,

	id: "controllersensor",
	displayName: "Controller Sensor",
	description: "Tracks comprehensive controller maps with toggleable square joystick normalization constraints",
	page,

	logic: {
		definition,
		ctor: Logic,
	},
} as const satisfies BlockBuilder;
