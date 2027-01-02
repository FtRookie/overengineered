import { PlaneTutorialV3Diffs } from "client/tutorial2/tutorials/PlaneTutorialV3.diff";
import { TutorialSteps } from "client/tutorial2/TutorialSteps";
import { InputController } from "engine/client/InputController";
import type { TutorialDescription } from "client/tutorial2/TutorialDescription";
import type { TutorialStep } from "client/tutorial2/TutorialSteps";

type DiffName = keyof (typeof PlaneTutorialV3Diffs)["diffs"];
const { message, goal, build, run, spawn } = TutorialSteps;

const placeHints = (block: string, several: boolean) => [
	"Select the build tool",
	`Select "${block}"`,
	several ? "Place all the highlighted blocks" : "Place the highlighted block",
];

const steps = (keys?: TutorialSteps.KeyMap): readonly TutorialStep<DiffName>[] => {
	const key = TutorialSteps.keyNamer(keys);
	const desktop = InputController.inputType.get() === "Desktop";
	const touch = InputController.inputType.get() === "Touch";

	return [
		message(
			"Welcome to Underengineered!\nThis tutorial will teach you how to build a small plane that steers itself.",
			[`Hint: Press "next" to advance`, "Hint: You can play this tutorial again.\nLook for it in the Help menu."],
		),
		build("beam", "First, the body of the plane: one long beam.", placeHints("Block", false)),
		build("frame", "A block in front of it, and one under its back for the wheels.", placeHints("Block", true)),
		build("seat", "A seat at the front, for the pilot.", placeHints("Driver seat", false)),
		build("engine", "An engine at the back pushes the plane forward.", placeHints("Small Rocket Engine", false)),
		build(
			"wings",
			"Now the wings. They lift the plane as it moves through the air.",
			placeHints("Wing Panel", true),
		),
		build("wingTips", "Wedge Wings make a slanted front edge.", placeHints("Wedge Wing", true)),
		build(
			"ailerons",
			"Control Surfaces behind the wings tilt up and down. One goes up as the other goes down, which rolls the plane.",
			placeHints("Control Surface", true),
		),
		build("fin", "A fin on top of the engine keeps the plane pointing forward.", [
			...placeHints("Wing Panel", false),
			touch
				? "Hint: It is turned for you here. Later, turn blocks with X, Y and Z on the right"
				: "Hint: It is turned for you here. Later, turn blocks with {key:build_rotateY}, {key:build_rotateX} and {key:build_rotateZ}",
		]),
		build(
			"elevator",
			"A Control Surface behind the top of the fin lifts and lowers the nose.",
			placeHints("Control Surface", false),
		),
		build(
			"servo",
			"A Servo under the seat turns the front wheel to steer on the ground.",
			placeHints("Servo", false),
		),
		build(
			"hinges",
			"Hinges on the Servo and on the block under the back let the wheels spin.",
			placeHints("Small hinge", true),
		),
		build("wheels", "And a wheel on each hinge.", placeHints("Small old fashioned wheel", true)),
		build(
			"flightController",
			"The Flight Controller flies the plane: it steers to where you look. Its arrow has to point at the nose.",
			placeHints("Flight Controller", false),
		),
		goal(
			"wireController",
			(t) => [t.wireTool],
			"Wire it to the engine and the Control Surfaces, so it can move them.",
			[
				"Select the wire tool",
				"Follow the cyan lines: drag from each of its output markers to the input marker at the other end",
				"On touch, tap the output, then the input",
			],
		),
		// the Flight Controller's own keys are a keyboard's
		...(keys
			? [
					goal<DiffName>(
						"configControls",
						(t) => [t.configTool],
						"Now the controls. Give the Flight Controller your buttons.",
						[
							"Select the config tool",
							"Select the Flight Controller",
							`Throttle: set the first key to ${key("LeftShift")} and the second to ${key("LeftControl")}`,
							`Pitch: set the first key to ${key("S")} and the second to ${key("W")}`,
							`Roll: set the first key to ${key("D")} and the second to ${key("A")}`,
						],
					),
				]
			: []),
		// on a keyboard they only lie idle, on a touch screen they are two buttons that do nothing
		...(desktop
			? []
			: [
					goal<DiffName>(
						"configYaw",
						(t) => [t.configTool],
						"This plane has no rudder to turn its nose with, so it needs no Yaw keys.",
						[
							"Select the config tool",
							"Select the Flight Controller",
							"Turn the control switch of Yaw off",
						],
					),
				]),
		goal(
			"configServo",
			(t) => [t.configTool],
			`Last, the Servo of the front wheel. ${key("A")} and ${key("D")} already turn it, but too far.`,
			[
				"Select the config tool",
				"Select the Servo",
				`Target Angle: change the 45 of ${key("A")} to 15`,
				`Change the -45 of ${key("D")} to -15`,
			],
		),
		spawn("Runway", "A plane needs room to take off. Set your spawn to any runway.", [
			'Press "Choose spawn" at the top of your screen',
			"Pick any Runway on the map",
			"Hint: Pick Plot there to start at your plot again",
		]),
		run(
			[
				"Your plane is ready! Press the triangle button at the top of your screen.",
				`Hold ${key("LeftShift")} to speed up and ${key("LeftControl")} to slow down. ${key("A")} and ${key("D")} steer on the ground.`,
				"The Flight Controller steers with your camera: the plane flies to where you look.",
				`Once you are up to speed, look up or hold ${key("S")} to take off.`,
				`In the air, ${key("A")} and ${key("D")} roll it.`,
			].join("\n"),
		),
	];
};

// Left Shift and Left Control set the throttle, W and S lower and raise the nose, A and D roll
const keysFor = {
	Touch: {
		LeftShift: "Throttle Up",
		LeftControl: "Throttle Down",
		W: "Dive",
		S: "Pull Up",
		A: "Roll L",
		D: "Roll R",
	},
	Gamepad: {
		LeftShift: "ButtonR2",
		LeftControl: "ButtonL2",
		W: "DPadUp",
		S: "DPadDown",
		A: "DPadLeft",
		D: "DPadRight",
	},
	Desktop: undefined,
} as const satisfies { readonly [k in InputType]: Readonly<Record<string, string>> | undefined };

export const PlaneTutorialV3 = {
	name: "Basics/plane v3",
	description: "Build a simple plane",
	start: (tutorial) => {
		const keys = TutorialSteps.recordedKeysFor(keysFor.Gamepad);
		TutorialSteps.start(tutorial, "Basic plane", PlaneTutorialV3Diffs, steps(keys), keys);
	},
	finished: (blockList, inputType) =>
		TutorialSteps.finished(PlaneTutorialV3Diffs, steps(keysFor[inputType]), blockList, keysFor[inputType]),
	// each button's bottom-right corner as a share of the screen: pitch and roll in a diamond at the left, the throttle at
	// the right, in the bottom half where the thumbs rest; dragging the screen turns the camera
	touchControls: {
		W: { pos: [0.22, 0.7] },
		A: { pos: [0.12, 0.8] },
		D: { pos: [0.32, 0.8] },
		S: { pos: [0.22, 0.9] },
		LeftShift: { pos: [0.98, 0.75] },
		LeftControl: { pos: [0.98, 0.87] },
	},
	finishedTouchControls: {
		[keysFor.Touch.W]: { pos: [0.22, 0.7] },
		[keysFor.Touch.A]: { pos: [0.12, 0.8] },
		[keysFor.Touch.D]: { pos: [0.32, 0.8] },
		[keysFor.Touch.S]: { pos: [0.22, 0.9] },
		[keysFor.Touch.LeftShift]: { pos: [0.98, 0.75] },
		[keysFor.Touch.LeftControl]: { pos: [0.98, 0.87] },
	},
} satisfies TutorialDescription;
