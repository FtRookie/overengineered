import { Players, RunService, Workspace } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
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
/** Degrees per second the aileron trim moves per degree the bank is off what is wanted, while the gains are scaled down */
const rollTrimRate = 0.25;
/** Seconds for a trim to fall to 37% while it is not being built: slow, on the ground, or out of the seat */
const trimUnwind = 3;
/** Degrees off the aim past which a turn keeps its side, so an aim behind the plane does not flip it left and right */
const sideLatch = 135;
/** Studs below the controller the ground is looked for, and studs above its height at rest over which take-off help fades */
const groundProbe = 50;
const takeoffFade = 10;
/** Shares of Max Deflection on the ground: both ailerons down as flaps, and the elevators up to lift the nose */
const takeoffFlap = 0.5;
const takeoffPull = 0.6;
/** Studs per second below which the angle of attack is not read: the airflow is too slow to mean anything */
const stallMinSpeed = 10;
/** Angles of attack in degrees past which the wings count as stalled, for each aerodynamics setting */
const realisticStallAngle = 20;
const simplifiedStallAngle = 45;
/** Seconds the throttle stays full after the wings last stalled */
const stallHold = 1.5;

/** One surface's controller: P on the error and D on the turn rate shrink with speed, I holds a trim at any speed */
class SurfacePid {
	private integral = 0;

	constructor(
		private readonly p: number,
		private readonly i: number,
		private readonly d: number,
	) {}

	reset() {
		this.integral = 0;
	}

	update(offset: number, rate: number, dt: number, authority: number, max: number, integrate: boolean): number {
		const output = this.integral + authority * (this.p * offset - this.d * rate);

		if (!integrate) {
			this.integral *= math.exp(-dt / trimUnwind);
		} else if (math.abs(output) < max || math.sign(output) !== math.sign(offset)) {
			// not while the surface is already at its limit the way the offset pushes: that would only wind it up
			this.integral = math.clamp(this.integral + authority * this.i * offset * dt, -max / 2, max / 2);
		}

		return math.clamp(output, -max, max);
	}
}

/** An angle off the aim, kept on the side it last had while the aim passes behind, where it would jump from 180 to -180 */
class AimSide {
	private side = 0;

	unwrap(angle: number): number {
		if (math.abs(angle) < sideLatch) {
			this.side = math.sign(angle);
			return angle;
		}
		if (this.side === 0 || math.sign(angle) === this.side) return angle;

		return angle + this.side * 360;
	}
}

export type { Logic as FlightControllerBlockLogic };
@injectable
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs, @tryInject playerData?: PlayerDataStorage) {
		super(definition, block);

		let maxAngle = 30;
		this.onkFirstInputs(["maxAngle"], (inputs) => (maxAngle = inputs.maxAngle));
		let fullAuthoritySpeed = fullSpeed;
		this.onkFirstInputs(["response"], (inputs) => (fullAuthoritySpeed = (fullSpeed * inputs.response) / 100));

		const throttle = this.initializeInputCache("throttleInput");
		const yaw = this.initializeInputCache("yawInput");
		this.unsetOutputsOnDisable();

		if (!RunService.IsClient()) return;

		const stallAngle = playerData?.config.get().environment.physics.simplified_aerodynamics
			? simplifiedStallAngle
			: realisticStallAngle;

		const pitchPid = new SurfacePid(pullGain, trimRate, dampingGain);
		const rollPid = new SurfacePid(rollGain, rollTrimRate, dampingGain);
		const yawPid = new SurfacePid(yawGain, 0, dampingGain);
		const headingSide = new AimSide();
		const pitchSide = new AimSide();
		const yawSide = new AimSide();

		const groundParams = new RaycastParams();
		const ignored: Instance[] = [];
		if (this.instance.Parent) ignored.push(this.instance.Parent);
		if (Players.LocalPlayer.Character) ignored.push(Players.LocalPlayer.Character);
		groundParams.ExcludeInstances = ignored;
		const groundDown = new Vector3(0, -groundProbe, 0);
		let restHeight: number | undefined;

		const isInDriverSeat = () => {
			const seat = Players.LocalPlayer.Character?.FindFirstChildOfClass("Humanoid")?.SeatPart;
			const model = seat?.Parent;
			if (!model || model.Parent !== this.instance.Parent) return false;

			return BlockManager.manager.id.get(model as BlockModel) === "vehicleseat";
		};

		let pitch = 0;
		let roll = 0;
		let yawAngle = 0;
		let flap = 0;
		let bankTrim = 0;
		let stalledFor = 0;

		this.onTicc(({ dt }) => {
			const camera = Workspace.CurrentCamera;
			const pivot = this.instance.GetPivot();
			const velocity = this.instance.PrimaryPart?.AssemblyLinearVelocity ?? Vector3.zero;
			const spin = this.instance.PrimaryPart?.AssemblyAngularVelocity ?? Vector3.zero;
			const speed = velocity.Magnitude;
			const authority = math.min(1, (fullAuthoritySpeed / math.max(speed, 1)) ** 1.5);
			const clamp = (angle: number) => math.clamp(angle, -maxAngle, maxAngle);
			const follow = 1 - math.exp(-dt / smoothing);
			const throttleInput = throttle.tryGet() ?? 0;

			if (!isInDriverSeat()) {
				pitchPid.update(0, 0, dt, 0, maxAngle, false);
				rollPid.update(0, 0, dt, 0, maxAngle, false);
				bankTrim *= math.exp(-dt / trimUnwind);
				stalledFor = 0;
				roll -= roll * follow;
				pitch -= pitch * follow;
				yawAngle -= yawAngle * follow;
				flap -= flap * follow;
				this.setSurfaces(throttleInput, pitch, roll, yawAngle, flap);
				return;
			}

			// 1 resting on the ground, fading to 0 as the plane climbs away from it
			const ground = Workspace.Raycast(pivot.Position, groundDown, groundParams);
			if (ground && restHeight === undefined && speed < 2) restHeight = ground.Distance;
			const onGround = ground ? math.clamp(1 - (ground.Distance - (restHeight ?? 0)) / takeoffFade, 0, 1) : 0;
			const flying = onGround === 0;

			const aim = camera
				? camera.CFrame.mul(CFrame.Angles(math.rad(aimLift), 0, 0)).LookVector
				: pivot.LookVector;

			const forward = aim.Dot(pivot.LookVector);
			const up = aim.Dot(pivot.UpVector);
			const right = aim.Dot(pivot.RightVector);

			// positive bank is the right wing down and positive climb the nose up, the same senses as the outputs
			const bank = math.deg(math.atan2(-pivot.RightVector.Y, pivot.UpVector.Y));
			const bankRate = math.deg(spin.Dot(pivot.LookVector));
			const climbRate = math.deg(spin.Dot(pivot.RightVector));
			const turnRate = math.deg(-spin.Dot(pivot.UpVector));

			// bank towards the aim's compass direction; the pull below then turns the plane through the bank
			const heading = new Vector3(pivot.LookVector.X, 0, pivot.LookVector.Z);
			const headingRight = new Vector3(-heading.Z, 0, heading.X);
			const headingError = headingSide.unwrap(math.deg(math.atan2(aim.Dot(headingRight), aim.Dot(heading))));
			const headingRate = math.deg(-spin.Y);
			const building = flying && speed > fullAuthoritySpeed;
			// the trim holds the bank a lopsided plane needs to fly straight; only near the aim, so a turn does not wind it up
			if (building && math.abs(headingError) < bankTrimWithin) {
				bankTrim = math.clamp(bankTrim + bankTrimRate * headingError * dt, -maxBank / 2, maxBank / 2);
			} else if (!building) {
				bankTrim *= math.exp(-dt / trimUnwind);
			}
			// wings level on the ground, where banking only scrapes a wingtip
			const wantedBank =
				(1 - onGround) *
				math.clamp(
					bankTrim + bankPerHeading * headingError - bankPerHeadingRate * headingRate,
					-maxBank,
					maxBank,
				);

			const rollTarget = rollPid.update(wantedBank - bank, bankRate, dt, authority, maxAngle, building);
			const pitchError = pitchSide.unwrap(math.deg(math.atan2(up, forward)));
			const pitchAim = pitchPid.update(pitchError, climbRate, dt, authority, maxAngle, building);
			// the scaled-down pull cannot lift the nose at take-off speed, so the elevators are held up until airborne
			const pitchTarget = clamp((1 - onGround) * pitchAim + onGround * takeoffPull * maxAngle);
			const sideslip = yawSide.unwrap(math.deg(math.atan2(right, forward)));
			const yawTarget = clamp(
				((yaw.tryGet() ?? 0) / 100) * maxAngle +
					yawPid.update(sideslip, turnRate, dt, authority, maxAngle, false),
			);

			// the airflow from below at more than the stall angle: full throttle until it has been gone for a while
			const angleOfAttack =
				speed > stallMinSpeed
					? math.deg(math.atan2(-velocity.Dot(pivot.UpVector), velocity.Dot(pivot.LookVector)))
					: 0;
			stalledFor = flying && math.abs(angleOfAttack) > stallAngle ? stallHold : math.max(stalledFor - dt, 0);

			roll += (rollTarget - roll) * follow;
			pitch += (pitchTarget - pitch) * follow;
			yawAngle += (yawTarget - yawAngle) * follow;
			flap += (onGround * takeoffFlap * maxAngle - flap) * follow;

			this.setSurfaces(stalledFor > 0 ? 100 : throttleInput, pitch, roll, yawAngle, flap);
		});
	}

	private setSurfaces(throttle: number, pitch: number, roll: number, yaw: number, flap: number) {
		this.output.throttle.set("number", throttle);
		this.output.pitch.set("number", pitch);
		this.output.roll.set("number", roll);
		this.output.yaw.set("number", yaw);

		// a mirrored servo turns the other way for the same angle: the ailerons must for roll and must not as flaps,
		// the elevators must not
		this.output.leftAileron.set("number", roll + flap);
		this.output.rightAileron.set("number", roll - flap);
		this.output.leftElevator.set("number", -pitch);
		this.output.rightElevator.set("number", pitch);
		this.output.rudder.set("number", -yaw);
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Steering");
	article.addHeader("Steering with the camera");
	article.addBody(
		`Place the block with its arrow pointing to the nose. In ride mode, while you sit in the plane's driver seat, it steers the plane toward where your camera looks, aiming ${aimLift}° above the middle of your view.`,
	);
	article.addBody(
		`To turn, it banks toward the direction you look, up to ${maxBank}°, then pulls the nose up through the bank. The <b>Yaw</b> keys add rudder on top of that. When you look behind the plane, it keeps turning the way it started.`,
	);
	article.addBody(
		"<b>Pitch</b>, <b>Roll</b> and <b>Yaw</b> output control surface angles in degrees, never past <b>Max Deflection</b>. They change smoothly. The <b>Throttle</b> output gives the <b>Throttle</b> input unchanged, except in a stall.",
	);
	article.addBody("Out of the seat, the surfaces return to the middle.");

	article.addPage("Wiring servos");
	article.addHeader("One output per surface");
	article.addBody(
		"<b>Left Aileron</b> and <b>Right Aileron</b> both output <b>Roll</b>, for a servo and its mirrored copy. On the ground they also both tilt down as flaps. <b>Left Elevator</b> outputs <b>Pitch</b> times -1 and <b>Right Elevator</b> outputs <b>Pitch</b>, so a mirrored pair moves together. <b>Rudder</b> outputs <b>Yaw</b> times -1.",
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
		"Above that speed, in the air, the block also slowly adds an offset to the elevator and aileron angles to hold the plane on the aim. This offset is called trim. It is at most half of <b>Max Deflection</b>, and it slowly returns to zero when the plane is slower, on the ground or not driven.",
	);
	article.addBody(
		`When the heading is also within ${bankTrimWithin}° of the aim, the block adds trim to the bank too, up to ${maxBank / 2}°, so the plane flies straight.`,
	);

	article.addPage("Take-off and stalls");
	article.addHeader("Take-off");
	article.addBody(
		`On the ground, the ailerons tilt down by ${takeoffFlap * 100}% of <b>Max Deflection</b> and the elevators lift the nose by ${takeoffPull * 100}%, with the wings held level. Both fade out over the first ${takeoffFade} studs of height.`,
	);
	article.addHeader("Stalls");
	article.addBody(
		`When the air meets the wings at more than ${realisticStallAngle}° (${simplifiedStallAngle}° with simplified aerodynamics), the wings stall. The block then sets <b>Throttle</b> to 100% until ${stallHold} seconds after the stall ends.`,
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
