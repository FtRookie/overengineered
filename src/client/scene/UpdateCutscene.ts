import type { CutsceneShot } from "client/scene/Cutscene";

const opening = {
	position: new Vector3(5130.121, -15714.097, -6900.493),
	rotation: new Vector3(6.054, 137.348, 0),
	fieldOfView: 60,
};

/** Saved as the player's `lastSeenCutscene` once they have been shown it */
export const updateCutsceneId = "2026-12-25";

/** The build mode track that plays from its first shot and on into the game */
export const updateCutsceneMusic = "Underengineered - Expedition";

/** The shots of the cutscene shown once for the 25 December 2026 update */
export const updateCutscene: readonly CutsceneShot[] = [
	{ ...opening, timeOfDay: 14 },
	{ ...opening, timeOfDay: 0 },
	{ ...opening, timeOfDay: 14 },
	{
		position: new Vector3(820.972, -15890.065, -2550.578),
		rotation: new Vector3(-12.464, 155.869, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		cut: true,
	},
	{
		position: new Vector3(822.445, -15779.241, 2762.333),
		rotation: new Vector3(-17.973, 134.315, 0),
		fieldOfView: 60,
		timeOfDay: 14,
	},
	{
		position: new Vector3(3358.5, -15748.167, -2073.14),
		rotation: new Vector3(-14.129, -33.756, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		cut: true,
	},
	{
		position: new Vector3(3358.5, -15748.167, -2073.14),
		rotation: new Vector3(-13.039, 48.332, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		travel: 6,
	},
	{
		position: new Vector3(-1517.571, -15766.284, -2908.169),
		rotation: new Vector3(-21.903, 143.145, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		cut: true,
	},
	{
		position: new Vector3(-6126.952, -15940.012, -3073.354),
		rotation: new Vector3(-21.903, 143.145, 0),
		fieldOfView: 60,
		timeOfDay: 14,
	},
	{
		position: new Vector3(581.398, -15755.205, 1477.623),
		rotation: new Vector3(-9.272, -139.071, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		cut: true,
	},
	{
		position: new Vector3(965.21, -13003.425, 2118.944),
		rotation: new Vector3(-35.523, -137.757, 0),
		fieldOfView: 60,
		timeOfDay: 14,
	},
	{
		position: new Vector3(-8135.027, -15708.222, 11538.155),
		rotation: new Vector3(-5.83, -137.586, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		cut: true,
		hold: 4,
	},
	{
		position: new Vector3(-6599.951, -16128.268, 16835.398),
		rotation: new Vector3(-1.735, 104.311, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		transition: 1,
		hold: 0,
	},
	// the 6 second move split by distance (529, 504 and 317 studs), so it keeps one speed through its points
	{
		position: new Vector3(-7117.651, -16109.397, 16941.639),
		rotation: new Vector3(-1.511, 105.876, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		easing: Enum.EasingStyle.Linear,
		travel: 2.35,
		hold: 0,
	},
	{
		position: new Vector3(-7611.499, -16094.796, 17038.445),
		rotation: new Vector3(-1.735, 111.313, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		easing: Enum.EasingStyle.Linear,
		travel: 2.24,
		hold: 0,
	},
	{
		position: new Vector3(-7906.175, -16083.319, 17153.949),
		rotation: new Vector3(-2.182, 117.466, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		easing: Enum.EasingStyle.Linear,
		travel: 1.41,
		fadeOut: 1,
	},
];
