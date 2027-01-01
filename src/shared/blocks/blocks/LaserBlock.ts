import { RunService, Workspace } from "@rbxts/services";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { laseAblator } from "shared/blocks/blocks/AblatorBlock";
import { eraseDeposits } from "shared/blocks/blocks/SynthesizerBlock";
import { PublicEffects } from "shared/blocks/PublicEffects";
import { BlockManager } from "shared/building/BlockManager";
import { TagUtils } from "shared/utils/TagUtils";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const absoluteMaxDistance = 100000;

// never change
const partMaxSize = 2048;
const raycastInterval = 15000;
const beamRotation = CFrame.Angles(0, math.rad(90), 0);
const emptyFilter: Instance[] = [];

const workspacePlots = Workspace.WaitForChild("Plots");

const definition = {
	input: {
		alwaysEnabled: {
			displayName: "Always visible",
			types: {
				bool: {
					config: false,
				},
			},
		},
		maxDistance: {
			displayName: "Max distance",
			types: {
				number: {
					config: 2048,
					clamp: {
						showAsSlider: true,
						min: 0.1,
						max: absoluteMaxDistance,
					},
				},
			},
		},
		rayTransparency: {
			displayName: "Transparency",
			tooltip: "At 0, the beam erases your own Synthesizer lines and Ablators",
			types: {
				number: {
					config: 0.9,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 1,
					},
				},
			},
		},
		rayColor: {
			displayName: "Ray color",
			types: {
				color: {
					config: Color3.fromRGB(255, 255, 255),
				},
			},
		},
		dotColor: {
			displayName: "Dot color",
			types: {
				color: {
					config: Color3.fromRGB(255, 255, 255),
				},
			},
			connectorHidden: true,
		},
		enableReflections: {
			displayName: "Enable Reflections",
			tooltip: `Limit of ${math.ceil(absoluteMaxDistance / partMaxSize) - 1} bounces`,
			types: {
				bool: {
					config: false,
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		distance: {
			displayName: "Distance",
			types: ["number"],
		},
		targetColor: {
			displayName: "Target Color",
			types: ["vector3"],
			tooltip: "Black color (0, 0, 0) by default and if nothing found",
		},
	},
} satisfies BlockLogicFullBothDefinitions;

type LaserModel = BlockModel & {
	Ray: BasePart;
	Dot: BasePart;
};

const isReflective = (block: BasePart): boolean => {
	if (!block.IsDescendantOf(workspacePlots)) return false;
	if (block.HasTag(TagUtils.allTags.MIRROR_REFLECTIVE)) return true;
	return block.Material === Enum.Material.Glass; // && (part.Transparency <= 0.35 || part.Transparency === 0.3);
};

const reflect = (incomingVector: Vector3, normalVector: Vector3) => {
	return incomingVector.sub(normalVector.mul(2 * incomingVector.Dot(normalVector)));
};

const DOT_SIZE = 0.3;
const MAX_BEAM_COUNT = math.ceil(absoluteMaxDistance / partMaxSize) - 1;
const LASER_MAX_BOUNCES = MAX_BEAM_COUNT + 1; // readd back cause funny

/** Where one laser's beam goes: shared by the laser itself and by sensors that rebuild other players' beams */
export class LaserTrace {
	readonly origins: Vector3[] = [];
	readonly ends: Vector3[] = [];
	result: RaycastResult | undefined;
	totalDist = 0; // studs along the whole path, every bounce added up; -1 past the bounce limit
	endOrigin = Vector3.zero;
	endDir = Vector3.zero;

	private readonly params = new RaycastParams();
	private readonly selfFilter: Instance[];
	private filterCleared = false;

	constructor(laser: Instance) {
		this.selfFilter = [laser];
		this.params.ExcludeInstances = this.selfFilter;
	}

	private pushSegment(from: Vector3, to: Vector3) {
		this.origins.push(from);
		this.ends.push(to);
	}

	cast(origin: Vector3, direction: Vector3, maxDist: number, enableReflections: boolean, alwaysEnabled: boolean) {
		table.clear(this.origins);
		table.clear(this.ends);
		if (this.filterCleared) {
			this.params.ExcludeInstances = this.selfFilter;
			this.filterCleared = false;
		}

		this.result = undefined;
		this.totalDist = 0;
		let distanceLeft = maxDist;
		let bounces = 0;
		while (distanceLeft > 0) {
			const offset = direction.mul(0.001);
			let raycastRemaining = distanceLeft;

			let segmentStart = origin;
			let /** me */ hit: RaycastResult | undefined;

			// Raycast limit is 15,000 studs so it has to be segmented
			while (raycastRemaining > 0) {
				const rayDir = direction.mul(math.min(raycastRemaining, raycastInterval));
				hit = Workspace.Raycast(segmentStart.add(offset), rayDir, this.params);
				if (hit) break;
				raycastRemaining -= raycastInterval;
				segmentStart = segmentStart.add(rayDir);
			}

			if (hit) {
				const hitPos = hit.Position;
				const segmentDist = origin.sub(hitPos).Magnitude;

				this.pushSegment(origin, hitPos);
				this.result = hit;
				this.totalDist += segmentDist;

				if (!enableReflections || !isReflective(hit.Instance)) break;
				// [debug] display bounces
				// moveDisplay(db_normals[bounces], hitPos, undefined);
				const reflected = reflect(hitPos.sub(origin).Unit, hit.Normal);
				if (bounces === 0) {
					this.params.ExcludeInstances = emptyFilter;
					this.filterCleared = true;
				}
				origin = hitPos;
				direction = reflected;
				distanceLeft -= segmentDist;
				bounces++;

				if (bounces >= LASER_MAX_BOUNCES) {
					this.totalDist = -1;
					break;
				}
			} else {
				const missEnd = segmentStart;
				if (bounces !== 0 || alwaysEnabled) this.pushSegment(origin, missEnd);
				origin = missEnd;
				this.result = undefined;
				break;
			}
		}

		this.endOrigin = origin;
		this.endDir = direction;
	}
}

/**
 * Beam pool and dot for one laser model. The owning client raycasts and draws through this; a spectator is handed
 * the finished geometry over the synchronizer and draws through the same code, so there is one implementation of
 * the beam placement rather than one per side.
 *
 * The model's own `Ray` is only the clone source, never drawn with and never destroyed: on a spectator it is a
 * replicated part, and destroying it locally would not come back.
 */
class LaserBeams {
	private readonly beams: BasePart[] = [];
	private readonly folder = new Instance("Folder");
	private readonly dot;
	private next = 0;
	private prevNext = 0;
	private lastRayColor?: Color3;
	private lastTransparency?: number;

	constructor(model: LaserModel) {
		const source = model.Ray;
		source.Transparency = 1;

		this.dot = model.Dot;
		this.dot.Size = Vector3.one.mul(DOT_SIZE);

		// it was getting too cluttered
		this.folder.Name = "laserFolder";
		this.folder.Parent = model;

		for (let i = 0; i <= MAX_BEAM_COUNT; i++) {
			const clone = source.Clone();
			clone.Name = `Ray${i}`;
			clone.CanCollide = false;
			clone.CanQuery = false;
			this.beams.push(clone);
		}
	}

	/** Written only on change: an unchanged colour is 49 boundary crossings for nothing. */
	setRayColor(color: Color3) {
		if (this.lastRayColor === color) return;

		this.lastRayColor = color;
		for (const beam of this.beams) {
			beam.Color = color;
		}
	}
	setDotColor(color: Color3) {
		this.dot.Color = color;
	}
	setTransparency(transparency: number) {
		if (this.lastTransparency === transparency) return;

		this.lastTransparency = transparency;
		for (const beam of this.beams) {
			beam.Transparency = transparency;
		}
	}

	private drawBetween(origin: Vector3, target: Vector3) {
		const totalDist = origin.sub(target).Magnitude;
		const direction = target.sub(origin).Unit;

		for (let i = 0; i < totalDist; i += partMaxSize) {
			if (this.beams.size() <= this.next) return;

			const thisDist = math.min(partMaxSize, totalDist - i);
			const beam = this.beams[this.next++];
			const position = origin.add(direction.mul(i + thisDist / 2));

			beam.Size = new Vector3(thisDist, 0.1, 0.1);
			beam.CFrame = CFrame.lookAlong(position, direction).mul(beamRotation);
			if (beam.Parent !== this.folder) {
				beam.Parent = this.folder;
			}
		}
	}

	/** Parallel arrays rather than points: the caster already builds them that way, per segment, every tick. */
	draw(origins: readonly Vector3[], ends: readonly Vector3[], showDot: boolean, dotAt: Vector3, dotDir: Vector3) {
		this.next = 0;
		const segments = math.min(origins.size(), ends.size());
		for (let i = 0; i < segments; i++) {
			this.drawBetween(origins[i], ends[i]);
		}

		// Only the prefix used last time can still be parented, so the rest is not worth touching.
		for (let i = this.next; i < this.prevNext; i++) {
			this.beams[i].Parent = undefined;
		}
		this.prevNext = this.next;

		this.dot.Transparency = showDot ? (this.lastTransparency ?? 1) : 1;
		if (showDot) this.dot.CFrame = CFrame.lookAlong(dotAt, dotDir);
	}

	destroy() {
		for (const beam of this.beams) {
			beam.Destroy();
		}

		this.folder.Destroy();
		this.dot.Transparency = 1;
	}
}

/** Minimum seconds between replicated updates. A laser on a moving machine changes every frame. */
const SEND_INTERVAL = 1 / 15;
/** Minimum seconds between redraws of another player's laser at the Simple setting */
const SIMPLE_INTERVAL = 0.5;
/** Both ends of every segment, so the whole bounce chain fits with the first origin. */
const MAX_REPLICATED_POINTS = MAX_BEAM_COUNT + 2;

const pointList = t.array(t.vector3);
const updateDataType = t.interface({
	// `.as<LaserModel>()` is compile-time only, so the handler checks Ray and Dot itself. Not checked here: an update
	// already on its way when the server destroys the laser (leaving ride mode, damage) arrives for a model without
	// them, and a failed check here kicks the sender
	block: t.instance("Model").nominal("blockModel").as<LaserModel>(),
	// Bounded in the checker rather than in the handler: an oversized list would otherwise be broadcast to
	// every client before anything looked at it.
	points: t.custom(
		(value): value is Vector3[] => t.typeCheck(value, pointList) && value.size() <= MAX_REPLICATED_POINTS,
	),
	showDot: t.boolean,
	dotAt: t.vector3,
	dotDir: t.vector3,
	transparency: t.numberWithBounds(0, 1),
	rayColor: t.color,
	dotColor: t.color,
});
type UpdateData = t.Infer<typeof updateDataType>;

// what another client needs to rebuild the beam from the block's own position; sent whatever Public lasers says,
// since a sensor has to see a laser its owner chose not to show
const stateType = t.interface({
	block: t.instance("Model").nominal("blockModel"),
	color: t.color,
	maxDistance: t.numberWithBounds(0.1, absoluteMaxDistance),
	reflections: t.boolean,
	enabled: t.boolean,
});
export type LaserState = t.Infer<typeof stateType>;

/** Every running laser this client knows of, its own and other players' */
export const laserStates = new Map<BlockModel, LaserState>();
const recordState = (state: LaserState) => {
	if (BlockManager.manager.id.get(state.block) !== LaserBlock.id) return;
	if (!state.block.IsDescendantOf(Workspace)) return;
	if (!state.enabled) {
		laserStates.delete(state.block);
		spectated.get(state.block as LaserModel)?.destroy();
		spectated.delete(state.block as LaserModel);
		pending.delete(state.block as LaserModel);
		return;
	}

	const known = laserStates.has(state.block);
	laserStates.set(state.block, state);
	if (!known) state.block.Destroying.Once(() => laserStates.delete(state.block));
};

/** One trace per laser per frame, however many blocks look at it */
const traces = new Map<BlockModel, { readonly trace: LaserTrace; at: number }>();
const traceOf = (state: LaserState) => {
	const block = state.block;
	let entry = traces.get(block);
	if (!entry) {
		entry = { trace: new LaserTrace(block), at: -1 };
		traces.set(block, entry);
		block.Destroying.Once(() => traces.delete(block));
	}

	const now = time();
	if (entry.at !== now) {
		entry.at = now;
		const pivot = block.GetPivot();
		entry.trace.cast(pivot.Position, pivot.UpVector, state.maxDistance, state.reflections, false);
	}
	return entry.trace;
};

/**
 * Calls `visit` for every laser this client knows of whose beam ends on `target`, drawn or not, a bounced beam where
 * it finally lands. `position` and `reach` are the target's middle and how far its parts reach from it
 */
export const forEachLaserOn = (
	target: BlockModel,
	position: Vector3,
	reach: number,
	visit: (state: LaserState, trace: LaserTrace) => void,
) => {
	for (const [laser, state] of laserStates) {
		if (!state.reflections) {
			// a straight beam that cannot come near the target needs no raycast
			const laserPivot = laser.GetPivot();
			const toTarget = position.sub(laserPivot.Position);
			const along = toTarget.Dot(laserPivot.UpVector);
			if (along < -reach || along > state.maxDistance + reach) continue;
			if (toTarget.sub(laserPivot.UpVector.mul(along)).Magnitude > reach) continue;
		}

		const trace = traceOf(state);
		if (!trace.result?.Instance.IsDescendantOf(target) || trace.totalDist < 0) continue;

		visit(state, trace);
	}
};

/** Lasers this client owns. Their own logic draws every frame, so a replicated payload must not fight it. */
const locallyDriven = new Set<LaserModel>();
const spectated = new Map<LaserModel, LaserBeams>();
const pending = new Map<LaserModel, UpdateData>();
PublicEffects.register("publicLasers", (shouldStop) => {
	for (const [block, beams] of spectated) {
		if (!shouldStop(block)) continue;

		beams.destroy();
		spectated.delete(block);
	}
	for (const [block] of pending) {
		if (shouldStop(block)) pending.delete(block);
	}
});
// One payload is handled at a time, so the expansion buffers are shared rather than per block.
const scratchOrigins: Vector3[] = [];
const scratchEnds: Vector3[] = [];

let simple = false;
const lastDrawn = new Map<LaserModel, number>();

export namespace LaserReplication {
	export function setSimple(value: boolean) {
		simple = value;
	}
}

const draw = ({ block, points, showDot, dotAt, dotDir, transparency, rayColor, dotColor }: UpdateData) => {
	if (!PublicEffects.isShown("publicLasers", block)) return;
	if (locallyDriven.has(block)) return;
	if (!block.IsDescendantOf(Workspace)) return;
	// LaserBeams reaches for both
	if (!block.FindFirstChild("Ray")?.IsA("BasePart") || !block.FindFirstChild("Dot")?.IsA("BasePart")) return;

	let beams = spectated.get(block);
	if (!beams) {
		beams = new LaserBeams(block);
		spectated.set(block, beams);
		block.Destroying.Once(() => {
			spectated.get(block)?.destroy();
			spectated.delete(block);
			lastDrawn.delete(block);
			pending.delete(block);
		});
	}

	beams.setRayColor(rayColor);
	beams.setDotColor(dotColor);
	beams.setTransparency(transparency);

	table.clear(scratchOrigins);
	table.clear(scratchEnds);
	for (let i = 0; i + 1 < points.size(); i++) {
		// Read out before pushing: a sparse array survives t.array, which stops counting at the first gap, and
		// pushing the resulting nil grows neither list — leaving the two out of step by one.
		const from = points[i] as Vector3 | undefined;
		const to = points[i + 1] as Vector3 | undefined;
		if (!from || !to) continue;

		scratchOrigins.push(from);
		scratchEnds.push(to);
	}

	beams.draw(scratchOrigins, scratchEnds, showDot, dotAt, dotDir);
	lastDrawn.set(block, time());
};

// The newest payload waits for the interval rather than being dropped, so a laser that stops moving ends where it stopped
const update = (data: UpdateData) => {
	if (!simple) return draw(data);

	const waitSeconds = (lastDrawn.get(data.block) ?? 0) + SIMPLE_INTERVAL - time();
	if (waitSeconds <= 0) return draw(data);

	const waiting = pending.has(data.block);
	pending.set(data.block, data);
	if (waiting) return;

	task.delay(waitSeconds, () => {
		const latest = pending.get(data.block);
		pending.delete(data.block);
		if (latest) draw(latest);
	});
};

export type LaserBlockLogic = typeof Logic;

@injectable
class Logic extends InstanceBlockLogic<typeof definition, LaserModel> {
	static readonly events = {
		update: new BlockSynchronizer<UpdateData>("laser_update", updateDataType, update),
		state: new BlockSynchronizer<LaserState>("laser_state", stateType, recordState),
	} as const;

	constructor(block: InstanceBlockLogicArgs, @tryInject playerData?: PlayerDataStorage) {
		super(definition, block);

		const beams = new LaserBeams(this.instance);

		/*
		// laser normal debug
		const db = new Instance("Part");
		db.Size = new Vector3(0.5, 0.5, 2);
		db.CanCollide = false;
		db.CanQuery = false;
		db.CanTouch = false;
		db.Transparency = 0.5;

		function moveDisplay(disp: Part, pos: Vector3, normal: Vector3) {
			disp.CFrame = new CFrame(pos, pos.add(normal)).add(normal.mul(disp.Size.Z / 2));
			disp.Parent = laserFolder;
		}

		const db_normals: Part[] = [];
		for (let i=0; i<30; i++) {
			db_normals.push(db.Clone());
		}*/

		locallyDriven.add(this.instance);
		// also on destroy: a machine that fails to start is destroyed without ever being enabled, so never disabled
		const release = () => {
			locallyDriven.delete(this.instance);
			beams.destroy();
		};
		this.onDisable(release);
		this.onDestroy(release);

		const trace = new LaserTrace(this.instance);

		let pendingSend = false;
		let lastSend = 0;
		let prevSegmentOrigins: Vector3[] = [];
		let prevSegmentEnds: Vector3[] = [];
		let prevHadResult = false;
		let lastAlwaysEnabled = false;
		let lastTransparency = 0;
		let needsRedraw = true;

		// Kept for the payload as well as the draw: every send carries complete state, so a joining player is
		// replayed the colours too rather than a beam in the template's default.
		let lastRayColor = Color3.fromRGB(255, 255, 255);
		let lastDotColor = lastRayColor;
		this.onk(["rayColor"], ({ rayColor }) => {
			lastRayColor = rayColor;
			beams.setRayColor(rayColor);
			pendingSend = true;
		});
		this.onkFirstInputs(["dotColor"], ({ dotColor }) => {
			lastDotColor = dotColor;
			beams.setDotColor(dotColor);
			pendingSend = true;
		});
		this.onk(["rayTransparency"], ({ rayTransparency }) => {
			beams.setTransparency(rayTransparency);
		});

		let lastMaxDistance: number | undefined;
		let lastReflections = false;
		this.onAlwaysInputs(({ maxDistance, alwaysEnabled, rayTransparency, enableReflections }, { dt }) => {
			lastMaxDistance = maxDistance;
			lastReflections = enableReflections;
			const pivot = this.instance.GetPivot();
			trace.cast(
				pivot.Position,
				pivot.UpVector,
				math.min(maxDistance, absoluteMaxDistance),
				enableReflections,
				alwaysEnabled,
			);

			if (rayTransparency === 0 && RunService.IsClient()) {
				for (let i = 0; i < trace.origins.size(); i++) eraseDeposits(trace.origins[i], trace.ends[i]);
				if (trace.result) laseAblator(trace.result.Instance, dt);
			}

			// Only update visual if
			// A. alwaysEnabled
			// B. result changed
			let changed =
				alwaysEnabled !== lastAlwaysEnabled ||
				rayTransparency !== lastTransparency ||
				(trace.result !== undefined) !== prevHadResult ||
				trace.origins.size() !== prevSegmentOrigins.size();
			if (!changed) {
				for (let i = 0; i < trace.origins.size(); i++) {
					if (trace.origins[i] !== prevSegmentOrigins[i] || trace.ends[i] !== prevSegmentEnds[i]) {
						changed = true;
						break;
					}
				}
			}
			if (changed) {
				needsRedraw = true;
				pendingSend = true;
				prevHadResult = trace.result !== undefined;
				lastAlwaysEnabled = alwaysEnabled;
				lastTransparency = rayTransparency;
				prevSegmentOrigins = table.clone(trace.origins);
				prevSegmentEnds = table.clone(trace.ends);
			}

			const hitColor = trace.result?.Instance.Color;
			this.output.targetColor.set("vector3", hitColor ? hitColor.toVector3() : Vector3.zero);
			this.output.distance.set("number", trace.result !== undefined ? trace.totalDist : -1);
		});

		if (!RunService.IsClient()) return;
		this.event.subscribe(RunService.PreRender, () => {
			if (!lastAlwaysEnabled && !needsRedraw) return;
			needsRedraw = false;

			beams.draw(
				trace.origins,
				trace.ends,
				lastAlwaysEnabled || trace.result !== undefined,
				trace.result?.Position ?? trace.endOrigin,
				trace.endDir,
			);
		});

		let lastState: LaserState | undefined;
		let stateSentAt = 0;
		this.event.subscribe(RunService.PostSimulation, () => {
			if (lastMaxDistance === undefined) return;

			const maxDistance = math.clamp(lastMaxDistance, 0.1, absoluteMaxDistance);
			if (
				lastState?.color === lastRayColor &&
				lastState.maxDistance === maxDistance &&
				lastState.reflections === lastReflections
			)
				return;

			const now = time();
			if (now - stateSentAt < SEND_INTERVAL) return;

			stateSentAt = now;
			lastState = {
				block: this.instance,
				color: lastRayColor,
				maxDistance,
				reflections: lastReflections,
				enabled: true,
			};
			Logic.events.state.sendOrBurn(lastState, this);
		});
		this.onDisable(() => {
			if (this.isDestroying() || !lastState) return;
			// a maxDistance of its own: a NaN in the last state may be what burned the block
			Logic.events.state.send({ ...lastState, maxDistance: 0.1, reflections: false, enabled: false });
		});

		// Rate-limited rather than per-tick: a laser on a moving machine changes every frame, and one send per
		// laser per frame is what makes this unaffordable. pendingSend survives the throttle, so whatever the
		// geometry settles on is always the last thing sent.
		this.event.subscribe(RunService.PostSimulation, () => {
			if (!pendingSend) return;

			const now = time();
			if (now - lastSend < SEND_INTERVAL) return;
			if (!playerData?.config.get().replication.publicLasers) return;

			lastSend = now;
			pendingSend = false;

			// Contiguous by construction: each bounce continues from the previous hit, so the segment pairs are
			// one polyline and only the ends need sending after the first origin.
			const points: Vector3[] = [];
			if (trace.origins.size() > 0) {
				points.push(trace.origins[0]);
				for (const to of trace.ends) {
					points.push(to);
				}
			}

			// Burn rather than send: the server kicks on a failed type check, and a NaN reaching transparency
			// would take the player down with it.
			Logic.events.update.sendOrBurn(
				{
					block: this.instance,
					points,
					showDot: lastAlwaysEnabled || prevHadResult,
					dotAt: trace.result?.Position ?? trace.endOrigin,
					dotDir: trace.endDir,
					transparency: lastTransparency,
					rayColor: lastRayColor,
					dotColor: lastDotColor,
				},
				this,
			);
		});
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Measuring");
	article.addHeader("What the beam hits");
	article.addBody(
		"The laser shoots straight out along the block's up axis, from its center. It ignores the laser block itself.",
	);
	article.addBody(
		`<b>Distance</b> is how far the beam traveled to what it hit, in studs. It is -1 when the beam hits nothing within <b>Max distance</b>, which goes up to ${absoluteMaxDistance}.`,
	);
	article.addBody(
		"<b>Target Color</b> is the color of the part the beam hit, from 0 to 255 for red, green and blue. It is (0, 0, 0) when nothing is hit.",
	);

	article.addPage("Reflections");
	article.addHeader("Bouncing off mirrors");
	article.addBody(
		"With <b>Enable Reflections</b> on, the beam bounces off Glass and mirror blocks on any build. <b>Distance</b> is then the length of the whole path, with every bounce added up. <b>Max distance</b> limits the whole path.",
	);
	article.addBody(
		`After a bounce, the beam can hit the laser block itself. If it bounces more than ${MAX_BEAM_COUNT} times, <b>Distance</b> is -1.`,
	);

	article.addPage("Looks");
	article.addHeader("Beam and dot");
	article.addBody(
		"The dot shows only while the beam hits something. The beam shows only while it hits something or has bounced. With <b>Always visible</b> on, both show all the time, and the dot sits at the end of <b>Max distance</b>.",
	);
	article.addBody(
		"<b>Transparency</b> applies to both the beam and the dot. At 0, the beam also cuts through any line your own Synthesizers have laid where it crosses it, and removes the coating of your own Ablators. Other players see your laser unless you or they set <b>Public lasers</b> to Off in the settings. A player who sets it to Simple sees other players' lasers update about twice a second.",
	);
});

export const LaserBlock = {
	...BlockCreation.defaults,
	id: "laser",
	displayName: "Laser pointer",
	description: "shoot beem boom target!",
	logic: { definition, ctor: Logic, events: Logic.events },
	page,
	search: { partialAliases: ["sensor", "beam", "range"] },
} as const satisfies BlockBuilder;
