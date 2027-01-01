import { SuspensionCarTutorialDiffs } from "client/tutorial2/tutorials/SuspensionCarTutorial.diff";
import { TutorialSteps } from "client/tutorial2/TutorialSteps";
import type { TutorialDescription } from "client/tutorial2/TutorialDescription";
import type { TutorialStep } from "client/tutorial2/TutorialSteps";

type DiffName = keyof (typeof SuspensionCarTutorialDiffs)["diffs"];
const { message, goal, build, mirror } = TutorialSteps;

const placeHints = (block: string) => [
	"Select the build tool",
	`Select "${block}"`,
	"Place all the highlighted blocks",
];
const configure = (diff: DiffName, text: string, hints: readonly string[]): TutorialStep<DiffName> =>
	goal(diff, (t) => [t.configTool], text, ["Select the config tool", ...hints]);

const steps = (keys?: TutorialSteps.KeyMap): readonly TutorialStep<DiffName>[] => {
	const key = TutorialSteps.keyNamer(keys);

	return [
		message(
			"This tutorial will teach you how to build a car with suspension.\nEach wheel hangs on two arms that swing up and down, so the wheels follow the ground over bumps.",
		),
		build("beam", "First, the frame: a long beam down the middle.", [
			"Select the build tool",
			`Select "Block"`,
			"Place the highlighted block",
		]),
		mirror(
			{ x: 0, z: 0 },
			"The two ends and four corners of the car are the same, so turn on mirroring: each block you place is copied to the other side.",
			["Select the build tool", "Press the mirror button at the top right", "Turn on X and Z, both at 0"],
		),
		build("ends", "A block on top of each end of the beam.", placeHints("Block")),
		build(
			"pivots",
			"Sideways servos on the sides of the frame are the joints the suspension arms swing on: two at each corner, one high and one low.",
			placeHints("Sideways servo"),
		),
		build("lowerArms", "A Half Block on each low joint is the lower arm.", placeHints("Half Block")),
		build(
			"hinges",
			"A Small hinge at the end of each lower arm lets the wheel tilt as the arm swings.",
			placeHints("Small hinge"),
		),
		build(
			"springs",
			"A Suspension spring on each high joint holds the car up and soaks up bumps.",
			placeHints("Suspension"),
		),
		build(
			"steering",
			"A Servo between each spring and hinge joins the two arms, and turns its wheel to steer.",
			placeHints("Servo"),
		),
		build("motors", "A Motor under each servo drives its wheel.", placeHints("Motor")),
		build("wheels", "And a wheel on each motor.", placeHints("Wheel")),
		message("Now set up the corners, the same way on every side."),
		configure(
			"configPivots",
			"The joints have to swing freely instead of holding an angle, so turn on Clutch release on every Sideways servo.",
			["Select all the Sideways servos", `Turn on "Clutch release"`],
		),
		configure("configHinges", "Limit the Small hinges to 15° each way, so the wheels cannot fold under the car.", [
			"Select all the Small hinges",
			`Turn on "Angles Limited"`,
			"Lower Angle: -15",
			"Upper Angle: 15",
		]),
		configure("configSprings", "Stronger springs hold up the weight of the car.", [
			"Select all the Suspension springs",
			"Damping: 1000",
			"Stiffness: 15000",
			"Free Length: 3",
			"Force: 100000",
		]),
		configure(
			"configFrontSteering",
			"The front is the end the seat faces. Set up the two front servos to steer, with Infinite torque so nothing can push them off their angle.",
			[
				"Select the two front Servos",
				`Turn on "Infinite torque"`,
				"Angular Speed: 1",
				`Keys: ${key("A")} 25, ${key("D")} -25`,
			],
		),
		configure("configRearSteering", "The rear servos turn the other way, and less, to tighten the turn.", [
			"Select the two rear Servos",
			`Turn on "Infinite torque"`,
			"Angular Speed: 1",
			`Keys: ${key("D")} 10, ${key("A")} -10`,
		]),
		configure(
			"configMotorsRight",
			"Now the motors on the right side. Smooth change speeds them up gradually, so the wheels do not spin.",
			[
				"Select the two right Motors",
				`Keys: ${key("W")} 50, ${key("S")} -50`,
				`Turn on "Smooth change"`,
				`Mode: "Instant reset on release"`,
				"Speed: 20",
			],
		),
		configure("configMotorsLeft", "The motors on the left side face the other way, so their keys are swapped.", [
			"Select the two left Motors",
			`Keys: ${key("S")} 50, ${key("W")} -50`,
			`Turn on "Smooth change"`,
			`Mode: "Instant reset on release"`,
			"Speed: 20",
		]),
		mirror({}, "The seat and the Gyroscope go in the middle, not at the corners, so turn mirroring off again.", [
			"Select the build tool",
			"Press the mirror button at the top right",
			"Turn off X and Z",
		]),
		build("seat", "A seat on the frame for the driver.", [
			"Select the build tool",
			`Select "Driver seat"`,
			"Place the highlighted block",
		]),
		build("gyro", "A Gyroscope turns the car back upright when it flips over.", [
			"Select the build tool",
			`Select "Gyroscope"`,
			"Place the highlighted block",
		]),
		build(
			"sensor",
			"A Key Sensor turns the Gyroscope on while you hold its key. It can go anywhere, even on the ground.",
			["Select the build tool", `Select "Key Sensor"`, "Place the highlighted block"],
		),
		configure("configGyro", "The Gyroscope should hold the car level, with enough force to lift it.", [
			"Select the Gyroscope",
			`Mode: "Follow Angle"`,
			"Torque: 50000000",
		]),
		goal(
			"wireGyro",
			(t) => [t.wireTool],
			"Last, wire the Key Sensor to the Gyroscope, so the Gyroscope only works while you hold the key.",
			[
				"Select the wire tool",
				"Follow the cyan line: drag from the Key Sensor's output marker to the Gyroscope's input marker",
				"On touch, tap the output, then the input",
			],
		),
		message(
			[
				"Your car is ready! Press the triangle button at the top of your screen.",
				`${key("W")} and ${key("S")} drive, ${key("A")} and ${key("D")} steer.`,
				keys
					? `To turn the car upright when it flips over, first set the Key Sensor's key to ${key("F")}, then hold it.`
					: "If the car flips over, hold F to turn it upright.",
			].join("\n"),
		),
	];
};

// the recording binds desktop keys; W and S drive, A and D steer, F rights the car
const keysFor = {
	Touch: { W: "Forward", S: "Back", A: "Left", D: "Right", F: "Flip" },
	Gamepad: { W: "ButtonR2", S: "ButtonL2", A: "DPadLeft", D: "DPadRight", F: "ButtonY" },
	Desktop: undefined,
} as const satisfies { readonly [k in InputType]: Readonly<Record<string, string>> | undefined };

export const SuspensionCarTutorial = {
	name: "Vehicles/suspension car",
	description: "Build a car",
	photo: { image: 84443611320054, aspect: 1474 / 680 },
	about: "Each wheel hangs on a MacPherson strut: a spring holds it up, and an arm below lets it move up and down over bumps. All four wheels steer: the rear wheels turn a little the opposite way to the front ones, so the car turns tighter.",
	start: (tutorial) => {
		const keys = TutorialSteps.recordedKeysFor(keysFor.Gamepad);
		TutorialSteps.start(tutorial, "Suspension car", SuspensionCarTutorialDiffs, steps(keys), keys);
	},
	finished: (blockList, inputType) =>
		TutorialSteps.finished(SuspensionCarTutorialDiffs, steps(), blockList, keysFor[inputType]),
	// each button's bottom-right corner as a share of the screen: steering at the left, driving and flipping at the right
	touchControls: {
		A: { pos: [0.12, 0.85] },
		D: { pos: [0.24, 0.85] },
		W: { pos: [0.98, 0.75] },
		S: { pos: [0.98, 0.87] },
		F: { pos: [0.86, 0.87] },
	},
	finishedTouchControls: {
		[keysFor.Touch.A]: { pos: [0.12, 0.85] },
		[keysFor.Touch.D]: { pos: [0.24, 0.85] },
		[keysFor.Touch.W]: { pos: [0.98, 0.75] },
		[keysFor.Touch.S]: { pos: [0.98, 0.87] },
		[keysFor.Touch.F]: { pos: [0.86, 0.87] },
	},
} satisfies TutorialDescription;
