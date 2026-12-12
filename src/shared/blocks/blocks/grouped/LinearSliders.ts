import { RunService } from "@rbxts/services";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuildersWithoutIdAndDefaults } from "shared/blocks/Block";

type SliderBlockModel = BlockModel & {
	TrackBase: BasePart & {
		PrismaticConstraint: PrismaticConstraint;
		Weld: Weld;
	};

	// plate one has it named differently
	TrackSlider: BasePart | undefined;
	TrackTop: BasePart | undefined;
};

// the true width of the sliders
// DO NOT CHANGE
const sliderWidth = 6;

const sliderDefinition = {
	inputOrder: ["powered", "targetPos", "speed", "stiffness", "cframe", "max_force"],
	input: {
		powered: {
			displayName: "Powered",
			tooltip: "If the slider actively asserts force.",
			types: {
				bool: {
					config: true,
				},
			},
		},
		speed: {
			displayName: "Speed",
			tooltip: "Specifies the speed of the slider.",
			unit: "studs/second",
			types: {
				number: {
					config: 15,
					clamp: {
						showAsSlider: true,
						max: 500,
						min: 0,
						step: 0.01,
					},
				},
			},
		},
		targetPos: {
			displayName: "Target Position (%)",
			unit: "Percent", // I dident want to deal with changing max values with scaling
			tooltip: "Position along the slider's travel, in percent",
			types: {
				number: {
					config: 0,
					clamp: {
						showAsSlider: false,
						max: 100,
						min: -100,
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
									mode: "stopOnRelease",
									speed: 20,
								},
							},
							keys: [
								{ key: "R", value: 100 },
								{ key: "F", value: -100 },
							],
						},
					},
				},
			},
		},
		stiffness: {
			displayName: "Responsiveness",
			tooltip: "Specifies the sharpness of the slider in reaching the Target Position.",
			types: {
				number: {
					config: 45,
					clamp: {
						showAsSlider: true,
						max: 100,
						min: 0,
						step: 0.01,
					},
				},
			},
			connectorHidden: true,
		},
		max_force: {
			displayName: "Max Force",
			tooltip: "Specifies the maximum force of the slider.",
			types: {
				number: {
					config: 200,
					clamp: {
						showAsSlider: true,
						max: 1500,
						min: 0,
						step: 0.1,
					},
				},
			},
		},
		cframe: {
			displayName: "Infinite Torque",
			tooltip: "The power is infinite!",
			types: {
				bool: {
					config: false,
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		position: {
			displayName: "Position (%)",
			unit: "Percent",
			tooltip: "Where the carriage is along the slider's travel, on the same scale as Target Position",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

const sd_tpos = sliderDefinition.input.targetPos;
const sliderDefinition_edge = {
	...sliderDefinition,
	input: {
		...sliderDefinition.input,
		targetPos: {
			...sd_tpos,
			types: {
				number: {
					...sd_tpos.types.number,
					clamp: {
						...sd_tpos.types.number.clamp,
						min: 0, // override -100 to 0
					},
					control: {
						config: {
							...sd_tpos.types.number.control!.config,
							keys: [
								{ key: "R", value: 100 },
								{ key: "F", value: 0 }, // override -100 to 0
							],
						},
					},
				},
			},
		},
	},
} satisfies BlockLogicFullBothDefinitions;

// get studs extended for a given percent
function getPercent2Studs(percent: number, totalLength: number) {
	return (percent / 100) * totalLength;
}

// fake like reality
class FakePrismatic {
	currentOffset = 0;
	targetOffset: number;
	speed: number;
	responsiveness: number;
	powered: boolean;

	constructor(
		readonly block: SliderBlockModel,
		readonly originFrame: CFrame,
		speed: number,
		responsiveness: number,
		readonly minLimit: number,
		readonly maxLimit: number,
		readonly update_event: typeof SliderBlockLogic_Base.events.update,
	) {
		this.targetOffset = 0;
		this.speed = speed;
		this.responsiveness = responsiveness;
		this.powered = true;
	}

	updatePosition() {
		const frame = new CFrame(0, 0, this.currentOffset).mul(this.originFrame);
		this.update_event.send({ block: this.block, frame });
	}

	tick(deltaFPS: number) {
		// powering off just stops it from updating
		if (!this.powered) return;

		const delta = this.targetOffset - this.currentOffset;

		if (math.abs(delta) < 0.001) {
			if (this.currentOffset !== this.targetOffset) {
				this.currentOffset = this.targetOffset;
				this.updatePosition();
			}
			return;
		}

		const step = delta * (this.responsiveness / 100);

		// clamp step
		const maxStep = math.clamp(this.speed * deltaFPS, -math.abs(delta), math.abs(delta));
		const clampedStep = math.clamp(step, -maxStep, maxStep);

		// clamp to limits
		this.currentOffset = math.clamp(this.currentOffset + clampedStep, this.minLimit, this.maxLimit);

		this.updatePosition();
	}
}

const updateType = t.intersection(
	t.interface({
		block: t.instance("Model").as<SliderBlockModel>(),
		frame: t.cframe,
	}),
);
type UpdateType = t.Infer<typeof updateType>;

const update = ({ block, frame }: UpdateType) => {
	if (!block?.FindFirstChild("TrackBase")?.FindFirstChild("Weld")) return;

	const weld = block.TrackBase.Weld;
	// if it receives an event it means cframe is enabled
	if (!weld.Enabled) {
		weld.Enabled = true;
	}
	weld.C1 = frame;
};

// base slider class (NO DEFINITION)
abstract class SliderBlockLogic_Base extends InstanceBlockLogic<typeof sliderDefinition, SliderBlockModel> {
	static readonly events = {
		update: new BlockSynchronizer("slider_cframe_update", updateType, update, "RemoteEvent"),
	} as const;

	constructor(
		def: typeof sliderDefinition,
		block: InstanceBlockLogicArgs,
		default_length = sliderWidth / 2,
		isCentered = true,
	) {
		super(def, block);

		const trackBase = this.instance.TrackBase;
		const slider = trackBase.PrismaticConstraint;
		const sliderPart =
			(this.instance.FindFirstChild("TrackSlider") as BasePart) ||
			(this.instance.FindFirstChild("TrackTop") as BasePart);
		let fakePrismatic: FakePrismatic | undefined;
		let preSim: RBXScriptConnection | undefined;

		const blockScale = BlockManager.manager.scale.get(this.instance) ?? Vector3.one;
		const scale = blockScale.X * blockScale.Y * blockScale.Z;

		// disable the arrow, will always be in the only SurfaceGui
		const arrowGui = this.instance.FindFirstChildOfClass("SurfaceGui");
		if (arrowGui) arrowGui.Enabled = false;

		this.onk(["powered"], ({ powered }) => {
			if (fakePrismatic !== undefined) {
				fakePrismatic.powered = powered;
			} else {
				slider.ActuatorType = powered ? Enum.ActuatorType.Servo : Enum.ActuatorType.None;
			}
		});

		this.onk(["max_force"], ({ max_force }) => {
			// cframe doesnt have force
			if (fakePrismatic !== undefined) return;
			slider.ServoMaxForce = max_force * 10_000 * math.max(0.95, scale);
		});

		const targetStuds = (targetPos: number) => {
			const pos = getPercent2Studs(targetPos, default_length * blockScale.Z);
			return isCentered ? pos : math.max(pos, 0);
		};

		this.onk(["targetPos"], ({ targetPos }) => {
			const pos = targetStuds(targetPos);
			if (fakePrismatic !== undefined) {
				fakePrismatic.targetOffset = pos;
			} else {
				slider.TargetPosition = pos;
			}
		});

		// responsiveness but different name
		this.onkFirstInputs(["stiffness"], ({ stiffness }) => {
			if (fakePrismatic !== undefined) {
				fakePrismatic.responsiveness = stiffness;
			} else {
				slider.LinearResponsiveness = stiffness;
			}
		});

		this.onk(["speed"], ({ speed }) => {
			if (fakePrismatic !== undefined) {
				fakePrismatic.speed = speed;
			} else {
				slider.Speed = speed;
			}
		});

		this.onFirstInputs(({ cframe, targetPos, speed, stiffness }) => {
			const limit = default_length * blockScale.Z;
			const lowerLimit = isCentered ? -limit : 0;
			const upperLimit = limit; // (rename for ease of use)

			slider.LowerLimit = lowerLimit;
			slider.UpperLimit = upperLimit;

			if (cframe) {
				slider.Enabled = false;

				const originFrame = sliderPart.CFrame.ToObjectSpace(trackBase.CFrame);

				fakePrismatic = new FakePrismatic(
					this.instance,
					originFrame,
					speed,
					stiffness,
					lowerLimit,
					upperLimit,
					SliderBlockLogic_Base.events.update,
				);
				fakePrismatic.targetOffset = targetStuds(targetPos);
				fakePrismatic.updatePosition();

				// needed as slider moves between inputs
				preSim = RunService.PreSimulation.Connect((delta) => {
					fakePrismatic?.tick(delta);
				});
			}
		});

		const travel = default_length * blockScale.Z;
		this.onTicc(() => {
			const studs = fakePrismatic ? fakePrismatic.currentOffset : slider.CurrentPosition;
			this.output.position.set("number", (studs / travel) * 100);
		});

		const disableSelf = () => {
			if (preSim !== undefined) {
				preSim.Disconnect();
			}
		};
		this.onDisable(disableSelf);
		this.onDestroy(disableSelf);
	}
}

// base class with definition
class SliderBlockLogic extends SliderBlockLogic_Base {
	constructor(block: InstanceBlockLogicArgs) {
		super(sliderDefinition, block);
	}
}

// What the values mean:
// if centered:
// _, _, (sliderWidth - [carriage width]) / 2, [implied true]
// else:
// _, _, sliderWidth - [carriage width], false

class Limit_SliderBlockLogic extends SliderBlockLogic_Base {
	constructor(block: InstanceBlockLogicArgs) {
		// carriage width is 1
		super(sliderDefinition, block, (sliderWidth - 1) / 2);
	}
}

// make on edge
class Edge_Limit_SliderBlockLogic extends SliderBlockLogic_Base {
	constructor(block: InstanceBlockLogicArgs) {
		// carriage is width 1
		super(sliderDefinition_edge, block, sliderWidth - 1, false);
	}
}

// the WIDE ones
// limit range to account for carriage
class Limit_SliderBlockLogic_Wide extends SliderBlockLogic_Base {
	constructor(block: InstanceBlockLogicArgs) {
		// carriage is width 3
		super(sliderDefinition, block, (sliderWidth - 3) / 2);
	}
}

// make on edge
class Edge_Limit_SliderBlockLogic_Wide extends SliderBlockLogic_Base {
	constructor(block: InstanceBlockLogicArgs) {
		// carriage is width 3
		super(sliderDefinition_edge, block, sliderWidth - 3, false);
	}
}

/** `travel` is how far 100% moves the carriage at scale 1, in studs */
const sliderPage = (travel: number, centered: boolean) =>
	BlockCreation.page((article) => {
		article.addPage("Sliding");
		{
			article.addHeader("Target Position");
			article.addBody(
				centered
					? `<b>Target Position (%)</b> moves the carriage from where it sits as built. 100 moves it ${travel} studs one way and -100 the same distance the other way.`
					: `<b>Target Position (%)</b> moves the carriage from where it sits as built, at one end. 0 keeps it there and 100 moves it ${travel} studs along.`,
			);
			article.addBody("That distance follows the slider's scale along its length.");
			article.addBody(
				"<b>Position (%)</b> outputs where the carriage is now, on the same scale. For example, it outputs 100 when the carriage is at the 100 position.",
			);
			article.addBody(
				"<b>Speed</b> is how fast the carriage moves, in studs per second. <b>Max Force</b> is the most force it uses, and <b>Responsiveness</b> is how sharply it reaches the position. Scaling the slider up raises its force.",
			);
			article.addBody("With <b>Powered</b> off, the carriage is not driven and slides freely.");
		}
		article.addPage("Infinite Torque");
		{
			article.addHeader("Moving without a force limit");
			article.addBody(
				"With <b>Infinite Torque</b> on, the carriage moves to <b>Target Position (%)</b> whatever is attached, and <b>Max Force</b> does nothing.",
			);
			article.addBody(
				"Each physics step, the carriage moves <b>Responsiveness</b> percent of the distance that is left, but never faster than <b>Speed</b>. This means it slows down as it gets close. At <b>Responsiveness</b> 0 it does not move.",
			);
			article.addBody("With <b>Powered</b> off in this mode, the carriage stays where it is.");
		}
	});
const railPage = sliderPage(sliderWidth / 2, true);
const centeredCarriagePage = sliderPage((sliderWidth - 1) / 2, true);
const edgeCarriagePage = sliderPage(sliderWidth - 1, false);
const centeredWidePage = sliderPage((sliderWidth - 3) / 2, true);
const edgeWidePage = sliderPage(sliderWidth - 3, false);

const search = {
	partialAliases: ["rail", "track"],
};
const list: BlockBuildersWithoutIdAndDefaults = {
	// the id VVV
	// TSliderDualPlate
	tsliderdualplate: {
		lagWeight: 1,
		displayName: "Linear Rail Slider",
		description: "It slides along, waiting to be destroyed like my sanity.", // gotta make sure it fits with the theme of depres.. warm happiness!
		limitFamily: "slider",
		page: railPage,
		search,
		logic: { ctor: SliderBlockLogic, definition: sliderDefinition, events: SliderBlockLogic_Base.events },
	},
	// TSliderFull
	// above but with a guide
	tsliderfull: {
		lagWeight: 1,
		displayName: "Linear Carriage Slider",
		description: "A slider but it gives the carriage a hug.",
		limitFamily: "slider",
		page: railPage,
		search,
		logic: { ctor: SliderBlockLogic, definition: sliderDefinition, events: SliderBlockLogic_Base.events },
	},

	// TSliderCenter
	// above but with a smaller carriage (and centered)
	tslidercenter: {
		lagWeight: 1,
		displayName: "Linear Carriage Slider (Centered)",
		description: "Slides linearly with a carriage in the center.",
		limitFamily: "slider",
		page: centeredCarriagePage,
		search,
		logic: { ctor: Limit_SliderBlockLogic, definition: sliderDefinition, events: SliderBlockLogic_Base.events },
	},
	// TSliderEdge
	// above but the carriage is at the end
	tslideredge: {
		lagWeight: 1,
		displayName: "Linear Carriage Slider (Edge)",
		description: "Slides linearly with a carriage at the edge.",
		limitFamily: "slider",
		page: edgeCarriagePage,
		search,
		logic: {
			ctor: Edge_Limit_SliderBlockLogic,
			definition: sliderDefinition_edge,
			events: SliderBlockLogic_Base.events,
		},
	},

	// TSliderCenterWide
	// TSliderCenter but with a wide carriage
	tslidercenterwide: {
		lagWeight: 1,
		displayName: "Linear Wide Carriage Slider (Centered)",
		description: "Slides linearly with a carriage in the center. But its a wide carriage.",
		limitFamily: "slider",
		page: centeredWidePage,
		search,
		logic: {
			ctor: Limit_SliderBlockLogic_Wide,
			definition: sliderDefinition,
			events: SliderBlockLogic_Base.events,
		},
	},
	// TSliderEdgeWide
	// TSliderEdge but with a wide carriage
	tslideredgewide: {
		lagWeight: 1,
		displayName: "Linear Wide Carriage Slider (Edge)",
		description: "Slides linearly with a carriage at the edge. But its a wide carriage.",
		limitFamily: "slider",
		page: edgeWidePage,
		search,
		logic: {
			ctor: Edge_Limit_SliderBlockLogic_Wide,
			definition: sliderDefinition_edge,
			events: SliderBlockLogic_Base.events,
		},
	},
};
export const LinearSliderBlocks = BlockCreation.arrayFromObject(list);
