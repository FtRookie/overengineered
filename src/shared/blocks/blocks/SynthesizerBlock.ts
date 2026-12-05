import { RunService, Workspace } from "@rbxts/services";
import { Colors } from "engine/shared/Colors";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const maxSegments = 2000;
const defaultWidth = 0.4;

const definition = {
	inputOrder: ["extrude", "width", "color", "clear"],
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
			tooltip: "Thickness of the deposited line, in studs",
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
		color: {
			displayName: "Color",
			types: {
				color: {
					config: Colors.white,
				},
			},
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

const newSegment = () => {
	const segment = new Instance("Part");
	segment.Name = "Segment";
	segment.Shape = Enum.PartType.Cylinder;
	segment.Material = Enum.Material.SmoothPlastic;
	segment.Anchored = true;
	segment.CanCollide = false;
	segment.CanQuery = false;
	segment.CanTouch = false;
	segment.CastShadow = false;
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

		// once full, the oldest segment is moved to the new spot instead of creating another
		const segments: Part[] = [];
		let cursor = 0;
		let folder: Folder | undefined;
		let last: Vector3 | undefined;

		const deposit = (from: Vector3, to: Vector3, distance: number, thickness: number) => {
			if (!folder) {
				folder = new Instance("Folder");
				folder.Name = "Synthesized";
				folder.Parent = Workspace;
			}

			const segment = segments[cursor] ?? newSegment();
			segments[cursor] = segment;
			cursor = (cursor + 1) % maxSegments;

			// a cylinder's length runs along its X axis; the quarter turn lines X up with the travel direction.
			// The extra half width overlaps neighbouring segments so a bend leaves no gap.
			segment.Size = new Vector3(distance + thickness / 2, thickness, thickness);
			segment.CFrame = CFrame.lookAt(from.add(to).div(2), to).mul(CFrame.Angles(0, math.pi / 2, 0));
			segment.Color = color.tryGet() ?? Colors.white;
			segment.Parent = folder;
		};

		const removeAll = () => {
			folder?.Destroy();
			folder = undefined;
			segments.clear();
			cursor = 0;
			last = undefined;
		};

		this.onTicc(() => {
			if (!extrude.get()) {
				last = undefined;
				return;
			}

			const primary = this.instance.PrimaryPart;
			if (!primary) return;

			const nozzle = primary.CFrame.PointToWorldSpace(new Vector3(0, -primary.Size.Y / 2, 0));
			if (!last) {
				last = nozzle;
				return;
			}

			const thickness = width.tryGet() ?? defaultWidth;
			const distance = nozzle.sub(last).Magnitude;
			if (distance < thickness / 2) return;

			deposit(last, nozzle, distance, thickness);
			last = nozzle;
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
			"While <b>Extrude</b> is true, the block leaves a line behind its bottom face as it moves, like the head of a 3D printer. Standing still deposits nothing.",
		);
		article.addBody(
			"<b>Width</b> sets how thick the line is, in studs. <b>Color</b> applies to the line deposited from then on.",
		);
	}
	article.addPage("What the line is");
	{
		article.addHeader("Only you see it");
		article.addBody(
			"The line is shown only to you. Nothing can touch it, and it has no weight, so it never affects your build or anyone else.",
		);
		article.addBody(
			`Each block keeps up to ${maxSegments} pieces of line. After that, the oldest piece is removed for each new one.`,
		);
		article.addBody("<b>Clear</b> removes the whole line when it turns true. Leaving ride mode removes it too.");
	}
});

export const SynthesizerBlock = {
	...BlockCreation.defaults,
	id: "synthesizer",
	displayName: "Synthesizer",
	description: "Deposits a line behind itself while moving, like the head of a 3D printer. Only you can see it",
	page,
	limit: 20,
	search: {
		partialAliases: ["printer", "fdm", "extruder", "pen", "draw"],
	},

	logic: { definition, ctor: Logic },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("GenericLogicBlockPrefab", "SYNTH"),
		category: () => BlockCreation.Categories.other,
	},
} as const satisfies BlockBuilder;
