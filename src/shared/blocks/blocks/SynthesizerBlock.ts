import { Players, RunService, Workspace } from "@rbxts/services";
import { Colors } from "engine/shared/Colors";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { VectorUtils } from "shared/utils/VectorUtils";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const maxSegments = 50000;
const defaultWidth = 0.4;
const maxPartSize = 2048; // BasePart.Size upper bound per axis
// how far, as a fraction of the width, a lengthened segment may stray from the path it stands in for
const inlineTolerance = 0.15; // above the rounding below, which moves a node up to 0.09 of a width
const maxRunNodes = 32;
// newest pieces of the line being laid, which the tip sits in or just past; the layer ray skips them
const ownRecent = 3;
// nodes are rounded to this fraction of the width, so passes that differ by a hair land on the same points
const snapFraction = 0.1;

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
			tooltip: "Thickness of the deposited line, and how far the block moves before adding to it, in studs",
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
			tooltip:
				"Lays the line on the surface below, or on a line already laid, only where one is within half a width. Off lays it in the air",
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
	output: {},
} satisfies BlockLogicFullBothDefinitions;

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

export type { Logic as SynthesizerBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);
		if (!RunService.IsClient()) return;

		const extrude = this.initializeInputCache("extrude");
		const width = this.initializeInputCache("width");
		const color = this.initializeInputCache("color");

		let shape: Enum.PartType = Enum.PartType.Cylinder;
		this.onkFirstInputs(["shape"], (inputs) => {
			shape = inputs.shape === "square" ? Enum.PartType.Block : Enum.PartType.Cylinder;
		});

		// once full, the oldest segment is moved to the new spot instead of creating another
		const segments: Part[] = [];
		let cursor = 0;
		let folder: Folder | undefined;
		// what the line is welded to; the points below are in its space, or in world space without one
		let base: BasePart | undefined;
		let last: Vector3 | undefined;
		// the newest segment, lengthened while the line keeps going straight instead of taking another
		let run:
			| {
					readonly segment: Part;
					readonly start: Vector3;
					// every node after the start, its last the end; thinned to every other one past maxRunNodes
					nodes: Vector3[];
					readonly thickness: number;
					readonly color: Color3;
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
			}

			const existing = segments[cursor];
			const segment = existing?.Parent ? existing : newSegment();
			segments[cursor] = segment;
			cursor = (cursor + 1) % maxSegments;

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
		// The extra half width overlaps neighbouring segments so a bend leaves no gap.
		const stretch = (segment: Part, from: Vector3, to: Vector3, length: number, thickness: number) => {
			segment.Size = new Vector3(length + thickness / 2, thickness, thickness);
			place(segment, CFrame.lookAt(from.add(to).div(2), to).mul(CFrame.Angles(0, math.pi / 2, 0)));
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
					stretch(current.segment, current.start, to, length, thickness);
					current.nodes.push(to);
					if (current.nodes.size() > maxRunNodes) {
						current.nodes = current.nodes.filter((_, i) => i % 2 === 1 || i === current.nodes.size() - 1);
					}
					return;
				}
			}

			const segment = take(shape, tint);
			stretch(segment, from, to, distance, thickness);
			run = { segment, start: from, nodes: [to], thickness, color: tint };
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
			run = undefined;
			base = undefined;
			recent.clear();
			layerParams.ExcludeInstances = recent;
		};

		const removeAll = () => {
			folder?.Destroy();
			folder = undefined;
			segments.clear();
			cursor = 0;
			endLine();
		};

		const excluded: Instance[] = [this.instance];
		const params = new RaycastParams();
		params.ExcludeInstances = excluded;
		params.IgnoreWater = true;

		// an avatar, or a part rigidly attached to this block and so moving with the tip, joins the exclusions and the
		// ray is cast again, so the line lands on what is under it
		const worldBelow = (from: Vector3, direction: Vector3, ownRoot: BasePart) => {
			let hit = Workspace.Raycast(from, direction, params);
			while (hit) {
				const model = hit.Instance.FindFirstAncestorWhichIsA("Model");
				const avatar = model && Players.GetPlayerFromCharacter(model) ? model : undefined;
				if (!avatar && hit.Instance.AssemblyRootPart !== ownRoot) return hit;

				excluded.push(avatar ?? hit.Instance);
				params.ExcludeInstances = excluded;
				hit = Workspace.Raycast(from, direction, params);
			}
		};
		const surfaceBelow = (from: Vector3, direction: Vector3, ownRoot: BasePart) => {
			const hit = worldBelow(from, direction, ownRoot);
			const layer = folder && Workspace.Raycast(from, direction, layerParams);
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

		this.onTicc(() => {
			if (!extrude.get()) {
				endLine();
				return;
			}

			const primary = this.instance.PrimaryPart;
			if (!primary) return;
			if (base && !base.IsDescendantOf(Workspace)) endLine();

			const thickness = width.tryGet() ?? defaultWidth;
			const down = primary.CFrame.UpVector.mul(-1);
			const nozzle = primary.Position.add(down.mul(primary.Size.Y / 2));
			let point = nozzle;
			let surface: BasePart | undefined;
			if (onSurfaces) {
				// cast from a hair above the tip: a ray starting exactly on a face hits it only some of the time, so a
				// surface level with the tip flickered between found and missed
				const lift = thickness * snapFraction;
				const hit = surfaceBelow(
					nozzle.sub(down.mul(lift)),
					down.mul(thickness / 2 + lift),
					primary.AssemblyRootPart ?? primary,
				);
				if (!hit) {
					endLine();
					return;
				}

				// raised by half the width so the line rests on the surface instead of sinking into it
				point = hit.Position.add(hit.Normal.mul(thickness / 2));
				surface = hit.Instance;
			}
			if (!last) {
				base = surface && baseOf(surface);
				last = node(point, thickness);
				dot(last, thickness);
				return;
			}

			const here = node(point, thickness);
			const distance = here.sub(last).Magnitude;
			if (distance < thickness) return;

			deposit(last, here, distance, thickness);
			last = here;
		});

		this.onk(["clear"], ({ clear, clearChanged }) => {
			if (!clear || !clearChanged) return;
			removeAll();
		});

		this.onDisable(removeAll);
	}
}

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
		article.addBody(
			`Each block keeps up to ${maxSegments} pieces of line. A straight stretch counts as one piece. After that, the oldest piece is removed for each new one.`,
		);
		article.addBody("<b>Clear</b> removes the whole line when it turns true. Leaving ride mode removes it too.");
	}
});

export const SynthesizerBlock = {
	...BlockCreation.defaults,
	id: "synthesizer",
	displayName: "Synthesizer",
	description: "Deposits a line behind itself while moving, like the head of a 3D printer. Only you can see it",
	//page,
	limit: 20,
	search: {
		partialAliases: ["printer", "fdm", "extruder", "pen", "draw"],
	},
	devOnly: true,

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
