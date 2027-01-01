import { AssetService, Players, ReplicatedStorage, RunService, Workspace } from "@rbxts/services";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockLimits } from "shared/blocks/BlockLimits";
import { leash } from "shared/blocks/blocks/ParachuteBlock";
import { PublicEffects } from "shared/blocks/PublicEffects";
import { Colors } from "shared/Colors";
import { GameEnvironment } from "shared/data/GameEnvironment";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: ["deploy", "steer", "brake", "dive", "canopySize", "canopyColor", "canopyImage"],
	input: {
		deploy: {
			displayName: "Deploy",
			types: {
				bool: {
					config: false,
					control: {
						config: {
							enabled: true,
							key: "P",
							reversed: false,
							switch: false,
						},
						canBeReversed: true,
						canBeSwitch: false,
					},
				},
			},
		},
		steer: {
			displayName: "Steer",
			tooltip: "-1 turns left, 1 turns right",
			types: {
				number: {
					config: 0,
					clamp: { showAsSlider: true, min: -1, max: 1 },
					control: {
						config: {
							enabled: true,
							startValue: 0,
							mode: {
								type: "instant",
								instant: { mode: "onRelease" },
								smooth: { speed: 2, mode: "stopOnRelease" },
							},
							keys: [
								{ key: "A", value: -1 },
								{ key: "D", value: 1 },
							],
						},
					},
				},
			},
		},
		brake: {
			displayName: "Brake",
			tooltip: "Pulls both sides down: slower and with less sink, for a landing flare",
			types: {
				number: {
					config: 0,
					clamp: { showAsSlider: true, min: 0, max: 1 },
					control: {
						config: {
							enabled: true,
							startValue: 0,
							mode: {
								type: "instant",
								instant: { mode: "onRelease" },
								smooth: { speed: 2, mode: "stopOnRelease" },
							},
							keys: [{ key: "S", value: 1 }],
						},
					},
				},
			},
		},
		dive: {
			displayName: "Dive",
			tooltip: "Pitches the wing down: faster and with more sink",
			types: {
				number: {
					config: 0,
					clamp: { showAsSlider: true, min: 0, max: 1 },
					control: {
						config: {
							enabled: true,
							startValue: 0,
							mode: {
								type: "instant",
								instant: { mode: "onRelease" },
								smooth: { speed: 2, mode: "stopOnRelease" },
							},
							keys: [{ key: "W", value: 1 }],
						},
					},
				},
			},
		},
		canopySize: {
			displayName: "Canopy Size",
			tooltip: "The canopy's span. A larger one has more lift and more drag",
			unit: "studs",
			types: { number: { config: 24, clamp: { showAsSlider: true, min: 8, max: 32 } } },
			connectorHidden: true,
		},
		canopyColor: {
			displayName: "Canopy Color",
			types: { color: { config: Colors.white } },
			connectorHidden: true,
		},
		canopyImage: {
			displayName: "Canopy Image",
			tooltip: "Image ID to cover the canopy, in place of Canopy Color. Empty for none",
			types: { string: { config: "", imageId: true } },
			connectorHidden: true,
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type GliderModel = BlockModel & {
	Pack: BasePart;
	Bag: BasePart; // the canopy unfolds out of it
};

const template = () => ReplicatedStorage.Assets.Effects.GliderCanopy;

// the canopy mesh, measured in Studio: the lines meet at this fraction of its size from its centre, the chord runs
// along X and the canopy opens along +Y
const meetFraction = new Vector3(-0.3 / 8.74, -0.5, 0);

// from the parachute2 import, where the bag mesh is 5 x 10 x 8.42 and the canopy hangs from it: the lines keep their
// spread at that scale to the bag, and meet at this fraction of the bag's size from the bag's centre
const bagMeshHeight = 10;
const bagMeet = new Vector3(0.779 / 5, 2.599 / 10, -0.309 / 8.4189);
// the cell openings, the leading edge, are on the mesh's -X side
const chordForward = -1;

// fixme: tuning values, set to taste
// the glide the rated mass trims to under a default-size canopy in ground-level air, in studs/s; lift and drag grow with
// the square of the airspeed and with the canopy's area, so a heavier machine flies the same path faster
const cruiseSpeed = 60;
const cruiseSink = 12;
const brakedSpeed = 48;
const brakedSink = 9;
const diveSpeed = 80;
const diveSink = 24;
const ratedMass = 20;
const glideResponse = 2; // per second, how fast the machine settles back onto its glide
const surplusLift = 0.3; // studs/s of climb for each stud/s flown faster than the glide
const maxGlideAirspeed = 300; // studs/s, for a load far too heavy for the canopy or the air
// the wing turns the machine as a bank this far turns it, times the steer and the authority below; the turn grows with
// the steer rather than the bank angle, whose tangent turns the other way past 90°
const maxBank = math.rad(30);
// how far Steer, Brake and Dive move the wing at full input, and how fast the wing follows them, per second
const controlAuthority = 10 / 3;
const controlResponse = 6;
const maxYawLead = math.rad(30); // the furthest the heading runs ahead of where the canopy faces
const minTurnSpeed = 5; // studs/s; slower, the yaw a bank gives is held at this speed's
const weathervane = 0.3; // per stud/s of horizontal airspeed, how fast the heading swings into the airflow
const openSeconds = 1.5;
const packedFraction = 0.15; // packed size over open size
const upSmoothing = 4; // per second, how fast the canopy swings to where it pulls
// the bag hangs from the lines: it is turned to the canopy's frame with up to the machine's weight acting at this many
// studs, and settles at this rate
const uprightLever = 4;
const uprightResponsiveness = 10;
const detachedSeconds = 6; // a cut-away canopy drifts this long, fading, before it is removed
// another player's canopy is placed from its owner's sends
const poseInterval = 1 / 15;
const poseSmoothing = 15; // per second
// the wing's balls, five along each edge: they carry the lift to the lines, and the mesh bends to follow them
const ballsPerEdge = 5;
const ballCount = ballsPerEdge * 2;
const ballFraction = 0.03; // of the span
const ballMassPerStud = 0.04; // per stud of span
const ballLoadFraction = 0.02; // of the load's mass, per ball, so a heavy load still gets stiff lines
// the lines are springs scaled to the load, as the Parachute's are
const lineStretch = 0.02; // of the line length, under the load's own weight
const maxLineLoad = 10; // times the load's own weight, shared across the lines
const slowestStepRate = 60; // Hz; Adaptive stepping may run an assembly this slowly
// the air holds the wing open, as the Parachute's canopy: each ball is pushed out from the wing's centre, along the wing,
// as far as the ropes between the balls let it
const inflation = 0.5; // outward push, as a fraction of the ball's share of the lift
const holdOpenAcceleration = 30; // studs/s², outward on each ball besides
const maxLineReach = 1.5; // times a ball's line; a ball past it is held there
const ejectSpeed = 20; // studs/s, up out of the bag

/*
 * The canopy mesh folded into the bag: its chord wrapped round the bag's cross-section, its span up the bag's height
 * and gathered in at its very ends, and its lines, which hang below it, drawn inside. A point comes out within a unit box,
 * which the bag sizes.
 */
const foldPoint = (open: Vector3, low: Vector3, high: Vector3) => {
	const chord = (open.X - low.X) / (high.X - low.X);
	const span = (open.Z - low.Z) / (high.Z - low.Z);
	// the lines meet at the bottom of the mesh and the canopy's tips come down to its middle
	const outward = math.clamp((open.Y - low.Y) / -low.Y, 0, 1);

	// a rounded box: a superellipse of exponent 4
	// a little past a full turn, so the leading and trailing edges overlap instead of leaving a slit
	const angle = 2.15 * math.pi * chord;
	const c = math.cos(angle);
	const s = math.sin(angle);
	// full width but for the last twelfth at each end, which closes it
	const gather = math.min(math.sin(math.pi * span) * 4, 1) ** 0.5;
	const reach = gather * (0.3 + 0.7 * outward) * 0.5;
	return new Vector3(
		math.sign(s) * math.abs(s) ** 0.5 * reach,
		span - 0.5,
		math.sign(c) * math.abs(c) ** 0.5 * reach,
	);
};

interface Wing {
	readonly model: Model;
	readonly balls: readonly BasePart[];
	readonly forces: readonly VectorForce[];
	readonly lines: readonly {
		readonly spring: SpringConstraint;
		readonly hook: Attachment;
		readonly length: number;
	}[];
	readonly ropes: readonly { readonly rope: RopeConstraint; readonly length: number }[];
	readonly ballMass: number;
	opening: boolean;
}

interface Glider {
	readonly canopy: MeshPart;
	readonly openSize: Vector3;
	readonly scale: number; // studs per unit of the canopy mesh
	readonly area: number; // over a default-size canopy's
	// the balls in the open canopy, mesh units, and their mean
	readonly rests: readonly Vector3[];
	readonly restCenter: Vector3;
	readonly balls: Vector3[]; // world space, this frame
	// unfolding from the bag and bent by the balls: the canopy's vertices, open as modelled and as folded in the bag
	unfold?: Unfold;
	unfolded: boolean;
	readonly remote: boolean;
	heading: Vector3; // horizontal, unit
	up: Vector3; // along the lines, unit
	opened: number; // 0 to 1, before easing
	// as the inputs give them; the wing eases toward them
	steer: number;
	brake: number;
	dive: number;
	readonly applied: { steer: number; brake: number; dive: number };
	wing?: Wing;
	upright?: AlignOrientation;
	hook?: Attachment;
	// another player's: the balls in the pack's space, as drawn and as last received
	readonly shown: Vector3[];
	target?: readonly Vector3[];
	sinceSent: number;
	// cut away: drifting from where it was let go
	drift?: { velocity: Vector3; age: number };
}

interface Unfold {
	readonly mesh: EditableMesh;
	readonly ids: readonly number[];
	readonly open: readonly Vector3[];
	readonly packed: readonly Vector3[];
	readonly meet: Vector3; // where the lines meet, mesh units
	// per vertex: the balls either side of it along the span (the lower's index along an edge, and how far it is to the
	// next), how far it is from the leading edge to the trailing, and for a line how far up from where they meet
	readonly spans: readonly number[];
	readonly spanFractions: readonly number[];
	readonly chords: readonly number[];
	readonly heights: readonly number[];
}

const sizeClamp = definition.input.canopySize.types.number.clamp;
const defaultSpan = definition.input.canopySize.types.number.config;
const maxPoseReach = sizeClamp.max * 3; // studs from the pack: the furthest a sent ball is placed

/**
 * The balls in the open canopy, mesh units, from its half size: the leading edge's then the trailing edge's, each from
 * the -Z tip to the +Z tip, on the canopy's top, which is half a unit below the mesh's top at the centre and comes down
 * to Y 0 at the tips
 */
// fixme: the top's arc between the centre and the tips is taken as an ellipse, not measured
const restBalls = (half: Vector3) => {
	const rests: Vector3[] = [];
	for (const x of [-half.X, half.X]) {
		for (let j = 0; j < ballsPerEdge; j++) {
			const z = half.Z * ((2 * j) / (ballsPerEdge - 1) - 1);
			const y = (half.Y - 0.5) * math.sqrt(math.max(1 - (z / half.Z) ** 2, 0));
			rests.push(new Vector3(x, y, z));
		}
	}
	return rests;
};

const gliders = new Map<GliderModel, Glider>();
const deploying = new Set<GliderModel>(); // canopy still loading; one taken out before it has loaded never opens

const smoothstep = (x: number) => x * x * (3 - 2 * x);

// lift and drag per square stud/s of airspeed in ground-level air are the rated weight over the trimmed airspeed cubed,
// times the trimmed speed and sink
const ratedWeight = ratedMass * GameEnvironment.EarthGravity;

const horizontal = (v: Vector3) => {
	const flat = new Vector3(v.X, 0, v.Z);
	return flat.Magnitude > 1e-3 ? flat.Unit : undefined;
};

/** Lets the canopy go from the pack: its lines, its balls and what holds the bag upright */
const release = (glider: Glider) => {
	glider.wing?.model.Destroy();
	glider.upright?.Attachment0?.Destroy();
	glider.hook?.Destroy();
	glider.wing = undefined;
	glider.upright = undefined;
	glider.hook = undefined;
};

const stow = (block: GliderModel) => {
	const glider = gliders.get(block);
	if (!glider) return;

	release(glider);
	glider.canopy.Destroy();
	glider.unfold?.mesh.Destroy();
	gliders.delete(block);
};

PublicEffects.register("publicParachutes", (shouldStop) => {
	for (const block of deploying) {
		if (shouldStop(block)) deploying.delete(block);
	}
	for (const [block] of gliders) {
		if (shouldStop(block)) stow(block);
	}
});

const meetOf = (block: GliderModel) => block.Bag.CFrame.PointToWorldSpace(bagMeet.mul(block.Bag.Size));

const displacements: Vector3[] = [];
const outs: Vector3[] = [];

/**
 * At the balls' centre, +Y along the lines and +X from the leading edge to the trailing, as the mesh's axes. Not fitted
 * through the tips, which fold together. While the chord is still short in the bag, it runs along the heading.
 */
const wingFrame = (glider: Glider) => {
	let center = Vector3.zero;
	let chordwise = Vector3.zero;
	for (let k = 0; k < ballCount; k++) {
		const ball = glider.balls[k];
		center = center.add(ball);
		chordwise = k < ballsPerEdge ? chordwise.sub(ball) : chordwise.add(ball);
	}
	center = center.div(ballCount);

	const up = glider.up;
	const restChord = glider.rests[ballsPerEdge].sub(glider.rests[0]).Magnitude * glider.scale;
	let chord = chordwise.div(ballsPerEdge);
	chord = chord.sub(up.mul(chord.Dot(up)));
	if (chord.Magnitude < restChord / 2) {
		const forward = glider.heading.sub(up.mul(glider.heading.Dot(up)));
		chord = forward.Magnitude > 1e-3 ? forward.mul(chordForward) : glider.heading;
	}
	return CFrame.fromMatrix(center, chord.Unit, up);
};

/**
 * The wing's frame turned so +Y stands off the surface through the balls rather than along the lines: a wing lying on
 * the ground, beside or below where the lines meet, is then drawn lying flat with its lines running to the pack
 */
const surfaceFrame = (glider: Glider) => {
	const frame = wingFrame(glider);
	const balls = glider.balls;
	let chord = Vector3.zero;
	for (let j = 0; j < ballsPerEdge; j++) chord = chord.add(balls[ballsPerEdge + j]).sub(balls[j]);
	const span = balls[ballsPerEdge - 1].sub(balls[0]).add(balls[ballCount - 1].sub(balls[ballsPerEdge]));
	let normal = chord.Cross(span);
	if (normal.Magnitude < 1e-3) return frame;
	normal = normal.Y < 0 ? normal.Unit.mul(-1) : normal.Unit;
	chord = chord.sub(normal.mul(chord.Dot(normal)));
	if (chord.Magnitude < 1e-3) return frame;
	return CFrame.fromMatrix(frame.Position, chord.Unit, normal);
};

/** Places the canopy on the balls and bends its mesh to them, with the lines running down to where they meet */
const pose = (block: GliderModel, glider: Glider) => {
	const opened = smoothstep(glider.opened);
	const unfold = glider.unfold;
	const size = unfold ? glider.openSize : glider.openSize.mul(packedFraction + (1 - packedFraction) * opened);
	if (glider.canopy.Size !== size) glider.canopy.Size = size;

	const balls = glider.balls;
	const frame = surfaceFrame(glider);
	const drawnScale = (glider.scale * size.X) / glider.openSize.X;
	const at = frame.mul(new CFrame(glider.restCenter.mul(-drawnScale)));
	glider.canopy.CFrame = at;
	if (!unfold) return;

	for (let k = 0; k < ballCount; k++) {
		displacements[k] = at.PointToObjectSpace(balls[k]).div(glider.scale).sub(glider.rests[k]);
	}
	const meetShift = at.PointToObjectSpace(meetOf(block)).div(glider.scale).sub(unfold.meet);

	const folding = !glider.unfolded;
	const bag = block.Bag.CFrame;
	const bagSize = block.Bag.Size;
	for (let i = 0; i < unfold.ids.size(); i++) {
		const j = unfold.spans[i];
		const f = unfold.spanFractions[i];
		const u = unfold.chords[i];
		const h = unfold.heights[i];
		const bent = displacements[j]
			.mul((1 - u) * (1 - f))
			.add(displacements[j + 1].mul((1 - u) * f))
			.add(displacements[ballsPerEdge + j].mul(u * (1 - f)))
			.add(displacements[ballsPerEdge + j + 1].mul(u * f));
		let position = unfold.open[i].add(bent.mul(h)).add(meetShift.mul(1 - h));
		if (folding) {
			// from where it lies folded in the bag
			const folded = at
				.PointToObjectSpace(bag.PointToWorldSpace(unfold.packed[i].mul(bagSize)))
				.div(glider.scale);
			position = folded.Lerp(position, opened);
		}
		unfold.mesh.SetPosition(unfold.ids[i], position);
	}
	if (glider.opened >= 1) glider.unfolded = true;
};

/** `share` is this canopy's part of the machine's weight, when more than one flies the same machine */
const fly = (block: GliderModel, glider: Glider, wing: Wing, dt: number, share: number) => {
	const pack = block.Pack;
	glider.opened = math.min(glider.opened + dt / openSeconds, 1);
	const opened = smoothstep(glider.opened);

	const meet = glider.hook!.WorldPosition;
	const packVelocity = pack.AssemblyLinearVelocity;
	let center = Vector3.zero;
	for (let k = 0; k < ballCount; k++) {
		const ball = wing.balls[k];
		leash(ball, meet, packVelocity, wing.lines[k].length * maxLineReach);
		glider.balls[k] = ball.Position;
		center = center.add(ball.Position);
	}
	center = center.div(ballCount);
	// the airspeed is the load's: taken from the light balls, lift that grows with it throws them faster than the lines
	// can hold them back
	const velocity = packVelocity;
	const toWing = center.sub(meet);
	if (toWing.Magnitude > 1e-3) glider.up = toWing.Unit;

	const speed = velocity.Magnitude;
	const applied = glider.applied;
	const ease = 1 - math.exp(-dt * controlResponse);
	applied.steer += (glider.steer * controlAuthority - applied.steer) * ease;
	applied.brake += (glider.brake * controlAuthority - applied.brake) * ease;
	applied.dive += (glider.dive * controlAuthority - applied.dive) * ease;
	const turn = applied.steer * math.tan(maxBank) * opened;

	// the canopy flies the way its leading edge faces; the heading is where the air and the bank yaw it to, and the
	// balls are pushed round toward it
	const frame = wingFrame(glider);
	const facing = horizontal(frame.RightVector.mul(chordForward)) ?? glider.heading;
	const flat = horizontal(velocity);
	if (flat) {
		const across = new Vector3(velocity.X, 0, velocity.Z).Magnitude;
		glider.heading = glider.heading.Lerp(flat, 1 - math.exp(-dt * weathervane * across)).Unit;
		// the wing yaws into its bank at the rate the banked lift turns the flight, so it turns without slipping
		const yawRate = (Workspace.Gravity * turn) / math.max(across, minTurnSpeed);
		glider.heading = CFrame.fromAxisAngle(Vector3.yAxis, -yawRate * dt).VectorToWorldSpace(glider.heading);
	}
	const lead = math.atan2(facing.Cross(glider.heading).Y, facing.Dot(glider.heading));
	if (math.abs(lead) > maxYawLead) {
		glider.heading = CFrame.fromAxisAngle(Vector3.yAxis, math.sign(lead) * maxYawLead).VectorToWorldSpace(facing);
	}

	let force = Vector3.zero;
	let damping = 0;
	if (speed > 1e-3) {
		const density = Workspace.AirDensity / GameEnvironment.EarthAirDensity;
		const pressure = speed * speed * density * opened * glider.area;
		const trimSpeed =
			cruiseSpeed + (brakedSpeed - cruiseSpeed) * applied.brake + (diveSpeed - cruiseSpeed) * applied.dive;
		const trimSink =
			cruiseSink + (brakedSink - cruiseSink) * applied.brake + (diveSink - cruiseSink) * applied.dive;
		const trimAirspeed = math.sqrt(trimSpeed * trimSpeed + trimSink * trimSink);
		const perAirspeed = ratedWeight / trimAirspeed ** 3;
		const lift = perAirspeed * trimSpeed;
		const drag = perAirspeed * trimSink;

		// the glide falls trimSink for every trimSpeed it travels; a load heavier for the air and the canopy flies it
		// faster, at the airspeed where the wing's lift carries it
		const mass = pack.AssemblyMass * share + wing.ballMass * ballCount;
		const load = mass * Workspace.Gravity;
		const carried = ratedWeight * density * opened * glider.area;
		const glideAirspeed = carried > 0 ? math.min(trimAirspeed * math.sqrt(load / carried), maxGlideAirspeed) : 0;
		const glide = facing.mul(trimSpeed).sub(Vector3.yAxis.mul(trimSink)).Unit;

		// flying faster than its glide, the wing lifts the machine: a dive or thrust climbs, and the climb spends the speed
		const surplus = math.max(velocity.Dot(facing) - (glideAirspeed * trimSpeed) / trimAirspeed, 0);
		const target = glide.mul(glideAirspeed).add(Vector3.yAxis.mul(surplus * surplusLift));
		// at the glide the air holds the load up, and any other velocity is pulled back toward it, so the machine settles
		// onto the same path instead of swinging about it
		force = Vector3.yAxis.mul(load).add(target.sub(velocity).mul(mass * glideResponse));
		// the wing can pull no harder than the air lets it: from a standstill it is a parachute until it is moving
		const stall = 1 - math.max(velocity.div(speed).Dot(glide), 0);
		const available = (lift + drag + stall * lift) * pressure;
		if (force.Magnitude > available) force = force.Unit.mul(available);

		// the air against a ball moving through it apart from the load: how fast the wing's force grows with airspeed
		const coefficient = (lift + drag) * density * opened * glider.area;
		damping = (2 * coefficient * math.max(speed, trimAirspeed)) / ballCount;
	}
	// fixme: m·rate is half an explicit integrator's damping bound, assumed for the physics step as for the lines
	damping = math.min(damping, wing.ballMass * slowestStepRate);
	const push = (force.Magnitude / ballCount) * inflation + wing.ballMass * holdOpenAcceleration;
	const up = glider.up;
	const headed = glider.heading.sub(up.mul(glider.heading.Dot(up)));
	const steered =
		headed.Magnitude > 1e-3 ? CFrame.fromMatrix(Vector3.zero, headed.Unit.mul(chordForward), up) : frame.Rotation;
	let spread = Vector3.zero;
	for (let k = 0; k < ballCount; k++) {
		// out from the centre to where the ball sits in the open wing, turned to the heading
		outs[k] = steered.VectorToWorldSpace(glider.rests[k].sub(glider.restCenter)).Unit.mul(push);
		spread = spread.add(outs[k]);
	}
	// the outward pushes only open the wing: what they add up to is taken back off, so the wing pulls with force alone
	const each = force.sub(spread).div(ballCount);
	for (let k = 0; k < ballCount; k++) {
		const resisted = each.add(packVelocity.sub(wing.balls[k].AssemblyLinearVelocity).mul(damping));
		wing.forces[k].Force = resisted.add(outs[k]);
	}

	// Gravity falls to 0 with height (GameEnvironmentController), and lines scaled to it would hold nothing there
	const weight = pack.AssemblyMass * math.max(Workspace.Gravity, GameEnvironment.EarthGravity);
	for (const line of wing.lines) {
		// fixme: m·rate²/4 is an explicit integrator's stability bound, assumed for Roblox's spring, as the Parachute's lines
		const stiffness = math.min(
			weight / (ballCount * lineStretch * line.length),
			(wing.ballMass * slowestStepRate ** 2) / 4,
		);
		line.spring.Stiffness = stiffness;
		line.spring.Damping = 2 * math.sqrt(stiffness * wing.ballMass);
		line.spring.MaxForce = (weight * maxLineLoad) / ballCount;
		line.spring.Enabled = line.hook.WorldPosition.sub(meet).Magnitude > line.length; // slack: no push
	}
	if (wing.opening) {
		const spread = packedFraction + (1 - packedFraction) * opened;
		for (const { rope, length } of wing.ropes) rope.Length = length * spread;
		if (glider.opened >= 1) {
			wing.opening = false;
			// out of the bag, so they can land on things
			for (const ball of wing.balls) ball.CanCollide = true;
		}
	}

	const upright = glider.upright!;
	upright.MaxTorque = pack.AssemblyMass * Workspace.Gravity * uprightLever;
	// the bag only follows the canopy
	const forward = facing.sub(up.mul(facing.Dot(up)));
	if (forward.Magnitude > 1e-3) upright.CFrame = CFrame.fromMatrix(Vector3.zero, forward.Unit.mul(-1), up);
};

const follow = (block: GliderModel, glider: Glider, dt: number) => {
	glider.opened = math.min(glider.opened + dt / openSeconds, 1);

	const target = glider.target;
	if (target) {
		const blend = 1 - math.exp(-dt * poseSmoothing);
		for (let k = 0; k < ballCount; k++) glider.shown[k] = glider.shown[k].Lerp(target[k], blend);
	}

	const frame = block.Pack.CFrame;
	let center = Vector3.zero;
	for (let k = 0; k < ballCount; k++) {
		glider.balls[k] = frame.PointToWorldSpace(glider.shown[k]);
		center = center.add(glider.balls[k]);
	}
	const toWing = center.div(ballCount).sub(meetOf(block));
	if (toWing.Magnitude > 1e-3) glider.up = toWing.Unit;
};

const driftAway = (block: GliderModel, glider: Glider, drift: NonNullable<Glider["drift"]>, dt: number) => {
	drift.age += dt;
	if (drift.age >= detachedSeconds) {
		stow(block);
		return;
	}

	drift.velocity = drift.velocity.mul(math.exp(-dt)).add(glider.up.mul(dt * 10));
	glider.canopy.CFrame = glider.canopy.CFrame.add(drift.velocity.mul(dt));
	glider.canopy.Transparency = drift.age / detachedSeconds;
};

const sendPose = (block: GliderModel, glider: Glider) => {
	const frame = block.Pack.CFrame;
	events.pose.send({ block, balls: glider.balls.map((ball) => frame.PointToObjectSpace(ball)) });
};

// connected only while a glider is out
let stepping: RBXScriptConnection | undefined;
/** How many canopies this client flies on each machine, by assembly root */
const canopiesOn = new Map<BasePart, number>();
const step = (dt: number) => {
	canopiesOn.clear();
	for (const [block, glider] of gliders) {
		if (glider.drift || glider.remote || !block.FindFirstChild("Pack")) continue;

		const root = block.Pack.AssemblyRootPart;
		if (root) canopiesOn.set(root, (canopiesOn.get(root) ?? 0) + 1);
	}

	for (const [block, glider] of gliders) {
		if (!block.FindFirstChild("Pack") || !block.FindFirstChild("Bag")) {
			stow(block);
			continue;
		}

		if (glider.drift) {
			driftAway(block, glider, glider.drift, dt);
			continue;
		}

		if (glider.remote) {
			follow(block, glider, dt);
			pose(block, glider);
			continue;
		}

		const root = block.Pack.AssemblyRootPart;
		fly(block, glider, glider.wing!, dt, 1 / ((root && canopiesOn.get(root)) ?? 1));
		pose(block, glider);

		glider.sinceSent += dt;
		if (glider.sinceSent < poseInterval) continue;
		glider.sinceSent = 0;
		sendPose(block, glider);
	}

	if (gliders.size() > 0) return;
	stepping?.Disconnect();
	stepping = undefined;
};

/**
 * The open canopy, unfolding from the bag where this client can edit meshes, else growing from it; yields. `linesKept`
 * is how much of their modelled spread the lines keep where they meet.
 */
const openCanopy = (color: Color3, image: number, linesKept: number): Pick<Glider, "canopy" | "unfold"> => {
	const source = template();
	let canopy: MeshPart;
	let unfold: Unfold | undefined;
	let mesh: EditableMesh | undefined;
	try {
		mesh = AssetService.CreateEditableMeshAsync(Content.fromUri(source.MeshId));
		const ids = mesh.GetVertices();
		const modelled = ids.map((id) => mesh!.GetPosition(id));
		let low = new Vector3(math.huge, math.huge, math.huge);
		let high = low.mul(-1);
		for (const position of modelled) {
			low = low.Min(position);
			high = high.Max(position);
		}
		// below the canopy's tips, the lines are drawn in toward where they meet
		const meet = low.add(high).div(2).add(high.sub(low).mul(meetFraction));
		const open = modelled.map((p, i) => {
			if (p.Y >= 0) return p;

			const kept = linesKept + (1 - linesKept) * math.clamp((p.Y - low.Y) / -low.Y, 0, 1);
			const drawn = new Vector3(meet.X + (p.X - meet.X) * kept, p.Y, meet.Z + (p.Z - meet.Z) * kept);
			mesh!.SetPosition(ids[i], drawn);
			return drawn;
		});
		const packed = open.map((p) => foldPoint(p, low, high));

		const spans: number[] = [];
		const spanFractions: number[] = [];
		const chords: number[] = [];
		const heights: number[] = [];
		for (const p of open) {
			const along = math.clamp((p.Z - low.Z) / (high.Z - low.Z), 0, 1) * (ballsPerEdge - 1);
			const j = math.min(math.floor(along), ballsPerEdge - 2);
			spans.push(j);
			spanFractions.push(along - j);
			chords.push(math.clamp((p.X - low.X) / (high.X - low.X), 0, 1));
			heights.push(p.Y >= 0 ? 1 : math.clamp((p.Y - low.Y) / -low.Y, 0, 1));
		}

		for (const id of mesh.GetNormals() as number[]) mesh.ResetNormal(id);
		// created open, so the part's size holds the mesh at one stud per unit
		const created = AssetService.CreateMeshPartAsync(Content.fromObject(mesh), {
			CollisionFidelity: Enum.CollisionFidelity.Box,
		});

		// ApplyMesh leaves the template's rendering (DoubleSided, material) on the clone
		canopy = source.Clone();
		canopy.ClearAllChildren();
		canopy.ApplyMesh(created);
		canopy.Size = created.Size;
		created.Destroy();
		unfold = { mesh, ids, open, packed, meet, spans, spanFractions, chords, heights };
	} catch {
		mesh?.Destroy();
		canopy = source.Clone();
		canopy.ClearAllChildren();
	}

	canopy.Color = color;
	if (image > 0) canopy.TextureID = `rbxassetid://${image}`;
	canopy.Anchored = true;
	canopy.CanCollide = false;
	canopy.CanQuery = false;
	canopy.CanTouch = false;
	canopy.Parent = Workspace;
	return { canopy, unfold };
};

/** The balls and their lines, packed in the bag and thrown up out of it; the shape springs open them into the wing */
const createWing = (block: GliderModel, glider: Glider, hook: Attachment, span: number, packed: readonly Vector3[]) => {
	const pack = block.Pack;
	const model = new Instance("Model");
	model.Name = "GliderWing";

	const size = span * ballFraction;
	const wanted = math.max(ballMassPerStud * span, pack.AssemblyMass * ballLoadFraction);
	const density = math.clamp(wanted / size ** 3, 0.01, 100);
	const ballMass = density * size ** 3;
	const throwOut = block.Bag.CFrame.UpVector.mul(ejectSpeed).add(pack.AssemblyLinearVelocity);
	const meet = template().Size.mul(meetFraction);

	const balls: BasePart[] = [];
	const forces: VectorForce[] = [];
	const lines: { spring: SpringConstraint; hook: Attachment; length: number }[] = [];
	const hooks: Attachment[] = [];
	for (let k = 0; k < ballCount; k++) {
		// fixme: should be a Studio asset
		const ball = new Instance("Part");
		ball.Name = `Ball${k}`;
		ball.Shape = Enum.PartType.Block; // a ball rolls away once the wing lands
		ball.Size = Vector3.one.mul(size);
		ball.Transparency = 1;
		ball.CanCollide = false; // until out of the bag
		ball.CanQuery = false;
		ball.CanTouch = false;
		ball.EnableFluidForces = false;
		ball.CustomPhysicalProperties = new PhysicalProperties(density, 2, 0, 100, 1); // max friction, as the Parachute's
		ball.CFrame = new CFrame(pack.CFrame.PointToWorldSpace(packed[k]));
		for (const part of [pack, block.Bag]) {
			const apart = new Instance("NoCollisionConstraint");
			apart.Part0 = part;
			apart.Part1 = ball;
			apart.Parent = ball;
		}

		const ballHook = new Instance("Attachment");
		ballHook.Parent = ball;
		const force = new Instance("VectorForce");
		force.RelativeTo = Enum.ActuatorRelativeTo.World;
		force.ApplyAtCenterOfMass = true;
		force.Attachment0 = ballHook;
		force.Force = Vector3.zero;
		force.Parent = ball;

		const length = glider.rests[k].sub(meet).Magnitude * glider.scale;
		const spring = new Instance("SpringConstraint");
		spring.Attachment0 = hook;
		spring.Attachment1 = ballHook;
		spring.FreeLength = length;
		spring.Parent = model;

		ball.Parent = model;
		balls.push(ball);
		forces.push(force);
		hooks.push(ballHook);
		lines.push({ spring, hook: ballHook, length });
	}

	// how far the wing can open: each edge's neighbours and every second ball, and across the chord, straight and
	// diagonally
	const ropes: { rope: RopeConstraint; length: number }[] = [];
	const brace = (a: number, b: number) => {
		const length = glider.rests[a].sub(glider.rests[b]).Magnitude * glider.scale;
		const rope = new Instance("RopeConstraint");
		rope.Attachment0 = hooks[a];
		rope.Attachment1 = hooks[b];
		rope.Length = length * packedFraction;
		rope.Parent = model;
		ropes.push({ rope, length });
	};
	for (let j = 0; j < ballsPerEdge; j++) {
		const trailing = ballsPerEdge + j;
		brace(j, trailing);
		if (j + 1 < ballsPerEdge) {
			brace(j, j + 1);
			brace(trailing, trailing + 1);
			brace(j, trailing + 1);
			brace(j + 1, trailing);
		}
		if (j + 2 < ballsPerEdge) {
			brace(j, j + 2);
			brace(trailing, trailing + 2);
		}
	}

	model.Parent = Workspace;
	for (const ball of balls) ball.AssemblyLinearVelocity = throwOut;
	return { model, balls, forces, lines, ropes, ballMass, opening: true } satisfies Wing;
};

// yields
const deploy = (block: GliderModel, heading: Vector3, color: Color3, image: number, span: number) => {
	// the template is the mesh at one stud per unit, its span along Z
	const half = template().Size.div(2);
	const sized = span / (half.Z * 2);
	const bagScale = block.Bag.Size.Y / bagMeshHeight;
	deploying.add(block);
	const opened = openCanopy(color, image, bagScale / sized);
	const wanted = deploying.delete(block);
	if (!wanted || !block.FindFirstChild("Pack") || !block.FindFirstChild("Bag") || gliders.has(block)) {
		opened.canopy.Destroy();
		opened.unfold?.mesh.Destroy();
		return;
	}

	const pack = block.Pack;
	const remote = PublicEffects.ownerOf(block) !== Players.LocalPlayer?.UserId;
	const { canopy, unfold } = opened;
	const scale = sized;
	const rests = restBalls(half);
	let restCenter = Vector3.zero;
	for (const rest of rests) restCenter = restCenter.add(rest);
	restCenter = restCenter.div(ballCount);

	// each ball starts where its part of the canopy lies folded in the bag
	const bagInPack = pack.CFrame.ToObjectSpace(block.Bag.CFrame);
	const packed = rests.map((rest) =>
		bagInPack.PointToWorldSpace(foldPoint(rest, half.mul(-1), half).mul(block.Bag.Size)),
	);

	const glider: Glider = {
		canopy,
		unfold,
		unfolded: false,
		openSize: canopy.Size.mul(scale),
		scale,
		area: (span / defaultSpan) ** 2,
		rests,
		restCenter,
		balls: packed.map((p) => pack.CFrame.PointToWorldSpace(p)),
		remote,
		heading,
		up: Vector3.yAxis,
		opened: 0,
		steer: 0,
		applied: { steer: 0, brake: 0, dive: 0 },
		brake: 0,
		dive: 0,
		shown: [...packed],
		sinceSent: 0,
	};

	if (!remote) {
		const hook = new Instance("Attachment");
		hook.Name = "GliderLines";
		hook.Position = pack.CFrame.PointToObjectSpace(meetOf(block));
		hook.Parent = pack;
		glider.hook = hook;
		glider.wing = createWing(block, glider, hook, span, packed);

		// the bag's own axes, its -X along the chord as `initialHeading` sets it off
		const bagAxes = new Instance("Attachment");
		bagAxes.Name = "GliderUpright";
		bagAxes.CFrame = bagInPack.Rotation;
		bagAxes.Parent = pack;
		const upright = new Instance("AlignOrientation");
		upright.Mode = Enum.OrientationAlignmentMode.OneAttachment;
		upright.AlignType = Enum.AlignType.AllAxes;
		upright.Attachment0 = bagAxes;
		upright.Responsiveness = uprightResponsiveness;
		upright.MaxTorque = 0;
		upright.CFrame = block.Bag.CFrame.Rotation;
		upright.Parent = bagAxes;
		glider.upright = upright;
	}

	gliders.set(block, glider);
	pose(block, glider);
	block.Pack.Destroying.Once(() => stow(block));
	stepping ??= RunService.PostSimulation.Connect(step);
};

const detach = (block: GliderModel) => {
	deploying.delete(block);
	const glider = gliders.get(block);
	if (!glider || glider.drift) return;

	release(glider);
	glider.drift = { velocity: block.Pack.AssemblyLinearVelocity, age: 0 };
};

/** As many balls as a wing has, each within reach of the pack; NaN and infinities fail the comparison */
export const isValidGliderPose = (balls: readonly Vector3[]): boolean => {
	if (balls.size() !== ballCount) return false;
	for (const ball of balls) {
		if (!(ball.Magnitude <= maxPoseReach)) return false;
	}
	return true;
};

const updateEventType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<GliderModel>(),
	action: t.union(t.const("deploy"), t.const("detach")),
	heading: t.vector3,
	size: t.numberWithBounds(sizeClamp.min, sizeClamp.max),
	color: t.color,
	image: t.numberWithBounds(0, 2 ** 53),
});

const update = ({ block, action, heading, size, color, image }: t.Infer<typeof updateEventType>) => {
	if (!PublicEffects.isShown("publicParachutes", block)) return;
	if (!block.FindFirstChild("Pack") || !block.FindFirstChild("Bag")) return;
	if (action === "detach") {
		detach(block);
		return;
	}
	if (gliders.has(block) || deploying.has(block)) return;

	if (size !== size) return; // NaN, which math.clamp passes through
	const flat = horizontal(heading);
	if (!flat) return;
	const span = math.clamp(size, sizeClamp.min, sizeClamp.max);
	task.spawn(() => deploy(block, flat, color, image % 1 === 0 ? image : 0, span)); // the mesh APIs yield
};

const poseEventType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<GliderModel>(),
	balls: t.array(t.vector3),
});

const receivePose = ({ block, balls }: t.Infer<typeof poseEventType>) => {
	const glider = gliders.get(block);
	if (!glider?.remote) return; // the owner's own send, fired locally too
	if (!isValidGliderPose(balls)) return;

	glider.target = balls;
};

const events = {
	update: new BlockSynchronizer("b_glider_update", updateEventType, update),
	pose: new BlockSynchronizer("b_glider_pose", poseEventType, receivePose, "UnreliableRemoteEvent", { balls: 0.01 }),
} as const;

/** Where the machine is going, else along the bag's depth, the axis the canopy's chord runs along in the import */
const initialHeading = (block: GliderModel) => {
	const pivot = block.GetPivot();
	return (
		horizontal(
			block.Pack.AssemblyLinearVelocity.Magnitude > 2 ? block.Pack.AssemblyLinearVelocity : Vector3.zero,
		) ??
		horizontal(pivot.RightVector.mul(-1)) ??
		horizontal(pivot.UpVector) ??
		Vector3.xAxis
	);
};

// NaN passes math.clamp, and once in the eased values it never leaves them
const orZero = (value: number | undefined) => (value === undefined || value !== value ? 0 : value);

export type { Logic as ParagliderBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, GliderModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const steer = this.initializeInputCache("steer");
		const brake = this.initializeInputCache("brake");
		const dive = this.initializeInputCache("dive");
		let canopySize: number = definition.input.canopySize.types.number.config;
		this.onkFirstInputs(["canopySize"], ({ canopySize: value }) => (canopySize = value));
		let canopyColor: Color3 = definition.input.canopyColor.types.color.config;
		this.onkFirstInputs(["canopyColor"], ({ canopyColor: value }) => (canopyColor = value));
		let canopyImage = 0;
		this.onkFirstInputs(["canopyImage"], ({ canopyImage: value }) => {
			const id = tonumber(value.gsub("^%s*rbxassetid://", "")[0]);
			canopyImage = id !== undefined && id > 0 && id % 1 === 0 && id <= 2 ** 53 ? id : 0;
		});

		// first true deploys, the next cuts it away
		let deployed = false;
		let detached = false;
		this.onk(["deploy"], ({ deploy }) => {
			if (!deploy || detached) return;

			const action = deployed ? "detach" : "deploy";
			if (deployed) detached = true;
			deployed = true;
			events.update.sendOrBurn(
				{
					block: this.instance,
					action,
					heading: initialHeading(this.instance),
					size: canopySize,
					color: canopyColor,
					image: canopyImage,
				},
				this,
			);
		});

		this.onTicc(() => {
			const glider = gliders.get(this.instance);
			if (!glider) return;

			glider.steer = math.clamp(orZero(steer.tryGet()), -1, 1);
			glider.brake = math.clamp(orZero(brake.tryGet()), 0, 1);
			glider.dive = math.clamp(orZero(dive.tryGet()), 0, 1);
		});
	}
}

export const ParagliderBlock = {
	...BlockCreation.defaults,
	id: "paraglider",
	displayName: "Paraglider",
	description: "Opens a wing you steer to glide forward. Deploy again to cut it away",
	search: { partialAliases: ["glider", "parachute", "parafoil", "wing", "drag"] },
	limitFamily: "parachutes",
	requirements: BlockLimits.achievements(["FALLEN_STAR"], 'Unlocked by the achievement "Fallen Star"'),

	logic: { definition, ctor: Logic, events },
} as const satisfies BlockBuilder;
