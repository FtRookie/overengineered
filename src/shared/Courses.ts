/**
 * A timed course: its markers are the `trigger<n>` parts in `Workspace.Triggers.<folder>`, run from `trigger00` to the
 * last one, or the other way when `reversed`; the `penalty<n>` parts in the folder are its corner cuts. A course's key
 * in {@link Courses} names its data stores (`RideTimes_<key>_Boosted_W<week>` / `_Unboosted_W<week>`), so renaming one starts it afresh
 */
export type CourseDefinition = {
	/** Shown on its leaderboards: "Weekly <title> - Boosted" */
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
	/**
	 * How long a character teleported from marker to marker took to finish cleanly, measured in Studio. A clean run
	 * within 5 seconds of it is reported for review
	 */
	readonly teleportSeconds: number;
	/** The parts in `Workspace.Map.Unloadables.Leaderboards` showing each category's best times */
	readonly boards?: { readonly boosted?: string; readonly unboosted?: string };
	/**
	 * One part showing every run's best times, headed "Weekly <title>", for a course nobody can finish without a thrust
	 * block: its runs are all boosted
	 */
	readonly board?: string;
};

export const Courses = {
	AirRingsEasy: {
		title: "Air Rings Easy",
		folder: "AirRingsEasy",
		teleportSeconds: 5,
		board: "AirRingsEasy",
	},
	Racetrack: {
		title: "Race Track",
		folder: "Racetrack",
		teleportSeconds: 5.9,
		boards: { boosted: "RacetrackBoosted", unboosted: "RacetrackUnboosted" },
	},
	TurnpikeUp: {
		title: "Turnpike Uphill",
		folder: "Turnpike",
		teleportSeconds: 9.1,
		boards: { boosted: "TurnpikeUpBoosted", unboosted: "TurnpikeUpUnboosted" },
	},
	TurnpikeDown: {
		title: "Turnpike Downhill",
		folder: "Turnpike",
		reversed: true,
		teleportSeconds: 8.8,
		boards: { boosted: "TurnpikeDownBoosted", unboosted: "TurnpikeDownUnboosted" },
	},
	TougeUp: {
		title: "Touge Uphill",
		folder: "Touge",
		teleportSeconds: 17.1,
		boards: { boosted: "TougeUpBoosted", unboosted: "TougeUpUnboosted" },
	},
	TougeDown: {
		title: "Touge Downhill",
		folder: "Touge",
		reversed: true,
		teleportSeconds: 16.5,
		boards: { boosted: "TougeDownBoosted", unboosted: "TougeDownUnboosted" },
	},
} as const satisfies { readonly [name: string]: CourseDefinition };
export type CourseName = keyof typeof Courses;
