import { AssetService, Players, ReplicatedStorage, RunService, Workspace } from "@rbxts/services";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockLimits } from "shared/blocks/BlockLimits";
import { PublicEffects } from "shared/blocks/PublicEffects";
import { Colors } from "shared/Colors";
import { GameEnvironment } from "shared/data/GameEnvironment";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: ["deploy", "steer", "brake", "canopySize", "canopyColor", "canopyImage"],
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
		canopySize: {
			displayName: "Canopy Size",
			tooltip: "The canopy's span; a larger one lifts and drags more, as a larger wing does",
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
			tooltip: "The ID of an image to wrap over the whole canopy in place of Canopy Color; empty for none",
			types: { string: { config: "" } },
			connectorHidden: true,
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type GliderModel = BlockModel & {
	Pack: BasePart;
	/** The canopy unfolds out of it */
	Bag: BasePart;
};

const template = () => ReplicatedStorage.Assets.Effects.GliderCanopy;

// the canopy mesh, measured in Studio: the lines meet at this fraction of its size from its centre, the chord runs
// along X and the canopy opens along +Y
const meetFraction = new Vector3(-0.3 / 8.74, -0.5, 0);

// from the parachute2 import, where the bag mesh is 5 x 10 x 8.42 and the canopy hangs from it: the lines keep their
// spread at that scale to the bag, and meet at this fraction of the bag's size from the bag's centre
const bagMeshHeight = 10;
const bagMeet = new Vector3(0.779 / 5, 2.599 / 10, -0.309 / 8.4189);
// fixme: which end of the chord leads is not checked against the model
const chordForward = 1;

// fixme: tuning values, set to taste
// the glide the rated mass trims to under a default-size canopy in ground-level air, in studs/s; lift and drag grow with
// the square of the airspeed and with the canopy's area, so a heavier machine flies the same path faster
const cruiseSpeed = 30;
const cruiseSink = 6;
const brakedSpeed = 12;
const brakedSink = 3;
const ratedMass = 20;
const sideDrag = 3; // a sideslip's drag over the trimmed lift
const turnRate = 0.8; // rad/s at full steer
const weathervane = 0.05; // per stud of airspeed, how fast the heading swings into the airflow
const openSeconds = 1.5;
const packedFraction = 0.15; // packed size over open size
const upSmoothing = 4; // per second, how fast the canopy swings to where it pulls
const detachedSeconds = 6; // a cut-away canopy drifts this long, fading, before it is removed
// another player's canopy is placed from its owner's sends
const poseInterval = 1 / 15;
const poseSmoothing = 15; // per second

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

interface Glider {
	readonly canopy: MeshPart;
	readonly openSize: Vector3;
	/** Studs per unit of the canopy mesh */
	readonly scale: number;
	/** Over a default-size canopy's */
	readonly area: number;
	/** Unfolding from the bag: the canopy's vertices, open as modelled and as folded in the bag */
	unfold?: {
		readonly mesh: EditableMesh;
		readonly ids: readonly number[];
		readonly open: readonly Vector3[];
		readonly packed: readonly Vector3[];
	};
	unfolded: boolean;
	readonly remote: boolean;
	heading: Vector3; // horizontal, unit
	up: Vector3; // the canopy's, unit
	opened: number; // 0 to 1, before easing
	steer: number;
	brake: number;
	force?: VectorForce;
	hook?: Attachment;
	target?: { readonly heading: Vector3; readonly up: Vector3 };
	sinceSent: number;
	// cut away: drifting from where it was let go
	drift?: { velocity: Vector3; age: number };
}

const sizeClamp = definition.input.canopySize.types.number.clamp;
const defaultSpan = definition.input.canopySize.types.number.config;

const gliders = new Map<GliderModel, Glider>();

const smoothstep = (x: number) => x * x * (3 - 2 * x);

/** Lift and drag per square stud/s of airspeed in ground-level air, from the glide the rated mass trims to */
const coefficients = (speed: number, sink: number) => {
	const squared = speed * speed + sink * sink;
	const weight = ratedMass * GameEnvironment.EarthGravity;
	return { lift: (weight * speed) / squared ** 1.5, drag: (weight * sink) / squared ** 1.5 };
};
const cruise = coefficients(cruiseSpeed, cruiseSink);
const braked = coefficients(brakedSpeed, brakedSink);

const horizontal = (v: Vector3) => {
	const flat = new Vector3(v.X, 0, v.Z);
	return flat.Magnitude > 1e-3 ? flat.Unit : undefined;
};

const stow = (block: GliderModel) => {
	const glider = gliders.get(block);
	if (!glider) return;

	glider.force?.Destroy();
	glider.hook?.Destroy();
	glider.canopy.Destroy();
	glider.unfold?.mesh.Destroy();
	gliders.delete(block);
};

PublicEffects.register("publicParachutes", (shouldStop) => {
	for (const [block] of gliders) {
		if (shouldStop(block)) stow(block);
	}
});

const meetOf = (block: GliderModel) => block.Bag.CFrame.PointToWorldSpace(bagMeet.mul(block.Bag.Size));

const pose = (block: GliderModel, glider: Glider) => {
	const opened = smoothstep(glider.opened);
	const unfold = glider.unfold;
	const size = unfold ? glider.openSize : glider.openSize.mul(packedFraction + (1 - packedFraction) * opened);
	const forward = glider.heading.sub(glider.up.mul(glider.heading.Dot(glider.up)));
	const chord = forward.Magnitude > 1e-3 ? forward.Unit.mul(chordForward) : glider.heading;
	const meet = meetOf(block);

	if (glider.canopy.Size !== size) glider.canopy.Size = size;
	const at = CFrame.fromMatrix(meet, chord, glider.up).mul(new CFrame(size.mul(meetFraction).mul(-1)));
	glider.canopy.CFrame = at;
	if (!unfold || glider.unfolded) return;

	// each vertex from where it lies folded in the bag out to where it is modelled
	const bag = block.Bag.CFrame;
	const bagSize = block.Bag.Size;
	for (let i = 0; i < unfold.ids.size(); i++) {
		const folded = at.PointToObjectSpace(bag.PointToWorldSpace(unfold.packed[i].mul(bagSize))).div(glider.scale);
		unfold.mesh.SetPosition(unfold.ids[i], folded.Lerp(unfold.open[i], opened));
	}
	if (glider.opened >= 1) glider.unfolded = true;
};

const fly = (block: GliderModel, glider: Glider, dt: number) => {
	const pack = block.Pack;
	glider.opened = math.min(glider.opened + dt / openSeconds, 1);
	const opened = smoothstep(glider.opened);

	const velocity = pack.AssemblyLinearVelocity;
	const speed = velocity.Magnitude;
	const flat = horizontal(velocity);
	if (flat) {
		glider.heading = glider.heading.Lerp(flat, 1 - math.exp(-dt * weathervane * speed)).Unit;
	}
	if (glider.steer !== 0) {
		glider.heading = CFrame.fromAxisAngle(Vector3.yAxis, -glider.steer * turnRate * opened * dt).VectorToWorldSpace(
			glider.heading,
		);
	}

	let force = Vector3.zero;
	if (speed > 1e-3) {
		const density = Workspace.AirDensity / GameEnvironment.EarthAirDensity;
		const pressure = speed * speed * density * opened * glider.area;
		const brake = glider.brake;
		const lift = cruise.lift + (braked.lift - cruise.lift) * brake;
		const drag = cruise.drag + (braked.drag - cruise.drag) * brake;

		const along = velocity.div(speed);
		const side = glider.heading.Cross(Vector3.yAxis);
		const slip = along.Dot(side);
		// the wing is pitched for its glide: air from far off that path stalls it, so it drags as a parachute does
		const glide = glider.heading.mul(cruiseSpeed).sub(Vector3.yAxis.mul(cruiseSink)).Unit;
		const pitched = Vector3.yAxis.mul(cruiseSpeed).add(glider.heading.mul(cruiseSink)).Unit;
		const stall = 1 - math.max(along.Dot(glide), 0);
		force = pitched.sub(along.mul(pitched.Dot(along))).mul(lift * pressure);
		force = force
			.sub(along.mul((drag + stall * lift) * pressure))
			.sub(side.mul(slip * math.abs(slip) * sideDrag * cruise.lift * pressure));
	}
	glider.force!.Force = force;

	// the lines run along the pull
	if (force.Magnitude > 1e-3) {
		glider.up = glider.up.Lerp(force.Unit, 1 - math.exp(-dt * upSmoothing)).Unit;
	}
};

const follow = (glider: Glider, dt: number) => {
	glider.opened = math.min(glider.opened + dt / openSeconds, 1);

	const target = glider.target;
	if (!target) return;

	const blend = 1 - math.exp(-dt * poseSmoothing);
	glider.heading = glider.heading.Lerp(target.heading, blend).Unit;
	glider.up = glider.up.Lerp(target.up, blend).Unit;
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
	events.pose.send({ block, heading: glider.heading, up: glider.up });
};

// connected only while a glider is out
let stepping: RBXScriptConnection | undefined;
const step = (dt: number) => {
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
			follow(glider, dt);
			pose(block, glider);
			continue;
		}

		fly(block, glider, dt);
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
	let unfold: Glider["unfold"];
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
		unfold = { mesh, ids, open, packed };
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

const deploying = new Set<GliderModel>();
// yields
const deploy = (block: GliderModel, heading: Vector3, color: Color3, image: number, span: number) => {
	// the template is the mesh at one stud per unit, its span along Z
	const sized = span / template().Size.Z;
	const bagScale = block.Bag.Size.Y / bagMeshHeight;
	deploying.add(block);
	const opened = openCanopy(color, image, bagScale / sized);
	deploying.delete(block);
	if (!block.FindFirstChild("Pack") || !block.FindFirstChild("Bag") || gliders.has(block)) {
		opened.canopy.Destroy();
		opened.unfold?.mesh.Destroy();
		return;
	}

	const pack = block.Pack;
	const remote = PublicEffects.ownerOf(block) !== Players.LocalPlayer?.UserId;
	const { canopy, unfold } = opened;
	// without an editable mesh the lines cannot be drawn in, so the canopy keeps the import's scale for them to meet the bag
	const scale = unfold ? sized : bagScale;

	const glider: Glider = {
		canopy,
		unfold,
		unfolded: false,
		openSize: canopy.Size.mul(scale),
		scale,
		area: (span / defaultSpan) ** 2,
		remote,
		heading,
		up: Vector3.yAxis,
		opened: 0,
		steer: 0,
		brake: 0,
		sinceSent: 0,
	};

	if (!remote) {
		const hook = new Instance("Attachment");
		hook.Name = "GliderLines";
		hook.Position = pack.CFrame.PointToObjectSpace(meetOf(block));
		hook.Parent = pack;

		const force = new Instance("VectorForce");
		force.RelativeTo = Enum.ActuatorRelativeTo.World;
		force.ApplyAtCenterOfMass = false;
		force.Attachment0 = hook;
		force.Force = Vector3.zero;
		force.Parent = pack;

		glider.hook = hook;
		glider.force = force;
	}

	gliders.set(block, glider);
	pose(block, glider);
	block.Pack.Destroying.Once(() => stow(block));
	stepping ??= RunService.Heartbeat.Connect(step);
};

const detach = (block: GliderModel) => {
	const glider = gliders.get(block);
	if (!glider || glider.drift) return;

	glider.force?.Destroy();
	glider.hook?.Destroy();
	glider.force = undefined;
	glider.hook = undefined;
	glider.drift = { velocity: block.Pack.AssemblyLinearVelocity, age: 0 };
};

/** A unit vector each, as the owner sends them; NaN fails the comparison */
const isUnit = (v: Vector3) => v.Magnitude >= 0.9 && v.Magnitude <= 1.1;
export const isValidGliderPose = (heading: Vector3, up: Vector3): boolean => isUnit(heading) && isUnit(up);

const updateEventType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<GliderModel>(),
	action: t.union(t.const("deploy"), t.const("detach")),
	heading: t.vector3,
	size: t.number,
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
	heading: t.vector3,
	up: t.vector3,
});

const receivePose = ({ block, heading, up }: t.Infer<typeof poseEventType>) => {
	const glider = gliders.get(block);
	if (!glider?.remote) return; // the owner's own send, fired locally too
	if (!isValidGliderPose(heading, up)) return;

	glider.target = { heading: heading.Unit, up: up.Unit };
};

const events = {
	update: new BlockSynchronizer("b_glider_update", updateEventType, update),
	pose: new BlockSynchronizer("b_glider_pose", poseEventType, receivePose, "UnreliableRemoteEvent"),
} as const;

/** Where the machine is going, else along the bag's depth, the axis the canopy's chord runs along in the import */
const initialHeading = (block: GliderModel) => {
	const pivot = block.GetPivot();
	return (
		horizontal(
			block.Pack.AssemblyLinearVelocity.Magnitude > 2 ? block.Pack.AssemblyLinearVelocity : Vector3.zero,
		) ??
		horizontal(pivot.RightVector) ??
		horizontal(pivot.UpVector) ??
		Vector3.xAxis
	);
};

export type { Logic as GliderParachuteBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, GliderModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const steer = this.initializeInputCache("steer");
		const brake = this.initializeInputCache("brake");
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

			glider.steer = math.clamp(steer.tryGet() ?? 0, -1, 1);
			glider.brake = math.clamp(brake.tryGet() ?? 0, 0, 1);
		});
	}
}

export const GliderParachuteBlock = {
	...BlockCreation.defaults,
	id: "gliderparachute",
	displayName: "Glider Parachute",
	description: "Opens a steerable wing that glides the machine forward; deploy again to cut it away",
	search: { partialAliases: ["paraglider", "parafoil", "wing", "drag"] },
	limitFamily: "parachutes",
	requirements: BlockLimits.achievements(["FALLEN_STAR"], 'Unlocked by the achievement "Fallen Star"'),

	logic: { definition, ctor: Logic, events },
} as const satisfies BlockBuilder;
