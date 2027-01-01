import { QuadcopterTutorialDiffs } from "client/tutorial2/tutorials/QuadcopterTutorial.diff";
import { TutorialSteps } from "client/tutorial2/TutorialSteps";
import { InputController } from "engine/client/InputController";
import type { TutorialDescription } from "client/tutorial2/TutorialDescription";
import type { TutorialStep } from "client/tutorial2/TutorialSteps";

type DiffName = keyof (typeof QuadcopterTutorialDiffs)["diffs"];
const { message, goal, build, mirror, run } = TutorialSteps;

const wireHints = (desktop: boolean) => [
	"Select the wire tool",
	"Follow a cyan line: drag from its output marker to its input marker",
	"On touch, tap the output, then the input",
	desktop ? "Tip: while dragging a wire, right-click an input to connect it and keep wiring to more inputs" : "",
];

const configHints = (keys: string) => [
	"Select the config tool",
	"Select the highlighted Controller",
	"Uncheck Smooth change",
	keys,
];
const configure = (diff: DiffName, text: string, keys: string): TutorialStep<DiffName> =>
	goal(diff, (t) => [t.configTool], text, configHints(keys));

const steps = (keys?: TutorialSteps.KeyMap): readonly TutorialStep<DiffName>[] => {
	const key = TutorialSteps.keyNamer(keys);
	const desktop = InputController.inputType.get() === "Desktop";

	return [
		message(
			"This tutorial will teach you how to build a quadcopter.\nFour motors spin four propellers, and a circuit sets each motor's speed from your keys.",
		),
		build("frame", "First, the frame: a beam across the middle and a bar at each end.", [
			"Select the build tool",
			`Select "Block"`,
			"Place all the highlighted blocks",
		]),
		mirror(
			{ x: 0, z: 0 },
			"The four corners of a quadcopter are the same, so turn on mirroring: each block you place is copied to the other corners.",
			["Select the build tool", "Press the mirror button at the top right", "Turn on X and Z, both at 0"],
		),
		build("motors", "A motor at each corner, facing up, turns a propeller.", [
			"Select the build tool",
			`Select "Motor"`,
			"Place all the highlighted blocks",
		]),
		build("hubs", "A block on top of each motor is the hub its propeller blades attach to.", [
			"Select the build tool",
			`Select "Block"`,
			"Place all the highlighted blocks",
		]),
		build("propellers", "Four tilted blades on each hub make a propeller. The tilt is what pushes air down.", [
			"Select the build tool",
			`Select "Wing Panel"`,
			"Place all the highlighted blocks",
		]),
		build("seat", "A seat in the middle for the pilot.", [
			"Select the build tool",
			`Select "Driver seat"`,
			"Place the highlighted block",
		]),
		message(
			"Now the circuit. To climb, tilt and turn, the four motors have to change speed together, each a little differently. The circuit works out each motor's speed from your keys.",
		),
		mirror({}, "The circuit is different on each side, so turn mirroring off again.", [
			"Press the mirror button at the top right",
			"Turn off X and Z",
		]),
		build(
			"controls",
			"Four Controllers turn your keys into numbers: one each for climbing, pitch, roll and turning.",
			["Select the build tool", `Select "Controller"`, "Place all the highlighted blocks"],
		),
		configure(
			"configClimb",
			"The farthest Controller is for climbing. Instant mode makes it jump straight to a key's value and back to 0 when you let go.",
			`Keys: ${key("LeftShift")} 150, ${key("LeftControl")} -150`,
		),
		configure(
			"configPitch",
			"The next Controller is for pitch: tipping nose down and up.",
			`Keys: ${key("W")} 25, ${key("S")} -25`,
		),
		configure(
			"configRoll",
			"The next one is for roll: tipping left and right.",
			`Keys: ${key("A")} 25, ${key("D")} -25`,
		),
		configure("configTurn", "The nearest one is for turning.", `Keys: ${key("E")} 25, ${key("Q")} -25`),
		build("negates", "Diagonal motors spin opposite ways, so two Negates flip the climb value for one pair.", [
			"Select the build tool",
			`Select "Negate"`,
			"Place all the highlighted blocks",
		]),
		build("additions", "The Additions mix in pitch and roll for the motors that speed up.", [
			"Select the build tool",
			`Select "Addition"`,
			"Place all the highlighted blocks",
		]),
		build("subtractions", "The Subtractions take them away for the motors that slow down, and take away turning.", [
			"Select the build tool",
			`Select "Subtraction"`,
			"Place all the highlighted blocks",
		]),
		goal(
			"wireCircuit",
			(t) => [t.wireTool],
			"Now wire the circuit. Every wire it needs is shown as a cyan line between two outlined markers: fill them all in. Each row passes its Result down to the row below, and the last row drives the motors.",
			wireHints(desktop),
		),
		run(
			[
				"Your quadcopter is ready! Press the triangle button at the top of your screen.",
				`${key("LeftShift")} climbs, ${key("LeftControl")} descends, ${key("W")} and ${key("S")} pitch,`,
				`${key("A")} and ${key("D")} roll, ${key("E")} and ${key("Q")} turn.`,
			].join("\n"),
		),
	];
};

// the recording binds desktop keys; Left Shift and Left Control climb and descend, W/S pitch, A/D roll, E/Q turn
const keysFor = {
	Touch: {
		LeftShift: "Climb",
		LeftControl: "Descend",
		W: "Forward",
		S: "Back",
		A: "Roll L",
		D: "Roll R",
		E: "Turn R",
		Q: "Turn L",
	},
	Gamepad: {
		LeftShift: "ButtonR2",
		LeftControl: "ButtonL2",
		W: "DPadUp",
		S: "DPadDown",
		A: "DPadLeft",
		D: "DPadRight",
		E: "ButtonR1",
		Q: "ButtonL1",
	},
	Desktop: undefined,
} as const satisfies { readonly [k in InputType]: Readonly<Record<string, string>> | undefined };
const touchKeys = { LeftShift: "R", LeftControl: "F" } as const;

export const QuadcopterTutorial = {
	name: "Vehicles/quadcopter",
	description: "Build a quadcopter",
	photo: { image: 126107918593177, aspect: 1474 / 680 },
	start: (tutorial) => {
		const keys = TutorialSteps.recordedKeysFor(keysFor.Gamepad, touchKeys);
		TutorialSteps.start(tutorial, "Quadcopter", QuadcopterTutorialDiffs, steps(keys), keys);
	},
	finished: (blockList, inputType) =>
		TutorialSteps.finished(QuadcopterTutorialDiffs, steps(), blockList, keysFor[inputType]),
	// each button's bottom-right corner as a share of the screen: pitch and roll in a diamond at the left, climbing at
	// the right edge and turning beside it
	touchControls: {
		W: { pos: [0.22, 0.7] },
		A: { pos: [0.12, 0.8] },
		D: { pos: [0.32, 0.8] },
		S: { pos: [0.22, 0.9] },
		[touchKeys.LeftShift]: { pos: [0.98, 0.75] },
		[touchKeys.LeftControl]: { pos: [0.98, 0.87] },
		Q: { pos: [0.75, 0.87] },
		E: { pos: [0.86, 0.87] },
	},
	finishedTouchControls: {
		[keysFor.Touch.W]: { pos: [0.22, 0.7] },
		[keysFor.Touch.A]: { pos: [0.12, 0.8] },
		[keysFor.Touch.D]: { pos: [0.32, 0.8] },
		[keysFor.Touch.S]: { pos: [0.22, 0.9] },
		[keysFor.Touch.LeftShift]: { pos: [0.98, 0.75] },
		[keysFor.Touch.LeftControl]: { pos: [0.98, 0.87] },
		[keysFor.Touch.Q]: { pos: [0.75, 0.87] },
		[keysFor.Touch.E]: { pos: [0.86, 0.87] },
	},
} satisfies TutorialDescription;
