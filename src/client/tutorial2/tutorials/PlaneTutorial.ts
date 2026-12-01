import { PlaneTutorialDiffs } from "client/tutorial2/tutorials/PlaneTutorial.diff";
import { TutorialSteps } from "client/tutorial2/TutorialSteps";
import { InputController } from "engine/client/InputController";
import type { TutorialDescription } from "client/tutorial2/TutorialDescription";
import type { TutorialStep } from "client/tutorial2/TutorialSteps";

type DiffName = keyof (typeof PlaneTutorialDiffs)["diffs"];
const { message, goal, build } = TutorialSteps;

// the first tutorial system's plane, step for step
const steps = (): readonly TutorialStep<DiffName>[] => {
	const desktop = InputController.inputType.get() === "Desktop";

	return [
		message("Welcome to OverEngineered!\nThis tutorial will teach you how to build a basic plane.", [
			`Hint: Press "next" to advance`,
			"Hint: You can play this tutorial again.\nLook for it in the settings.",
		]),
		build("base", "First, let's build the frame for your plane.", [
			"Select the build tool",
			`Select "Beam 4x1"`,
			"Place all the highlighted blocks",
			desktop ? "Hint: Hold shift to build multiple blocks" : 'Hint: Press "++" to build multiple blocks',
		]),
		goal(
			"engineAndSeat",
			(t) => [t.buildTool],
			"Now let's place the engine and the seat.\nThe engine will power your plane and the seat will provide a comfortable flight!",
			["Select the build tool", `Select and place "Small Rocket Engine"`, `Select and place "Driver Seat"`],
		),
		build("basicWings", "Well done! Now place some wings.", [
			"Select the build tool",
			`Select and place "Wedge Wing"`,
			`Select and place "Wing Panel"`,
		]),
		goal(
			"moveAll",
			(t) => [t.editTool],
			"Before the next step, let's move your creation a bit higher.",
			[
				"Select the edit tool",
				`Press "Structure Selection" on the right`,
				"Press anywhere on your creation",
				`Press "Move" on the bottom`,
				"Drag the green arrow (the one on the top)",
			],
			["Move"],
		),
		goal(
			"servo",
			(t) => [t.buildTool],
			"It's time to place the servos.\nThese are used to precisely rotate something to an angle.\nWe're going to control many things using these.",
			[
				"Select the build tool",
				`Select "Movement"`,
				`Select "Motor"`,
				`Select "Servo"`,
				"Place all the highlighted blocks",
			],
		),
		goal(
			"removeExtraServo",
			(t) => [t.deleteTool],
			"Oh, what's that? Seems that we placed an extra servo!\nLet's remove it.",
			["Select the delete tool", "Remove the highlighted block"],
		),
		build("controlWings", "Alright, let's place the rest of the wings.", [
			"Select the build tool",
			`Select "Wings"`,
			`Select "Wing Panel"`,
			"Place all the highlighted blocks",
		]),
		goal(
			"prepareForWheels",
			(t) => [t.buildTool],
			"All your plane lacks now is wheels.\nBut how do we connect them?\nUsing bearings and hinges of course!",
			[
				"Select the build tool",
				`Select and place "Wedge 1x1" on the tail`,
				`Select and place "Bearing Shaft" under the wedges`,
				`Select and place "Small Hinge" on the front servo`,
			],
		),
		goal("placeWheels", (t) => [t.buildTool], "Almost done! Now just place wheels and we're done with building.", [
			"Select the build tool",
			`Select "Old Wheel"`,
			"Place all the highlighted old fashioned wheels",
		]),
		message("Great, now all that remains is to set everything up. Let's begin with base configuration first..."),
		goal("configureAllServos", (t) => [t.configTool], "Let's configure these servos!", [
			"Select the configuration tool",
			"Select every servo",
			"",
			"Take a close look at the menu",
			"Don't change anything yet",
			"if you did then don't worry, we'll get to that",
			"In this menu you can configure things to your liking",
			"",
			"Select number field (left of red trashbin button)",
			`Select the first field and enter "15"`,
			`Select the second field and enter "-15"`,
			"",
			"If you deleted a field use '+' button to add it back",
			"Don't forget to set S and W keys back",
		]),
		message("Very good! You just configured your first blocks.\nRemember: a lot of the blocks are configurable."),
		goal(
			"configureRoll",
			(t) => [t.configTool],
			"Set up the servos that are used to control horizontal tilt (roll) of your plane.\nThese are located just behind your front main pair of wings.",
			[
				"Select the config tool",
				"Select two servo motors behind your front wings",
				"Press 'R' and replace it with 'D'",
				"Press 'F' and replace it with 'A'",
			],
		),
		goal(
			"configurePitch",
			(t) => [t.configTool],
			"Great. Now we need to adjust the back wings.\nThey are responsible for the forward tilt (pitch)",
			[
				"Select the config tool",
				"",
				"Select the tail servo on the left side of your plane",
				"Replace first key 'R' with key 'W'",
				"Replace second key 'F' with key 'S'",
				"",
				"Select the tail servo on the right side of your plane",
				"Replace first key 'R' with key 'S'",
				"Replace second key 'F' with key 'W'",
			],
		),
		message("We're almost done! Very soon you'll have your plane flying."),
		goal(
			"configureYaw",
			(t) => [t.configTool],
			"Time to configure the last two servos. One is on the back (on top of your tail) and another right under the nose of your plane",
			[
				"Select the config tool",
				"Select servomotors",
				"Replace first key with 'A'",
				"Replace second key with 'D'",
			],
		),
		goal("configureEngine", (t) => [t.configTool], "And, finally, adjust the engine controls", [
			"Select the config tool",
			"Select the small rocket engine",
			"Replace first key with 'R'",
			"Replace second key with 'F'",
		]),
		message("Your plane is ready! When you're ready, just press the triangle button on the top of your screen."),
		message(
			"This is the last message. You can replay this tutorial any moment, just go to the settings (next to the play button)\nGood luck!",
		),
	];
};

// the recording binds desktop keys; W dives, A/D roll and turn together, R/F set the throttle
const keysFor = {
	Touch: { W: "Dive", S: "Pull Up", A: "Roll L", D: "Roll R", R: "Throttle Up", F: "Throttle Down" },
	Gamepad: {
		W: "DPadUp",
		S: "DPadDown",
		A: "DPadLeft",
		D: "DPadRight",
		R: "ButtonR2",
		F: "ButtonL2",
	},
	Desktop: undefined,
} as const satisfies { readonly [k in InputType]: Readonly<Record<string, string>> | undefined };

export const PlaneTutorial = {
	name: "Basics/plane",
	description: "Build a simple plane",
	start: (tutorial) => TutorialSteps.start(tutorial, "Basic plane", PlaneTutorialDiffs, steps()),
	finished: (blockList, inputType) =>
		TutorialSteps.finished(PlaneTutorialDiffs, steps(), blockList, keysFor[inputType]),
	// each button's bottom-right corner as a share of the screen, the buttons a tenth of it each way: pitch and roll
	// in a diamond at the left and the throttle at the right, in the bottom half where the thumbs rest
	touchControls: {
		[keysFor.Touch.W]: { pos: [0.22, 0.7] },
		[keysFor.Touch.A]: { pos: [0.12, 0.8] },
		[keysFor.Touch.D]: { pos: [0.32, 0.8] },
		[keysFor.Touch.S]: { pos: [0.22, 0.9] },
		[keysFor.Touch.R]: { pos: [0.98, 0.75] },
		[keysFor.Touch.F]: { pos: [0.98, 0.87] },
	},
} satisfies TutorialDescription;
