import type { CutsceneShot, CutsceneTitle } from "client/scene/Cutscene";

const opening = {
	position: new Vector3(-5130.121, -15714.097, 6900.493),
	rotation: new Vector3(6.054, 317.348, 0),
	fieldOfView: 60,
};

/** The two pictures are cut from one logo, whose layout the fractions keep */
const logo: CutsceneTitle = {
	width: 0.66,
	aspectRatio: 4,
	icon: {
		image: "rbxassetid://121112380271955",
		center: new Vector2(0.10948, 0.56168),
		size: new Vector2(0.21709, 0.86911),
	},
	text: {
		image: "rbxassetid://76034942259162",
		center: new Vector2(0.56137, 0.24765),
		size: new Vector2(0.87538, 0.48776),
	},
};

/** Whether players are shown it; while off, nobody is marked as having seen it */
export const updateCutsceneEnabled: boolean = false;

/** Saved as the player's `lastSeenCutscene` once they have been shown it */
export const updateCutsceneId = "2026-12-25";

/** The build mode track that plays from its first shot and on into the game */
export const updateCutsceneMusic = "Underengineered - Expedition";

/** The shots of the cutscene shown once for the 25 December 2026 update */
export const updateCutscene: readonly CutsceneShot[] = [
	{ ...opening, timeOfDay: 14 }, // Open at Daytime
	{ ...opening, timeOfDay: 0, travel: 12 }, // Shift to Night
	{ ...opening, timeOfDay: 14, travel: 12 }, // Back to Daytime
	{
		// The plots, from the airport end
		position: new Vector3(-820.972, -15890.065, 2550.578),
		rotation: new Vector3(-12.464, 335.869, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		cut: true,
	},
	{
		// Over the far end of the plots, facing the race track
		position: new Vector3(-822.445, -15779.241, -2762.333),
		rotation: new Vector3(-17.973, 314.315, 0),
		fieldOfView: 60,
		timeOfDay: 14,
	},
	{
		// The end of runway 09L-27R and the hill past it
		position: new Vector3(-3358.5, -15748.167, 2073.14),
		rotation: new Vector3(-14.129, 146.244, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		cut: true,
	},
	{
		// Turned round to the crossing runways and the airport
		position: new Vector3(-3358.5, -15748.167, 2073.14),
		rotation: new Vector3(-13.039, 228.332, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		travel: 6,
	},
	{
		// The airport terminal and its parked planes
		position: new Vector3(1517.571, -15766.284, 2908.169),
		rotation: new Vector3(-21.903, 323.145, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		cut: true,
	},
	{
		// The airport hangars
		position: new Vector3(6126.952, -15940.012, 3073.354),
		rotation: new Vector3(-21.903, 323.145, 0),
		fieldOfView: 60,
		timeOfDay: 14,
	},
	{
		// The turnpike up the mountain, from beside the plots
		position: new Vector3(-581.398, -15755.205, -1477.623),
		rotation: new Vector3(-9.272, 40.929, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		cut: true,
	},
	{
		// High over the turnpike and its hairpins
		position: new Vector3(-965.21, -13003.425, -2118.944),
		rotation: new Vector3(-35.523, 42.243, 0),
		fieldOfView: 60,
		timeOfDay: 14,
	},
	{
		// Race track: the grandstand corner
		position: new Vector3(4334.81, -16333.119, -507.904),
		rotation: new Vector3(-3.695, 186.716, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		cut: true,
	},
	{
		// Race track: the end of the grandstand straight
		position: new Vector3(2456.707, -16318.972, 2.885),
		rotation: new Vector3(-2.239, 98.349, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		travel: 12,
		through: [
			{
				// Into the corner
				position: new Vector3(4345.952, -16329.335, -314.928),
				rotation: new Vector3(-3.864, 173.396, 0),
				at: 0.2,
			},
			{
				// Halfway round it
				position: new Vector3(4310.647, -16323.919, -224.48),
				rotation: new Vector3(-0.56, 137.558, 0),
				at: 0.37,
			},
			{
				// Out onto the straight
				position: new Vector3(4153.02, -16323.115, -142.273),
				rotation: new Vector3(-3.583, 108.666, 0),
				at: 0.55,
			},
		],
	},
	{
		// The port
		position: new Vector3(8135.027, -15708.222, -11538.155),
		rotation: new Vector3(-5.83, 42.414, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		cut: true,
		hold: 4,
	},
	{
		// Gallery Road: inside the gallery
		position: new Vector3(6599.951, -16128.268, -16835.398),
		rotation: new Vector3(-1.735, 284.311, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		transition: 1,
		hold: 0,
	},
	{
		// Out of the gallery and on down the road, at one speed until the screen is black
		position: new Vector3(9997.3, -16129.5, -17809.5),
		rotation: new Vector3(-3, 278.757, 0),
		fieldOfView: 60,
		timeOfDay: 14,
		easing: Enum.EasingStyle.Linear,
		travel: 10,
		through: [
			{
				// Further along the gallery
				position: new Vector3(7117.651, -16109.397, -16941.639),
				rotation: new Vector3(-1.511, 285.876, 0),
				at: 0.1486,
			},
			{
				// The end of the gallery
				position: new Vector3(7611.499, -16094.796, -17038.445),
				rotation: new Vector3(-1.735, 291.313, 0),
				at: 0.2901,
			},
			{
				// Out in the open, where the logo appears
				position: new Vector3(7906.175, -16083.319, -17153.949),
				rotation: new Vector3(-2.182, 297.466, 0),
				at: 0.3792,
			},
			{
				position: new Vector3(8350.6, -16083.5, -17355.5),
				rotation: new Vector3(-3, 293.556, 0),
				at: 0.5163,
			},
			{
				position: new Vector3(8753.4, -16091, -17533.6),
				rotation: new Vector3(-3, 293.543, 0),
				at: 0.6401,
			},
			{
				position: new Vector3(9050.7, -16100.4, -17651.5),
				rotation: new Vector3(-3, 286.85, 0),
				at: 0.73,
			},
			{
				position: new Vector3(9363.9, -16109.9, -17715.9),
				rotation: new Vector3(-3, 279.231, 0),
				at: 0.82,
			},
			{
				position: new Vector3(9719.9, -16120.6, -17770.8),
				rotation: new Vector3(-3, 278.768, 0),
				at: 0.9212,
			},
		],
		moveOn: 9.9,
		hold: 6.3,
		title: logo,
		fadeOut: 3,
	},
];
