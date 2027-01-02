import { Players, RunService, Workspace } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { WingGeometry, WingLift } from "shared/blocks/blocks/grouped/WingsBlocks";
import { BlockManager } from "shared/building/BlockManager";
import { BuildingManager } from "shared/building/BuildingManager";
import { GameEnvironment } from "shared/data/GameEnvironment";
import { PerspectiveService } from "shared/PerspectiveService";
import { Physics } from "shared/Physics";
import { SurfaceMapper, SurfaceMapping } from "shared/SurfaceMapping";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";
import type { FlightSample, SurfaceMap } from "shared/SurfaceMapping";

const definition = {
	stateful: true,
	inputOrder: ["throttleInput", "topSpeed", "pitchInput", "rollInput", "yawInput", "maxAngle", "response"],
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
			tooltip: "Share of Top Speed to hold. Over 100%: as fast as the plane stays steady.",
			types: {
				number: {
					config: 0,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 120,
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
								{ key: "LeftShift", value: 120 },
								{ key: "LeftControl", value: 0 },
							],
						},
					},
				},
			},
			connectorHidden: true,
		},
		topSpeed: {
			displayName: "Top Speed",
			unit: "Studs per second",
			tooltip: "The speed held at 100% Throttle. Set it near the fastest your plane flies.",
			types: {
				number: {
					config: 400,
					clamp: {
						showAsSlider: true,
						min: 50,
						max: 2000,
					},
				},
			},
			connectorHidden: true,
		},
		pitchInput: {
			displayName: "Pitch",
			unit: "Percentage",
			tooltip: "Lifts or lowers the nose while held, instead of following the camera.",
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
								{ key: "S", value: 100 },
								{ key: "W", value: -100 },
							],
						},
					},
				},
			},
			connectorHidden: true,
		},
		rollInput: {
			displayName: "Roll",
			unit: "Percentage",
			tooltip: "Rolls right or left while held, instead of following the camera.",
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
		yawInput: {
			displayName: "Yaw",
			unit: "Percentage",
			tooltip: "Turns the nose left or right while held, and centres when released.",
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
								{ key: "E", value: 100 },
								{ key: "Q", value: -100 },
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
			tooltip: "The furthest the surfaces turn. Point the block's arrow at the nose.",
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
			tooltip: "Raise it if the plane turns sluggishly, lower it if the plane wobbles.",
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
			tooltip: "For a servo behind the left wing. Mirror it for the Right Aileron.",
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
			tooltip: "For a servo left of the tail. Mirror it for the Right Elevator.",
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
const bankPerHeading = 1.5;
/** The first of these in a dive, where a bank costs no height */
const diveBankPerHeading = 3;
const bankPerHeadingRate = 1;
/** Gravity over speed, which a bank turns the plane in proportion to, past which those two shrink with it: slow planes rocked */
const readyTurn = 0.8;
/** Studs per second, at 100% Response, up to which the gains apply in full; faster, they shrink with speed */
const fullSpeed = 100;
/** Degrees per second the elevator trim moves per degree the nose is off the aim, while the gains are scaled down */
const trimRate = 0.5;
/** Degrees per second the bank trim moves per degree the heading is off the aim, once within bankTrimWithin of it */
const bankTrimRate = 0.5;
const bankTrimWithin = 15;
/**
 * The most the plane banks: as far as the lift left over from holding it up allows, never past `most`. Its lift in
 * weights is `lift`; not known yet, it is taken as just enough for `most` in the usual gravity
 */
const steepestBank = (most: number, lift: number | undefined) => {
	const weights = lift ?? GameEnvironment.EarthGravity / Workspace.Gravity / math.cos(math.rad(most));
	return math.clamp(math.deg(math.acos(math.min(1 / weights, 1))), leastBank, most);
};
/** Degrees below the horizon the camera looks at which the bank begins to be let steeper, and at which it is let all the way */
const diveFrom = 5;
const diveAt = 15;
/** Degrees the aim is off the heading from which a turn begins to be let steeper, and at which it is let all the way */
const sharpFrom = 30;
const sharpAt = 75;
/** Kept whatever the lift, as a plane that cannot bank cannot turn */
const leastBank = 10;
/**
 * Degrees the nose is aimed above the camera's view, as a camera behind and over the plane looks slightly down on it;
 * less the steeper the view, down to none at aimLiftWithin
 */
const aimLift = 5;
const aimLiftWithin = 30;
/** How many times faster the elevator trim builds while the plane is low and not climbing, though the aim is above its nose */
const lowTrimPace = 6;
/** Studs per second of climb from which it is climbing away, and the take-off help from which it stands on its wheels */
const climbingAway = 10;
const standing = 0.9;
/** Landing: what a plane does when asked for hardly more than its slowest speed, once it has flown */
const landing = {
	// times the slowest speed held below which asking for a speed means the player wants down, and flying at one brings
	// the plane down by itself; and the share of the throttle for the first until that speed is known
	asked: 1.2,
	flown: 1.25,
	throttle: 0.5,
	flownSeconds: 3, // in the air that count as a flight
	// studs above the ground from which it comes down by itself, looking also so many seconds ahead for rising ground
	probe: 150,
	secondsAhead: 1,
	// studs per second it comes down at per stud of height, and the least and most
	sinkPerStud: 0.3,
	minSink: 6,
	maxSink: 30,
	maxSlope: 0.1, // the most of its speed it comes down at, so a slow plane does not dive
	maxBank: 15, // the most it banks there
	// degrees the camera may look up at for it to begin, and from which it goes around instead
	maxLook: 5,
	goAround: 10,
	// studs per second on the ground from which the landing is over: more throttle than it had then taxis again
	stopped: 10,
} as const;
/** Studs per second no plane is held below in the air: under 30 simplified wings lose their lift */
const leastSpeed = 40;
/** The speed held over the slowest the wings can carry the plane at */
const speedMargin = 1.3;
/** Degrees the nose may aim up to at the slowest speed, below the horizon to gain speed, and more for each share above it */
const slowestAim = -10;
const aimPerSpeed = 100;
/** Seconds ahead the speed is judged by while it falls, as a steep climb takes it faster than the nose comes down */
const speedAhead = 1.5;
/** Seconds for the measured change of speed to cover 63% of a new one */
const speedChangeSmoothing = 0.2;
/** The most a bank is let to be steeper than the steepest while the pitching a turn takes is still raised with it */
const bankSpill = 15;
/** Studs along the camera's view to the point the plane steers toward */
const aimDistance = 1000;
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
/** Share of Max Deflection both ailerons tilt down by on the ground, as flaps */
const takeoffFlap = 0.5;
/** Throttle percent per stud per second short of the target speed, and per second per stud per second it stays short */
const speedGain = 2;
const speedTrimRate = 0.5;
/** Throttle percent per second the output can rise, and fall, which is quicker so a light plane does not overshoot */
const throttleRise = 50;
const throttleFall = 400;
/** Most degrees the nose is aimed above or below the aim to keep the flight path on it */
const pathTrimMax = 15;

/** What differs between the aerodynamics modes, which put different forces on the same plane */
type Tuning = {
	// powers of speed the gains shrink by above the full-strength speed: roll and yaw, then pitch. Measured on the
	// tutorial plane with simplified wings: in proportion to speed its roll shook apart above 700 studs per second, and
	// with the square of speed it no longer held its heading
	readonly authorityPower: number;
	readonly pitchAuthorityPower: number;
	readonly pitchDamping: number; // elevator degrees per degree per second the nose rises or falls
	// degrees per second the nose is aimed higher per degree the flight path is below the aim, up to pathTrimMax: the
	// angle the wings need to fly where the nose points
	readonly pathTrimRate: number;
	readonly maxBank: number;
	readonly maxTurnBank: number; // the same in a sharp turn, where the wings can carry it
	readonly maxDiveBank: number; // the same in a steep dive, which is not meant to keep its height anyway
	// share of Max Deflection the elevators lift the nose by on the ground, and the degrees it rises before that fades
	readonly takeoffPull: number;
	readonly takeoffRotate: number;
	// full throttle on the ground whatever the Throttle, so a plane that lifts off only near its top speed still does
	readonly takeoffFullThrottle: boolean;
};
const tunings: { readonly [k in "simplified" | "realistic"]: Tuning } = {
	simplified: {
		authorityPower: 1.5,
		pitchAuthorityPower: 1,
		// servos lag a tenth of a second behind, and more of it swings a plane with logic blocks in between
		pitchDamping: 0.12,
		pathTrimRate: 0,
		maxBank: 45,
		maxTurnBank: 70,
		maxDiveBank: 75,
		takeoffPull: 0.6,
		takeoffRotate: 8,
		takeoffFullThrottle: false,
	},
	// fixme: first values, tuned on the tutorial plane only
	realistic: {
		authorityPower: 1.5,
		pitchAuthorityPower: 1,
		pitchDamping: dampingGain * 3,
		pathTrimRate: 0.5,
		maxBank: 35,
		maxTurnBank: 35,
		// steeper, the pull it takes stalls the wings
		maxDiveBank: 35,
		takeoffPull: 0.6,
		takeoffRotate: 6,
		takeoffFullThrottle: true,
	},
};

type Axis = "pitch" | "roll" | "yaw";
type AxisValues = { readonly [k in Axis]: number };
type SurfaceOutput = Exclude<keyof typeof definition.output, "throttle">;
/** The axis each output turns the plane about, and its value for a turn nose up, right wing down or nose right */
const surfaceOutputs: { readonly [k in SurfaceOutput]: { readonly axis: Axis; readonly sign: 1 | -1 } } = {
	pitch: { axis: "pitch", sign: 1 },
	leftElevator: { axis: "pitch", sign: -1 },
	rightElevator: { axis: "pitch", sign: 1 },
	roll: { axis: "roll", sign: 1 },
	leftAileron: { axis: "roll", sign: 1 },
	rightAileron: { axis: "roll", sign: 1 },
	yaw: { axis: "yaw", sign: 1 },
	rudder: { axis: "yaw", sign: -1 },
};
/**
 * The check after take-off that maps what each output does to the plane: every wired output is moved one way and then the
 * other, on top of the steering, while the plane's turning is recorded
 */
const mapping = {
	pushSeconds: 0.15, // each output is moved for, each way
	afterSeconds: 0.5, // in the air before it starts, clear of the bumps of the take-off
	lowSeconds: 5, // in the air after which it starts even near the ground
	minSeconds: 2.5, // shortest check; the outputs take as many turns as it needs
	// degrees an output is moved at 100 studs per second, less at higher speeds, and the least and most
	push: 6,
	minPush: 1.5,
	maxPush: 6,
	minSpeed: 60, // studs per second below which the air says too little about the surfaces
	minExplained: 0.6, // share of the plane's turning the result has to explain to be flown by
	minLift: 0.5, // less lift than this per degree of wind is no wing's, but a wrong result
	// degrees per second the plane has to be able to pitch and roll at with the result, at Max Deflection
	minPitchRate: 4,
	minRollRate: 10,
	attempts: 3,
	blendSeconds: 0.5, // from a finished check to steering by it alone
	// degrees off in pitch or bank, for how many seconds, that show the result to be wrong
	lostPitch: 30,
	lostBank: 60,
	lostSeconds: 1.5,
	massChange: 0.1, // share of its mass the plane has to gain or lose to be mapped anew
	servoLag: 0.03, // seconds a servo takes to cover 63% of a new angle
} as const;
/** How a mapped plane is steered: degrees per second of turning wanted per degree off, and the most of it */
const mapped = {
	pitch: 2.5,
	maxPitchRate: 40,
	roll: 2.5,
	maxRollRate: 120,
	// degrees per second squared asked per degree per second the turning falls short, and more each second it stays so.
	// Much more of the first, and the servos lagging behind would swing the plane
	push: 4,
	// the most of `push` for each second the surfaces lag, a servo and two frames, at which nothing swings yet
	pushLag: 0.5,
	servoLag: 0.08,
	pushRate: 6,
	// degrees the wind may come from below or above the nose before the pull eases off, short of the wings' stall
	maxWind: 35,
	// degrees the wind may come from below the nose for as long as it takes, and the share of the surfaces that may
	// hold it
	steadyWind: 10,
	steadyShare: 0.5,
	windRate: 4, // degrees per second the pull is held to for each degree left to that
	// share of the angle off the aim the rudder swings the nose by, and the most degrees of it
	yaw: 0.45,
	maxYaw: 12,
	// degrees per second squared of yaw against each degree per second it swings past what the turn takes
	yawDamping: 2,
	// share of what the surfaces can do about yaw that may go into that; next to nothing without a rudder
	yawShare: 0.5,
	yawKeys: 0.7, // share of all the yaw the surfaces can give that the Yaw keys ask for
} as const;

/** The most seconds one tick counts for in a check: a hitch, usual as a ride starts, would skip outputs */
const longestTick = 0.07;

/** The check on the ground: each output is moved in turn, to see which way the surfaces wired to it go */
const groundCheck = {
	// before the first move, for the surfaces to settle, and for each move
	settleSeconds: 0.3,
	moveSeconds: 0.25,
	degrees: 8,
	maxSpeed: 5, // studs per second from which the plane is no longer standing
	// seconds faster than that until the check is given up: the drop a ride starts with nudges a plane past it
	maxRolling: 1,
	minTurn: 0.1, // less turn than this per degree says nothing, such as a surface that is stuck
} as const;
class GroundCheck {
	readonly turns = new Map<HingeConstraint, number>();
	private elapsed = 0;
	private moving = -1;
	private readonly before = new Map<HingeConstraint, number>();

	constructor(
		private readonly outputs: readonly SurfaceOutput[],
		private readonly hinges: ReadonlyMap<HingeConstraint, DrivenHinge>,
	) {}

	/** Each output's angle now; undefined once every output has been moved */
	step(dt: number): readonly number[] | undefined {
		this.elapsed += math.min(dt, longestTick);
		const index = math.floor((this.elapsed - groundCheck.settleSeconds) / groundCheck.moveSeconds);
		if (index !== this.moving) {
			this.read();
			this.moving = index;
			this.before.clear();
			for (const [hinge, { from }] of this.hinges) {
				if (index >= 0 && from === this.outputs[index]) this.before.set(hinge, hinge.CurrentAngle);
			}
		}
		if (index >= this.outputs.size()) return;
		return this.outputs.map((_, i) => (i === index ? groundCheck.degrees : 0));
	}

	private read() {
		for (const [hinge, angle] of this.before) {
			const turn = (hinge.CurrentAngle - angle) / groundCheck.degrees;
			if (math.abs(turn) >= groundCheck.minTurn) this.turns.set(hinge, turn);
		}
	}
}

/** The outputs of the controller that something is wired to */
const wiredOutputs = (controller: BlockModel): SurfaceOutput[] => {
	const own = BlockManager.manager.uuid.get(controller);
	const wired = new Set<SurfaceOutput>();
	for (const block of (controller.Parent?.GetChildren() ?? []) as BlockModel[]) {
		for (const [, input] of pairs(BlockManager.manager.config.get(block) ?? {})) {
			if (input.type !== "wire" || input.config.blockUuid !== own) continue;
			if (input.config.connectionName in surfaceOutputs) wired.add(input.config.connectionName as never);
		}
	}
	return [...wired];
};

type PlaneMotion = Omit<FlightSample, "dt" | "angles">;

/**
 * Maps the surfaces while the plane flies, then works out their angles from what it found. For simplified wings only:
 * with realistic ones, steered by its map, the tutorial plane swung ever further in pitch until it tumbled
 */
class MappedSteering {
	private mapper?: SurfaceMapper;
	private map?: SurfaceMap;
	private mappedFor = 0;
	private elapsed = 0;
	private attempts = 0;
	private airborneFor = 0;
	private lostFor = 0;
	private mass = 0;
	private air = 1;
	private readonly held: number[];
	private sent: readonly number[] = [];
	private sampling?: RBXScriptConnection;
	private pitchTrim = 0;
	private rollTrim = 0;

	/** @param measure What the plane does now */
	constructor(
		readonly outputs: readonly SurfaceOutput[],
		private readonly measure: () => PlaneMotion,
	) {
		this.held = outputs.map(() => 0);
	}

	/** How much of the steering is the mapped one, from 0 to 1 */
	share(): number {
		return this.map ? math.min(this.mappedFor / mapping.blendSeconds, 1) : 0;
	}

	/** Takes the angles sent, which the servos follow */
	hold(angles: readonly number[], dt: number) {
		this.sent = angles;
		if (!this.sampling) this.turnServos(dt);
	}

	private turnServos(dt: number) {
		const angles = this.sent;
		const follow = 1 - math.exp(-dt / mapping.servoLag);
		for (let i = 0; i < this.held.size(); i++) this.held[i] += (angles[i] - this.held[i]) * follow;
	}

	/** Runs the check while it is due, and returns what it adds to each output's angle */
	check(dt: number, speed: number, air: number, low: boolean, maxAngle: number): readonly number[] | undefined {
		if (this.map) {
			this.mappedFor += dt;
			return;
		}
		const count = this.outputs.size();
		if (count === 0 || this.attempts >= mapping.attempts || speed < mapping.minSpeed) return;

		this.airborneFor += dt;
		if (this.airborneFor < (low && !this.mapper ? mapping.lowSeconds : mapping.afterSeconds)) return;

		if (!this.mapper) {
			const mapper = new SurfaceMapper(count);
			this.mapper = mapper;
			this.elapsed = 0;
			// at each step of the physics, as at 20 FPS a push lasts only three frames
			this.sampling = RunService.BindToSimulation((dt: number) => {
				mapper.add({ ...this.measure(), dt, angles: table.clone(this.held) });
				this.turnServos(dt);
			});
		}

		const turn = 2 * mapping.pushSeconds;
		const rounds = math.ceil(mapping.minSeconds / (count * turn));
		const at = this.elapsed;
		this.elapsed += math.min(dt, longestTick);
		if (at >= rounds * count * turn) {
			this.finish(speed, air, maxAngle);
			return;
		}

		const push = math.clamp((mapping.push * 100) / speed, mapping.minPush, mapping.maxPush);
		const active = math.floor(at / turn) % count;
		const way = at % turn < mapping.pushSeconds ? 1 : -1;
		return this.outputs.map((_, i) => (i === active ? push * way : 0));
	}

	/** Starts over when the plane is no longer the one that was mapped, such as with a wing gone */
	weigh(mass: number) {
		if (math.abs(mass - this.mass) <= this.mass * mapping.massChange) return;

		this.mass = mass;
		this.attempts = 0;
		this.forget();
	}

	private forget() {
		this.map = undefined;
		this.stopSampling();
		this.airborneFor = 0;
		this.lostFor = 0;
		this.pitchTrim = 0;
		this.rollTrim = 0;
	}

	/** Whether the plane steers by what a check found and has got used to it, or no more checks are coming */
	isSettled(): boolean {
		return this.map ? this.mappedFor > 1 : this.outputs.isEmpty() || this.attempts >= mapping.attempts;
	}

	/** Drops an unfinished check, such as when the plane touches down */
	cancel() {
		this.stopSampling();
		this.airborneFor = 0;
	}

	stopSampling() {
		this.mapper = undefined;
		this.sampling?.Disconnect();
		this.sampling = undefined;
	}

	private finish(speed: number, air: number, maxAngle: number) {
		const map = this.mapper?.solve();
		this.stopSampling();
		this.attempts++;
		if (!map || map.explained < mapping.minExplained) return;

		// what the surfaces can do together about each axis, against what holds the plane from turning
		const reach = (axis: 0 | 1) => map.effects[axis].reduce((sum, e) => sum + math.abs(e), 0) * maxAngle;
		this.air = air;
		if (reach(0) / this.holdOf(map, speed, air).pitch < mapping.minPitchRate) return;
		if (reach(1) / this.holdOf(map, speed, air).roll < mapping.minRollRate) return;

		this.map = map;
		this.mappedFor = 0;
	}

	/** Degrees per second the wings can bend the path upwards for as long as it takes; undefined until it is known */
	lift(air: number, maxAngle: number): number | undefined {
		const map = this.map;
		if (!map || map.lift < mapping.minLift) return;

		// the angle the surfaces can hold the wings at, against the wind turning the nose back into it
		const reach = map.effects[0].reduce((sum, e) => sum + math.abs(e), 0) * maxAngle;
		const holds = (reach * mapped.steadyShare) / math.max(map.stiffness[0], 0.01);
		const lift = map.lift * math.min(holds, mapped.steadyWind) + map.levelLift;
		return lift > 0 ? (lift * air) / this.air : undefined;
	}

	/** Degrees per second squared the surfaces have to give for each degree per second of steady turning */
	private holdOf(map: SurfaceMap, speed: number, air: number) {
		// simplified wings push in proportion to speed, and turn the wind's angle into more of it by speed again
		const damping = air / this.air;
		const wind = (damping * speed) / map.speed;
		const lift = math.max(map.lift, 0.2) * math.max(damping, 0.01);
		return {
			effect: wind,
			// at least half the damping: what this leaves out, the rest of the steering makes up for
			pitch: math.max(
				math.max(map.damping[0], 0.5) * damping + (map.stiffness[0] * wind) / lift,
				0.5 * math.max(map.damping[0], 0.5) * damping,
			),
			roll: math.max(map.damping[1], 0.5) * damping,
			yaw: math.max(map.stiffness[2] * wind, map.damping[2] * damping, 0),
		};
	}

	/**
	 * The angle of each output. The errors are in degrees, and `large` ones are meant to be; `turning` and `yawing` are the pitching and the yawing,
	 * in degrees per second, that the bank the plane holds takes, and `yawKeys` from -1 to 1
	 */
	steer(
		speed: number,
		air: number,
		windBelow: number,
		dt: number,
		errors: { readonly pitch: number; readonly roll: number; readonly yaw: number; readonly large: boolean },
		rates: FlightSample["rates"],
		turning: number,
		yawing: number,
		yawKeys: number,
		response: number,
		maxAngle: number,
	): readonly number[] | undefined {
		const map = this.map;
		// without air no surface does anything
		if (!map || air < 0.01) return;

		const lost =
			!errors.large && (math.abs(errors.pitch) > mapping.lostPitch || math.abs(errors.roll) > mapping.lostBank);
		this.lostFor = lost ? this.lostFor + dt : 0;
		if (this.lostFor > mapping.lostSeconds) {
			this.forget();
			return;
		}

		const hold = this.holdOf(map, speed, air);
		const rate = (off: number, gain: number, most: number) => math.clamp(off * gain * response, -most, most);
		const pitchRate = math.clamp(
			rate(errors.pitch, mapped.pitch, mapped.maxPitchRate) + turning,
			(-mapped.maxWind - windBelow) * mapped.windRate,
			(mapped.maxWind - windBelow) * mapped.windRate,
		);
		const rollRate = rate(errors.roll, mapped.roll, mapped.maxRollRate);
		const push = math.min(mapped.push, mapped.pushLag / (mapped.servoLag + 2 * dt));
		const pitchShort = pitchRate - rates[0];
		const rollShort = rollRate - rates[1];

		const effects = map.effects.map((axis) => axis.map((e) => e * hold.effect)) as unknown as SurfaceMap["effects"];
		const reach = effects.map((axis) => axis.reduce((sum, e) => sum + math.abs(e), 0) * maxAngle);
		const angles = SurfaceMapping.anglesFor(effects, [
			pitchRate * hold.pitch + pitchShort * push + this.pitchTrim,
			rollRate * hold.roll + rollShort * push + this.rollTrim,
			math.clamp(
				math.clamp(errors.yaw * mapped.yaw, -mapped.maxYaw, mapped.maxYaw) * hold.yaw +
					(yawing - rates[2]) * mapped.yawDamping,
				-reach[2] * mapped.yawShare,
				reach[2] * mapped.yawShare,
			) +
				yawKeys * mapped.yawKeys * reach[2],
		]);

		const most = angles.reduce((max, a) => math.max(max, math.abs(a)), 0);
		if (most > maxAngle) return angles.map((a) => (a * maxAngle) / most);

		// not while a surface is at its limit: that would only wind it up
		const wound = (trim: number, short: number, axis: 0 | 1) =>
			math.clamp(trim + short * mapped.pushRate * dt, -reach[axis] / 2, reach[axis] / 2);
		this.pitchTrim = wound(this.pitchTrim, pitchShort, 0);
		this.rollTrim = wound(this.rollTrim, rollShort, 1);
		return angles;
	}
}

/** What tells a plane shaking itself apart from one steering */
const shaking = {
	swing: 12, // degrees per second of pitching or rolling a swing has to reach to one side, then the other, to count
	// that many swings within so many seconds are a shake
	swings: 3,
	seconds: 2,
	// share of the speed kept when it shakes, and the seconds it has to calm down before it is slowed again
	slower: 0.8,
	recovery: 5,
	// studs per second gained each second until then, and how far behind the plane may be for that
	rise: 30,
	behind: 30,
} as const;
/**
 * Finds the fastest a plane flies without shaking: it speeds up little by little, as far past that a plane tumbles within
 * a second, and a little slower at the first shake
 */
class SteadySpeed {
	private readonly sides: [pitch: number, roll: number] = [0, 0];
	private readonly swings: [pitch: number[], roll: number[]] = [[], []];
	private now = 0;
	private calmSince = 0;
	private recoverUntil = 0;
	private fastest = math.huge;
	private held?: number;

	/** Looks for a shake, but only while the plane steers as it is going to */
	watch(rates: PlaneMotion["rates"], speed: number, dt: number) {
		this.now += dt;
		if (this.now - this.calmSince > shaking.seconds) this.recoverUntil = 0;
		for (const axis of [0, 1] as const) {
			const side = math.abs(rates[axis]) < shaking.swing ? 0 : math.sign(rates[axis]);
			if (side === 0 || side === this.sides[axis]) continue;
			this.sides[axis] = side;

			const swings = this.swings[axis];
			swings.push(this.now);
			while (swings[0] < this.now - shaking.seconds) swings.shift();
			if (swings.size() < shaking.swings) continue;

			this.calmSince = this.now;
			swings.clear();
			// one shake goes on while the plane slows down, and only one that will not end asks for less again
			if (this.now < this.recoverUntil) continue;
			this.recoverUntil = this.now + shaking.recovery;

			this.fastest = math.min(this.fastest, speed * shaking.slower);
		}
	}

	/** The speed to hold now, from `start` up. @param settled Whether the plane steers as it is going to */
	next(start: number, speed: number, settled: boolean, dt: number): number {
		const held = this.held ?? math.max(start, speed);
		const canRise = settled && speed > held - shaking.behind && this.now - this.calmSince > shaking.seconds;
		this.held = math.min(canRise ? held + shaking.rise * dt : held, this.fastest);
		return this.held;
	}
	/** Starts from the plane's speed again the next time */
	release() {
		this.held = undefined;
	}
}

/** The Pitch and Roll keys, which take over from the camera while held */
const manual = {
	// degrees off that a key held in full passes for
	pitch: 20,
	roll: 45,
	returnSeconds: 1.5, // after a release until the steering follows the camera in full again
} as const;
/** Hands an axis to its keys at once, and back to the automatic steering bit by bit once they are released */
class ManualAxis {
	private share = 0;

	/** @param key -1 to 1 */
	update(key: number, dt: number) {
		this.share = key !== 0 ? 1 : math.max(0, this.share - dt / manual.returnSeconds);
	}

	/** How much of the axis the keys have, from 0 to 1 */
	held(): number {
		return this.share;
	}

	/** The degrees off to steer by */
	blend(automatic: number, asked: number): number {
		return automatic * (1 - this.share) + asked * this.share;
	}
}

/** Turning back over the top, an Immelmann: half a loop, then a roll upright */
const overTop = {
	// degrees the camera looks to the side of the nose and above the horizon, from which it starts
	behind: 130,
	up: 20,
	// times the slowest speed held that it starts at, and under which it gives up while the nose is not past the vertical
	startSpeed: 1.8,
	leastSpeed: 1.1,
	level: 15, // degrees of bank to start pulling within, and to be upright within
	rollFrom: 25, // degrees the nose is above the horizon on its way down, from which it rolls
	byHandFrom: 50, // degrees the nose is off the horizon from which the Pitch keys keep the wings as they are
} as const;
class OverTop {
	private phase: "none" | "levelling" | "pulling" | "rolling" = "none";
	private byHand = false;
	private gaveUp = false;
	private course = Vector3.zero;

	/** @param keys Whether a Pitch or Roll key is held, and `speed` in times the slowest held */
	update(
		pivot: CFrame,
		bank: number,
		look: Vector3,
		pitchKey: boolean,
		keys: boolean,
		ready: boolean,
		speed: number,
	) {
		const nose = pivot.LookVector;
		const raised = math.deg(math.asin(nose.Y));
		const isUpright = pivot.UpVector.Y > 0;
		this.byHand = pitchKey && (this.byHand || !isUpright || math.abs(raised) > overTop.byHandFrom);
		if (keys || !ready) {
			this.phase = "none";
			return;
		}

		const wanted =
			math.deg(math.asin(look.Y)) > overTop.up &&
			math.deg(new Vector3(look.X, 0, look.Z).Angle(new Vector3(nose.X, 0, nose.Z))) > overTop.behind;
		if (this.phase === "none") {
			if (!wanted) this.gaveUp = false;
			else if (!this.gaveUp && isUpright && speed > overTop.startSpeed) this.phase = "levelling";
			return;
		}

		if (this.phase === "levelling" || (this.phase === "pulling" && isUpright)) {
			if (speed < overTop.leastSpeed) this.gaveUp = true;
			// near the vertical the nose has no heading to compare
			if (this.gaveUp || (!wanted && raised < 70)) {
				this.phase = "none";
				return;
			}
		}
		if (this.phase === "levelling" && math.abs(bank) < overTop.level) this.phase = "pulling";
		if (this.phase === "pulling" && !isUpright && raised < overTop.rollFrom) {
			this.phase = "rolling";
			this.course = new Vector3(nose.X, 0, nose.Z).Unit;
		}
		if (this.phase === "rolling" && math.abs(bank) < overTop.level) this.phase = "none";
	}

	isActive() {
		return this.phase !== "none";
	}
	isPulling() {
		return this.phase === "pulling";
	}
	/** The way to fly in place of the camera's while it rolls upright */
	aim(): Vector3 | undefined {
		return this.phase === "rolling" ? this.course : undefined;
	}
	/** Whether the wings stay as they are, as past the vertical levelling them would roll the plane around */
	keepsWings() {
		return this.byHand || this.phase === "pulling";
	}
	/** Whether the nose and the wings are meant to be far off where they end up */
	isTurningOver() {
		return this.byHand || this.phase === "pulling" || this.phase === "rolling";
	}
}

/** Blocks a wire is followed through from the controller to a servo, such as a multiplication by -1 */
const maxWireHops = 4;
/**
 * What the surfaces of the tutorial plane, which the gains were tuned on, turn it by: the angular acceleration about
 * each axis per radian of deflection and stud per second, over the force one square stud of wing gives
 */
const tunedResponse: AxisValues = { pitch: 0.0313, roll: 0.0751, yaw: 0.0141 };
/** The most the gains are raised or lowered for a craft that turns less or more readily than that */
const maxGainScale = 4;

type CraftResponse = {
	// how readily the surfaces wired to the controller turn the craft, in the units of tunedResponse
	readonly response: AxisValues;
	// the outputs whose surfaces, wired to them directly, turn the craft the wrong way
	readonly reversed: ReadonlySet<SurfaceOutput>;
};
type DrivenHinge = {
	readonly from: SurfaceOutput;
	readonly direct: boolean; // no other block stands between the output and the hinge
};
/** The hinges the controller's outputs are wired to, also through other blocks */
const drivenHinges = (controller: BlockModel): ReadonlyMap<HingeConstraint, DrivenHinge> => {
	const blocks = (controller.Parent?.GetChildren() ?? []) as BlockModel[];

	// the blocks each block's outputs are wired to, and by which output
	const wiredTo = new Map<BlockUuid, { readonly block: BlockModel; readonly output: string }[]>();
	for (const block of blocks) {
		for (const [, input] of pairs(BlockManager.manager.config.get(block) ?? {})) {
			if (input.type !== "wire") continue;

			const { blockUuid, connectionName } = input.config;
			wiredTo.getOrSet(blockUuid, () => []).push({ block, output: connectionName });
		}
	}

	const hinges = new Map<HingeConstraint, DrivenHinge>();
	const follow = (uuid: BlockUuid, hops: number, origin?: SurfaceOutput) => {
		if (hops > maxWireHops) return;

		for (const { block, output } of wiredTo.get(uuid) ?? []) {
			const from = origin ?? (output in surfaceOutputs ? (output as SurfaceOutput) : undefined);
			if (!from) continue;

			const hinge = block.FindFirstChildWhichIsA("HingeConstraint", true);
			if (hinge) hinges.set(hinge, { from, direct: hops === 1 });
			else follow(BlockManager.manager.uuid.get(block), hops + 1, from);
		}
	};
	follow(BlockManager.manager.uuid.get(controller), 1);
	return hinges;
};

/** `turns` is how far each hinge was seen to turn per degree of its output; without it, one wired directly is taken as 1 */
const measureResponse = (
	controller: BlockModel,
	blocks: ReadonlySet<BlockModel>,
	hinges: ReadonlyMap<HingeConstraint, DrivenHinge>,
	turns: ReadonlyMap<HingeConstraint, number>,
): CraftResponse | undefined => {
	const root = controller.PrimaryPart?.AssemblyRootPart;
	if (!root || blocks.isEmpty() || hinges.isEmpty()) return;

	let mass = 0;
	let moment = Vector3.zero;
	const parts: { readonly mass: number; readonly position: Vector3; readonly own: number }[] = [];
	const add = ({ Mass, Position }: BasePart, size: Vector3) => {
		// a box's inertia about its own centre, averaged over the axes
		parts.push({ mass: Mass, position: Position, own: size.Dot(size) / 18 });
		mass += Mass;
		moment = moment.add(Position.mul(Mass));
	};
	for (const block of blocks) {
		for (const part of block.GetDescendants()) {
			if (!part.IsA("BasePart") || (part.Massless && part.AssemblyRootPart !== part)) continue;

			add(part, part.Size);
		}
	}
	for (const [union, merged] of BuildingManager.merged) {
		if (blocks.has(merged.blocks[0])) add(merged.weight, union.Size);
	}
	const center = moment.div(mass);

	const { LookVector: forward, RightVector: right, UpVector: up } = controller.GetPivot();
	// a turn about each by the right-hand rule is nose up, right wing down and nose right
	const axes: { readonly [k in Axis]: Vector3 } = { pitch: right, roll: forward, yaw: up.mul(-1) };
	const torque = { pitch: 0, roll: 0, yaw: 0 };
	/** What an angle of the output turns the craft by in all, positive the way the output means to */
	const turned = new Map<SurfaceOutput, number>();
	for (const [hinge, { from, direct }] of hinges) {
		const { axis, sign } = surfaceOutputs[from];
		const { Attachment0: a, Attachment1: b } = hinge;
		if (!a || !b) continue;

		const moving = [a.Parent as BasePart, b.Parent as BasePart].find(
			(part) => part.AssemblyRootPart !== root || part.Name === "WingSurface",
		);
		if (!moving) continue;

		for (const part of [moving, ...moving.GetConnectedParts(true).filter((p) => p !== moving)]) {
			if (part.Name !== "WingSurface") continue;

			const { normal, area } = WingGeometry.face(part);
			// the air a deflection of one radian puts against the face, at one stud per second; the hinge turns b about a
			const met = forward.Dot(a.WorldAxis.Cross(normal)) * area * (moving === b.Parent ? 1 : -1);
			const push = -part.Position.sub(center).Cross(normal).Dot(axes[axis]) * met;
			torque[axis] += math.abs(push);
			const seen = turns.get(hinge) ?? (direct ? 1 : undefined);
			if (seen !== undefined) turned.set(from, (turned.get(from) ?? 0) + push * sign * seen);
		}
	}

	const inertia = (axis: Vector3) => {
		let total = 0;
		for (const { mass, position, own } of parts) {
			const offset = position.sub(center);
			total += mass * (offset.Dot(offset) - offset.Dot(axis) ** 2 + own);
		}
		return total;
	};
	const reversed = new Set<SurfaceOutput>();
	for (const [output, by] of turned) if (by < 0) reversed.add(output);

	return {
		response: {
			pitch: torque.pitch / inertia(axes.pitch),
			roll: torque.roll / inertia(axes.roll),
			yaw: torque.yaw / inertia(axes.yaw),
		},
		reversed,
	};
};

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

	/** @param pace How fast the trim builds, 1 being as usual and 0 not at all; undefined lets go of it bit by bit */
	update(offset: number, rate: number, dt: number, authority: number, max: number, pace: number | undefined): number {
		const output = this.integral + authority * (this.p * offset - this.d * rate);

		if (pace === undefined) {
			this.integral *= math.exp(-dt / trimUnwind);
		} else if (math.abs(output) < max || math.sign(output) !== math.sign(offset)) {
			// not while the surface is already at its limit the way the offset pushes: that would only wind it up
			this.integral = math.clamp(this.integral + pace * authority * this.i * offset * dt, -max / 2, max / 2);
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

		// physics settings are locked during a ride, so the mode read at the start holds for all of it
		const physics = playerData?.config.get().environment.physics;
		const simplified = physics?.simplified_aerodynamics ?? true;
		const airDensity = physics?.airDensityMultiplier ?? 1;
		const {
			authorityPower,
			pitchAuthorityPower,
			pitchDamping,
			pathTrimRate,
			maxBank,
			maxTurnBank,
			maxDiveBank,
			takeoffPull,
			takeoffRotate,
			takeoffFullThrottle,
		} = tunings[simplified ? "simplified" : "realistic"];

		let maxAngle = 30;
		this.onkFirstInputs(["maxAngle"], (inputs) => (maxAngle = inputs.maxAngle));
		let fullAuthoritySpeed = fullSpeed;
		this.onkFirstInputs(["response"], (inputs) => (fullAuthoritySpeed = (fullSpeed * inputs.response) / 100));
		let topSpeed = definition.input.topSpeed.types.number.config;
		this.onkFirstInputs(["topSpeed"], (inputs) => (topSpeed = inputs.topSpeed));

		const throttle = this.initializeInputCache("throttleInput");
		const yaw = this.initializeInputCache("yawInput");
		const pitchKeys = this.initializeInputCache("pitchInput");
		const rollKeys = this.initializeInputCache("rollInput");
		const manualPitch = new ManualAxis();
		const manualRoll = new ManualAxis();
		const back = new OverTop();
		let slowestSeen = math.huge;
		this.unsetOutputsOnDisable();

		if (!RunService.IsClient()) return;

		const clamp = (angle: number) => math.clamp(angle, -maxAngle, maxAngle);
		const pitchPid = new SurfacePid(pullGain, trimRate, pitchDamping);
		const rollPid = new SurfacePid(rollGain, rollTrimRate, dampingGain);
		const yawPid = new SurfacePid(yawGain, 0, dampingGain);
		const headingSide = new AimSide();
		const yawSide = new AimSide();

		const groundParams = new RaycastParams();
		const ignored: Instance[] = [];
		if (this.instance.Parent) ignored.push(this.instance.Parent);
		if (Players.LocalPlayer.Character) ignored.push(Players.LocalPlayer.Character);
		groundParams.ExcludeInstances = ignored;
		const groundDown = new Vector3(0, -groundProbe, 0);
		let restHeight: number | undefined;
		let restNose = 0;

		/** Studs down to where the wheels touch, here or a little further on, whichever is less */
		const heightToLand = (position: Vector3, velocity: Vector3): number | undefined => {
			const down = new Vector3(0, -landing.probe, 0);
			const ahead = new Vector3(velocity.X, 0, velocity.Z).mul(landing.secondsAhead);
			const here = Workspace.Raycast(position, down, groundParams);
			const further = Workspace.Raycast(position.add(ahead), down, groundParams);
			if (!here && !further) return;

			return math.min(here?.Distance ?? math.huge, further?.Distance ?? math.huge) - (restHeight ?? 0);
		};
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
		let throttleOutput = 0;
		let speedTrim = 0;
		let takeoffSpeed: number | undefined;
		let lastSpeed: number | undefined;
		let speedChange = 0;
		let flownFor = 0;
		let isComingDown = false;
		let parkedAt: number | undefined;
		const steadySpeed = new SteadySpeed();
		/** What the gains are multiplied by so that this craft turns as readily as the one they were tuned on */
		let gainScale: AxisValues | undefined;
		let steering: MappedSteering | undefined;
		this.onDisable(() => steering?.stopSampling());
		const measure = (): PlaneMotion => {
			const pivot = this.instance.GetPivot();
			const velocity = this.instance.PrimaryPart?.AssemblyLinearVelocity ?? Vector3.zero;
			const spin = this.instance.PrimaryPart?.AssemblyAngularVelocity ?? Vector3.zero;
			const wind = pivot.VectorToObjectSpace(velocity);
			return {
				rates: [
					math.deg(spin.Dot(pivot.RightVector)),
					math.deg(spin.Dot(pivot.LookVector)),
					math.deg(-spin.Dot(pivot.UpVector)),
				],
				windBelow: math.deg(math.atan2(-wind.Y, -wind.Z)),
				windRight: math.deg(math.atan2(wind.X, -wind.Z)),
				speed: velocity.Magnitude,
				weight: (math.deg(Workspace.Gravity) / math.max(velocity.Magnitude, 1)) * pivot.UpVector.Y,
			};
		};
		// found once, as the ride starts: getMachineBlocks throws once something that is no block is welded on, such as
		// whoever wears a Back Mount or a Synthesizer's line
		let blocks: ReadonlySet<BlockModel> | undefined;
		let hinges: ReadonlyMap<HingeConstraint, DrivenHinge> | undefined;
		let check: GroundCheck | undefined;
		let checking = true;
		let rollingFor = 0;
		let sent: readonly number[] = [];
		const measureCraft = (): AxisValues => {
			blocks ??= new Set(BuildingManager.getMachineBlocks(this.instance));
			hinges ??= drivenHinges(this.instance);
			const craft = measureResponse(this.instance, blocks, hinges, check?.turns ?? new Map());
			const response = craft?.response;
			if (craft) {
				this.reversed = craft.reversed;
			}
			const scale = (axis: Axis) => {
				const measured = response?.[axis] ?? 0;
				if (measured === 0) return 1;
				return math.clamp(tunedResponse[axis] / measured, 1 / maxGainScale, maxGainScale);
			};
			return { pitch: scale("pitch"), roll: scale("roll"), yaw: scale("yaw") };
		};
		let pathTrim = 0;

		/** The throttle that holds `target`, moving at most throttleRise or throttleFall per second */
		const holdSpeed = (target: number, speed: number, dt: number) => {
			const shortfall = target - speed;
			const asked = speedTrim + speedGain * shortfall;
			// not while the throttle is already at the end the shortfall pushes it to: that would only wind the trim up
			if ((shortfall > 0 && asked < 100) || (shortfall < 0 && asked > 0)) {
				speedTrim = math.clamp(speedTrim + speedTrimRate * shortfall * dt, 0, 100);
			}
			const wanted = math.clamp(asked, 0, 100);
			throttleOutput += math.clamp(wanted - throttleOutput, -throttleFall * dt, throttleRise * dt);
			return throttleOutput;
		};

		this.onTicc(({ dt }) => {
			const velocity = this.instance.PrimaryPart?.AssemblyLinearVelocity ?? Vector3.zero;
			const speed = velocity.Magnitude;
			gainScale ??= measureCraft();
			const follow = 1 - math.exp(-dt / smoothing);
			const throttleShare = (throttle.tryGet() ?? 0) / 100;
			let targetSpeed = math.min(throttleShare, 1) * topSpeed;

			if (!isInDriverSeat()) {
				pitchPid.update(0, 0, dt, 0, maxAngle, undefined);
				rollPid.update(0, 0, dt, 0, maxAngle, undefined);
				bankTrim *= math.exp(-dt / trimUnwind);
				roll -= roll * follow;
				pitch -= pitch * follow;
				yawAngle -= yawAngle * follow;
				flap -= flap * follow;
				this.setSurfaces(holdSpeed(targetSpeed, speed, dt), pitch, roll, yawAngle, flap);
				steering?.cancel();
				lastSpeed = undefined;
				return;
			}

			const view = PerspectiveService.cameraCFrame();
			const pivot = this.instance.GetPivot();
			const spin = this.instance.PrimaryPart?.AssemblyAngularVelocity ?? Vector3.zero;
			const air = simplified
				? WingLift.airAt(pivot.Position.Y, airDensity)
				: Physics.GetAirDensityModifierOnHeight(Physics.LocalHeight.fromGlobal(pivot.Position.Y), airDensity);
			// the speed near the ground at which surfaces do as much as they do here
			const felt = math.max(speed * (simplified ? air : math.sqrt(air)), 1);
			const authority = math.min(1, (fullAuthoritySpeed / felt) ** authorityPower);
			// pitch keeps more of its strength at speed than roll and yaw do, so the nose follows the aim first
			const pitchAuthority = math.min(1, (fullAuthoritySpeed / felt) ** pitchAuthorityPower);

			// 1 resting on the ground, fading to 0 as the plane climbs away from it
			const ground = Workspace.Raycast(pivot.Position, groundDown, groundParams);
			if (ground && restHeight === undefined && speed < 2) {
				restHeight = ground.Distance;
				restNose = math.deg(math.asin(pivot.LookVector.Y));
			}
			const onGround = ground ? math.clamp(1 - (ground.Distance - (restHeight ?? 0)) / takeoffFade, 0, 1) : 0;
			const flying = onGround === 0;
			if (flying) takeoffSpeed ??= speed;
			// positive bank is the right wing down, the same sense as the outputs
			const bank = math.deg(math.atan2(-pivot.RightVector.Y, pivot.UpVector.Y));
			const pitchKey = math.clamp((pitchKeys.tryGet() ?? 0) / 100, -1, 1);
			const rollKey = math.clamp((rollKeys.tryGet() ?? 0) / 100, -1, 1);
			back.update(
				pivot,
				bank,
				view?.LookVector ?? pivot.LookVector,
				pitchKey !== 0,
				pitchKey !== 0 || rollKey !== 0,
				// by the map only: without it the surfaces are held back too much to get over
				flying && simplified && steering !== undefined && steering.share() === 1,
				speed / slowestSeen,
			);
			const turningOver = back.isTurningOver();
			const aim =
				back.aim() ??
				(view
					? view.Position.add(view.LookVector.mul(aimDistance)).sub(pivot.Position).Unit
					: pivot.LookVector);

			const forward = aim.Dot(pivot.LookVector);
			const right = aim.Dot(pivot.RightVector);

			const bankRate = math.deg(spin.Dot(pivot.LookVector));
			const turnRate = math.deg(-spin.Dot(pivot.UpVector));

			// bank towards the aim's compass direction; the pull below then turns the plane through the bank
			const heading = new Vector3(pivot.LookVector.X, 0, pivot.LookVector.Z);
			const headingRight = new Vector3(-heading.Z, 0, heading.X);
			const headingError = headingSide.unwrap(math.deg(math.atan2(aim.Dot(headingRight), aim.Dot(heading))));
			// of the nose, as in a steep climb rolling also turns the plane about the vertical
			const headingRate = math.deg(
				spin.Cross(pivot.LookVector).Dot(headingRight) / math.max(heading.Dot(heading), 0.05),
			);
			const building = flying && !back.isActive() && !turningOver && speed > fullAuthoritySpeed;
			const calm = math.min(1, (readyTurn * speed) / math.max(Workspace.Gravity, 1));
			// the trim holds the bank a lopsided plane needs to fly straight; only near the aim, so a turn does not wind it up
			if (building && math.abs(headingError) < bankTrimWithin) {
				bankTrim = math.clamp(bankTrim + bankTrimRate * calm * headingError * dt, -maxBank / 2, maxBank / 2);
			} else if (!building) {
				bankTrim *= math.exp(-dt / trimUnwind);
			}
			// what gravity bends the path down by at one stud per second, so also the speed at which a lift of 1 carries it
			const fall = math.deg(Workspace.Gravity);
			const lift = steering?.lift(air, maxAngle);
			const slowest = lift === undefined ? undefined : fall / lift;
			const looked = math.deg(math.asin(aim.Y));
			if (flying) flownFor += dt;
			else if (speed < landing.stopped && flownFor > 0) {
				if (flownFor > landing.flownSeconds) parkedAt = throttleShare;
				flownFor = 0;
			}
			if (parkedAt !== undefined) {
				if (flying || throttleShare > parkedAt + 0.01) parkedAt = undefined;
				else parkedAt = math.min(parkedAt, throttleShare);
			}
			const slowestHeld =
				slowest === undefined ? (takeoffSpeed ?? 0) : math.max(slowest * speedMargin, leastSpeed);
			slowestSeen = slowestHeld;
			const wantsDown =
				slowest === undefined ? throttleShare < landing.throttle : targetSpeed < slowestHeld * landing.asked;
			const isLanding = flownFor > landing.flownSeconds && wantsDown;
			isComingDown =
				isLanding &&
				(isComingDown
					? looked < landing.goAround
					: looked < landing.maxLook && speed < slowestHeld * landing.flown);
			const landingHeight = isComingDown ? heightToLand(pivot.Position, velocity) : undefined;
			const takeoffHelp = isLanding ? 0 : onGround;
			const dive = math.clamp((-looked - diveFrom) / (diveAt - diveFrom), 0, 1);
			// it takes no lift to keep its height, so all of it can turn the plane
			const spare = 1 / math.max(1 - dive, 0.01);
			const perHeading = bankPerHeading + (diveBankPerHeading - bankPerHeading) * dive;
			const sharp = math.clamp((math.abs(headingError) - sharpFrom) / (sharpAt - sharpFrom), 0, 1);
			const steepest = steepestBank(
				landingHeight !== undefined
					? landing.maxBank
					: maxBank + math.max((maxDiveBank - maxBank) * dive, (maxTurnBank - maxBank) * sharp),
				slowest === undefined ? undefined : (speed / slowest) * spare,
			);
			// wings level on the ground, where banking only scrapes a wingtip
			const wantedBank =
				(1 - onGround) *
				math.clamp(
					bankTrim + calm * (perHeading * headingError - bankPerHeadingRate * headingRate),
					-steepest,
					steepest,
				);

			manualRoll.update(rollKey, dt);
			// the short way round from upside down
			const offBank = (((back.isActive() ? 0 : wantedBank) - bank + 540) % 360) - 180;
			const rollError = manualRoll.blend(back.keepsWings() ? 0 : offBank, rollKey * manual.roll);
			const rollTarget = rollPid.update(
				rollError,
				bankRate,
				dt,
				authority * gainScale.roll,
				maxAngle,
				building && manualRoll.held() === 0 ? 1 : undefined,
			);
			// the nose follows the aim's height above the horizon only, so the turn comes from the bank and stays wide
			if (dt > 0) {
				const change = (speed - (lastSpeed ?? speed)) / dt;
				speedChange += (change - speedChange) * (1 - math.exp(-dt / speedChangeSmoothing));
			}
			lastSpeed = speed;
			// lower while slow, as an engine too weak for the climb cannot win the speed back
			const highestAim =
				slowest === undefined || !flying
					? 90
					: slowestAim +
						(aimPerSpeed *
							((speed + math.min(speedChange, 0) * speedAhead) /
								math.max(slowest, leastSpeed / speedMargin) -
								1)) /
							(speedMargin - 1);
			let lifted = looked;
			if (landingHeight !== undefined) {
				const sink = math.clamp(
					landingHeight * landing.sinkPerStud,
					landing.minSink,
					math.clamp(speed * landing.maxSlope, landing.minSink, landing.maxSink),
				);
				const airflow = pivot.VectorToObjectSpace(velocity);
				// the path down, and over it the angle the wings need to fly it
				lifted =
					math.deg(math.atan2(-airflow.Y, -airflow.Z)) -
					math.deg(math.asin(math.min(sink / math.max(speed, 1), 1)));
			} else if (!isLanding) {
				lifted += aimLift * math.max(1 - math.abs(looked) / aimLiftWithin, 0);
			}
			const aimElevation = math.min(lifted, math.max(highestAim, slowestAim));
			if (flying && speed > 1) {
				const pathError = aimElevation - math.deg(math.asin(velocity.Unit.Y));
				pathTrim = math.clamp(pathTrim + pathTrimRate * pathError * dt, -pathTrimMax, pathTrimMax);
			} else {
				pathTrim *= math.exp(-dt / trimUnwind);
			}
			manualPitch.update(pitchKey, dt);
			const pitchError = manualPitch.blend(
				back.isPulling()
					? manual.pitch
					: // upside down, lifting the nose takes the elevators the other way
						(aimElevation + pathTrim - math.deg(math.asin(pivot.LookVector.Y))) *
							(back.isActive() ? math.cos(math.rad(bank)) : 1),
				pitchKey * manual.pitch,
			);
			const elevationRate = math.deg(turningOver ? spin.Dot(pivot.RightVector) : spin.Cross(pivot.LookVector).Y);
			// kept through dips to the ground: a nose-heavy plane needs it to climb away, and lost it on each one
			const isLow = ground !== undefined && velocity.Y < climbingAway && pitchError > 0 && !isLanding;
			const trimPace = onGround > standing ? 0 : isLow ? lowTrimPace : flying ? 1 : 0;
			const pitchAim = pitchPid.update(
				pitchError,
				elevationRate,
				dt,
				pitchAuthority * gainScale.pitch,
				maxAngle,
				speed > fullAuthoritySpeed && manualPitch.held() === 0 ? trimPace : undefined,
			);
			// the scaled-down pull cannot lift the nose at take-off speed, so the elevators are held up until airborne
			// the pull eases off as the nose comes up, as a fixed pull at the speed realistic wings lift off at flips the plane
			const rotated = math.deg(math.asin(pivot.LookVector.Y)) - restNose;
			const takeoffAim =
				takeoffPull * maxAngle * math.clamp(1 - rotated / takeoffRotate, 0, 1) - dampingGain * elevationRate;
			const grounded = takeoffHelp * (1 - manualPitch.held());
			const pitchTarget = clamp((1 - grounded) * pitchAim + grounded * takeoffAim);
			const sideslip = turningOver ? 0 : yawSide.unwrap(math.deg(math.atan2(right, forward)));
			const yawTarget = clamp(
				((yaw.tryGet() ?? 0) / 100) * maxAngle +
					yawPid.update(sideslip, turnRate, dt, authority * gainScale.yaw, maxAngle, undefined),
			);

			roll += (rollTarget - roll) * follow;
			pitch += (pitchTarget - pitch) * follow;
			yawAngle += (yawTarget - yawAngle) * follow;
			flap += (takeoffHelp * takeoffFlap * maxAngle - flap) * follow;

			steering ??= new MappedSteering(wiredOutputs(this.instance), measure);
			const outputs = steering.outputs;
			const own = this.surfaceAngles(pitch, roll, yawAngle, flap);
			let angles = outputs.map((output) => own[output]);
			// a landing keeps it until the wheels are about to touch
			if ((flying || (isLanding && onGround < standing)) && simplified) {
				const { rates, windBelow } = measure();
				steering.weigh(this.instance.PrimaryPart?.AssemblyMass ?? 0);
				const pushes = flying ? steering.check(dt, speed, air, ground !== undefined, maxAngle) : undefined;
				if (pushes) angles = angles.map((angle, i) => angle + pushes[i]);

				const spilled = math.min(steepest + bankSpill, 80);
				const banked = turningOver ? 0 : math.rad(math.clamp(bank, -spilled, spilled));
				const share = steering.share();
				const steered = steering.steer(
					speed,
					air,
					windBelow,
					dt,
					{
						pitch: pitchError,
						roll: rollError,
						yaw: sideslip * (1 - math.max(manualPitch.held(), manualRoll.held())),
						large: turningOver,
					},
					rates,
					math.deg(
						((Workspace.Gravity * heading.Magnitude) / math.max(speed, 1)) *
							math.tan(banked) *
							math.sin(banked),
					),
					math.deg(((Workspace.Gravity * heading.Magnitude) / math.max(speed, 1)) * math.sin(banked)),
					(yaw.tryGet() ?? 0) / 100,
					fullAuthoritySpeed / fullSpeed,
					maxAngle,
				);
				if (steered) {
					const last = sent;
					angles = angles.map((angle, i) => {
						const target = angle + (steered[i] - angle) * share;
						return last[i] + (target - last[i]) * follow;
					});
				}
			} else if (!flying) {
				steering.cancel();
				// a ride starts with a drop to the ground, which is not rolling
				const rolling = new Vector3(velocity.X, 0, velocity.Z).Magnitude;
				rollingFor = rolling > groundCheck.maxSpeed ? rollingFor + dt : 0;
				if (rollingFor > groundCheck.maxRolling) checking = false;
				if (checking && speed < groundCheck.maxSpeed) {
					check ??= new GroundCheck(outputs, hinges ?? drivenHinges(this.instance));
					const moves = check.step(dt);
					// from the middle, as steering towards the aim meanwhile would pass for a move
					if (moves) angles = [...moves];
					else {
						checking = false;
						// which way round only: wheels weigh more once a ride has started, and the gains were tuned before that
						measureCraft();
					}
				}
			}
			sent = angles;
			steering.hold(sent, dt);

			const settled = flying && (!simplified || steering.isSettled());
			if (settled) steadySpeed.watch([math.deg(spin.Dot(pivot.RightVector)), bankRate, 0], speed, dt);
			if (flying && throttleShare > 1) targetSpeed = steadySpeed.next(topSpeed, speed, settled, dt);
			else steadySpeed.release();
			// in the air, never slower than the wings carry the plane at, so cutting the throttle cannot stall it; until that
			// is known, the speed it left the ground at
			const groundSpeed =
				isLanding || parkedAt !== undefined
					? 0
					: takeoffFullThrottle && targetSpeed > 0
						? math.huge
						: targetSpeed;
			const wantedSpeed = landingHeight !== undefined ? 0 : targetSpeed;
			const heldSpeed = flying ? math.max(wantedSpeed, slowestHeld) : groundSpeed;
			// standing until the check on the ground is done
			this.output.throttle.set("number", holdSpeed(checking && !flying ? 0 : heldSpeed, speed, dt));
			const rest = new Map(outputs.map((output, i) => [output, angles[i]] as const));
			for (const [output, angle] of pairs(own)) this.output[output].set("number", rest.get(output) ?? angle);
		});
	}

	private reversed: ReadonlySet<SurfaceOutput> = new Set();
	private setSurfaces(throttle: number, pitch: number, roll: number, yaw: number, flap: number) {
		this.output.throttle.set("number", throttle);
		for (const [output, angle] of pairs(this.surfaceAngles(pitch, roll, yaw, flap))) {
			this.output[output].set("number", angle);
		}
	}

	private surfaceAngles(pitch: number, roll: number, yaw: number, flap: number): Record<SurfaceOutput, number> {
		// a mirrored servo turns the other way for the same angle: the ailerons must for roll and must not as flaps,
		// the elevators must not
		const angles: Record<SurfaceOutput, number> = {
			pitch,
			roll,
			yaw,
			leftAileron: roll + flap,
			rightAileron: roll - flap,
			leftElevator: -pitch,
			rightElevator: pitch,
			rudder: -yaw,
		};
		for (const output of this.reversed) angles[output] *= -1;
		return angles;
	}
}

const page = BlockCreation.page(
	(article) => {
		article.addPage("Steering");
		article.addHeader("Steering with the camera");
		article.addBody(
			`Place the block with its arrow pointing to the nose. In ride mode, while you sit in the plane's driver seat, it steers the plane toward the point ${aimDistance} studs ahead of your camera, in the middle of your view.`,
		);
		article.addBody(
			`To turn, it tilts the wings toward where you look, up to ${tunings.simplified.maxBank}° (${tunings.realistic.maxBank}° with realistic aerodynamics), and less when the wings have little lift to spare. In a sharp turn it is up to ${tunings.simplified.maxTurnBank}°. In a steep dive, it is up to ${tunings.simplified.maxDiveBank}°. This tilt is called bank. The bank makes the plane turn in a wide curve, while the nose keeps the height you aim at, or up to ${aimLift}° over it, so you can look slightly down on the plane without sinking. The <b>Yaw</b> keys add rudder on top of that. If you look behind the plane, it keeps turning the way it started.`,
		);
		article.addBody(
			`Look behind the plane and more than ${overTop.up}° up, and it turns back over the top: half a loop, then it rolls upright. It needs plenty of speed, the check in the air to be done, and simplified aerodynamics. A pitch or roll key stops it.`,
		);
		article.addBody(
			"<b>Pitch</b>, <b>Roll</b> and <b>Yaw</b> output control surface angles in degrees, never past <b>Max Deflection</b>. They change smoothly. The <b>Throttle</b> output, from 0 to 100, is meant for your engines. The block sets it to hold the speed you ask for.",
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

		article.addPage("Flying by hand");
		article.addHeader("Taking over");
		article.addBody(
			"<b>W</b> lowers the nose and <b>S</b> lifts it, <b>A</b> and <b>D</b> roll left and right, and <b>Q</b> and <b>E</b> turn the nose left and right. While you hold a pitch or roll key, that part of the steering no longer follows the camera.",
		);
		article.addBody(
			`Once you let go, it returns to following the camera little by little, over ${manual.returnSeconds} seconds. <b>Throttle</b> is on <b>Shift</b> and <b>Ctrl</b>: keep holding <b>Shift</b> past 100% to go as fast as the plane can.`,
		);
		article.addBody(
			"Holding <b>S</b> past the vertical loops the plane: the wings stay as they are until you let go, and then the camera steers again.",
		);
		article.addBody(
			"With a gamepad, set <b>Throttle</b>, <b>Pitch</b>, <b>Roll</b> and <b>Yaw</b> to its buttons with the Configuring tool.",
		);

		article.addPage("Finding the surfaces");
		article.addHeader("On the ground");
		article.addBody(
			"When a ride starts and you sit in the driver seat, the block moves each surface in turn, to see which way it goes. An output that turns the plane the wrong way is reversed, even through a few logic blocks. The engines wait until it is done, a second or two.",
		);
		article.addHeader("In the air");
		article.addBody(
			"With simplified aerodynamics, after take-off it gives each output a few small pushes for 2 to 5 seconds, and measures how much each one pitches, rolls and yaws the plane. From then on it uses every surface for what it does best, whatever output you wired it to.",
		);
		article.addBody(
			`Until then, with realistic aerodynamics, and if the plane shook too much to tell, it works from the size and place of your wings: a plane that turns easily gets smaller surface angles, and a heavy one larger, up to ${maxGainScale} times either way. Use <b>Response</b> to adjust the result.`,
		);

		article.addPage("Speed");
		article.addHeader("Response");
		article.addBody(
			`At <b>Response</b> 100%, the surfaces steer at full strength up to ${fullSpeed} studs per second. <b>Response</b> scales that speed, so at 200% it is ${fullSpeed * 2} studs per second. Above that speed, steering gets gentler as you go faster.`,
		);
		article.addBody(
			"Above that speed, in the air, the block also slowly adds a small extra angle to the elevators and ailerons to keep the plane on the aim. This extra angle is called trim. It is at most half of <b>Max Deflection</b>. It slowly goes back to zero when the plane is slower, on the ground, or has no driver.",
		);
		article.addBody(
			`When the heading is also within ${bankTrimWithin}° of the aim, the block adds trim to the bank too, up to half the most it banks, so the plane flies straight.`,
		);

		article.addPage("Take-off and throttle");
		article.addHeader("Take-off");
		article.addBody(
			`On the ground, the ailerons tilt down by ${takeoffFlap * 100}% of <b>Max Deflection</b> and the elevators lift the nose by up to ${tunings.simplified.takeoffPull * 100}%, easing off as it rises ${tunings.simplified.takeoffRotate}° (${tunings.realistic.takeoffRotate}° with realistic aerodynamics), with the wings held level. Both fade out over the first ${takeoffFade} studs of height.`,
		);
		article.addHeader("Landing");
		article.addBody(
			`After a flight, asking for hardly more than the slowest speed your plane can fly at means you want to land: the block stops helping it to stay up. Once it has slowed to about that speed, within ${landing.probe} studs of the ground, it comes down gently by itself with the wings almost level, and turns the engines off just before the wheels touch. Look more than ${landing.goAround}° up, or add <b>Throttle</b>, to fly on.`,
		);
		article.addHeader("Holding speed");
		article.addBody(
			"The <b>Throttle</b> input is the speed to hold, as a share of <b>Top Speed</b>. Over 100%, the engines give all they have, and the plane flies as fast as it can without shaking. The block raises the <b>Throttle</b> output when the plane is slower than that and lowers it when faster, gradually, so the engines never jump straight to full power.",
		);
		article.addBody(
			`Once in the air, it never holds less than the speed the plane left the ground at, so lowering the throttle cannot slow it into a stall. When the check in the air is done, it uses the slowest speed your wings can carry the plane at instead, plus ${math.round((speedMargin - 1) * 100)}%. Slower than that, it lowers the nose to gain speed. It raises the output by at most ${throttleRise}% per second.`,
		);
		article.addBody(
			"With realistic aerodynamics, a plane can need close to its top speed to leave the ground, so on the ground the block gives full throttle whenever <b>Throttle</b> is above 0.",
		);
	},
	{ related: ["vehicleseat", "servomotorblock"] },
);

export const FlightControllerBlock = {
	...BlockCreation.defaults,
	id: "flightcontroller",
	displayName: "Flight Controller",
	description: "An all-in-one solution to flying your plane",
	search: {
		partialAliases: ["plane", "fly", "aio", "autopilot"],
	},
	logic: { definition, ctor: Logic },
	page,
} as const satisfies BlockBuilder;
