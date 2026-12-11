import { AssetService, CollectionService, Players, RunService, Workspace } from "@rbxts/services";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockLimits } from "shared/blocks/BlockLimits";
import { PublicEffects } from "shared/blocks/PublicEffects";
import { GameEnvironment } from "shared/data/GameEnvironment";
import { TagUtils } from "shared/utils/TagUtils";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: ["deploy", "steer", "brake"],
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
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type GliderModel = BlockModel & {
	Pack: BasePart;
	/** The canopy mesh, which each client folds into the pack's shape; painted with the block */
	Canopy: MeshPart;
};

// the Parachute's pack: pack-local point where the lines meet
const apex = new Vector3(-1.65, 0, 0);

// the canopy mesh, measured in Studio: the lines meet at this fraction of its size from its centre, the chord runs
// along X and the canopy opens along +Y
const meetFraction = new Vector3(-0.3 / 8.74, -0.5, 0);
// fixme: which end of the chord leads is not checked against the model
const chordForward = 1;

// fixme: tuning values, set to taste
const cruiseSpeed = 30; // studs/s along the heading
const cruiseSink = 6; // studs/s
const brakedSpeed = 12;
const brakedSink = 3;
const response = 1.5; // per second, how fast the velocity closes on the glide
const turnRate = 0.8; // rad/s at full steer
// the weight the canopy holds at cruise airspeed in ground-level air; it holds more the faster it flies
const ratedMass = 20;
const openSeconds = 1.5;
const packedFraction = 0.15; // packed size over open size
const upSmoothing = 4; // per second, how fast the canopy swings to where it pulls
const detachedSeconds = 6; // a cut-away canopy drifts this long, fading, before it is removed
// another player's canopy is placed from its owner's sends
const poseInterval = 1 / 15;
const poseSmoothing = 15; // per second

/*
 * The pack is the canopy mesh folded: its chord wrapped round the pack's cross-section, its span up the pack's height
 * and gathered in at its very ends, and its lines, which hang below it, drawn inside. A point comes out within a unit box,
 * which the pack's Canopy part sizes.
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

interface Folding {
	readonly meshId: string;
	readonly low: Vector3;
	readonly high: Vector3;
	/** Every pack shows this; its mesh is kept for the session */
	readonly packed: MeshPart;
}

let folding: Folding | false | undefined;
let foldingStarted = false;
// yields
const loadFolding = (meshId: string): Folding | undefined => {
	if (foldingStarted) {
		while (folding === undefined) task.wait();
		return folding || undefined;
	}
	foldingStarted = true;

	try {
		const mesh = AssetService.CreateEditableMeshAsync(Content.fromUri(meshId));
		let low = new Vector3(math.huge, math.huge, math.huge);
		let high = low.mul(-1);
		for (const id of mesh.GetVertices()) {
			const position = mesh.GetPosition(id);
			low = low.Min(position);
			high = high.Max(position);
		}
		for (const id of mesh.GetVertices()) mesh.SetPosition(id, foldPoint(mesh.GetPosition(id), low, high));
		for (const id of mesh.GetNormals() as number[]) mesh.ResetNormal(id);

		const packed = AssetService.CreateMeshPartAsync(Content.fromObject(mesh), {
			CollisionFidelity: Enum.CollisionFidelity.Box,
		});
		folding = { meshId, low, high, packed };
	} catch {
		folding = false;
	}
	return folding || undefined;
};

/** The backpack mesh from the parachute2 import, shown where the canopy cannot be folded */
const packedMeshId = "rbxassetid://104937872969964";
let packedFallback: MeshPart | false | undefined;
let packedFallbackStarted = false;
// yields
const loadPackedFallback = (): MeshPart | undefined => {
	if (packedFallbackStarted) {
		while (packedFallback === undefined) task.wait();
		return packedFallback || undefined;
	}
	packedFallbackStarted = true;

	try {
		packedFallback = AssetService.CreateMeshPartAsync(Content.fromUri(packedMeshId), {
			CollisionFidelity: Enum.CollisionFidelity.Box,
		});
	} catch {
		packedFallback = false;
	}
	return packedFallback || undefined;
};

/** The pack folded on this client, so the open canopy can unfold from where it lies */
const packs = new Map<MeshPart, string>();

const foldPack = (canopy: MeshPart) => {
	if (!canopy.IsDescendantOf(Workspace) || packs.has(canopy)) return;

	const meshId = canopy.MeshId;
	packs.set(canopy, meshId);
	canopy.AncestryChanged.Connect(() => {
		if (!canopy.IsDescendantOf(Workspace)) packs.delete(canopy);
	});

	task.spawn(() => {
		const packed = loadFolding(meshId)?.packed ?? loadPackedFallback();
		if (packed && canopy.Parent) canopy.ApplyMesh(packed);
	});
};

if (RunService.IsClient()) {
	CollectionService.GetInstanceAddedSignal(TagUtils.allTags.GLIDER_PACK).Connect((instance) => {
		if (instance.IsA("MeshPart")) foldPack(instance);
	});
	for (const instance of CollectionService.GetTagged(TagUtils.allTags.GLIDER_PACK)) {
		if (instance.IsA("MeshPart")) foldPack(instance);
	}
}

interface Glider {
	readonly canopy: MeshPart;
	readonly openSize: Vector3;
	/** Unfolding from the pack: the canopy's vertices, open as modelled and as folded in the pack */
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

const gliders = new Map<GliderModel, Glider>();

const smoothstep = (x: number) => x * x * (3 - 2 * x);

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
	// a canopy cut away has left the pack empty
	if (!glider.drift) block.Canopy.LocalTransparencyModifier = 0;
};

PublicEffects.register("publicParachutes", (shouldStop) => {
	for (const [block] of gliders) {
		if (shouldStop(block)) stow(block);
	}
});

const pose = (block: GliderModel, glider: Glider) => {
	const opened = smoothstep(glider.opened);
	const unfold = glider.unfold;
	const size = unfold ? glider.openSize : glider.openSize.mul(packedFraction + (1 - packedFraction) * opened);
	const forward = glider.heading.sub(glider.up.mul(glider.heading.Dot(glider.up)));
	const chord = forward.Magnitude > 1e-3 ? forward.Unit.mul(chordForward) : glider.heading;
	const meet = block.Pack.CFrame.PointToWorldSpace(apex);

	if (glider.canopy.Size !== size) glider.canopy.Size = size;
	const at = CFrame.fromMatrix(meet, chord, glider.up).mul(new CFrame(size.mul(meetFraction).mul(-1)));
	glider.canopy.CFrame = at;
	if (!unfold || glider.unfolded) return;

	// each vertex from where it lies folded in the pack out to where it is modelled
	const pack = block.Canopy.CFrame;
	const packSize = block.Canopy.Size;
	for (let i = 0; i < unfold.ids.size(); i++) {
		const folded = at.PointToObjectSpace(pack.PointToWorldSpace(unfold.packed[i].mul(packSize)));
		unfold.mesh.SetPosition(unfold.ids[i], folded.Lerp(unfold.open[i], opened));
	}
	if (glider.opened >= 1) glider.unfolded = true;
};

const fly = (block: GliderModel, glider: Glider, dt: number) => {
	const pack = block.Pack;
	glider.opened = math.min(glider.opened + dt / openSeconds, 1);
	const opened = smoothstep(glider.opened);

	if (glider.steer !== 0) {
		glider.heading = CFrame.fromAxisAngle(Vector3.yAxis, -glider.steer * turnRate * opened * dt).VectorToWorldSpace(
			glider.heading,
		);
	}

	const velocity = pack.AssemblyLinearVelocity;
	const glide = glider.heading
		.mul(cruiseSpeed + (brakedSpeed - cruiseSpeed) * glider.brake)
		.sub(Vector3.yAxis.mul(cruiseSink + (brakedSink - cruiseSink) * glider.brake));
	const mass = pack.AssemblyMass;
	let force = Vector3.yAxis.mul(mass * Workspace.Gravity).add(glide.sub(velocity).mul(mass * response));

	const density = Workspace.AirDensity / GameEnvironment.EarthAirDensity;
	const capacity =
		ratedMass * GameEnvironment.EarthGravity * (velocity.Magnitude / cruiseSpeed) ** 2 * density * opened;
	if (force.Magnitude > capacity) force = force.Magnitude > 1e-6 ? force.Unit.mul(capacity) : Vector3.zero;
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
		if (!block.FindFirstChild("Pack")) {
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

/** The open canopy, unfolding from the pack where this client could fold one; yields */
const openCanopy = (block: GliderModel): Pick<Glider, "canopy" | "unfold"> | undefined => {
	const meshId = (folding || undefined)?.meshId ?? packs.get(block.Canopy) ?? block.Canopy.MeshId;
	let mesh: EditableMesh | undefined;
	try {
		let unfold: Glider["unfold"];
		let created: MeshPart;
		if (folding) {
			mesh = AssetService.CreateEditableMeshAsync(Content.fromUri(meshId));
			const ids = mesh.GetVertices();
			const open = ids.map((id) => mesh!.GetPosition(id));
			const packed = open.map((p) => foldPoint(p, folding ? folding.low : p, folding ? folding.high : p));
			for (const id of mesh.GetNormals() as number[]) mesh.ResetNormal(id);
			// created open, so the part's size holds the mesh at one stud per unit
			created = AssetService.CreateMeshPartAsync(Content.fromObject(mesh), {
				CollisionFidelity: Enum.CollisionFidelity.Box,
			});
			unfold = { mesh, ids, open, packed };
		} else {
			created = AssetService.CreateMeshPartAsync(Content.fromUri(meshId), {
				CollisionFidelity: Enum.CollisionFidelity.Box,
			});
		}

		// ApplyMesh leaves the asset's rendering (DoubleSided, paint) on the clone
		const canopy = block.Canopy.Clone();
		canopy.ClearAllChildren();
		canopy.RemoveTag(TagUtils.allTags.GLIDER_PACK);
		canopy.ApplyMesh(created);
		canopy.Size = created.Size;
		created.Destroy();

		canopy.Name = "GliderCanopy";
		canopy.Anchored = true;
		canopy.CanCollide = false;
		canopy.CanQuery = false;
		canopy.CanTouch = false;
		canopy.Parent = Workspace;
		return { canopy, unfold };
	} catch {
		mesh?.Destroy();
		return undefined;
	}
};

const deploying = new Set<GliderModel>();
// yields
const deploy = (block: GliderModel, heading: Vector3) => {
	deploying.add(block);
	const opened = openCanopy(block);
	deploying.delete(block);
	if (!opened) return;
	if (!block.FindFirstChild("Pack") || gliders.has(block)) {
		opened.canopy.Destroy();
		opened.unfold?.mesh.Destroy();
		return;
	}

	const pack = block.Pack;
	const remote = PublicEffects.ownerOf(block) !== Players.LocalPlayer?.UserId;
	const { canopy, unfold } = opened;
	block.Canopy.LocalTransparencyModifier = 1;

	const glider: Glider = {
		canopy,
		unfold,
		unfolded: false,
		openSize: canopy.Size,
		remote,
		heading,
		up: pack.CFrame.RightVector.mul(-1),
		opened: 0,
		steer: 0,
		brake: 0,
		sinceSent: 0,
	};

	if (!remote) {
		const hook = new Instance("Attachment");
		hook.Name = "GliderLines";
		hook.Position = apex;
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
});

const update = ({ block, action, heading }: t.Infer<typeof updateEventType>) => {
	if (!PublicEffects.isShown("publicParachutes", block)) return;
	if (!block.FindFirstChild("Pack")) return;
	if (action === "detach") {
		detach(block);
		return;
	}
	if (gliders.has(block) || deploying.has(block)) return;

	const flat = horizontal(heading);
	if (!flat) return;
	task.spawn(() => deploy(block, flat)); // the mesh APIs yield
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

/** Where the machine is going, else where the block faces */
const initialHeading = (block: GliderModel) => {
	const pivot = block.GetPivot();
	return (
		horizontal(
			block.Pack.AssemblyLinearVelocity.Magnitude > 2 ? block.Pack.AssemblyLinearVelocity : Vector3.zero,
		) ??
		horizontal(pivot.LookVector) ??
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

		// first true deploys, the next cuts it away
		let deployed = false;
		let detached = false;
		this.onk(["deploy"], ({ deploy }) => {
			if (!deploy || detached) return;

			const action = deployed ? "detach" : "deploy";
			if (deployed) detached = true;
			deployed = true;
			events.update.sendOrBurn({ block: this.instance, action, heading: initialHeading(this.instance) }, this);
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
