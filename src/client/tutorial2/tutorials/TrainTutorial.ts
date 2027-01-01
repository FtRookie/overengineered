import { TrainTutorialDiffs } from "client/tutorial2/tutorials/TrainTutorial.diff";
import { TutorialSteps } from "client/tutorial2/TutorialSteps";
import type { TutorialDescription } from "client/tutorial2/TutorialDescription";
import type { TutorialStep } from "client/tutorial2/TutorialSteps";

type DiffName = keyof (typeof TrainTutorialDiffs)["diffs"];
const { message, goal, build } = TutorialSteps;

// fixme: decide what the train runs on; there is no rail block
const steps = (keys?: TutorialSteps.KeyMap): readonly TutorialStep<DiffName>[] => {
	const key = TutorialSteps.keyNamer(keys);

	return [
		message("This tutorial will teach you how to build a locomotive and a wagon to pull."),
		build("frame", "First, the frame of the locomotive.", [
			"Select the build tool",
			`Select "Block"`,
			"Place all the highlighted blocks",
		]),
		build("motors", "Motors drive the wheels.", [
			"Select the build tool",
			`Select "Motor"`,
			"Place all the highlighted blocks",
		]),
		build("wheels", "Now the train wheels.", [
			"Select the build tool",
			`Select "Small Old Train Wheel"`,
			"Place all the highlighted blocks",
		]),
		build("seat", "A seat for the driver.", [
			"Select the build tool",
			`Select "Driver seat"`,
			"Place the highlighted block",
		]),
		build("wagon", "Next, a wagon for the locomotive to pull.", [
			"Select the build tool",
			"Place all the highlighted blocks",
		]),
		build("coupling", "A Hitch and a Coupling join the wagon to the locomotive, and let it swing on turns.", [
			"Select the build tool",
			`Select and place "Hitch" on the locomotive`,
			`Select and place "Coupling" on the wagon`,
		]),
		goal(
			"configMotors",
			(t) => [t.configTool],
			`Set the motors' keys, so ${key("W")} drives forward and ${key("S")} backward.`,
			[
				"Select the config tool",
				`Select the motors on one side, set the first key to ${key("W")} and the second to ${key("S")}`,
				`Select the motors on the other side, set the first key to ${key("S")} and the second to ${key("W")}`,
			],
		),
		message("Your train is ready! Press the triangle button at the top of your screen to drive it."),
	];
};

// the recording binds desktop keys; W and S drive
const gamepadKeys = { W: "ButtonR2", S: "ButtonL2" } as const;

export const TrainTutorial = {
	name: "Vehicles/train",
	description: "Build a locomotive that pulls a wagon",
	start: (tutorial) => {
		const keys = TutorialSteps.recordedKeysFor(gamepadKeys);
		TutorialSteps.start(tutorial, "Train", TrainTutorialDiffs, steps(keys), keys);
	},
	finished: (blockList, inputType) =>
		TutorialSteps.finished(
			TrainTutorialDiffs,
			steps(),
			blockList,
			inputType === "Gamepad" ? gamepadKeys : undefined,
		),
} satisfies TutorialDescription;
