import type { TutorialDiffList } from "client/tutorial/TutorialController";

// fixme: not recorded yet; each step is empty until its build is recorded
export const RadarTrackerTutorialDiffs = {
	saveVersion: 40,
	diffs: {
		base: [],
		turntable: [],
		head: [],
		radar: [],
		logic: [],
		wireRadar: [],
		wireServos: [],
	},
} satisfies TutorialDiffList;
