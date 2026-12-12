import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import { RemoteEvents } from "shared/RemoteEvents";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuildersWithoutIdAndDefaults } from "shared/blocks/Block";

const hingeDefinition = {
	inputOrder: ["enableLimits", "lowerAngleLimit", "upperAngleLimit", "restitution"],
	input: {
		enableLimits: {
			displayName: "Angles Limited",
			tooltip: "Enable limits",
			types: {
				bool: { config: false },
			},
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
		restitution: {
			displayName: "Restitution",
			types: {
				number: {
					config: 0,
					clamp: {
						min: 0,
						max: 1,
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

// I might have yoinked this from the servos :)
const servoDefinition = {
	inputOrder: ["speed", "angle", "stiffness", "max_torque", "infinite_torque"],
	input: {
		speed: {
			displayName: "Angular Speed",
			tooltip: "Specifies the speed of the servo motor in radians per second.",
			unit: "radians/second",
			types: {
				number: {
					config: 15,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 80,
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
		stiffness: {
			displayName: "Responsiveness",
			tooltip: "Specifies the sharpness of the servo motor in reaching the Target Angle.",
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
			tooltip: "Specifies the maximum torque of the servo motor.",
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
		infinite_torque: {
			displayName: "Infinite Torque",
			tooltip: "Ignores Max Torque. May break something, use with caution.",
			types: {
				bool: {
					config: false,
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

// I might have also yoinked this from the motors ;)
const motorDefinition = {
	inputOrder: ["rotationSpeed", "max_torque", "infinite_torque"],
	input: {
		rotationSpeed: {
			displayName: "Angular Speed",
			unit: "radians/second",
			types: {
				number: {
					config: 0,
					clamp: {
						showAsSlider: false,
						min: -120,
						max: 120,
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
									speed: 60,
									mode: "stopOnRelease",
								},
							},
							keys: [
								{ key: "R", value: 15 },
								{ key: "F", value: -15 },
							],
						},
					},
				},
			},
		},
		max_torque: {
			displayName: "Max Torque",
			tooltip: "The maximum torque that Motor can apply when trying to reach its desired Angular Speed.",
			unit: "RMU stud²/s²",
			types: {
				number: {
					config: 200,
					clamp: {
						max: 800,
						min: 0,
						showAsSlider: true,
					},
				},
			},
		},
		infinite_torque: {
			displayName: "Infinite Torque",
			tooltip: "Ignores Max Torque. May break something, use with caution.",
			types: {
				bool: {
					config: false,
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

// shared for both powered & unpowered
type TurnTableBlockModel = BlockModel & {
	Base: UnionOperation & {
		HingeConstraint: HingeConstraint;
	};
	BottomPart: UnionOperation & {
		Attachment0: Attachment;
	};
	TopPart: UnionOperation & {
		Part: UnionOperation & {
			Attachment1: Attachment;
		};
	};
};

// the base logic thats shared for all turny o' tables
abstract class TurnTableLogic_Base<TDef extends BlockLogicFullBothDefinitions> extends InstanceBlockLogic<
	TDef,
	TurnTableBlockModel
> {
	constructor(def: TDef, block: InstanceBlockLogicArgs) {
		super(def, block);

		// every variant is hinge-driven with no weld mode, so the encoder is the same for all three
		const hinge = this.instance.Base.HingeConstraint;
		const initial = hinge.CurrentAngle;
		this.onTicc(() => {
			let delta = hinge.CurrentAngle - initial;
			if (math.abs(delta) > 180) delta -= math.sign(delta) * 360;

			this.output.result.set("number", delta);
		});

		// extra logic to break hinges if too much stress is applied
		const blockScale = BlockManager.manager.scale.get(this.instance) ?? Vector3.one;
		this.onTicc(() => {
			const bottom = this.instance.BottomPart;
			const top = this.instance.TopPart;
			if (!(top && bottom)) {
				this.disableAndBurn();
				return;
			}

			if (top.Position.sub(bottom.Position).Magnitude > 3 * blockScale.Y) {
				RemoteEvents.ImpactBreak.send([bottom]);
				this.disable();
			}
		});
	}
}

class TurnTableHingeLogic extends TurnTableLogic_Base<typeof hingeDefinition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(hingeDefinition, block);

		const hinge = this.instance.Base.HingeConstraint;
		this.onkFirstInputs(["lowerAngleLimit", "upperAngleLimit", "restitution"], (inputs) => {
			hinge.LowerAngle = inputs.lowerAngleLimit;
			hinge.UpperAngle = inputs.upperAngleLimit;
			hinge.Restitution = inputs.restitution;
		});
		this.onk(["enableLimits"], ({ enableLimits }) => (hinge.LimitsEnabled = enableLimits));
	}
}

class TurnTableServoLogic extends TurnTableLogic_Base<typeof servoDefinition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(servoDefinition, block);

		const hinge = this.instance.Base.HingeConstraint;
		const blockScale = BlockManager.manager.scale.get(this.instance) ?? Vector3.one;
		const scale = blockScale.X * blockScale.Y * blockScale.Z;

		this.onk(["angle"], ({ angle }) => {
			hinge.TargetAngle = angle;
		});

		this.onk(["max_torque", "infinite_torque"], ({ max_torque, infinite_torque }) => {
			hinge.ServoMaxTorque = infinite_torque ? math.huge : max_torque * 10_000 * math.max(0.9, scale);
		});

		this.onk(["speed"], ({ speed }) => {
			hinge.AngularSpeed = speed;
		});

		this.onkFirstInputs(["stiffness"], ({ stiffness }) => {
			hinge.AngularResponsiveness = stiffness;
		});
	}
}

class TurnTableMotorLogic extends TurnTableLogic_Base<typeof motorDefinition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(motorDefinition, block);

		const hinge = this.instance.Base.HingeConstraint;
		const blockScale = BlockManager.manager.scale.get(this.instance) ?? Vector3.one;
		const scale = blockScale.X * blockScale.Y * blockScale.Z;

		this.onk(["max_torque", "infinite_torque"], ({ max_torque, infinite_torque }) => {
			hinge.MotorMaxTorque = infinite_torque ? math.huge : max_torque * 10_000 * math.max(0.9, scale);
		});

		this.onk(["rotationSpeed"], ({ rotationSpeed }) => {
			hinge.AngularVelocity = rotationSpeed;
		});

		this.onDisable(() => {
			// this was in the motor so here it is here
			if (this.instance.FindFirstChild("Base")?.FindFirstChild("HingeConstraint")) {
				hinge.AngularVelocity = 0;
			}
		});
	}
}

const turnTableCommonPage = BlockCreation.page((article) => {
	article.addPage("Encoder and breaking apart");
	{
		article.addHeader("Encoder");
		article.addBody(
			"<b>Encoder</b> gives how far the table has turned since ride mode started, in degrees, from -180 to 180.",
		);
		article.addHeader("Breaking apart");
		article.addBody(
			"The table breaks if its two halves are forced more than 3 studs apart. Scaling its height scales that distance.",
		);
	}
});

const turnTableHingePage = BlockCreation.page((article) => {
	article.addPage("Swinging");
	{
		article.addHeader("Angle limits");
		article.addBody(
			"The table turns freely. With <b>Angles Limited</b> on, it stops at <b>Lower Angle</b> and <b>Upper Angle</b>, in degrees.",
		);
		article.addBody(
			"<b>Restitution</b> sets how much it bounces back off a limit, from 0 for no bounce to 1 for a full bounce.",
		);
	}
	turnTableCommonPage.write(article);
});

const turnTableServoPage = BlockCreation.page((article) => {
	article.addPage("Turning to an angle");
	{
		article.addHeader("Target Angle");
		article.addBody("<b>Target Angle</b> is the angle the table turns to, in degrees.");
		article.addBody(
			`<b>Angular Speed</b> is how fast it turns there, in radians per second, up to ${servoDefinition.input.speed.types.number.clamp.max}.`,
		);
		article.addBody(
			"<b>Max Torque</b> is the most torque it uses. <b>Responsiveness</b> is how sharply it reaches the angle. Scaling the table up raises its torque.",
		);
		article.addBody("<b>Infinite Torque</b> ignores Max Torque and turns the table whatever holds it back.");
	}
	turnTableCommonPage.write(article);
});

const turnTableMotorPage = BlockCreation.page((article) => {
	article.addPage("Spinning");
	{
		article.addHeader("Speed and torque");
		const speed = motorDefinition.input.rotationSpeed.types.number.clamp;
		article.addBody(
			`<b>Angular Speed</b> is how fast the table turns, in radians per second, from ${speed.min} to ${speed.max}. A negative value turns it the other way.`,
		);
		article.addBody(
			"<b>Max Torque</b> is the most torque it uses to reach that speed. Scaling the table up raises it.",
		);
		article.addBody("<b>Infinite Torque</b> ignores Max Torque and spins the table whatever holds it back.");
	}
	turnTableCommonPage.write(article);
});

const defAlias = ["lazy susan", "hole"];
const list: BlockBuildersWithoutIdAndDefaults = {
	turntablehinge: {
		lagWeight: 1,
		limitFamily: "hinge",
		displayName: "Turn Table Hinge",
		description: "A bearing but someone cut a hole in it.",
		page: turnTableHingePage,

		logic: { definition: hingeDefinition, ctor: TurnTableHingeLogic },
		search: { partialAliases: [...defAlias, "hinge"] },
	},
	turntableservo: {
		lagWeight: 1,
		limitFamily: "hinge",
		heat: { kind: "rotor", part: "TopPart", generation: 0.03, max: 0.3 },
		displayName: "Turn Table Servo",
		description: "Like the 'Turn Table Hinge', but now it has opinions and a gym membership.",
		page: turnTableServoPage,

		logic: { definition: servoDefinition, ctor: TurnTableServoLogic },
		search: { partialAliases: [...defAlias, "servo"] },
	},
	turntablemotor: {
		lagWeight: 1,
		limitFamily: "hinge",
		heat: { kind: "rotor", part: "TopPart", generation: 0.03, max: 0.3 },
		displayName: "Turn Table Motor",
		description: "Like the 'Turn Table Hinge', but now it spins me right round, baby, right round",
		page: turnTableMotorPage,

		logic: { definition: motorDefinition, ctor: TurnTableMotorLogic },
		search: { partialAliases: [...defAlias, "motor"] },
	},
};

export const TurnTables = BlockCreation.arrayFromObject(list);
