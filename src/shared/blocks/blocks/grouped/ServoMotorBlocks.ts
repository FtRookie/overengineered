import { TweenService } from "@rbxts/services";
import { GameMaterials } from "engine/shared/data/Materials";
import { Objects } from "engine/shared/fixes/Objects";
import { t } from "engine/shared/t";
import { InstanceBlockLogic as InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import { RemoteEvents } from "shared/RemoteEvents";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuildersWithoutIdAndDefaults } from "shared/blocks/Block";

export const servoDefinition = {
	inputOrder: [
		"speed",
		"angle",
		"stiffness",
		"clutch_release",
		"max_torque",
		"cframe",
		"enableLimits",
		"lowerAngleLimit",
		"upperAngleLimit",
	],
	input: {
		speed: {
			displayName: "Angular Speed",
			tooltip:
				"Specifies the speed of the servo motor in radians per second. It feels different when working with the infinite torque version.",
			unit: "radians/second",
			types: {
				number: {
					config: 15,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 50,
						step: 0.01,
					},
				},
			},
		},
		angle: {
			displayName: "Target Angle",
			unit: "Degrees",
			types: {
				number: {
					config: 0,
					// clamp: {
					// 	showAsSlider: false,
					// 	min: -180,
					// 	max: 180,
					// },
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
									speed: 72,
									mode: "stopOnRelease",
								},
							},
							keys: [
								{ key: "R", value: 45 },
								{ key: "F", value: -45 },
							],
						},
					},
				},
			},
		},
		clutch_release: {
			displayName: "Clutch release",
			tooltip: "Allows you to disable the speed controller. Not compatible with infinite torque version.",
			types: {
				bool: {
					config: false,
					control: {
						config: {
							enabled: false,
							key: "Y",
							switch: false,
							reversed: false,
						},
						canBeSwitch: true,
						canBeReversed: true,
					},
				},
			},
		},
		cframe: {
			displayName: "Infinite torque",
			tooltip: "Not compatible with aircraft control surfaces when using realistic aerodynamics.",
			types: {
				bool: {
					config: false,
				},
			},
			connectorHidden: true,
		},
		stiffness: {
			displayName: "Responsiveness",
			tooltip:
				"Specifies the sharpness of the servo motor in reaching the Target Angle. Does not affect the operation of infinite torque version.",
			types: {
				number: {
					config: 45,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 100,
						step: 0.01,
					},
				},
			},
			connectorHidden: true,
		},
		max_torque: {
			displayName: "Max Torque",
			tooltip:
				"Specifies the maximum torque of the servo motor. Does not affect the operation of infinite torque version.",
			types: {
				number: {
					config: 200,
					clamp: {
						showAsSlider: true,
						max: 600,
						min: 0,
						step: 0.001,
					},
				},
			},
		},
		enableLimits: {
			displayName: "Angles Limited",
			tooltip: "Enable limits",
			types: {
				bool: { config: false },
			},
			connectorHidden: true,
		},
		lowerAngleLimit: {
			displayName: "Lower Angle",
			types: {
				number: {
					config: -45,
					clamp: {
						min: -180,
						max: 180,
						showAsSlider: true,
					},
				},
			},
			connectorHidden: true,
		},
		upperAngleLimit: {
			displayName: "Upper Angle",
			types: {
				number: {
					config: 45,
					clamp: {
						min: -180,
						max: 180,
						showAsSlider: true,
					},
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		result: {
			displayName: "Encoder",
			unit: "Degrees",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;
const sidewaysServoDefinition = Objects.deepCombine(servoDefinition, {
	// input: { angle: { types: { number: { clamp: { min: -90, max: 90 } } } } },
}) satisfies BlockLogicFullBothDefinitions;

type ServoMotorModel = BlockModel & {
	readonly Base: BasePart & {
		readonly HingeConstraint: HingeConstraint;
		readonly Weld: Weld;
	};
	readonly Attach: BasePart;
};

const updateEventType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<ServoMotorModel>(),
	angle: t.number,
	currentCFrame: t.cframe,
	speed: t.number,
});
type CFrameUpdateData = t.Infer<typeof updateEventType>;

const activeTweens = new Map<Weld, Tween>();
const cframe_update = ({ block, angle, currentCFrame, speed }: CFrameUpdateData) => {
	// breaking the block destroys its joints and later its parts, while updates are still on the way
	const base = block.FindFirstChild("Base");
	if (!base?.FindFirstChild("Weld") || !base.FindFirstChild("HingeConstraint") || !block.FindFirstChild("Attach")) {
		return;
	}

	if (!block.Base.Weld.Enabled) {
		block.Base.Weld.Enabled = true;

		const blockScale = BlockManager.manager.scale.get(block) ?? Vector3.one;
		const rotationWeld = block.Base.Weld;

		rotationWeld.Enabled = true;
		block.Base.HingeConstraint.Enabled = false;

		rotationWeld.C1 = new CFrame(
			new Vector3(
				0,
				-(block.Base.CFrame.ToObjectSpace(block.Attach.CFrame).Position.Y * blockScale.Y),
				rotationWeld.C1.Z * blockScale.X, // Fix for sideways servo
			),
		);
	}

	// Fix angle for sideways servo
	const isSidewaysServo = block.Base.Weld.C1.Z !== 0;
	angle = isSidewaysServo ? -angle : angle;

	// Get current angle from C0 (Y rotation component)
	const [, currentAngleRad] = currentCFrame.ToEulerAnglesYXZ();
	const currentAngle = -math.deg(currentAngleRad);

	let angleDiff = angle - currentAngle;
	if (math.abs(angleDiff) > 180) angleDiff -= math.sign(angleDiff) * 360;
	const absAngleDiff = math.abs(angleDiff);

	// Calculate tween duration based on angular speed
	const angularSpeedDegrees = math.deg(math.clamp(speed, 0, 20));
	const duration = angularSpeedDegrees > 0 ? absAngleDiff / angularSpeedDegrees : 0;

	const weld = block.Base.Weld;
	const targetCFrame = CFrame.Angles(0, -math.rad(angle), 0);

	// a new target while the previous tween is still running leaves both writing C0 in the same frame
	activeTweens.get(weld)?.Cancel();

	if (duration > 0.01 && absAngleDiff > 0.1) {
		// Only tween for significant changes
		const tween = TweenService.Create(weld, new TweenInfo(duration, Enum.EasingStyle.Linear), {
			C0: targetCFrame,
		});

		activeTweens.set(weld, tween);
		// guarded, because Cancel() also fires Completed and must not drop a tween that replaced this one
		tween.Completed.Once(() => {
			if (activeTweens.get(weld) === tween) activeTweens.delete(weld);
		});
		tween.Play();
	} else {
		weld.C0 = targetCFrame;
	}
};

const events = {
	cframe_update: new BlockSynchronizer("servo_cframe_update", updateEventType, cframe_update),
} as const;

export type { Logic as ServoMotorLogic };
class Logic extends InstanceBlockLogic<typeof servoDefinition, ServoMotorModel> {
	constructor(definition: typeof servoDefinition, block: InstanceBlockLogicArgs) {
		super(definition, block);

		const blockScale = BlockManager.manager.scale.get(this.instance) ?? Vector3.one;
		const scale = blockScale.X * blockScale.Y * blockScale.Z;

		const hingeConstraint = this.instance.Base.HingeConstraint;
		const rotationWeld = this.instance.Base.Weld;

		let enableLimits = false;
		let lowerLimit = 0;
		let upperLimit = 0;
		this.onkFirstInputs(
			["enableLimits", "lowerAngleLimit", "upperAngleLimit"],
			({ enableLimits: enabled, lowerAngleLimit, upperAngleLimit }) => {
				enableLimits = enabled;
				lowerLimit = lowerAngleLimit;
				upperLimit = upperAngleLimit;

				hingeConstraint.LimitsEnabled = enabled;
				hingeConstraint.LowerAngle = lowerAngleLimit;
				hingeConstraint.UpperAngle = upperAngleLimit;
			},
		);

		let infiniteTorque = false;

		const material = GameMaterials.get(BlockManager.manager.material.get(this.instance));
		const painted = material.physics;
		this.instance.GetDescendants().forEach((desc) => {
			if (!desc.IsA("BasePart")) return;

			if (desc.Material === material.engine) {
				desc.CustomPhysicalProperties = new PhysicalProperties(
					painted.density,
					painted.friction,
					0,
					painted.frictionWeight,
					painted.elasticityWeight,
				);
				return;
			}

			const own = new PhysicalProperties(desc.Material);
			desc.CustomPhysicalProperties = new PhysicalProperties(own.Density, own.Friction, 0);
		});

		this.onkFirstInputs(["cframe"], ({ cframe }) => {
			infiniteTorque = cframe;

			if (cframe) {
				events.cframe_update.send({
					angle: 0,
					currentCFrame: rotationWeld.C0,
					speed: hingeConstraint.AngularSpeed,
					block: this.instance,
				} as CFrameUpdateData);
			}
		});

		// Security check to prevent issues. Registered once — inside the onk above, every cframe toggle
		// would stack another permanent tick handler.
		const base = this.instance.FindFirstChild("Base") as BasePart | undefined;
		const attach = this.instance.FindFirstChild("Attach") as BasePart | undefined;

		this.onTicc(() => {
			if (infiniteTorque) return;

			if (!attach || !base || attach.Parent === undefined || base.Parent === undefined) {
				this.disable();
				return;
			}

			if (attach.Position.sub(base.Position).Magnitude > 3 * blockScale.Y) {
				RemoteEvents.ImpactBreak.send([base]);
				this.disable();
			}
		});

		this.onk(["clutch_release"], ({ clutch_release }) => {
			if (rotationWeld.Enabled && clutch_release) {
				this.disableAndBurn();
			}

			hingeConstraint.ActuatorType = Enum.ActuatorType[clutch_release ? "None" : "Servo"];
		});

		this.onk(["speed"], ({ speed }) => {
			hingeConstraint.AngularSpeed = speed;
		});

		this.onk(["angle"], ({ angle }) => {
			// fuck mak, and baker lied
			angle = math.fmod(angle, 360);
			if (math.abs(angle) > 180) angle -= math.sign(angle) * 360;
			if (enableLimits) {
				if (lowerLimit > upperLimit) {
					this.disableAndBurn();
					return;
				}

				angle = math.clamp(angle, lowerLimit, upperLimit);
			}

			if (rotationWeld.Enabled) {
				events.cframe_update.send({
					angle: angle,
					currentCFrame: rotationWeld.C0,
					speed: hingeConstraint.AngularSpeed,
					block: this.instance,
				} as CFrameUpdateData);
			} else {
				hingeConstraint.TargetAngle = angle;
			}
		});

		this.onTicc(() => {
			if (!rotationWeld.Enabled) {
				this.output.result.set("number", hingeConstraint.CurrentAngle);
				return;
			}

			const [, yaw] = rotationWeld.C0.ToEulerAnglesYXZ();
			const angle = -math.deg(yaw);
			this.output.result.set("number", rotationWeld.C1.Z !== 0 ? -angle : angle);
		});
		this.onkFirstInputs(["stiffness"], ({ stiffness }) => {
			hingeConstraint.AngularResponsiveness = stiffness;
		}); // Unused when using CFrame weld
		this.onk(["max_torque"], ({ max_torque }) => {
			hingeConstraint.ServoMaxTorque = max_torque * 1_000_000 * math.max(1, scale);
		}); // Unused when using CFrame weld
	}
}

const servoPage = BlockCreation.page(
	(article) => {
		article.addPage("Turning to an angle");
		{
			article.addHeader("Target Angle");
			article.addBody(
				"<b>Target Angle</b> is the angle the servo turns to, in degrees. Values past 180 wrap around, so 270 is the same as -90.",
			);
			article.addBody(
				`<b>Angular Speed</b> is how fast it turns there, in radians per second, up to ${servoDefinition.input.speed.types.number.clamp.max}.`,
			);
			article.addBody(
				"<b>Max Torque</b> is the most torque it uses. <b>Responsiveness</b> is how sharply it reaches the angle. Scaling the servo up raises its torque.",
			);
			article.addBody("<b>Clutch release</b> stops the servo driving, so it swings freely.");
			article.addBody("<b>Encoder</b> gives the servo's current angle in degrees.");
		}
		article.addPage("Angle limits");
		{
			article.addHeader("Angles Limited");
			article.addBody(
				"With <b>Angles Limited</b> on, Target Angle stays between <b>Lower Angle</b> and <b>Upper Angle</b>. Without Infinite torque, the servo cannot be pushed past them either.",
			);
			article.addBody("If Lower Angle is above Upper Angle, the servo burns.");
		}
		article.addPage("Infinite torque");
		{
			article.addHeader("Turning at an exact speed");
			article.addBody(
				"With <b>Infinite torque</b> on, the servo turns to Target Angle at a steady speed whatever is attached. Max Torque and Responsiveness do nothing.",
			);
			article.addBody(
				"In this mode Angular Speed is capped at 20 radians per second, and at 0 the servo jumps straight to the angle.",
			);
			article.addBody("Turning on Clutch release while Infinite torque is on burns the servo.");
		}
		article.addPage("Breaking");
		{
			article.addHeader("Breaking distance");
			article.addBody(
				"Without Infinite torque, the servo breaks if its two halves are forced more than 3 studs apart. Scaling its height scales that distance.",
			);
		}
	},
	{ family: "Servos" },
);

const list: BlockBuildersWithoutIdAndDefaults = {
	servomotorblock: {
		lagWeight: 1,
		limitFamily: "hinge",
		heat: { kind: "rotor", part: "Attach", generation: 0.03, max: 0.3 },
		displayName: "Servo",
		description: "Turns to the configured angle",
		page: servoPage,
		logic: {
			definition: servoDefinition,
			ctor: class extends Logic {
				constructor(block: InstanceBlockLogicArgs) {
					super(servoDefinition, block);
				}
			},
			events,
		},
	},
	sidewaysservo: {
		lagWeight: 1,
		limitFamily: "hinge",
		heat: { kind: "rotor", part: "Attach", generation: 0.03, max: 0.3 },
		displayName: "Sideways servo",
		description: "Servo but sideways and with some degree of freedom",
		page: servoPage,
		logic: {
			definition: sidewaysServoDefinition,
			ctor: class extends Logic {
				constructor(block: InstanceBlockLogicArgs) {
					super(sidewaysServoDefinition, block);
				}
			},
			events,
		},
	},
};
export const ServoMotorBlocks = BlockCreation.arrayFromObject(list);
