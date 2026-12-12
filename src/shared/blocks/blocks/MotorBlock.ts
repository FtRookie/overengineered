import { RunService } from "@rbxts/services";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import { RemoteEvents } from "shared/RemoteEvents";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: ["rotationSpeed", "clutch_release", "max_torque", "cframe"],
	input: {
		rotationSpeed: {
			displayName: "Angular Speed",
			unit: "radians/second",
			types: {
				number: {
					config: 0,
					clamp: {
						showAsSlider: false,
						min: -250,
						max: 250,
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
		clutch_release: {
			displayName: "Clutch release",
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
		max_torque: {
			displayName: "Max Torque",
			tooltip:
				"The maximum torque that Motor can apply when trying to reach its desired Angular Speed. Does not affect the operation of infinite torque version.",
			unit: "RMU stud²/s²",
			types: {
				number: {
					config: 200,
					clamp: {
						max: 600,
						min: 0,
						step: 0.001,
						showAsSlider: true,
					},
				},
			},
		},
		cframe: {
			displayName: "Infinite torque",
			tooltip: "May break something, use with caution.",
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
			unit: "Radians",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

type MotorBlock = BlockModel & {
	readonly Base: UnionOperation & {
		readonly HingeConstraint: HingeConstraint;
		readonly Weld: Weld;
	};
	readonly Attach: UnionOperation;
};

const updateEventType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<MotorBlock>(),
	rotationSpeed: t.number,
	currentCFrame: t.cframe,
});
type CFrameUpdateData = t.Infer<typeof updateEventType>;

const cframe_update_signals: Map<Weld, RBXScriptConnection> = new Map();
const stopCFrameUpdates = (weld: Weld) => {
	cframe_update_signals.get(weld)?.Disconnect();
	cframe_update_signals.delete(weld);
};
const cframe_update = ({ block, rotationSpeed, currentCFrame }: CFrameUpdateData) => {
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
			new Vector3(-(block.Base.CFrame.ToObjectSpace(block.Attach.CFrame).Position.X * blockScale.Y), 0, 0),
		);
	}

	const weld = block.Base.Weld;
	weld.C0 = currentCFrame;
	stopCFrameUpdates(weld);

	if (rotationSpeed === 0) return;

	cframe_update_signals.set(
		weld,
		RunService.PostSimulation.Connect((deltaTime: number) => {
			// This runs on every client, where nothing else knows the motor is gone, and a destroyed weld
			// still accepts C0 writes — so the connection has to notice for itself.
			if (weld.Parent === undefined) {
				stopCFrameUpdates(weld);
				return;
			}

			weld.C0 = weld.C0.mul(CFrame.Angles(-rotationSpeed * deltaTime, 0, 0));
		}),
	);
};

const events = {
	cframe_update: new BlockSynchronizer("motor_cframe_update", updateEventType, cframe_update),
} as const;

export type { Logic as MotorBlockLogic };
export class Logic extends InstanceBlockLogic<typeof definition, MotorBlock> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const hingeConstraint = this.instance.Base.HingeConstraint;
		const rotationWeld = this.instance.Base.Weld;

		const blockScale = BlockManager.manager.scale.get(this.instance) ?? Vector3.one;
		const scale = blockScale.X * blockScale.Y * blockScale.Z;

		let infiniteTorque: boolean;
		this.onkFirstInputs(["cframe"], ({ cframe }) => {
			infiniteTorque = cframe;
			if (!cframe) return;
			events.cframe_update.send({
				rotationSpeed: 0,
				currentCFrame: rotationWeld.C0,
				block: this.instance,
			} as CFrameUpdateData);
		});

		this.onk(["rotationSpeed"], ({ rotationSpeed }) => {
			if (rotationWeld.Enabled) {
				events.cframe_update.send({
					rotationSpeed,
					currentCFrame: rotationWeld.C0,
					block: this.instance,
				} as CFrameUpdateData);
			} else {
				hingeConstraint.AngularVelocity = rotationSpeed;
			}
		});

		this.onk(["max_torque"], ({ max_torque }) => {
			if (rotationWeld.Enabled) return;
			hingeConstraint.MotorMaxTorque = max_torque * 1_000_000 * math.max(1, scale);
		});

		// the weld carries the commanded rotation outright, so read it back; the hinge is physics-driven
		// and can stall or lag, so it has to be measured
		this.onTicc(() => {
			this.output.result.set(
				"number",
				infiniteTorque === true
					? -rotationWeld.C0.ToEulerAnglesXYZ()[0]
					: math.rad(hingeConstraint.CurrentAngle),
			);
		});

		const base = this.instance.FindFirstChild("Base") as BasePart | undefined;
		const attach = this.instance.FindFirstChild("Attach") as BasePart | undefined;

		this.onTicc(() => {
			if (infiniteTorque !== false) return;

			if (!attach || !base || attach.Parent === undefined || base.Parent === undefined) {
				this.disableAndBurn();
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

			hingeConstraint.ActuatorType = Enum.ActuatorType[clutch_release ? "None" : "Motor"];
		});

		this.onDisable(() => {
			// a burned motor keeps its weld in the world, so the world-departure check above never fires for it
			stopCFrameUpdates(rotationWeld);

			if (this.instance.FindFirstChild("Base")?.FindFirstChild("HingeConstraint")) {
				hingeConstraint.AngularVelocity = 0;
			}
		});
	}
}

const speedClamp = definition.input.rotationSpeed.types.number.clamp;
const page = BlockCreation.page((article) => {
	article.addPage("Spinning");
	{
		article.addHeader("Speed and torque");
		article.addBody(
			`<b>Angular Speed</b> is how fast the motor turns, in radians per second, from ${speedClamp.min} to ${speedClamp.max}. A negative value turns it the other way.`,
		);
		article.addBody(
			"<b>Max Torque</b> is the most torque the motor uses to reach that speed. Scaling the motor up raises it.",
		);
		article.addBody("<b>Clutch release</b> stops the motor driving, so it spins freely.");
		article.addBody("<b>Encoder</b> gives the motor's current angle in radians.");
	}
	article.addPage("Infinite torque");
	{
		article.addHeader("Turning at an exact speed");
		article.addBody(
			"With <b>Infinite torque</b> on, the motor turns at exactly Angular Speed, no matter what is attached. Max Torque then does nothing.",
		);
		article.addBody("Turning on Clutch release while Infinite torque is on burns the motor.");
	}
	article.addPage("Breaking");
	{
		article.addHeader("Breaking distance");
		article.addBody(
			"Without Infinite torque, the motor breaks if its two halves are forced more than 3 studs apart. Scaling its height scales that distance.",
		);
	}
});

export const MotorBlock = {
	...BlockCreation.defaults,
	id: "motorblock",
	lagWeight: 1,
	limitFamily: "hinge",
	heat: { kind: "rotor", part: "Attach", generation: 0.03, max: 0.3 },
	displayName: "Motor",
	description: "Rotates attached blocks. For unpowered rotation, use the Hinge block.",
	page,

	logic: { definition, ctor: Logic, events },
} as const satisfies BlockBuilder;
