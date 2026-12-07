import { RunService, Workspace } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: ["throttleInput", "yawInput", "maxAngle", "response"],
	outputOrder: [
		"throttle",
		"leftAileron",
		"rightAileron",
		"leftElevator",
		"rightElevator",
		"rudder",
		"pitch",
		"roll",
		"yaw",
	],
	input: {
		throttleInput: {
			displayName: "Throttle",
			unit: "Percentage",
			tooltip: "Hold the keys to raise or lower it; it stays where you let go.",
			types: {
				number: {
					config: 0,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 100,
					},
					control: {
						config: {
							enabled: true,
							startValue: 0,
							mode: {
								type: "smooth",
								instant: {
									mode: "onRelease",
								},
								smooth: {
									speed: 20,
									mode: "stopOnRelease",
								},
							},
							keys: [
								{ key: "W", value: 100 },
								{ key: "S", value: 0 },
								{ key: "LeftShift", value: 100 },
								{ key: "LeftControl", value: 0 },
							],
						},
					},
				},
			},
			connectorHidden: true,
		},
		yawInput: {
			displayName: "Yaw",
			unit: "Percentage",
			tooltip: "Turns the nose left or right while a key is held, and centres when released.",
			types: {
				number: {
					config: 0,
					clamp: {
						showAsSlider: true,
						min: -100,
						max: 100,
					},
					control: {
						config: {
							enabled: true,
							startValue: 0,
							mode: {
								type: "instant",
								instant: {
									mode: "onRelease",
								},
								smooth: {
									speed: 200,
									mode: "resetOnRelease",
								},
							},
							keys: [
								{ key: "D", value: 100 },
								{ key: "A", value: -100 },
							],
						},
					},
				},
			},
			connectorHidden: true,
		},
		maxAngle: {
			displayName: "Max Deflection",
			unit: "Degrees",
			tooltip:
				"The furthest pitch, roll and yaw turn the control surfaces. Place the block with its arrow pointing to the nose.",
			types: {
				number: {
					config: 30,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 90,
					},
				},
			},
			connectorHidden: true,
		},
		response: {
			displayName: "Response",
			unit: "Percentage",
			tooltip:
				"How hard it steers at speed. Raise it if the plane climbs or turns sluggishly, lower it if the plane wobbles.",
			types: {
				number: {
					config: 100,
					clamp: {
						showAsSlider: true,
						min: 10,
						max: 500,
					},
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		throttle: {
			displayName: "Throttle",
			unit: "Percentage",
			types: ["number"],
		},
		pitch: {
			displayName: "Pitch",
			unit: "Degrees, positive is nose up",
			types: ["number"],
		},
		roll: {
			displayName: "Roll",
			unit: "Degrees, positive is right wing down",
			types: ["number"],
		},
		yaw: {
			displayName: "Yaw",
			unit: "Degrees, positive is nose right",
			types: ["number"],
		},
		// signs for servos placed as in the plane tutorial: the right side's servo a mirrored copy of the left's
		leftAileron: {
			displayName: "Left Aileron",
			unit: "Degrees",
			tooltip: "For a servo behind the left wing. Mirror it to the right wing for the Right Aileron.",
			types: ["number"],
		},
		rightAileron: {
			displayName: "Right Aileron",
			unit: "Degrees",
			tooltip: "For the mirrored servo behind the right wing.",
			types: ["number"],
		},
		leftElevator: {
			displayName: "Left Elevator",
			unit: "Degrees",
			tooltip: "For a servo on the left of the tail. Mirror it to the right for the Right Elevator.",
			types: ["number"],
		},
		rightElevator: {
			displayName: "Right Elevator",
			unit: "Degrees",
			tooltip: "For the mirrored servo on the right of the tail.",
			types: ["number"],
		},
		rudder: {
			displayName: "Rudder",
			unit: "Degrees",
			tooltip: "For the servo on top of the tail, and one steering the nose wheel.",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

/** Surface degrees per degree off the aim, per degree short of the wanted bank, and per degree per second of turning */
const pullGain = 1;
const yawGain = 0.1;
const rollGain = 0.5;
const dampingGain = 0.2;
/** Degrees of bank wanted per degree the aim is off the heading, less per degree per second the heading already turns */
const bankPerHeading = 1;
const bankPerHeadingRate = 1;
const maxBank = 60;
/**
 * Studs per second, at 100% Response, up to which the gains apply in full; faster, they shrink with speed to the power of
 * 1.5. Measured on
 * the tutorial plane: in proportion to speed its roll shook apart above 700 studs per second, and with the square of
 * speed, the force on the surfaces, it no longer held its heading
 */
const fullSpeed = 100;
/** Degrees per second the elevator trim moves per degree the nose is off the aim, while the gains are scaled down */
const trimRate = 0.5;
/** Degrees per second the bank trim moves per degree the heading is off the aim, once within bankTrimWithin of it */
const bankTrimRate = 0.5;
const bankTrimWithin = 15;
/** Degrees the aim sits above the camera's view, since the camera looks down on the plane from behind */
const aimLift = 10;
/** Seconds for pitch, roll and yaw to cover 63% of a change: a low-pass filter on the surfaces */
const smoothing = 0.05;

export type { Logic as FlightControllerBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		let maxAngle = 30;
		this.onkFirstInputs(["maxAngle"], (inputs) => (maxAngle = inputs.maxAngle));
		let fullAuthoritySpeed = fullSpeed;
		this.onkFirstInputs(["response"], (inputs) => (fullAuthoritySpeed = (fullSpeed * inputs.response) / 100));

		const throttle = this.initializeInputCache("throttleInput");
		const yaw = this.initializeInputCache("yawInput");
		this.unsetOutputsOnDisable();

		if (!RunService.IsClient()) return;

		let pitch = 0;
		let roll = 0;
		let yawAngle = 0;
		let pitchTrim = 0;
		let bankTrim = 0;

		this.onTicc(({ dt }) => {
			const camera = Workspace.CurrentCamera;
			const pivot = this.instance.GetPivot();
			const spin = this.instance.PrimaryPart?.AssemblyAngularVelocity ?? Vector3.zero;
			const speed = this.instance.PrimaryPart?.AssemblyLinearVelocity.Magnitude ?? 0;
			const authority = math.min(1, (fullAuthoritySpeed / math.max(speed, 1)) ** 1.5);
			const aim = camera
				? camera.CFrame.mul(CFrame.Angles(math.rad(aimLift), 0, 0)).LookVector
				: pivot.LookVector;

			const forward = aim.Dot(pivot.LookVector);
			const up = aim.Dot(pivot.UpVector);
			const right = aim.Dot(pivot.RightVector);

			// positive bank is the right wing down and positive climb the nose up, the same senses as the outputs
			const bank = math.deg(math.asin(math.clamp(-pivot.RightVector.Y, -1, 1)));
			const bankRate = math.deg(spin.Dot(pivot.LookVector));
			const climbRate = math.deg(spin.Dot(pivot.RightVector));
			const turnRate = math.deg(-spin.Dot(pivot.UpVector));

			// bank towards the aim's compass direction; the pull below then turns the plane through the bank
			const heading = new Vector3(pivot.LookVector.X, 0, pivot.LookVector.Z);
			const headingRight = new Vector3(-heading.Z, 0, heading.X);
			const headingError = math.deg(math.atan2(aim.Dot(headingRight), aim.Dot(heading)));
			const headingRate = math.deg(-spin.Y);
			// the trim holds the bank a lopsided plane needs to fly straight; only near the aim, so a turn does not wind it up
			if (speed > fullAuthoritySpeed && math.abs(headingError) < bankTrimWithin) {
				bankTrim = math.clamp(bankTrim + bankTrimRate * headingError * dt, -maxBank / 2, maxBank / 2);
			}
			const wantedBank = math.clamp(
				bankTrim + bankPerHeading * headingError - bankPerHeadingRate * headingRate,
				-maxBank,
				maxBank,
			);
			const clamp = (angle: number) => math.clamp(angle, -maxAngle, maxAngle);

			const rollTarget = clamp(authority * (rollGain * (wantedBank - bank) - dampingGain * bankRate));
			// the trim holds the elevator a plane needs to fly level, which the scaled-down pull alone falls short of
			const pitchError = math.deg(math.atan2(up, forward));
			if (speed > fullAuthoritySpeed) {
				pitchTrim = math.clamp(pitchTrim + authority * trimRate * pitchError * dt, -maxAngle / 2, maxAngle / 2);
			}
			const pitchTarget = clamp(pitchTrim + authority * (pullGain * pitchError - dampingGain * climbRate));
			const yawTarget = clamp(
				((yaw.tryGet() ?? 0) / 100) * maxAngle +
					authority * (yawGain * math.deg(math.atan2(right, forward)) - dampingGain * turnRate),
			);

			const follow = 1 - math.exp(-dt / smoothing);
			roll += (rollTarget - roll) * follow;
			pitch += (pitchTarget - pitch) * follow;
			yawAngle += (yawTarget - yawAngle) * follow;

			this.output.throttle.set("number", throttle.tryGet() ?? 0);
			this.output.pitch.set("number", pitch);
			this.output.roll.set("number", roll);
			this.output.yaw.set("number", yawAngle);

			// a mirrored servo turns the other way for the same angle: the ailerons must, the elevators must not
			this.output.leftAileron.set("number", roll);
			this.output.rightAileron.set("number", roll);
			this.output.leftElevator.set("number", -pitch);
			this.output.rightElevator.set("number", pitch);
			this.output.rudder.set("number", -yawAngle);
		});
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Steering");
	article.addHeader("Steering with the camera");
	article.addBody(
		`Place the block with its arrow pointing to the nose. In ride mode it steers the plane toward where your camera looks, aiming ${aimLift}° above the middle of your view.`,
	);
	article.addBody(
		`To turn, it banks toward the direction you look, up to ${maxBank}°, then pulls the nose up through the bank. The <b>Yaw</b> keys add rudder on top of that.`,
	);
	article.addBody(
		"<b>Pitch</b>, <b>Roll</b> and <b>Yaw</b> output control surface angles in degrees, never past <b>Max Deflection</b>. They change smoothly. The <b>Throttle</b> output gives the <b>Throttle</b> input unchanged.",
	);

	article.addPage("Wiring servos");
	article.addHeader("One output per surface");
	article.addBody(
		"<b>Left Aileron</b> and <b>Right Aileron</b> both output <b>Roll</b>, for a servo and its mirrored copy. <b>Left Elevator</b> outputs <b>Pitch</b> times -1 and <b>Right Elevator</b> outputs <b>Pitch</b>, so a mirrored pair moves together. <b>Rudder</b> outputs <b>Yaw</b> times -1.",
	);
	article.addBody(
		"These match servos placed as in the plane tutorial. If a surface moves the wrong way, wire <b>Pitch</b>, <b>Roll</b> or <b>Yaw</b> to it yourself and multiply the value by -1.",
	);

	article.addPage("Speed");
	article.addHeader("Response");
	article.addBody(
		`At <b>Response</b> 100%, the surfaces steer at full strength up to ${fullSpeed} studs per second. <b>Response</b> scales that speed, so at 200% it is ${fullSpeed * 2} studs per second. Above that speed, steering gets gentler as you go faster.`,
	);
	article.addBody(
		"Above that speed, the block also slowly adds an offset to the elevator angle to hold the nose on the aim. This offset is called trim. It is at most half of <b>Max Deflection</b>.",
	);
	article.addBody(
		`When the heading is also within ${bankTrimWithin}° of the aim, the block adds trim to the bank too, up to ${maxBank / 2}°, so the plane flies straight.`,
	);
});

export const FlightControllerBlock = {
	...BlockCreation.defaults,
	id: "flightcontroller",
	displayName: "Flight Controller",
	description: "An all-in-one solution to flying your plane",
	search: {
		partialAliases: ["plane", "fly", "aio", "pitch", "roll", "yaw", "throttle"],
	},
	logic: { definition, ctor: Logic },
	page,
} as const satisfies BlockBuilder;
