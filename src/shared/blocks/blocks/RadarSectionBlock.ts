import { Players, RunService } from "@rbxts/services";
import { t } from "engine/shared/t";
import { InstanceBlockLogic as InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { SharedPlots } from "shared/building/SharedPlots";
import { CustomRemotes } from "shared/Remotes";
import { TagUtils } from "shared/utils/TagUtils";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const profiling = RunService.IsStudio();
const maxRadarDistance = 2048;

const definition = {
	inputOrder: [
		"maxDistance",
		"detectionSize",
		"visibility",
		"detectSelf",
		"relativePositioning",
		"minimalDistance",
		"holdLostTarget",
	],
	input: {
		maxDistance: {
			displayName: "Max Distance",
			tooltip: `How far up the detection area reaches, up to ${maxRadarDistance} studs`,
			unit: "Studs",
			types: {
				number: {
					config: 100,
					clamp: {
						showAsSlider: true,
						min: 1,
						max: maxRadarDistance,
					},
				},
			},
		},
		detectionSize: {
			displayName: "Detection Area Size",
			types: {
				number: {
					config: 1,
					clamp: {
						showAsSlider: true,
						min: 1,
						max: 5,
					},
				},
			},
		},
		visibility: {
			displayName: "Detection Area Visibility",
			types: {
				bool: {
					config: false,
				},
			},
		},
		detectSelf: {
			displayName: "Detect Self",
			types: {
				bool: {
					config: true,
				},
			},
			connectorHidden: true,
		},
		relativePositioning: {
			displayName: "Object-Relative Output",
			tooltip: "Returns coordinates relative to this block instead of relative to global grid",
			types: {
				bool: {
					config: true,
				},
			},
		},
		minimalDistance: {
			displayName: "Minimal Detection Distance",
			types: {
				number: {
					config: 5,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 2048,
					},
				},
			},
		},
		holdLostTarget: {
			displayName: "Hold Lost Target",
			tooltip: "Keeps last object tracked for 1 tick",
			types: {
				bool: {
					config: true,
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		distance: {
			displayName: "Offset",
			types: ["vector3"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

const definitionRadial = {
	...definition,
	input: {
		...definition.input,
		maxDistance: {
			...definition.input.maxDistance,
			tooltip: `Width of the detection sphere, up to ${maxRadarDistance / 2} studs`,
			types: {
				number: {
					...definition.input.maxDistance.types.number,
					clamp: {
						...definition.input.maxDistance.types.number.clamp,
						max: maxRadarDistance / 2,
					},
				},
			},
		},
	},
} satisfies BlockLogicFullBothDefinitions;

type RadarBlock = BlockModel & {
	readonly RadarView: BasePart | UnionOperation | MeshPart;
};

if (RunService.IsClient()) {
	const p = Players.LocalPlayer;
	CustomRemotes.modes.set.sent.Connect(({ mode }) => {
		if (mode === "ride") {
			const blocks = SharedPlots.instance.getPlotComponentByOwnerID(p.UserId).getBlocks();

			for (const b of blocks) {
				if (!b.PrimaryPart) continue;
				ownDetectablesSet.add(b.PrimaryPart);
			}
			return;
		}

		ownDetectablesSet.clear();
	});
}

const updateEventType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<RadarBlock>(),
	size: t.vector3,
	offset: t.cframe,
	position: t.vector3,
});

type UpdateData = t.Infer<typeof updateEventType>;

const events = {
	updateSize: new BlockSynchronizer(
		"b_radar_size_update",
		updateEventType, //useless comment just to calm down the text formatter
		({ block, size, offset, position }: UpdateData) => {
			// fixme: reports show the view missing on some clients; why it goes is unconfirmed
			const view = block.FindFirstChild("RadarView") as RadarBlock["RadarView"] | undefined;
			if (!view) return;

			view.Size = size;
			view.Position = position;
			view.PivotOffset = offset;
		},
	),
} as const;

const ownDetectablesSet = new Set<BasePart>();
let radarBindCounter = 0;
const lostSightGraceTicks = 1; // a lost target keeps reporting its last position this many ticks

export type { Logic as RadarSectionBlockLogic };
@injectable
class Logic extends InstanceBlockLogic<typeof definition, RadarBlock> {
	constructor(
		def: typeof definition,
		block: InstanceBlockLogicArgs,
		sizeAndOffsetCalculator: (
			view: MeshPart | UnionOperation | BasePart,
			detectionSize: number,
			maxDistance: number,
		) => void,
	) {
		super(def, block);

		let updateTask: thread | undefined;
		let minDistance = 0;
		let lastTarget: BasePart | undefined;
		let missedTicks = 0;
		let holdLostTarget = true;
		this.onkFirstInputs(["holdLostTarget"], ({ holdLostTarget: value }) => (holdLostTarget = value));
		const view = this.instance.FindFirstChild("RadarView") as MeshPart | UnionOperation | BasePart;
		const metalPlate = this.instance.FindFirstChild("MetalBase") as BasePart;
		const renderBindName = `rs_radar_visibility_${radarBindCounter++}`;

		this.onk(["visibility"], ({ visibility }) => (view.Transparency = visibility ? 0.8 : 1));
		this.onk(["relativePositioning"], ({ relativePositioning }) => (this.isRelativePosition = relativePositioning));
		this.onk(["detectionSize", "maxDistance"], ({ detectionSize, maxDistance }) => {
			const pivo = metalPlate.GetPivot();
			view.Position = pivo.PointToWorldSpace(Vector3.xAxis.mul(maxDistance / 2 + 0.5));
			view.Size = view.Size.with(undefined, maxDistance);

			sizeAndOffsetCalculator(view, detectionSize, maxDistance);
			this.triggerDistanceListUpdate = true;
		});

		this.onAlwaysInputs(({ minimalDistance }) => (minDistance = minimalDistance));

		const selfDetect = this.initializeConfigCache("detectSelf");
		const onTouched = (part: BasePart) => {
			//just to NOT detect radar view things
			// probably pointless check
			// since it detects only colboxes anyway
			// ...or does it?
			// Hey, VSausage. Michael here.
			// Can the radar detect non-colboxes?
			if (part.HasTag(TagUtils.allTags.SPECIAL_RADARVIEW)) return;

			//just to NOT detect own blocks
			if (!selfDetect.get() && ownDetectablesSet.has(part)) return;

			if (!minDistance) return;

			this.allTouchedBlocks.add(part);
			this.triggerDistanceListUpdate = true;
		};
		this.event.subscribe(view.Touched, (part) => {
			if (profiling) debug.profilebegin("RadarTouchStart");
			onTouched(part);
			if (profiling) debug.profileend();
		});

		const onTouchEnded = (part: BasePart) => {
			this.allTouchedBlocks.delete(part);
			if (this.triggerDistanceListUpdate) return;
			this.triggerDistanceListUpdate = part === this.closestDetectedPart;
		};
		this.event.subscribe(view.TouchEnded, (part) => {
			if (profiling) debug.profilebegin("RadarTouchEnded");
			onTouchEnded(part);
			if (profiling) debug.profileend();
		});

		const setView = () => {
			const primary = this.instance.PrimaryPart;
			if (!primary) return;
			if (profiling) debug.profilebegin("RadarSetBeam");
			view.AssemblyLinearVelocity = Vector3.zero;
			view.AssemblyAngularVelocity = Vector3.zero;
			view.PivotTo(primary.CFrame);
			if (profiling) debug.profileend();
		};

		// For actual contacts
		this.event.subscribe(RunService.PreSimulation, () => {
			if (profiling) debug.profilebegin("RadarStepped");
			if (this.closestDetectedPart?.Parent === undefined || this.triggerDistanceListUpdate) {
				this.triggerDistanceListUpdate = false;

				this.closestDetectedPart = this.findClosestPart(minDistance);

				// Only needed with a target: without one, every frame rescans and would cancel it before it fires.
				if (updateTask) task.cancel(updateTask);
				updateTask = this.closestDetectedPart
					? task.delay(5, () => (this.triggerDistanceListUpdate = true))
					: undefined;
			}
			let target: BasePart | undefined;
			if (this.closestDetectedPart) {
				target = this.closestDetectedPart;
				lastTarget = target;
				missedTicks = 0;
			} else if (holdLostTarget && missedTicks < lostSightGraceTicks && lastTarget?.Parent) {
				missedTicks++;
				target = lastTarget;
			}
			this.output.distance.set("vector3", target ? this.getOffsetTo(target.GetPivot().Position) : Vector3.zero);
			setView();
			if (profiling) debug.profileend();
		});

		// For rendering (so people don't think it lags)
		this.onk(["visibility"], ({ visibility }) => {
			if (visibility) {
				RunService.BindToRenderStep(renderBindName, Enum.RenderPriority.Camera.Value, setView);
			} else {
				RunService.UnbindFromRenderStep(renderBindName);
			}
		});

		this.onDisable(() => {
			RunService.UnbindFromRenderStep(renderBindName);
			if (view) view.Transparency = 1;
			this.allTouchedBlocks.clear();
		});
	}

	private isRelativePosition = false;
	private triggerDistanceListUpdate: boolean = false;
	private closestDetectedPart: BasePart | undefined = undefined;
	private readonly allTouchedBlocks: Set<BasePart> = new Set<BasePart>();

	private getOffsetTo = (position: Vector3) => {
		const pivot = this.instance.GetPivot();
		if (this.isRelativePosition) return pivot.PointToObjectSpace(position);
		return position.sub(pivot.Position);
	};

	private findClosestPart(minDist: number) {
		if (profiling) debug.profilebegin("RadarSortingClosest");
		let smallestDistance = math.huge;
		let closestPart: BasePart | undefined;

		for (const bp of this.allTouchedBlocks) {
			const distance = this.getOffsetTo(bp.GetPivot().Position).Magnitude;

			if (distance < minDist) continue;
			if (distance > smallestDistance) continue;

			smallestDistance = distance;
			closestPart = bp;
		}
		if (profiling) debug.profileend();
		return closestPart;
	}
}

class RadialRadarLogic extends Logic {
	constructor(block: InstanceBlockLogicArgs) {
		const zeroOffset = new CFrame(0, 0, 0);
		super(definitionRadial, block, (view, detectionSize, maxDistance) => {
			events.updateSize.send({
				block: this.instance,
				size: new Vector3(maxDistance, maxDistance, maxDistance),
				offset: zeroOffset,
				position: this.instance.GetPivot().Position,
			});
		});
	}
}

/** Width of a radar section's detection area */
const sectionWidth = (detectionSize: number, maxDistance: number) => {
	const halvedMaxDist = maxDistance / 2;
	return detectionSize * (detectionSize - math.sqrt(halvedMaxDist / (maxDistance + halvedMaxDist))) * 10;
};

class RadarSectionLogic extends Logic {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block, (view, detectionSize, maxDistance) => {
			const ds = sectionWidth(detectionSize, maxDistance);
			events.updateSize.send({
				block: this.instance,
				size: new Vector3(ds, view.Size.Y, ds),
				offset: new CFrame(0, -view.Size.Y / 2 - 0.4, 0),
				position: view.Position,
			});
		});
	}
}

/**
 * A radar ponder: the radar, its detection area at a Max Distance small enough to fit the scene, a block sliding from
 * `from` to `to` into the area, then the output that reports it
 */
const radarPonder = (
	id: BlockId,
	title: string,
	subtitle: string,
	intro: string,
	area: string,
	showArea: (
		radar: RadarBlock & { readonly MetalBase: BasePart },
		maxDistance: number,
		detectionSize: number,
	) => void,
	from: Vector3,
	to: Vector3,
) =>
	BlockCreation.ponder((p) =>
		p
			.setTitle(title, subtitle)
			.step(3, (s) => s.placeBlock("radar", id, new CFrame(-3, 0, 0)).highlightBlock("radar", intro))
			.step(4, (s) => {
				showArea(s.model("radar"), 10, definition.input.detectionSize.types.number.config);
				s.text(area);
			})
			.step(5, (s) => {
				// moved by the loop below from its first frame, so it is placed without an animation
				s.placeBlock("target", "block", new CFrame(from), {}, false).highlightBlock(
					"target",
					"The closest object inside it is detected",
				);

				const target = s.model("target");
				const start = s.at("target");
				let time = 0;
				s.sceneLoop((dt) => {
					time += dt;
					target.PivotTo(start.add(to.sub(from).mul(math.min(time / 2.5, 1))));
				});
			})
			.step(5, (s) =>
				s
					.createMarker("distance", "radar", "output", "distance")
					.text("Offset is where that object is, relative to the radar"),
			),
	);

const visibleArea = 0.8;

const radarOffsetPage = BlockCreation.page((article) => {
	article.addPage("Offset");
	article.addHeader("The closest object");
	article.addBody(
		"<b>Offset</b> is the position of the closest object in the area, measured from the radar. It uses the radar's own axes while <b>Object-Relative Output</b> is on, and world axes while it is off. It is on by default.",
	);
	article.addBody("Objects closer than <b>Minimal Detection Distance</b> (5 studs by default) are skipped.");
	article.addBody("With <b>Detect Self</b> off, the radar skips the blocks of your own build. It is on by default.");
	article.addBody(
		"<b>Offset</b> is (0, 0, 0) when nothing is found. With <b>Hold Lost Target</b> on, the radar reports a lost object 1 more time first.",
	);

	article.addPage("Changing target");
	article.addHeader("When it looks again");
	article.addBody(
		"While it has a target, the radar picks the closest object again when something enters the area, when the target leaves it, or every 5 seconds.",
	);
	article.addBody(
		"If an object already inside moves closer than the target, the radar does not switch to it until one of these happens.",
	);
});

const radarSectionPage = BlockCreation.page((article) => {
	article.addPage("Detection area");
	article.addHeader("A box above the radar");
	article.addBody(
		`The radar watches a box that starts at the radar and reaches <b>Max Distance</b> studs straight up from it, as it is placed. <b>Max Distance</b> goes from 1 to ${maxRadarDistance}.`,
	);
	article.addBody(
		"<b>Detection Area Size</b> sets how wide the box is: about 4 studs at 1, up to about 220 studs at 5.",
	);
	article.addBody("<b>Detection Area Visibility</b> shows the box, to you only.");
	radarOffsetPage.write(article);
});

const radialRadarPage = BlockCreation.page((article) => {
	article.addPage("Detection area");
	article.addHeader("A sphere around the radar");
	article.addBody(
		`The radar watches a sphere centered on itself. <b>Max Distance</b> is the width of the sphere, so it reaches half that far in every direction. <b>Max Distance</b> goes from 1 to ${maxRadarDistance / 2}.`,
	);
	article.addBody("<b>Detection Area Size</b> does nothing on this radar.");
	article.addBody("<b>Detection Area Visibility</b> shows the sphere, to you only.");
	radarOffsetPage.write(article);
});

export const RadarBlocks = [
	{
		...BlockCreation.defaults,
		id: "radarsection",
		displayName: "Radar Section",
		description: "Returns the position of the closest object in its field of view",

		logic: { definition, ctor: RadarSectionLogic, events },
		ponder: radarPonder(
			"radarsection",
			"Radar Section",
			"Detecting what is above",
			"The Radar Section watches the area above it",
			"Max Distance sets how far up the area reaches, Detection Area Size how wide it is",
			(radar, maxDistance, detectionSize) => {
				const view = radar.RadarView;
				const width = sectionWidth(detectionSize, maxDistance);
				view.Size = new Vector3(width, maxDistance, width);
				view.Position = radar.MetalBase.GetPivot().PointToWorldSpace(Vector3.xAxis.mul(maxDistance / 2 + 0.5));
				view.Transparency = visibleArea;
			},
			new Vector3(5, 5, 0),
			new Vector3(-3, 5, 0),
		),
		page: radarSectionPage,
	},
	{
		...BlockCreation.defaults,
		id: "radialradar",
		displayName: "Radial Radar",
		description: "Returns the position of the closest object in it's spherical field of view",

		logic: { definition: definitionRadial, ctor: RadialRadarLogic, events },
		ponder: radarPonder(
			"radialradar",
			"Radial Radar",
			"Detecting all around",
			"The Radial Radar watches a sphere around itself",
			"Max Distance sets how wide the sphere is",
			(radar, maxDistance) => {
				const view = radar.RadarView;
				view.Size = new Vector3(maxDistance, maxDistance, maxDistance);
				view.Position = radar.GetPivot().Position;
				view.Transparency = visibleArea;
			},
			new Vector3(6, 0, 0),
			new Vector3(0, 0, 0),
		),
		page: radialRadarPage,
	},
] as const satisfies BlockBuilder[];
