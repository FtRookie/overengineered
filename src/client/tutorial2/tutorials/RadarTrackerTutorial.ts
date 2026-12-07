import { RadarTrackerTutorialDiffs } from "client/tutorial2/tutorials/RadarTrackerTutorial.diff";
import { TutorialSteps } from "client/tutorial2/TutorialSteps";
import type { TutorialDescription } from "client/tutorial2/TutorialDescription";
import type { TutorialStep } from "client/tutorial2/TutorialSteps";

type DiffName = keyof (typeof RadarTrackerTutorialDiffs)["diffs"];
const { message, goal, build } = TutorialSteps;

// a turret that turns and tilts to follow what its radar sees
const steps = (): readonly TutorialStep<DiffName>[] => [
	message("This tutorial will teach you how to build a turret that follows anything its radar sees."),
	build("base", "First, a base for the turret to stand on.", [
		"Select the build tool",
		`Select "Block"`,
		"Place all the highlighted blocks",
	]),
	build("turntable", "A Turn Table Servo turns the turret left and right.", [
		"Select the build tool",
		`Select "Turn Table Servo"`,
		"Place the highlighted block",
	]),
	build("head", "A Servo on top tilts the head up and down.", [
		"Select the build tool",
		`Select "Servo"`,
		"Place all the highlighted blocks",
	]),
	build("radar", "Now the radar. It finds the nearest thing in front of it and tells you where it is.", [
		"Select the build tool",
		`Select "Radial Radar"`,
		"Place the highlighted block",
	]),
	build("logic", "The radar gives a position. These blocks turn it into the angles the servos need.", [
		"Select the build tool",
		`Select and place "Vector3 Splitter"`,
		`Select and place two "Arctangent 2"`,
	]),
	goal("wireRadar", (t) => [t.wireTool], "Wire the radar's Offset into the Vector3 Splitter.", [
		"Select the wire tool",
		`Drag from the radar's "Offset" to the splitter's input`,
	]),
	goal(
		"wireServos",
		(t) => [t.wireTool],
		"Wire the splitter into the two Arctangent 2 blocks, and each of them into a servo's angle.",
		["Select the wire tool", "Connect the highlighted inputs and outputs"],
	),
	message("Your turret is ready! Press the triangle button at the top of your screen and walk in front of it."),
];

export const RadarTrackerTutorial = {
	name: "Logic/radar tracker",
	description: "Build a turret that follows what its radar sees",
	start: (tutorial) => TutorialSteps.start(tutorial, "Radar tracker", RadarTrackerTutorialDiffs, steps()),
	finished: (blockList) => TutorialSteps.finished(RadarTrackerTutorialDiffs, steps(), blockList),
} satisfies TutorialDescription;
