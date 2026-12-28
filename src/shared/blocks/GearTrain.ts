import { RunService } from "@rbxts/services";

/**
 * Share of the speed error a step corrects, and share it remembers as the load the shafts carry. Speeds are how far a
 * shaft turned over the last step: a light one's velocity can read several radians per second while it stands still.
 * Worked out to settle even for a shaft taken for 2.5 times its real inertia
 */
const SPEED_GAIN = 0.4;
const SPEED_MEMORY = 0.2;
const ANGLE_GAIN = 0.05;
const ANGLE_MEMORY = 0.01;
/** A row this much weaker than on its own, once the others hold, says nothing new; float error is ten times less */
const REPEATED = 1e-6;
/** Radians per second no working shaft reaches: a train past it is let go of */
const RUNAWAY_SPEED = 2000;
/** A mesh's inertia against that of a box its size: a disc's, as shafts, cogs and wheels mostly are round */
const MESH_INERTIA = 0.75;
/** Radians a shaft may turn in a step for its angle to still be told apart from a full turn more or less */
const MAX_STEP_ANGLE = 2.5;
const MAX_ANGLE_ERROR = 0.5;
/** Steps between looks for blocks that joined or left without changing an assembly's root */
const MASS_CHECK_STEPS = 10;

/** One end of a gearbox: a shaft turning on `hinge` in the housing */
export type GearEnd = {
	readonly part: BasePart;
	/** Its Attachment0 is in the housing */
	readonly hinge: HingeConstraint;
	/** This end's turns for each of the gearbox's own, about the hinge's axis: 1 or -1 */
	readonly ratio: number;
};
export type Gearbox = {
	readonly housing: BasePart;
	readonly ends: readonly GearEnd[];
};

type Body = {
	readonly root: BasePart;
	readonly mass: number;
	readonly fixed: boolean;
	readonly parts: readonly BasePart[];
	readonly torque?: Torque;
	/** Columns of the inverse inertia about the centre of mass, in world space when the train was built */
	readonly inverse: readonly [Vector3, Vector3, Vector3];
	total: Vector3;
	angularVelocity: Vector3;
};
type Side = {
	readonly part: BasePart;
	readonly hinge: HingeConstraint;
	readonly ratio: number;
	readonly shaft: Body;
	readonly housing: Body;
	/** Turned by an animated weld, as an Infinite Torque motor does: part of the housing's own assembly */
	readonly kinematic: boolean;
	/** One over the inertia about the hinge's line; 0 for a shaft nothing can turn */
	readonly inverse: number;
	axis: Vector3;
	angle: number;
	rate: number;
	turned: number;
};
/** Keeps two ends of one gearbox turning together */
type Row = {
	readonly a: Side;
	readonly b: Side;
	readonly memory: Memory;
	/** The ends' difference in how far they turned over the last step, per second, and in velocity now */
	speed: number;
	velocity: number;
	force: number;
};
type Memory = { torque: number; angle: number };
type Motor = {
	readonly hinge: HingeConstraint;
	readonly base: Body;
	readonly shaft: Body;
	readonly drive: MotorDrive;
	/** Torque each row carries for one unit of this motor's, and the acceleration that unit gives the motor */
	readonly carried: readonly number[];
	readonly response: number;
	axis: Vector3;
};
/** The motor's own torque, held at 0 while the train applies it */
type MotorDrive = { maxTorque: number; torque: number };
type Train = {
	readonly rows: readonly Row[];
	readonly motors: readonly Motor[];
	readonly inverse: readonly (readonly number[])[];
};

const boxes = new Map<Gearbox, Memory[]>();
const drives = new Map<HingeConstraint, MotorDrive>();
let bodies = new Map<BasePart, Body>();
let sides: Side[] = [];
let trains: Train[] = [];
let connection: RBXScriptConnection | undefined;
let dirty = true;
let steps = 0;

const component = (v: Vector3, i: number) => (i === 0 ? v.X : i === 1 ? v.Y : v.Z);
const axes = [Vector3.xAxis, Vector3.yAxis, Vector3.zAxis] as const;

/** The part's inertia about `axis` through its own centre, as a box of its size */
const partInertia = (part: BasePart, axis: Vector3) => {
	const size = part.Size;
	const along = part.CFrame.VectorToObjectSpace(axis);
	const [x, y, z] = [size.X * size.X, size.Y * size.Y, size.Z * size.Z];
	return (
		(part.IsA("MeshPart") ? MESH_INERTIA : 1) *
		(part.Mass / 12) *
		((y + z) * along.X * along.X + (x + z) * along.Y * along.Y + (x + y) * along.Z * along.Z)
	);
};
const lineInertia = (parts: readonly BasePart[], at: Vector3, axis: Vector3) => {
	let inertia = 0;
	for (const part of parts) {
		const offset = part.CFrame.PointToWorldSpace(part.CenterOfMass).sub(at);
		const away = offset.sub(axis.mul(offset.Dot(axis)));
		inertia += partInertia(part, axis) + part.Mass * away.Dot(away);
	}
	return inertia;
};

/** Off-diagonal terms of a box's inertia from its value about the diagonals between two axes */
const inverseInertia = (parts: readonly BasePart[], center: Vector3): Body["inverse"] => {
	const about = (axis: Vector3) => lineInertia(parts, center, axis);
	const diagonal = axes.map(about);
	const between = (i: number, j: number) => about(axes[i].add(axes[j]).Unit) - (diagonal[i] + diagonal[j]) / 2;
	const [xy, xz, yz] = [between(0, 1), between(0, 2), between(1, 2)];

	const x = new Vector3(diagonal[0], xy, xz);
	const y = new Vector3(xy, diagonal[1], yz);
	const z = new Vector3(xz, yz, diagonal[2]);
	const determinant = x.Dot(y.Cross(z));
	if (determinant <= 0) return [Vector3.zero, Vector3.zero, Vector3.zero];

	return [y.Cross(z).div(determinant), z.Cross(x).div(determinant), x.Cross(y).div(determinant)];
};

const movable = (part: BasePart) => part.GetConnectedParts(true).filter((p) => !p.Massless);

const bodyOf = (part: BasePart): Body => {
	const root = part.AssemblyRootPart ?? part;
	let body = bodies.get(root);
	if (body) return body;

	const fixed = root.IsGrounded();
	const parts = fixed ? [] : (movable(part) as BasePart[]);
	let torque: Torque | undefined;
	if (!fixed) {
		const attachment = new Instance("Attachment");
		attachment.Name = "GearTrain";
		attachment.Parent = root;

		torque = new Instance("Torque");
		torque.RelativeTo = Enum.ActuatorRelativeTo.World;
		torque.Torque = Vector3.zero;
		torque.Attachment0 = attachment;
		torque.Parent = attachment;
	}

	body = {
		root,
		mass: root.AssemblyMass,
		fixed,
		parts,
		torque,
		inverse: fixed ? [Vector3.zero, Vector3.zero, Vector3.zero] : inverseInertia(parts, root.AssemblyCenterOfMass),
		total: Vector3.zero,
		angularVelocity: Vector3.zero,
	};
	bodies.set(root, body);
	return body;
};

const sideOf = (housing: BasePart, gearEnd: GearEnd): Side => {
	const shaft = bodyOf(gearEnd.part);
	const housingBody = bodyOf(housing);
	const kinematic = shaft === housingBody;
	const axis = gearEnd.hinge.Attachment0!.WorldAxis;
	const inertia = kinematic || shaft.fixed ? 0 : lineInertia(shaft.parts, gearEnd.part.Position, axis);
	return {
		...gearEnd,
		shaft,
		housing: housingBody,
		kinematic,
		inverse: inertia > 0 ? 1 / inertia : 0,
		axis,
		angle: math.rad(gearEnd.hinge.CurrentAngle),
		rate: 0,
		turned: 0,
	};
};

/** Angular acceleration of the body along `along` from a unit of torque about `about` */
const response = (body: Body, about: Vector3, along: Vector3) =>
	new Vector3(body.inverse[0].Dot(about), body.inverse[1].Dot(about), body.inverse[2].Dot(about)).Dot(along);

/** How a unit of torque from one row changes another's speed difference, through the shafts and housings they share */
const coupling = (p: Row, q: Row) => {
	let sum = 0;
	for (const [s, sign] of [
		[p.a, 1],
		[p.b, -1],
	] as const) {
		// its speed is given, and the torque on it stays within the assembly
		if (s.kinematic) continue;
		for (const [o, other] of [
			[q.a, 1],
			[q.b, -1],
		] as const) {
			if (o.kinematic) continue;
			const weight = sign * other * s.ratio * o.ratio;
			if (s.shaft === o.shaft) {
				sum += weight * s.axis.Dot(o.axis) * math.min(s.inverse, o.inverse);
			}
			if (s.housing === o.housing) sum += weight * response(s.housing, o.axis, s.axis);
			if (s.shaft === o.housing) sum -= weight * response(s.shaft, o.axis, s.axis);
			if (s.housing === o.shaft) sum -= weight * response(s.housing, o.axis, s.axis);
		}
	}
	return sum;
};

/** Inverts a symmetric matrix in place; a row that only repeats others, as in a ring of gearboxes, is left out */
const invert = (matrix: number[][]): number[][] => {
	const size = matrix.size();
	const result = matrix.map((_, i) => matrix.map((_, j) => (i === j ? 1 : 0)));
	const own = matrix.map((line, i) => line[i]);
	for (let i = 0; i < size; i++) {
		const scale = matrix[i][i];
		if (scale <= own[i] * REPEATED) {
			for (let k = 0; k < size; k++) result[i][k] = 0;
			continue;
		}

		for (let k = 0; k < size; k++) {
			matrix[i][k] /= scale;
			result[i][k] /= scale;
		}
		for (let j = 0; j < size; j++) {
			const factor = matrix[j][i];
			if (j === i || factor === 0) continue;
			for (let k = 0; k < size; k++) {
				matrix[j][k] -= factor * matrix[i][k];
				result[j][k] -= factor * result[i][k];
			}
		}
	}
	return result;
};

const release = (hinge: HingeConstraint, drive: MotorDrive) => {
	if (hinge.Parent && hinge.MotorMaxTorque === 0) hinge.MotorMaxTorque = drive.maxTorque;
	drives.delete(hinge);
};

const motorsOf = (rows: readonly Row[], inverse: readonly (readonly number[])[]): Motor[] => {
	const own = new Set<Instance>();
	const shafts = new Set<Body>();
	for (const { a, b } of rows) {
		for (const side of [a, b]) {
			own.add(side.hinge);
			if (!side.kinematic && !side.shaft.fixed) shafts.add(side.shaft);
		}
	}

	const motors: Motor[] = [];
	for (const shaft of shafts) {
		for (const part of shaft.parts) {
			for (const joint of part.GetJoints()) {
				if (!joint.IsA("HingeConstraint") || own.has(joint) || !joint.Enabled) continue;
				if (joint.ActuatorType === Enum.ActuatorType.Servo) continue;

				const known = drives.get(joint);
				if (!known && joint.MotorMaxTorque === 0) continue;
				const [base, head] = [joint.Attachment0?.Parent, joint.Attachment1?.Parent];
				if (!base?.IsA("BasePart") || !head?.IsA("BasePart")) continue;
				own.add(joint);

				const [baseBody, headBody] = [bodyOf(base), bodyOf(head)];
				if (baseBody === headBody) continue;

				const axis = joint.Attachment0!.WorldAxis;
				// how the motor's torque alone would pull each row's ends apart
				const pulls = rows.map(({ a, b }) => {
					let pull = 0;
					for (const [side, sign] of [
						[a, a.ratio],
						[b, -b.ratio],
					] as const) {
						if (side.kinematic) continue;
						for (const [body, push] of [
							[headBody, 1],
							[baseBody, -1],
						] as const) {
							if (side.shaft === body) {
								pull += sign * push * side.inverse * side.axis.Dot(axis);
							}
							if (side.housing === body) pull -= sign * push * response(body, axis, side.axis);
						}
					}
					return pull;
				});
				const carried = inverse.map((line) => {
					let sum = 0;
					line.forEach((value, i) => (sum -= value * pulls[i]));
					return sum;
				});

				const line = (body: Body, at: BasePart) => {
					const inertia = body.fixed ? 0 : lineInertia(body.parts, at.Position, axis);
					return inertia > 0 ? 1 / inertia : 0;
				};
				let accelerated = line(headBody, head) + line(baseBody, base);
				carried.forEach((value, i) => (accelerated += value * pulls[i]));
				if (accelerated <= 0) continue;

				const drive = known ?? {
					maxTorque: joint.MotorMaxTorque,
					torque: 0,
					angle: math.rad(joint.CurrentAngle),
				};
				drives.set(joint, drive);
				motors.push({
					hinge: joint,
					base: baseBody,
					shaft: headBody,
					drive,
					carried,
					response: accelerated,
					axis,
				});
			}
		}
	}
	return motors;
};

const clear = () => {
	for (const [, { torque }] of bodies) torque?.Parent?.Destroy();
	bodies = new Map();
	sides = [];
	trains = [];
};

const rebuild = () => {
	clear();
	dirty = false;

	const rows: Row[] = [];
	for (const [box, memories] of boxes) {
		// breaking the block destroys its joints before its logic is switched off
		if (!box.ends.all(({ part, hinge }) => part.Parent !== undefined && hinge.Parent !== undefined)) continue;

		const ends = box.ends.map((gearEnd) => sideOf(box.housing, gearEnd));
		for (const side of ends) sides.push(side);
		for (let i = 1; i < ends.size(); i++) {
			const row = { a: ends[i - 1], b: ends[i], memory: memories[i - 1], speed: 0, velocity: 0, force: 0 };
			if (coupling(row, row) > 0) rows.push(row);
			else row.memory.torque = 0;
		}
	}

	// rows that share a shaft or a housing have to be solved together
	const left = new Set(rows);
	for (const first of rows) {
		if (!left.delete(first)) continue;

		const group = [first];
		// not a counting loop: compiled, its end is read once, and the group grows
		let checked = 0;
		while (checked < group.size()) {
			const member = group[checked++];
			for (const row of left) {
				if (coupling(member, row) === 0) continue;
				left.delete(row);
				group.push(row);
			}
		}

		const inverse = invert(group.map((p) => group.map((q) => coupling(p, q))));
		trains.push({ rows: group, motors: motorsOf(group, inverse), inverse });
	}

	const used = new Set<HingeConstraint>();
	for (const { motors } of trains) for (const { hinge } of motors) used.add(hinge);
	for (const [hinge, drive] of drives) if (!used.has(hinge)) release(hinge, drive);
};

const changed = () => {
	steps++;
	const checkMass = steps % MASS_CHECK_STEPS === 0;
	for (const side of sides) {
		if (side.part.AssemblyRootPart !== side.shaft.root || !side.hinge.Parent) return true;
	}
	if (!checkMass) return false;
	for (const [root, body] of bodies) {
		if (!root.Parent || root.AssemblyRootPart !== root || root.IsGrounded() !== body.fixed) return true;
		if (math.abs(root.AssemblyMass - body.mass) > 0.01) return true;
	}
	return false;
};

const wrap = (angle: number) => ((angle + math.pi) % (2 * math.pi)) - math.pi;
/** How far a hinge turned over the last step: its velocity tells whole turns apart, its angle the rest */
const turnedBy = (from: number, to: number, expected: number) => expected + wrap(to - from - expected);
const finite = (value: number) => value === value && math.abs(value) < math.huge;

const measure = (dt: number) => {
	for (const [, body] of bodies) {
		body.total = Vector3.zero;
		body.angularVelocity = body.fixed ? Vector3.zero : body.root.AssemblyAngularVelocity;
	}
	for (const side of sides) {
		side.axis = side.hinge.Attachment0!.WorldAxis;
		const angle = math.rad(side.hinge.CurrentAngle);
		if (side.kinematic) {
			side.turned = wrap(angle - side.angle);
			side.rate = side.turned / dt;
		} else {
			side.rate = side.shaft.angularVelocity.sub(side.housing.angularVelocity).Dot(side.axis);
			side.turned = turnedBy(side.angle, angle, side.rate * dt);
		}
		side.angle = angle;
	}
};

const drive = ({ rows, motors, inverse }: Train, dt: number) => {
	for (const row of rows) {
		const { a, b, memory } = row;
		row.speed = (a.turned * a.ratio - b.turned * b.ratio) / dt;
		row.velocity = a.rate * a.ratio - b.rate * b.ratio;

		// too fast to tell the angle, which starts over from wherever the shafts are once they slow down
		if (math.max(math.abs(a.rate), math.abs(b.rate)) * dt > MAX_STEP_ANGLE) memory.angle = 0;
		else {
			const angle = memory.angle + a.turned * a.ratio - b.turned * b.ratio;
			memory.angle = math.clamp(angle, -MAX_ANGLE_ERROR, MAX_ANGLE_ERROR);
		}
	}

	let valid = rows.all(({ a, b }) => math.max(math.abs(a.rate), math.abs(b.rate)) < RUNAWAY_SPEED);
	rows.forEach((row, i) => {
		let speed = 0;
		let angle = 0;
		const line = inverse[i];
		rows.forEach((other, j) => {
			speed -= line[j] * other.speed;
			angle -= line[j] * other.memory.angle;
		});
		speed /= dt;
		angle /= dt * dt;

		row.memory.torque += SPEED_MEMORY * speed + ANGLE_MEMORY * angle;
		row.force = row.memory.torque + SPEED_GAIN * speed + ANGLE_GAIN * angle;
		if (!finite(row.force)) valid = false;
	});
	if (!valid) {
		for (const { memory } of rows) memory.torque = memory.angle = 0;
		return;
	}

	for (const motor of motors) {
		const { hinge, base, shaft } = motor;
		// the motor block writes its torque again when its Max Torque changes
		const max = hinge.MotorMaxTorque;
		if (max !== 0) {
			motor.drive.maxTorque = max;
			hinge.MotorMaxTorque = 0;
		}
		if (hinge.ActuatorType !== Enum.ActuatorType.Motor) continue;

		motor.axis = hinge.Attachment0!.WorldAxis;
		// where the train's weight would settle its shaft: on its own, a light one reads far off the wheels it drives
		let rate = shaft.angularVelocity.sub(base.angularVelocity).Dot(motor.axis);
		rows.forEach((row, i) => (rate += motor.carried[i] * row.velocity));
		const wanted = (hinge.AngularVelocity - rate) / (dt * motor.response * motors.size());
		const limit = motor.drive.maxTorque;
		motor.drive.torque = math.clamp(motor.drive.torque + wanted * SPEED_MEMORY, -limit, limit);
		const torque = math.clamp(motor.drive.torque + wanted * SPEED_GAIN, -limit, limit);
		if (!finite(torque)) {
			motor.drive.torque = 0;
			continue;
		}

		shaft.total = shaft.total.add(motor.axis.mul(torque));
		base.total = base.total.sub(motor.axis.mul(torque));
		rows.forEach((row, i) => (row.force += motor.carried[i] * torque));
	}

	for (const { a, b, force } of rows) {
		for (const [side, sign] of [
			[a, 1],
			[b, -1],
		] as const) {
			const torque = side.axis.mul(sign * side.ratio * force);
			side.shaft.total = side.shaft.total.add(torque);
			side.housing.total = side.housing.total.sub(torque);
		}
	}
};

const step = (dt: number) => {
	if (dt <= 0) return;
	if (dirty || changed()) rebuild();

	measure(dt);
	for (const train of trains) drive(train, dt);
	for (const [, { torque, total }] of bodies) if (torque) torque.Torque = total;
};

/**
 * Turns the ends of gearboxes together without joints between them. Every shaft that gearboxes connect is solved as one
 * train, on the client that simulates the machine: each step gives each shaft the torque that brings all of them to one
 * speed, and each housing the opposite, so nothing is lost on the way through and nothing is pushed for free. A motor on
 * a shaft has its torque spread over the whole train, as its own light shaft cannot carry it.
 */
export namespace GearTrain {
	/** @client Connects the gearbox until the returned function is called */
	export function add(box: Gearbox): () => void {
		boxes.set(
			box,
			box.ends.map(() => ({ torque: 0, angle: 0 })),
		);
		dirty = true;
		connection ??= RunService.PreSimulation.Connect(step);

		return () => {
			if (!boxes.delete(box)) return;
			dirty = true;
			if (!boxes.isEmpty()) return;

			connection?.Disconnect();
			connection = undefined;
			clear();
			for (const [hinge, motor] of drives) release(hinge, motor);
		};
	}
}
