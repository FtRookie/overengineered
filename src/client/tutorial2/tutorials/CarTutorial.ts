import { CarTutorialDiffs } from "client/tutorial2/tutorials/CarTutorial.diff";
import { TutorialSteps } from "client/tutorial2/TutorialSteps";
import { InputController } from "engine/client/InputController";
import type { TutorialDescription } from "client/tutorial2/TutorialDescription";
import type { TutorialStep } from "client/tutorial2/TutorialSteps";

type DiffName = keyof (typeof CarTutorialDiffs)["diffs"];
const { message, goal, build, run } = TutorialSteps;

const steps = (keys?: TutorialSteps.KeyMap): readonly TutorialStep<DiffName>[] => {
	const key = TutorialSteps.keyNamer(keys);
	const desktop = InputController.inputType.get() === "Desktop";

	return [
		message("Welcome to OverEngineered!\nThis tutorial will teach you how to build a car.", [
			`Hint: Press "next" to advance`,
		]),
		build("chassis", "First, the floor of the car.", [
			"Select the build tool",
			`Select "Block"`,
			"Place the highlighted block",
		]),
		build("body", "Next, the hood at the front and the trunk at the back.", [
			"Select the build tool",
			`Select "Block"`,
			"Place all the highlighted blocks",
			desktop ? "Hint: Hold shift to build multiple blocks" : 'Hint: Press "++" to build multiple blocks',
		]),
		build("slopes", "Wedges round off the nose and make a windshield.", [
			"Select the build tool",
			`Select "Wedge"`,
			"Place all the highlighted blocks",
		]),
		build("seat", "Now the driver seat, between the hood and the trunk.", [
			"Select the build tool",
			`Select "Driver seat"`,
			"Place the highlighted block",
		]),
		goal(
			"lift",
			(t) => [t.editTool],
			"The wheels go underneath, so lift the car off the ground.",
			[
				"Select the edit tool",
				`Press "Structure Selection" on the right`,
				"Press anywhere on your car",
				`Press "Move" on the bottom`,
				"Drag the green arrow up 4 blocks",
			],
			["Move"],
		),
		build("servos", "Servos under the front corners turn the front wheels, so the car can steer.", [
			"Select the build tool",
			`Select "Servo"`,
			"Place all the highlighted blocks",
		]),
		build("mounts", "Blocks under the servos, and at the back, hold the motors.", [
			"Select the build tool",
			`Select "Block"`,
			"Place all the highlighted blocks",
		]),
		build("motors", "Motors turn the wheels and drive the car.", [
			"Select the build tool",
			`Select "Motor"`,
			"Place all the highlighted blocks",
		]),
		build("wheels", "And big wheels, so the car rolls over bumps.", [
			"Select the build tool",
			`Select "Big wheel"`,
			"Place all the highlighted blocks",
		]),
		goal(
			"configMotorsRight",
			(t) => [t.configTool],
			"Time to set up the controls. Start with the motors on the right side.",
			[
				"Select the config tool",
				"Select the right side motors",
				`Set the first key to ${key("W")}`,
				`Set the second key to ${key("S")}`,
			],
		),
		goal(
			"configMotorsLeft",
			(t) => [t.configTool],
			"Now the motors on the left side. They face the other way, so their keys are swapped.",
			[
				"Select the config tool",
				"Select the left side motors",
				`Set the first key to ${key("S")}`,
				`Set the second key to ${key("W")}`,
			],
		),
		goal("configServos", (t) => [t.configTool], "Now the servos, so the car can steer.", [
			"Select the config tool",
			"Select both servos",
			`Set the first key to ${key("A")}`,
			`Set the second key to ${key("D")}`,
		]),
		run("Your car is ready! Press the triangle button at the top of your screen to drive it. Good luck!"),
	];
};

// the recording binds desktop keys; W and S drive, A and D steer
const keysFor = {
	Touch: { W: "Forward", S: "Back", A: "Left", D: "Right" },
	Gamepad: { W: "ButtonR2", S: "ButtonL2", A: "DPadLeft", D: "DPadRight" },
	Desktop: undefined,
} as const satisfies { readonly [k in InputType]: Readonly<Record<string, string>> | undefined };

export const CarTutorial = {
	name: "Basics/car",
	description: "Build a simple car",
	start: (tutorial) => {
		const keys = TutorialSteps.recordedKeysFor(keysFor.Gamepad);
		TutorialSteps.start(tutorial, "Car", CarTutorialDiffs, steps(keys), keys);
	},
	finished: (blockList, inputType) =>
		TutorialSteps.finished(CarTutorialDiffs, steps(), blockList, keysFor[inputType]),
	// each button's bottom-right corner as a share of the screen: steering at the left, driving at the right
	touchControls: {
		A: { pos: [0.12, 0.85] },
		D: { pos: [0.24, 0.85] },
		W: { pos: [0.98, 0.75] },
		S: { pos: [0.98, 0.87] },
	},
	finishedTouchControls: {
		[keysFor.Touch.A]: { pos: [0.12, 0.85] },
		[keysFor.Touch.D]: { pos: [0.24, 0.85] },
		[keysFor.Touch.W]: { pos: [0.98, 0.75] },
		[keysFor.Touch.S]: { pos: [0.98, 0.87] },
	},
} satisfies TutorialDescription;
