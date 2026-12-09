import { QuadcopterTutorialDiffs } from "client/tutorial2/tutorials/QuadcopterTutorial.diff";
import { TutorialSteps } from "client/tutorial2/TutorialSteps";
import { InputController } from "engine/client/InputController";
import type { TutorialDescription } from "client/tutorial2/TutorialDescription";
import type { TutorialStep } from "client/tutorial2/TutorialSteps";

type DiffName = keyof (typeof QuadcopterTutorialDiffs)["diffs"];
const { message, goal, build, mirror } = TutorialSteps;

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

const steps = (): readonly TutorialStep<DiffName>[] => {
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
			"Keys: Left Shift 150, Left Control -150",
		),
		configure("configPitch", "The next Controller is for pitch: tipping nose down and up.", "Keys: W 25, S -25"),
		configure("configRoll", "The next one is for roll: tipping left and right.", "Keys: A 25, D -25"),
		configure("configTurn", "The nearest one is for turning.", "Keys: E 25, Q -25"),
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
		message(
			"Your quadcopter is ready! Press the triangle button at the top of your screen.\nLeft Shift climbs, Left Control descends, W and S pitch, A and D roll, E and Q turn.",
		),
	];
};

export const QuadcopterTutorial = {
	name: "Vehicles/quadcopter",
	description: "Build a quadcopter",
	photo: { image: 126107918593177, aspect: 1474 / 680 },
	start: (tutorial) => TutorialSteps.start(tutorial, "Quadcopter", QuadcopterTutorialDiffs, steps()),
	finished: (blockList) => TutorialSteps.finished(QuadcopterTutorialDiffs, steps(), blockList),
} satisfies TutorialDescription;
