import type { TutorialDiffList } from "client/tutorial/TutorialController";

// fixme: not recorded yet; each step is empty until its build is recorded
export const TrainTutorialDiffs = {
	saveVersion: 40,
	diffs: {
		frame: [],
		motors: [],
		wheels: [],
		seat: [],
		wagon: [],
		coupling: [],
		configMotors: [],
	},
} satisfies TutorialDiffList;
