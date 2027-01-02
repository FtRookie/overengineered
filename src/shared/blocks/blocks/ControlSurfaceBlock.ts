import { TweenService } from "@rbxts/services";
import { Instances } from "engine/shared/fixes/Instances";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { servoDefinition } from "shared/blocks/blocks/grouped/ServoMotorBlocks";
import { WingAerodynamicsInput, WingLift } from "shared/blocks/blocks/grouped/WingsBlocks";
import { BlockManager } from "shared/building/BlockManager";
import { RemoteEvents } from "shared/RemoteEvents";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	...servoDefinition,
	inputOrder: [...servoDefinition.inputOrder, "enabled"],
	input: {
		...servoDefinition.input,
		cframe: {
			...servoDefinition.input.cframe,
			tooltip: "Turns without physics. Makes no lift with realistic aerodynamics.",
		},
		enabled: { ...WingAerodynamicsInput, displayName: "Aerodynamics" },
	},
} satisfies BlockLogicFullBothDefinitions;

type ControlSurfaceModel = BlockModel & {
	Base: BasePart & {
		HingeAttachment: Attachment;
		HingeConstraint: HingeConstraint;
		Weld: Weld;
	};
	WingSurface: BasePart & {
		HingeAttachment: Attachment;
	};
};

// radians per second; the servo's infinite torque caps it the same way
const maxWeldSpeed = 20;

const updateEventType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<ControlSurfaceModel>(),
	// not numberWithBounds, which lets NaN through
	angle: t.custom((value): value is number => typeIs(value, "number") && value >= -180 && value <= 180),
	speed: t.numberWithBounds(0, maxWeldSpeed),
});
type TurnData = t.Infer<typeof updateEventType>;

// the weld's turn about the hinge line, read back from C0
const weldAngle = (hinge: Attachment, weld: Weld) => {
	const [angle] = hinge.CFrame.ToObjectSpace(weld.C0).ToEulerAnglesXYZ();
	return math.deg(angle);
};

const activeTweens = new Map<Weld, Tween>();
const turn = ({ block, angle, speed }: TurnData) => {
	// breaking the block destroys its joints and later its parts, while updates are still on the way
	const weld = Instances.findChild<Weld>(block, "Base", "Weld");
	const hinge = Instances.findChild<HingeConstraint>(block, "Base", "HingeConstraint");
	const baseAttachment = Instances.findChild<Attachment>(block, "Base", "HingeAttachment");
	const wingAttachment = Instances.findChild<Attachment>(block, "WingSurface", "HingeAttachment");
	if (!weld || !hinge || !baseAttachment || !wingAttachment) return;

	// the attachments are scaled with the block and the weld is not, so the weld is set from them
	if (!weld.Enabled) {
		weld.C0 = baseAttachment.CFrame;
		weld.C1 = wingAttachment.CFrame;
		weld.Enabled = true;
		hinge.Enabled = false;
	}

	let angleDiff = angle - weldAngle(baseAttachment, weld);
	if (math.abs(angleDiff) > 180) angleDiff -= math.sign(angleDiff) * 360;
	const absAngleDiff = math.abs(angleDiff);

	const angularSpeedDegrees = math.deg(speed);
	const duration = angularSpeedDegrees > 0 ? absAngleDiff / angularSpeedDegrees : 0;

	// fixme: unverified in Studio that a positive turn about the hinge's X axis matches HingeConstraint.TargetAngle's
	const target = baseAttachment.CFrame.mul(CFrame.Angles(math.rad(angle), 0, 0));

	// a new target while the previous tween is still running leaves both writing C0 in the same frame
	activeTweens.get(weld)?.Cancel();

	if (duration > 0.01 && absAngleDiff > 0.1) {
		const tween = TweenService.Create(weld, new TweenInfo(duration, Enum.EasingStyle.Linear), { C0: target });

		activeTweens.set(weld, tween);
		// guarded, because Cancel() also fires Completed and must not drop a tween that replaced this one
		tween.Completed.Once(() => {
			if (activeTweens.get(weld) === tween) activeTweens.delete(weld);
		});
		tween.Play();
	} else {
		weld.C0 = target;
	}
};

const events = {
	turn: new BlockSynchronizer("controlsurface_turn", updateEventType, turn),
} as const;

@injectable
class Logic extends InstanceBlockLogic<typeof definition, ControlSurfaceModel> {
	constructor(block: InstanceBlockLogicArgs, @tryInject playerData?: PlayerDataStorage) {
		super(definition, block);

		const wing = this.instance.WingSurface;
		const physics = playerData?.config.get().environment.physics;
		if (!physics?.simplified_aerodynamics) {
			wing.EnableFluidForces = true;
			this.onkFirstInputs(["enabled"], ({ enabled }) => (wing.EnableFluidForces = enabled));
		} else {
			this.onkFirstInputs(["enabled"], ({ enabled }) => {
				if (!enabled) return;
				WingLift.simulate(
					this,
					wing,
					this.instance,
					physics.airDensityMultiplier,
					physics.impactDestruction.enabled,
				);
			});
		}

		const blockScale = BlockManager.manager.scale.get(this.instance) ?? Vector3.one;
		const scale = blockScale.X * blockScale.Y * blockScale.Z;

		const hingeConstraint = this.instance.Base.HingeConstraint;
		const rotationWeld = this.instance.Base.Weld;
		const baseAttachment = this.instance.Base.HingeAttachment;
		const wingAttachment = wing.HingeAttachment;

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

		// a wired value is not held to the config's clamp, and one the server's check refuses would kick the player
		const sendTurn = (angle: number) =>
			events.turn.sendOrBurn(
				{
					block: this.instance,
					angle,
					speed: math.clamp(hingeConstraint.AngularSpeed, 0, maxWeldSpeed),
				},
				this,
			);

		// before the angle handler, which picks the weld or the hinge by whether the weld is enabled
		let infiniteTorque = false;
		this.onkFirstInputs(["cframe"], ({ cframe }) => {
			infiniteTorque = cframe;
			if (!cframe) return;

			sendTurn(0);
		});

		const breakDistance = 3 * math.max(blockScale.X, blockScale.Y, blockScale.Z);
		this.onTicc(() => {
			if (infiniteTorque) return;

			if (baseAttachment.Parent === undefined || wingAttachment.Parent === undefined) {
				this.disable();
				return;
			}

			if (baseAttachment.WorldPosition.sub(wingAttachment.WorldPosition).Magnitude > breakDistance) {
				RemoteEvents.ImpactBreak.send([this.instance.Base]);
				this.disable();
			}
		});

		this.onk(["clutch_release"], ({ clutch_release }) => {
			if (rotationWeld.Enabled && clutch_release) {
				this.disableAndBurn();
			}

			hingeConstraint.ActuatorType = Enum.ActuatorType[clutch_release ? "None" : "Servo"];
		});

		// before the angle handler: the weld tween reads its rate from AngularSpeed
		this.onk(["speed"], ({ speed }) => {
			hingeConstraint.AngularSpeed = speed;
		});

		this.onk(["angle"], ({ angle }) => {
			angle = math.fmod(angle, 360);
			if (angle !== angle) return; // NaN, also for an infinite angle
			if (math.abs(angle) > 180) angle -= math.sign(angle) * 360;
			if (enableLimits) {
				if (lowerLimit > upperLimit) {
					this.disableAndBurn();
					return;
				}

				angle = math.clamp(angle, lowerLimit, upperLimit);
			}

			if (rotationWeld.Enabled) {
				sendTurn(angle);
			} else {
				hingeConstraint.TargetAngle = angle;
			}
		});

		this.onTicc(() => {
			const angle = rotationWeld.Enabled ? weldAngle(baseAttachment, rotationWeld) : hingeConstraint.CurrentAngle;
			this.output.result.set("number", angle);
		});
		this.onkFirstInputs(["stiffness"], ({ stiffness }) => {
			hingeConstraint.AngularResponsiveness = stiffness;
		});
		this.onk(["max_torque"], ({ max_torque }) => {
			hingeConstraint.ServoMaxTorque = max_torque * 1_000_000 * math.max(1, scale);
		});
	}
}

export const ControlSurfaceBlock = {
	...BlockCreation.defaults,
	id: "controlsurface",
	lagWeight: 1,
	limitFamily: "hinge",
	displayName: "Control Surface",
	description: "A wing panel hinged along one edge, turned to an angle like a servo",

	logic: { definition, ctor: Logic, events },
	mirror: {
		behaviour: "flipY",
	},
} as const satisfies BlockBuilder;
