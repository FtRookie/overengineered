import { Players, RunService, Workspace } from "@rbxts/services";
import { Colors } from "engine/shared/Colors";
import { Element } from "engine/shared/Element";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockLimits } from "shared/blocks/BlockLimits";
import { heatWorkAttribute } from "shared/HeatSources";
import { VectorUtils } from "shared/utils/VectorUtils";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const filamentSegments = 50000;
const defaultWidth = 0.4;
const maxPartSize = 2048; // BasePart.Size upper bound per axis
// how far, as a fraction of the width, a lengthened segment may stray from the path it stands in for
const inlineTolerance = 0.15; // above the rounding below, which moves a node up to 0.09 of a width
const maxRunNodes = 32;
// newest pieces of the line being laid, which the tip sits in or just past; the layer ray skips them
const ownRecent = 3;
// nodes are rounded to this fraction of the width, so passes that differ by a hair land on the same points
const snapFraction = 0.1;
// cos 30°: a bend sharper than this, made under a width from the last node, is laid up to its corner
const turnCosine = math.cos(math.rad(30));
// cubic studs of line laid per second, on a surface and in the air, above which the tip lays nothing until it slows down
const surfaceRate = 50;
const airRate = 10;

const definition = {
	inputOrder: ["extrude", "width", "shape", "color", "surface", "clear"],
	input: {
		extrude: {
			displayName: "Extrude",
			types: {
				bool: {
					config: false,
				},
			},
		},
		width: {
			displayName: "Width",
			tooltip: "The line's thickness and the distance between its points, in studs",
			types: {
				number: {
					config: defaultWidth,
					clamp: {
						showAsSlider: true,
						min: 0.1,
						max: 4,
					},
				},
			},
		},
		shape: {
			displayName: "Shape",
			types: {
				enum: {
					config: "round",
					elementOrder: ["round", "square"],
					elements: {
						round: { displayName: "Round", tooltip: "A line with a round cross-section" },
						square: { displayName: "Square", tooltip: "A line with a square cross-section" },
					},
				},
			},
			connectorHidden: true,
		},
		color: {
			displayName: "Color",
			types: {
				color: {
					config: Colors.white,
				},
			},
		},
		surface: {
			displayName: "On Surfaces",
			tooltip: "Lays on a surface or line within half a width. Off lays it in the air",
			types: {
				bool: {
					config: true,
				},
			},
			connectorHidden: true,
		},
		clear: {
			displayName: "Clear",
			tooltip: "Removes everything this block has deposited",
			types: BlockConfigDefinitions.bool,
			configHidden: true,
		},
	},
	output: {
		filament: {
			displayName: "Filament Used",
			unit: "Percentage",
			tooltip: "How much of your shared filament has been laid so far, from 0 to 100",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

// pieces laid by all of the player's synthesizers this ride; block logic runs only on the owner's client
let filamentUsed = 0;

// collides with nothing but itself, so only the block's own cast finds the line and other raycasts pass through it
const collisionGroup = "Synthesized";

const newSegment = () => {
	const segment = new Instance("Part");
	segment.Name = "Segment";
	segment.Material = Enum.Material.SmoothPlastic;
	segment.Anchored = true;
	segment.CanCollide = false;
	segment.CanTouch = false;
	segment.CastShadow = false;
	segment.Massless = true;
	segment.CollisionGroup = collisionGroup;
	return segment;
};

/** Every folder of laid line on this client, which are all the player's own */
const folders = new Set<Folder>();
/** Set on a piece {@link eraseDeposits} has shortened, which its block must not lengthen again */
const cutAttribute = "cut";
/** Pieces one call takes a bite out of; the rest wait for the next */
const maxCuts = 16;
const eraseParams = new RaycastParams();
eraseParams.CollisionGroup = collisionGroup;

const slide = (segment: Part, along: number) => {
	const weld = segment.FindFirstChildOfClass("Weld");
	if (weld) weld.C0 = weld.C0.mul(new CFrame(along, 0, 0));
	else segment.CFrame = segment.CFrame.mul(new CFrame(along, 0, 0));
};
/** Opens a gap as wide as the line around `at`; an end shorter than half its width goes with it */
const cutAt = (segment: Part, at: Vector3) => {
	const { X: length, Y: thickness } = segment.Size;
	const x = segment.CFrame.PointToObjectSpace(at).X;
	const before = x - thickness / 2 + length / 2;
	const after = length / 2 - (x + thickness / 2);
	const shorten = (piece: Part, size: number, along: number) => {
		piece.SetAttribute(cutAttribute, true);
		piece.Size = new Vector3(size, thickness, thickness);
		slide(piece, along);
	};

	const keepsBefore = before >= thickness / 2;
	if (after >= thickness / 2) {
		const rest = keepsBefore ? segment.Clone() : segment;
		shorten(rest, after, (length - after) / 2);
		rest.Parent = segment.Parent;
	} else if (!keepsBefore) {
		segment.Destroy();
	}
	if (keepsBefore) shorten(segment, before, (before - length) / 2);
};

/** @client Cuts the player's laid lines wherever the segment between the points crosses them */
export const eraseDeposits = (from: Vector3, to: Vector3) => {
	if (folders.isEmpty()) return;

	const direction = to.sub(from);
	for (let i = 0; i < maxCuts; i++) {
		const hit = Workspace.Raycast(from, direction, eraseParams);
		const segment = hit?.Instance;
		if (!hit || !segment?.IsA("Part") || !folders.has(segment.Parent as Folder)) return;

		cutAt(segment, hit.Position);
	}
};

// the hotend is heated while Extrude is true, which every client is told so it can see the heat
const hotendType = t.interface({
	block: t.instance("Model").nominal("blockModel"),
	heated: t.boolean,
});
const events = {
	hotend: new BlockSynchronizer("b_synthesizer_hotend", hotendType, ({ block, heated }) =>
		block.SetAttribute(heatWorkAttribute, heated ? 1 : 0),
	),
} as const;

export type { Logic as SynthesizerBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);
		if (!RunService.IsClient()) return;

		this.onk(["extrude"], ({ extrude }) =>
			events.hotend.sendOrBurn({ block: this.instance, heated: extrude }, this),
		);

		// the logic is built only when the machine is, on the switch from build mode to ride (RideMode.onSwitchFromPrev),
		// so this refills the filament after every return to build mode
		filamentUsed = 0;

		const extrude = this.initializeInputCache("extrude");
		const width = this.initializeInputCache("width");
		const color = this.initializeInputCache("color");

		let shape: Enum.PartType = Enum.PartType.Cylinder;
		this.onkFirstInputs(["shape"], (inputs) => {
			shape = inputs.shape === "square" ? Enum.PartType.Block : Enum.PartType.Cylinder;
		});

		let folder: Folder | undefined;
		// what the line is welded to; the points below are in its space, or in world space without one
		let base: BasePart | undefined;
		let last: Vector3 | undefined;
		// the newest node, while it is still under a width from the last one laid
		let pending: { readonly at: Vector3; readonly thickness: number } | undefined;
		// the newest segment, lengthened while the line keeps going straight instead of taking another
		let run:
			| {
					readonly segment: Part;
					readonly start: Vector3;
					// every node after the start, its last the end; thinned to every other one past maxRunNodes
					nodes: Vector3[];
					readonly thickness: number;
					readonly color: Color3;
					readonly startExtra: number;
			  }
			| undefined;

		const recent: Part[] = [];
		const layerParams = new RaycastParams();
		layerParams.CollisionGroup = collisionGroup;

		const take = (partShape: Enum.PartType, tint: Color3) => {
			if (!folder) {
				folder = new Instance("Folder");
				folder.Name = "Synthesized";
				folder.Parent = Workspace;
				folders.add(folder);
			}

			const segment = newSegment();
			filamentUsed++;
			segment.Shape = partShape;
			segment.Color = tint;
			segment.Parent = folder;

			recent.push(segment);
			if (recent.size() > ownRecent) recent.remove(0);
			layerParams.ExcludeInstances = recent;
			return segment;
		};

		const place = (segment: Part, at: CFrame) => {
			let weld = segment.FindFirstChildOfClass("Weld");
			if (!base) {
				weld?.Destroy();
				segment.Anchored = true;
				segment.CFrame = at;
				return;
			}

			// unanchored before it joins: welded while anchored, it anchors the assembly it joins, which stops it dead
			segment.Anchored = false;
			if (!weld) {
				weld = new Instance("Weld");
				weld.Part1 = segment;
				weld.Parent = segment;
			}
			weld.C0 = at;
			weld.Part0 = base;
		};

		// the length is sized on X, the axis a cylinder runs along; the quarter turn lines X up with the travel
		// direction, and lookAt's up default keeps a square line's faces level with whatever the line is in the space of.
		// Each end reaches past its node so a bend leaves no gap: a quarter width at the end of a line, and at a joint
		// only the half width times tan(half the bend) that closes the outer corner, as more leaves the flat end
		// sticking out of the curve.
		const stretch = (
			segment: Part,
			from: Vector3,
			to: Vector3,
			length: number,
			thickness: number,
			startExtra: number,
			endExtra: number,
		) => {
			segment.Size = new Vector3(length + startExtra + endExtra, thickness, thickness);
			const centre = from
				.add(to)
				.div(2)
				.add(to.sub(from).Unit.mul((endExtra - startExtra) / 2));
			place(segment, CFrame.lookAt(centre, centre.add(to.sub(from))).mul(CFrame.Angles(0, math.pi / 2, 0)));
		};
		const jointExtra = (into: Vector3, out: Vector3, thickness: number) => {
			const bend = math.acos(math.clamp(into.Unit.Dot(out.Unit), -1, 1));
			return math.min(thickness / 4, (thickness / 2) * math.tan(bend / 2));
		};

		const deposit = (from: Vector3, to: Vector3, distance: number, thickness: number) => {
			const tint = color.tryGet() ?? Colors.white;
			const current = run;
			if (current && current.thickness === thickness && current.color === tint) {
				const offset = to.sub(current.start);
				const length = offset.Magnitude;
				const direction = offset.div(length);
				const tolerance = thickness * inlineTolerance;
				const onChord = (node: Vector3) => {
					const fromStart = node.sub(current.start);
					return fromStart.sub(direction.mul(fromStart.Dot(direction))).Magnitude <= tolerance;
				};

				if (
					to.sub(current.nodes[current.nodes.size() - 1]).Dot(direction) > 0 &&
					length + thickness / 2 <= maxPartSize &&
					current.nodes.all(onChord)
				) {
					stretch(current.segment, current.start, to, length, thickness, current.startExtra, thickness / 4);
					current.nodes.push(to);
					if (current.nodes.size() > maxRunNodes) {
						current.nodes = current.nodes.filter((_, i) => i % 2 === 1 || i === current.nodes.size() - 1);
					}
					return;
				}
			}

			let startExtra = thickness / 4;
			if (current && current.thickness === thickness) {
				const runEnd = current.nodes[current.nodes.size() - 1];
				startExtra = jointExtra(runEnd.sub(current.start), to.sub(from), thickness);
				const length = runEnd.sub(current.start).Magnitude;
				stretch(current.segment, current.start, runEnd, length, thickness, current.startExtra, startExtra);
			}

			const segment = take(shape, tint);
			stretch(segment, from, to, distance, thickness, startExtra, thickness / 4);
			run = { segment, start: from, nodes: [to], thickness, color: tint, startExtra };
		};

		// a block that never moves leaves a ball, or a cube for a square line
		const dot = (at: Vector3, thickness: number) => {
			const segment = take(
				shape === Enum.PartType.Block ? Enum.PartType.Block : Enum.PartType.Ball,
				color.tryGet() ?? Colors.white,
			);
			segment.Size = Vector3.one.mul(thickness);
			place(segment, new CFrame(at));
			run = undefined;
		};

		const endLine = () => {
			last = undefined;
			pending = undefined;
			run = undefined;
			base = undefined;
			recent.clear();
			layerParams.ExcludeInstances = recent;
		};

		// lays the travel since the last node, under a width, that would otherwise be dropped where the line stops
		const finishLine = () => {
			if (last && pending && filamentUsed < filamentSegments) {
				const distance = pending.at.sub(last).Magnitude;
				if (distance > pending.thickness * snapFraction) deposit(last, pending.at, distance, pending.thickness);
			}
			endLine();
		};

		const removeAll = () => {
			if (folder) folders.delete(folder);
			folder?.Destroy();
			folder = undefined;
			endLine();
		};

		const excluded: Instance[] = [this.instance];
		const params = new RaycastParams();
		params.ExcludeInstances = excluded;
		params.IgnoreWater = true;

		// A ball the width of the line is swept down the tip's axis, so a surface up to a whole width out to the side
		// still carries the line. A part it meets above the tip is beside the line, not under it, and is passed over
		// for this cast only.
		const sweep = (from: Vector3, direction: Vector3, radius: number, cast: RaycastParams, ceiling: number) => {
			const up = direction.Unit.mul(-1);
			const own = cast.ExcludeInstances ?? [];
			const passed = [...own];
			let hit = Workspace.Spherecast(from, radius, direction, cast);
			while (hit && hit.Position.Dot(up) > ceiling) {
				passed.push(hit.Instance);
				cast.ExcludeInstances = passed;
				hit = Workspace.Spherecast(from, radius, direction, cast);
			}
			cast.ExcludeInstances = own;
			return hit;
		};
		// an avatar, or a part rigidly attached to this block and so moving with the tip, joins the exclusions and the
		// cast is made again, so the line lands on what is under it
		const worldBelow = (from: Vector3, direction: Vector3, radius: number, ceiling: number, ownRoot: BasePart) => {
			let hit = sweep(from, direction, radius, params, ceiling);
			while (hit) {
				const model = hit.Instance.FindFirstAncestorWhichIsA("Model");
				const avatar = model && Players.GetPlayerFromCharacter(model) ? model : undefined;
				if (!avatar && hit.Instance.AssemblyRootPart !== ownRoot) return hit;

				excluded.push(avatar ?? hit.Instance);
				params.ExcludeInstances = excluded;
				hit = sweep(from, direction, radius, params, ceiling);
			}
		};
		const surfaceBelow = (
			from: Vector3,
			direction: Vector3,
			layerDirection: Vector3,
			radius: number,
			ceiling: number,
			ownRoot: BasePart,
		) => {
			const hit = worldBelow(from, direction, radius, ceiling, ownRoot);
			const layer = folder && sweep(from, layerDirection, radius, layerParams, ceiling);
			return layer && (!hit || layer.Distance < hit.Distance) ? layer : hit;
		};
		// a line laid on an earlier one is welded to what that one is welded to
		const baseOf = (surface: BasePart): BasePart | undefined => {
			if (surface.Parent === folder) return surface.FindFirstChildOfClass("Weld")?.Part0;
			return surface.IsA("Terrain") ? undefined : surface;
		};

		const node = (point: Vector3, thickness: number) =>
			VectorUtils.roundVector3To(base ? base.CFrame.PointToObjectSpace(point) : point, thickness * snapFraction);

		let onSurfaces = true;
		this.onkFirstInputs(["surface"], ({ surface }) => (onSurfaces = surface));

		// How fast the tip moves over what it lays on, in studs per second, measured each physics step while extruding:
		// the logic ticks out of step with physics, so one tick sees a varying number of steps of travel. Undefined until
		// the first step has been measured
		let speed: number | undefined;
		// what the tip was over on the last tick; the speed is measured in its space, or in world space without one
		let over: BasePart | undefined;
		let measuring: RBXScriptConnection | undefined;
		const nozzleOf = (primary: BasePart) => primary.Position.add(primary.CFrame.UpVector.mul(-primary.Size.Y / 2));
		const inSpace = (point: Vector3, space: BasePart | undefined) =>
			space ? space.CFrame.PointToObjectSpace(point) : point;
		const startMeasuring = (primary: BasePart) => {
			let space = over;
			let at = inSpace(nozzleOf(primary), space);
			measuring = RunService.PostSimulation.Connect((dt) => {
				if (dt <= 0) return;

				const here = inSpace(nozzleOf(primary), over);
				if (over === space) speed = here.sub(at).Magnitude / dt;
				space = over;
				at = here;
			});
		};
		const stopMeasuring = () => {
			measuring?.Disconnect();
			measuring = undefined;
			speed = undefined;
		};
		this.onDisable(stopMeasuring);

		this.onTicc(() => {
			this.output.filament.set("number", (filamentUsed / filamentSegments) * 100);
			if (!extrude.get() || filamentUsed >= filamentSegments) {
				stopMeasuring();
				finishLine();
				return;
			}

			const primary = this.instance.PrimaryPart;
			if (!primary) return;
			if (!measuring) startMeasuring(primary);
			if (base && !base.IsDescendantOf(Workspace)) endLine();
			if (run && (!run.segment.Parent || run.segment.GetAttribute(cutAttribute) !== undefined)) run = undefined;

			const thickness = width.tryGet() ?? defaultWidth;
			const down = primary.CFrame.UpVector.mul(-1);
			const nozzle = nozzleOf(primary);
			let point = nozzle;
			let surface: BasePart | undefined;
			if (onSurfaces) {
				// cast from a hair above the tip: a cast starting exactly on a face hits it only some of the time, so a
				// surface level with the tip flickered between found and missed
				const lift = thickness * snapFraction;
				const up = down.mul(-1);
				const from = nozzle.add(up.mul(lift + thickness / 2));
				const reach = thickness / 2 + lift;
				// an earlier layer is looked for a whole width down: under a tip set out to the side, the ball meets
				// the line below on its rounded flank, lower than half a width
				const hit = surfaceBelow(
					from,
					down.mul(reach),
					down.mul(thickness + lift),
					thickness / 2,
					nozzle.Dot(up) + lift,
					primary.AssemblyRootPart ?? primary,
				);
				if (!hit) {
					finishLine();
					return;
				}

				surface = hit.Instance;
				// on an earlier layer: stacked straight above its centre line, a whole half width of each above it.
				// Resting where it touches, a line meeting the round top off centre sits low and to the side, and the
				// error grows each layer. Only on a line whose top is under the tip: stacked on a piece of the layer
				// being laid, each piece would sit on the last and climb
				let below: number | undefined;
				if (surface.Parent === folder && surface.IsA("Part")) {
					const along = surface.CFrame.PointToObjectSpace(nozzle).X;
					const half =
						surface.Shape === Enum.PartType.Ball ? 0 : math.max(0, surface.Size.X / 2 - surface.Size.Y / 2);
					const centre = surface.CFrame.PointToWorldSpace(new Vector3(math.clamp(along, -half, half), 0, 0));
					const top = centre.sub(nozzle).Dot(up) + surface.Size.Y / 2;
					if (top <= lift) below = top;
				}
				if (below !== undefined) {
					point = nozzle.add(up.mul(below + thickness / 2));
				} else if (hit.Distance > reach) {
					finishLine();
					return;
				} else {
					// where the ball came to rest on the surface
					point = from.add(down.mul(hit.Distance));
				}
			}

			over = surface;
			const across =
				shape === Enum.PartType.Block ? thickness * thickness : math.pi * (thickness / 2) * (thickness / 2);
			if (speed === undefined || across * speed > (onSurfaces ? surfaceRate : airRate)) {
				finishLine();
				return;
			}

			if (!last) {
				base = surface && baseOf(surface);
				last = node(point, thickness);
				dot(last, thickness);
				return;
			}

			const here = node(point, thickness);
			const distance = here.sub(last).Magnitude;
			if (distance < thickness) {
				pending = { at: here, thickness };
				return;
			}

			// a turn, or the climb to the next layer, made since the last node is laid up to the turn first; cut
			// straight across, the corner and the end of each layer would be left out
			const turn = pending?.at;
			pending = undefined;
			if (turn) {
				const into = turn.sub(last);
				const out = here.sub(turn);
				// a sharper bend than this, not the tip wobbling off a straight line
				if (into.Magnitude > 0 && out.Magnitude > 0 && into.Unit.Dot(out.Unit) < turnCosine) {
					deposit(last, turn, into.Magnitude, thickness);
					last = turn;
				}
			}

			deposit(last, here, here.sub(last).Magnitude, thickness);
			last = here;
		});

		this.onk(["clear"], ({ clear, clearChanged }) => {
			if (!clear || !clearChanged) return;
			removeAll();
		});

		this.onDisable(removeAll);
	}
}

const ponder = BlockCreation.ponder((p) => {
	const speed = 4; // studs per second along the path
	const corners = [new Vector3(-4, 0, -4), new Vector3(4, 0, -4), new Vector3(4, 0, 4), new Vector3(-4, 0, 4)];
	const orange = Color3.fromRGB(255, 150, 40);

	/** What the block lays now; changed by the steps, read as it moves */
	const pen = { extrude: false, width: defaultWidth, square: false, color: Colors.white };
	let lift = 0;
	/** The line being laid: its last node, and the piece lengthened while it keeps straight */
	let last: Vector3 | undefined;
	let run:
		| {
				readonly segment: Part;
				readonly start: Vector3;
				readonly direction: Vector3;
				readonly width: number;
				readonly color: Color3;
		  }
		| undefined;

	const lay = (folder: Folder, point: Vector3) => {
		const width = pen.width;
		if (!last) {
			const dot = newSegment();
			dot.Shape = pen.square ? Enum.PartType.Block : Enum.PartType.Ball;
			dot.Color = pen.color;
			dot.Size = Vector3.one.mul(width);
			dot.CFrame = new CFrame(point);
			dot.Parent = folder;
			last = point;
			return;
		}

		const step = point.sub(last);
		if (step.Magnitude < width) return;

		const direction = step.Unit;
		// a turn, or a new width or color, starts a new piece
		if (!run || run.direction.Dot(direction) < turnCosine || run.width !== width || run.color !== pen.color) {
			const segment = newSegment();
			segment.Shape = pen.square ? Enum.PartType.Block : Enum.PartType.Cylinder;
			segment.Color = pen.color;
			segment.Parent = folder;
			run = { segment, start: last, direction, width, color: pen.color };
		}

		// as the logic stretches a piece: along X, a quarter width past each end
		const length = point.sub(run.start).Magnitude;
		run.segment.Size = new Vector3(length + width / 2, width, width);
		const centre = run.start.add(point).div(2);
		run.segment.CFrame = CFrame.lookAt(centre, centre.add(direction)).mul(CFrame.Angles(0, math.pi / 2, 0));
		last = point;
	};

	p.setTitle("Synthesizer", "Printing a line")
		.step(4, (s) => {
			pen.extrude = false;
			pen.width = defaultWidth;
			pen.square = false;
			pen.color = Colors.white;
			lift = 0;
			last = run = undefined;
			s.placeBlock("synth", "synthesizer", new CFrame(corners[0])).highlightBlock(
				"synth",
				"The Synthesizer lays a line behind the tip of its cone, like the head of a 3D printer",
			);

			const folder = Element.create("Folder", { Name: "Synthesized", Parent: s.ponder.world });
			s.ponder.scene.onDestroy(() => folder.Destroy());

			const synth = s.model("synth");
			const start = s.at("synth");
			const loop = corners.size() * 8;
			let travelled = 0;
			s.sceneLoop((dt) => {
				if (!pen.extrude && last) last = run = undefined;
				travelled = (travelled + dt * speed) % loop;
				const side = math.floor(travelled / 8);
				const from = corners[side];
				const to = corners[(side + 1) % corners.size()];
				const at = from.Lerp(to, (travelled % 8) / 8).sub(corners[0]);
				synth.PivotTo(start.add(at).add(new Vector3(0, lift, 0)));

				if (!pen.extrude) return;
				const primary = synth.PrimaryPart!;
				const down = primary.CFrame.UpVector.mul(-1);
				const tip = primary.Position.add(down.mul(primary.Size.Y / 2));
				// resting on what is under the tip, as the logic lays it
				lay(folder, tip.sub(down.mul(pen.width / 2)));
			});
		})
		.step(6, (s) => {
			pen.extrude = true;
			s.configure("synth", { extrude: { type: "bool", config: true } }).highlightBlock(
				"synth",
				"While Extrude is true it lays a line as it moves. Each line starts with a dot",
			);
		})
		.step(4, (s) => {
			pen.extrude = false;
			s.configure("synth", { extrude: { type: "bool", config: false } }).highlightBlock(
				"synth",
				"With Extrude false it moves without laying anything",
			);
		})
		.step(8, (s) => {
			pen.extrude = true;
			pen.width = 1;
			pen.square = true;
			pen.color = orange;
			s.configure("synth", {
				extrude: { type: "bool", config: true },
				width: { type: "number", config: 1 },
				shape: { type: "enum", config: "square" },
				color: { type: "color", config: orange },
			}).highlightBlock("synth", "Width, Shape and Color change the line laid from then on");
		})
		.step(8, (s) => {
			lift = 1;
			s.text("A line already laid is a surface too: one width higher, the next pass lays a layer on top");
		});
});

const page = BlockCreation.page((article) => {
	article.addPage("Depositing a line");
	{
		article.addHeader("Extrude");
		article.addBody(
			"While <b>Extrude</b> is true, the block leaves a line behind the tip of its cone as it moves, like the head of a 3D printer. Each line starts with a dot, so a block that stands still leaves a ball, or a cube when <b>Shape</b> is square.",
		);
		article.addBody(
			"With <b>On Surfaces</b> on, which is the default, the line is laid on the surface below the tip, but only where that surface is within half a width of it. Over a gap the line stops, then starts again past it. Players, and anything fixed to the block itself, are ignored. With it off, the line is laid in the air at the tip.",
		);
		article.addHeader("Layers");
		article.addBody(
			"A line already laid counts as a surface, so passing over it again one width higher lays a new layer on top of it. Repeat that to build something up layer by layer.",
		);
		article.addHeader("Moving with what it is on");
		article.addBody(
			"With <b>On Surfaces</b> on, a line sticks to the part it starts on and moves with it, so a line printed onto a moving vehicle stays where it was printed. A line started on terrain, or in the air, stays where it is.",
		);
		article.addHeader("Width and shape");
		article.addBody(
			"<b>Width</b> sets how thick the line is, in studs, from 0.1 to 4. The line grows each time the block moves that far; while it goes straight, the same piece is made longer instead of adding another. <b>Shape</b> makes the line round or square across. <b>Color</b> applies to the line deposited from then on.",
		);
	}
	article.addPage("What the line is");
	{
		article.addHeader("Only you see it");
		article.addBody(
			"The line is shown only to you. Nothing can touch it, and it has no weight, so it never affects your build or anyone else.",
		);
		article.addHeader("Filament");
		article.addBody(
			`All your synthesizers share enough filament for ${filamentSegments} pieces of line each ride. A straight stretch counts as one piece. Once it runs out, no more line is laid until the next ride.`,
		);
		article.addBody(
			`Each synthesizer lays at most ${surfaceRate} cubic studs of line per second on a surface, and ${airRate} in the air with <b>On Surfaces</b> off. Moving faster than that, it lays nothing until it slows down. On a surface, the speed counted is the speed over that surface.`,
		);
		article.addBody("<b>Filament Used</b> gives how much has been laid, from 0 to 100 percent.");
		article.addBody(
			"<b>Clear</b> removes the whole line when it turns true, but the filament it used stays used. Leaving ride mode removes the line too.",
		);
		article.addHeader("Erasing");
		article.addBody(
			"The beam of your own Laser pointer, with its <b>Transparency</b> at 0, cuts a gap in the line wherever it crosses it.",
		);
	}
});

export const SynthesizerBlock = {
	...BlockCreation.defaults,
	id: "synthesizer",
	displayName: "Synthesizer",
	description: "Lays a line as it moves, like a 3D printer. Only you can see it",
	page,
	ponder,
	limit: 20,
	search: {
		partialAliases: ["printer", "fdm", "extruder", "pen", "draw", "3d"],
	},
	requirements: BlockLimits.achievements(["EVERY_MATERIAL"], 'Unlocked by the achievement "How did we get here?"'),

	heat: { kind: "work", generation: 0.4, max: 0.4 },

	logic: { definition, ctor: Logic, events },
} as const satisfies BlockBuilder;
