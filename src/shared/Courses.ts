/**
 * A timed course: its markers are the `trigger<n>` parts in `Workspace.Triggers.<folder>`, run from `trigger00` to the
 * last one, or the other way when `reversed`; the `penalty<n>` parts in the folder are its corner cuts. A course's key
 * in {@link Courses} names its data stores (`RideTimes_<key>_Boosted` / `_Unboosted`), so renaming one starts it afresh
 */
export type CourseDefinition = {
	/** Shown on its leaderboards: "Global <title> - Boosted" */
	readonly title: string;
	readonly folder: string;
	readonly reversed?: boolean;
	/** More than one: after the last marker, `trigger00` starts the next lap, and the time is the total */
	readonly laps?: number;
	/** Seconds added for each marker skipped or lap line crossed early; 5 when unset */
	readonly cutPenalty?: number;
	/** More cuts than this void the run; no limit when unset */
	readonly maxCuts?: number;
	/** A run this far from the course line for 10 seconds is cancelled; 300 studs when unset */
	readonly boundsRadius?: number;
	/** The parts in `Workspace.Map.Unloadables.Leaderboards` showing each category's best times */
	readonly boards?: { readonly boosted?: string; readonly unboosted?: string };
	/**
	 * One part showing every run's best times, headed "Global <title>", for a course nobody can finish without a thrust
	 * block: its runs are all boosted
	 */
	readonly board?: string;
};

export const Courses = {
	AirRingsEasy: { title: "Air Rings Easy", folder: "AirRingsEasy", board: "AirRingsEasy" },
	Racetrack: {
		title: "Race Track",
		folder: "Racetrack",
		boards: { boosted: "RacetrackBoosted", unboosted: "RacetrackUnboosted" },
	},
	TurnpikeUp: {
		title: "Turnpike Uphill",
		folder: "Turnpike",
		boards: { boosted: "TurnpikeUpBoosted", unboosted: "TurnpikeUpUnboosted" },
	},
	TurnpikeDown: {
		title: "Turnpike Downhill",
		folder: "Turnpike",
		reversed: true,
		boards: { boosted: "TurnpikeDownBoosted", unboosted: "TurnpikeDownUnboosted" },
	},
	TougeUp: {
		title: "Touge Uphill",
		folder: "Touge",
		boards: { boosted: "TougeUpBoosted", unboosted: "TougeUpUnboosted" },
	},
	TougeDown: {
		title: "Touge Downhill",
		folder: "Touge",
		reversed: true,
		boards: { boosted: "TougeDownBoosted", unboosted: "TougeDownUnboosted" },
	},
} as const satisfies { readonly [name: string]: CourseDefinition };
export type CourseName = keyof typeof Courses;
