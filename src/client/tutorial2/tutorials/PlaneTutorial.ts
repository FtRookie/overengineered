import { PlaneTutorialDiffs } from "client/tutorial2/tutorials/PlaneTutorial.diff";
import { TutorialSteps } from "client/tutorial2/TutorialSteps";
import { InputController } from "engine/client/InputController";
import { BlockConfig } from "shared/blockLogic/BlockConfig";
import type { TutorialDescription } from "client/tutorial2/TutorialDescription";
import type { TutorialStep } from "client/tutorial2/TutorialSteps";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { LatestSerializedBlock } from "shared/building/BlocksSerializer";

type DiffName = keyof (typeof PlaneTutorialDiffs)["diffs"];
const { message, goal, build } = TutorialSteps;

// the first tutorial system's plane, step for step
const steps = (keys?: TutorialSteps.KeyMap): readonly TutorialStep<DiffName>[] => {
	const key = TutorialSteps.keyNamer(keys);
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
			keys
				? `Set the first key to ${key("R")} and the second to ${key("F")}`
				: "Don't forget to set the R and F keys back",
		]),
		message("Very good! You just configured your first blocks.\nRemember: a lot of the blocks are configurable."),
		goal(
			"configureRoll",
			(t) => [t.configTool],
			"Set up the servos that are used to control horizontal tilt (roll) of your plane.\nThese are located just behind your front main pair of wings.",
			[
				"Select the config tool",
				"Select two servo motors behind your front wings",
				`Press '${key("R")}' and replace it with '${key("D")}'`,
				`Press '${key("F")}' and replace it with '${key("A")}'`,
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
				`Replace first key '${key("R")}' with key '${key("W")}'`,
				`Replace second key '${key("F")}' with key '${key("S")}'`,
				"",
				"Select the tail servo on the right side of your plane",
				`Replace first key '${key("R")}' with key '${key("S")}'`,
				`Replace second key '${key("F")}' with key '${key("W")}'`,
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
				`Replace first key with '${key("A")}'`,
				`Replace second key with '${key("D")}'`,
			],
		),
		goal("configureEngine", (t) => [t.configTool], "And, finally, adjust the engine controls", [
			"Select the config tool",
			"Select the small rocket engine",
			`Replace first key with '${key("R")}'`,
			`Replace second key with '${key("F")}'`,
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

// the finished plane flies by a Flight Controller: it steers to where the camera looks, keys set the throttle and take over
const flightController = "baffe446-d908-412d-bddd-236b1e277ad2" as BlockUuid;
const flightKeysFor = {
	Touch: {
		LeftShift: "Throttle Up",
		LeftControl: "Throttle Down",
		W: "Dive",
		S: "Pull Up",
		A: "Roll L",
		D: "Roll R",
		Q: "Yaw L",
		E: "Yaw R",
	},
	Gamepad: {
		LeftShift: "ButtonR2",
		LeftControl: "ButtonL2",
		W: "DPadUp",
		S: "DPadDown",
		A: "DPadLeft",
		D: "DPadRight",
		Q: "ButtonL1",
		E: "ButtonR1",
	},
	Desktop: undefined,
} as const satisfies { readonly [k in InputType]: Readonly<Record<string, string>> | undefined };
// the tutorial's servos, the right-hand ones mirrored copies of the left
const flightWiring: Readonly<Record<string, readonly [input: string, output: string]>> = {
	"b36b920d-6d56-43c5-b63e-12af744b400d": ["thrust", "throttle"],
	"5271ad05-e960-4c45-bf62-52b2a0d5873d": ["angle", "leftAileron"],
	"9a9c54c8-601c-41ec-b755-c5d14db1db37": ["angle", "rightAileron"],
	"826fc8a9-4fb6-4401-8c76-21610e67c637": ["angle", "leftElevator"],
	"f957d4b6-6a1c-407d-a6d1-9dfff2abda1e": ["angle", "rightElevator"],
	"b11c87ba-291b-44f0-8ce7-8cf0678c0ffc": ["angle", "rudder"],
	"18db45c8-7f7a-4610-97f3-c1af6c8625d6": ["angle", "rudder"],
};

const withFlightController = (
	plane: readonly LatestSerializedBlock[],
	blockList: BlockList,
	inputType: InputType,
): readonly LatestSerializedBlock[] => {
	const wired = plane.map((block): LatestSerializedBlock => {
		const wiring = flightWiring[block.uuid];
		if (!wiring || !block.config) return block;

		const [input, output] = wiring;
		const wire: PlacedBlockConfig[string] = {
			type: "wire",
			config: {
				blockUuid: flightController,
				connectionName: output as BlockConnectionName,
				prevConfig: block.config[input],
			},
		};
		const config: PlacedBlockConfig = { ...block.config, [input]: wire };
		return { ...block, config };
	});

	const definition = blockList.blocks.flightcontroller?.logic?.definition.input;
	if (!definition) return wired;

	const defaults = BlockConfig.addDefaults({}, definition);
	const config: PlacedBlockConfig = { ...defaults, maxAngle: { type: "number", config: 15 } };
	const keys = flightKeysFor[inputType];

	return [
		...wired,
		{
			id: "flightcontroller" as BlockId,
			uuid: flightController,
			// its outputs towards the nose, the facing it stabilizes by
			location: new CFrame(-0.5, 11, 0).mul(CFrame.Angles(0, math.pi / 2, 0)),
			config: keys ? TutorialSteps.rebind(config, keys) : config,
		},
	];
};

export const PlaneTutorial = {
	name: "Basics/plane",
	description: "Build a simple plane",
	start: (tutorial) => {
		const keys = TutorialSteps.recordedKeysFor(keysFor.Gamepad);
		TutorialSteps.start(tutorial, "Basic plane", PlaneTutorialDiffs, steps(keys), keys);
	},
	finished: (blockList, inputType) =>
		withFlightController(
			TutorialSteps.finished(PlaneTutorialDiffs, steps(), blockList, keysFor[inputType]),
			blockList,
			inputType,
		),
	// each button's bottom-right corner as a share of the screen, the buttons a tenth of it each way: pitch and roll
	// in a diamond at the left and the throttle at the right, in the bottom half where the thumbs rest
	touchControls: {
		W: { pos: [0.22, 0.7] },
		A: { pos: [0.12, 0.8] },
		D: { pos: [0.32, 0.8] },
		S: { pos: [0.22, 0.9] },
		R: { pos: [0.98, 0.75] },
		F: { pos: [0.98, 0.87] },
	},
	// pitch and roll in the diamond at the left as above, throttle at the right edge, yaw beside it; dragging the
	// screen turns the camera, which the plane follows
	finishedTouchControls: {
		[flightKeysFor.Touch.W]: { pos: [0.22, 0.7] },
		[flightKeysFor.Touch.A]: { pos: [0.12, 0.8] },
		[flightKeysFor.Touch.D]: { pos: [0.32, 0.8] },
		[flightKeysFor.Touch.S]: { pos: [0.22, 0.9] },
		[flightKeysFor.Touch.LeftShift]: { pos: [0.98, 0.75] },
		[flightKeysFor.Touch.LeftControl]: { pos: [0.98, 0.87] },
		[flightKeysFor.Touch.Q]: { pos: [0.75, 0.87] },
		[flightKeysFor.Touch.E]: { pos: [0.86, 0.87] },
	},
} satisfies TutorialDescription;
