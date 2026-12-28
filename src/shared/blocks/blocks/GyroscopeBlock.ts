import { RunService } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { Motion } from "shared/blocks/PonderHelpers";
import { PerspectiveService } from "shared/PerspectiveService";
import type { CursorService } from "client/CursorService";
import type { PonderScope } from "client/ponders/Ponder";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";
const defaultEnableAngleBool = {
	types: {
		bool: {
			config: true,
		},
	},
};
const definition = {
	inputOrder: [
		"gyroMode",
		"targetAngle",
		"enabled",
		"angleXEnabled",
		"angleYEnabled",
		"angleZEnabled",
		"torque",
		"responsiveness",
	],
	input: {
		targetAngle: {
			displayName: "Target Angle",
			tooltip: "The angle it's going to follow (in degrees)",
			types: {
				vector3: {
					config: Vector3.zero,
				},
			},
		},
		// disables/enables each axis
		angleXEnabled: {
			displayName: "Update Angle X",
			tooltip: "If the X Axis should update its angle.",
			...defaultEnableAngleBool,
		},
		angleYEnabled: {
			displayName: "Update Angle Y",
			tooltip: "If the Y Axis should update its angle.",
			...defaultEnableAngleBool,
		},
		angleZEnabled: {
			displayName: "Update Angle Z",
			tooltip: "If the Z Axis should update its angle.",
			...defaultEnableAngleBool,
		},
		// this disables it entirely
		enabled: {
			displayName: "Enable",
			...defaultEnableAngleBool,
		},
		gyroMode: {
			displayName: "Mode",
			types: {
				enum: {
					config: "followCamera",
					elementOrder: [
						"localAngle",
						"followAngle",
						"followCamera",
						"followCursor",
						"followAngleLegacy",
						"followCameraLegacy",
						"followCursorLegacy",
					],
					elements: {
						localAngle: {
							displayName: "Velocity Angle",
							tooltip: "Make the block follow the local angle. Limited by torque.",
						},
						followAngle: {
							displayName: "Follow Angle",
							tooltip: "Make the block follow the global angle.",
						},
						followCamera: { displayName: "Follow Camera", tooltip: "Follow player's camera angle." },
						followCursor: { displayName: "Follow Cursor", tooltip: "Follow player's cursor." },
						followAngleLegacy: {
							displayName: "Follow Angle (Legacy)",
							tooltip: "The old Follow Angle: every axis follows, whatever Update Angle says.",
						},
						followCameraLegacy: {
							displayName: "Follow Camera (Legacy)",
							tooltip: "The old Follow Camera: an axis with Update Angle off is held at 0.",
						},
						followCursorLegacy: {
							displayName: "Follow Cursor (Legacy)",
							tooltip: "The old Follow Cursor: an axis with Update Angle off is held at 0.",
						},
					},
				},
			},
			connectorHidden: true,
		},
		torque: {
			displayName: "Torque",
			tooltip: "The amount of rotational force applied to the gyroscope",
			types: {
				number: {
					config: 100000,
					clamp: {
						min: 0,
						max: 500_000_000,
						showAsSlider: true,
					},
				},
			},
		},
		responsiveness: {
			displayName: "Responsiveness",
			tooltip: "How fast it will adjust to a target angle",
			types: {
				number: {
					config: 10,
					clamp: {
						min: 0,
						max: 100,
						showAsSlider: true,
					},
				},
			},
		},
	},

	output: {},
} as const satisfies BlockLogicFullBothDefinitions;

type GyroBlockModel = BlockModel & {
	Base: BasePart & {
		AlignOrientation: AlignOrientation;
		Attachment0: Attachment;
	};
	Model: Model & { ringZ: BasePart; ringY: BasePart; ringX: BasePart };
};

type modes = keyof typeof definition.input.gyroMode.types.enum.elements;
type followModes = "followAngle" | "followCamera" | "followCursor";

/**
 * Modes that keep how gyros worked before turned-off axes were left free, and the target each follows: all three
 * axes are aligned, Follow Angle ignores the Update Angle switches, and Follow Camera/Cursor zero a turned-off axis
 * in the target's orientation. BlocksSerializer v40 moves saved gyros into them
 */
const legacyModes: { readonly [k in string]?: followModes } = {
	followAngleLegacy: "followAngle",
	followCameraLegacy: "followCamera",
	followCursorLegacy: "followCursor",
};

type Axis = "X" | "Y" | "Z";
const axisOrder: readonly Axis[] = ["X", "Y", "Z"];
/** Rotations whose X axis (an attachment's or a goal's primary axis) is the given block axis */
const primaryAxisOn: { readonly [k in Axis]: CFrame } = {
	X: CFrame.identity,
	Y: CFrame.fromMatrix(Vector3.zero, Vector3.yAxis, Vector3.xAxis.mul(-1)),
	Z: CFrame.fromMatrix(Vector3.zero, Vector3.zAxis, Vector3.yAxis),
};

export type { Logic as GyroscopeBlockLogic };
@injectable
class Logic extends InstanceBlockLogic<typeof definition, GyroBlockModel> {
	constructor(block: InstanceBlockLogicArgs, @inject cursor: CursorService) {
		super(definition, block);

		const targetAngle = this.initializeInputCache("targetAngle");
		const enabled = this.initializeInputCache("enabled");
		const gMode = this.initializeConfigCache("gyroMode");
		const updateX = this.initializeInputCache("angleXEnabled");
		const updateY = this.initializeInputCache("angleYEnabled");
		const updateZ = this.initializeInputCache("angleZEnabled");
		const torq = this.initializeInputCache("torque");

		const inst = this.instance;
		const Xring = inst.Model.ringX;
		const Yring = inst.Model.ringY;
		const Zring = inst.Model.ringZ;

		const base = inst.Base;
		const attachment = base.Attachment0;

		const al = base.AlignOrientation;

		// 'magic' offset needed as the world is rotated 90deg.. for some reason...
		const magicOffset = new Vector3(90, 0, 0);
		const magicCFrameOffset = CFrame.fromOrientation(0, math.pi / 2, 0);
		let cachedCFrame = magicCFrameOffset;

		const CFrameToAngle = (cf: CFrame) => new Vector3(...cf.ToEulerAnglesXYZ()).apply((v) => math.deg(v));

		// a disabled axis is left free through the partial align types; aligning all axes to a target that copies the
		// current angle on it still damps it, as AlignOrientation drives the angular velocity
		const fullAlignType = al.AlignType;
		const attachmentPosition = attachment.Position;
		let goalRotation = CFrame.identity;
		let lastAlCFrame: CFrame | undefined;
		const configureAxes = (x: boolean, y: boolean, z: boolean) => {
			const on = axisOrder.filter((_, i) => [x, y, z][i]);
			let attachmentRotation = CFrame.identity;
			goalRotation = CFrame.identity;
			al.AlignType = fullAlignType;

			if (on.size() === 2) {
				const off = axisOrder.find((a) => !on.includes(a))!;
				al.AlignType = Enum.AlignType.PrimaryAxisParallel;
				attachmentRotation = primaryAxisOn[off];
				goalRotation = primaryAxisOn[off];
			} else if (on.size() === 1) {
				const i = axisOrder.indexOf(on[0]);
				al.AlignType = Enum.AlignType.PrimaryAxisPerpendicular;
				attachmentRotation = primaryAxisOn[axisOrder[(i + 1) % 3]];
				goalRotation = primaryAxisOn[axisOrder[(i + 2) % 3]];
			}

			attachment.CFrame = new CFrame(attachmentPosition).mul(attachmentRotation);
			lastAlCFrame = undefined;
		};

		const applyTargetAngle = (): Vector3 => {
			const mode = gMode.get();
			const legacy = legacyModes[mode] !== undefined;
			const follows = legacyModes[mode] ?? mode;
			const enabledAxesOnly = (cf: CFrame) => {
				if (!legacy) return cf;
				const [x, y, z] = cf.ToOrientation();
				return CFrame.fromOrientation(updateX.get() ? x : 0, updateY.get() ? y : 0, updateZ.get() ? z : 0);
			};

			if (follows === "followAngle") {
				const angle = targetAngle.tryGet() ?? Vector3.zero;
				const tg = angle.apply((v) => (math.isnan(v) ? 0 : math.rad(v)));
				cachedCFrame = CFrame.fromOrientation(tg.X, tg.Y, tg.Z);
				return angle;
			}

			if (follows === "followCamera") {
				//this is where the magic happens
				cachedCFrame = enabledAxesOnly(PerspectiveService.cameraCFrame()!.Rotation.mul(magicCFrameOffset));
				return CFrameToAngle(cachedCFrame);
			}

			if (follows === "followCursor") {
				const pos = attachment.Position;
				const dir = cursor.getRay().Direction;
				cachedCFrame = enabledAxesOnly(CFrame.lookAt(pos, pos.add(dir)).Rotation.mul(magicCFrameOffset));
				return CFrameToAngle(cachedCFrame);
			}
			return Vector3.zero;
		};

		let lastRingPosition: Vector3 | undefined;
		let lastResAngle: Vector3 | undefined;

		const updateLogic = () => {
			//update ring position anyways
			const basePosition = base.Position;
			if (lastRingPosition !== basePosition) {
				lastRingPosition = basePosition;
				Xring.Position = basePosition;
				Yring.Position = basePosition;
				Zring.Position = basePosition;
			}

			// main logic
			if (!enabled.get()) return;
			const ta = targetAngle.tryGet() ?? Vector3.zero;
			if (gMode.get() !== "localAngle") {
				const resAngle = applyTargetAngle().add(magicOffset);
				if (lastResAngle !== resAngle) {
					lastResAngle = resAngle;
					if (updateX.get()) Xring.Rotation = new Vector3(resAngle.X, 0, 0);
					if (updateY.get()) Yring.Rotation = new Vector3(0, resAngle.Y, 0);
					if (updateZ.get()) Zring.Rotation = new Vector3(0, 0, resAngle.Z);
				}
				return;
			}

			const bcf = base.CFrame;
			let res = bcf.RightVector.mul(updateX.get() ? ta.X : 0)
				.add(bcf.UpVector.mul(updateY.get() ? ta.Y : 0))
				.add(bcf.LookVector.mul(updateZ.get() ? ta.Z : 0));

			// limit rotation by torque
			const torque = torq.tryGet() ?? 0;
			if (res.Magnitude > torque) res = res.mul(torque / res.Magnitude);

			base.ApplyAngularImpulse(res);
		};

		this.onk(
			["angleXEnabled", "angleYEnabled", "angleZEnabled"],
			({ angleXEnabled, angleYEnabled, angleZEnabled }) =>
				legacyModes[gMode.get()] !== undefined
					? configureAxes(true, true, true)
					: configureAxes(angleXEnabled, angleYEnabled, angleZEnabled),
		);

		this.event.subscribe(RunService.PostSimulation, () => {
			updateLogic();
			if (lastAlCFrame !== cachedCFrame) {
				lastAlCFrame = cachedCFrame;
				al.CFrame = cachedCFrame.mul(goalRotation);
			}
		});

		this.on(({ responsiveness, torque, gyroMode, enabled, angleXEnabled, angleYEnabled, angleZEnabled }) => {
			// constraint parameters
			al.Responsiveness = responsiveness;
			al.Enabled =
				gyroMode !== "localAngle" &&
				enabled &&
				(legacyModes[gyroMode] !== undefined || angleXEnabled || angleYEnabled || angleZEnabled);
			al.MaxTorque = torque;
		});
	}
}

const ponder = BlockCreation.ponder((p) => {
	const machine = ["left", "middle", "right", "gyro"];
	const rings = ["ringX", "ringY", "ringZ"] as const;
	/** Each ring's rotation as placed, read before anything turns it */
	const ringsPlaced = new Map<(typeof rings)[number], CFrame>();
	/**
	 * Turns the whole machine by `rotation` about `about`, from where it was placed; the rings take `ringRotation`
	 * about the gyroscope's centre, as the logic sets them to the target whatever the frame does
	 */
	const pose = (s: PonderScope, about: CFrame, rotation: CFrame, ringRotation: CFrame) => {
		Motion.moveFromPlaced(s, machine, about.mul(rotation).mul(about.Inverse()));

		const gyro = s.model<GyroBlockModel>("gyro");
		const center = gyro.Base.Position;
		for (const ring of rings) {
			gyro.Model[ring].CFrame = new CFrame(center).mul(ringRotation).mul(ringsPlaced.get(ring)!);
		}
	};
	/** The bottom edge of the row on the far side, which it tips over */
	const tipEdge = (s: PonderScope) => new CFrame(s.at("middle").PointToWorldSpace(new Vector3(0, -1, 1)));

	p.setTitle("Gyroscope", "Holding an angle")
		.step(4, (s) => {
			s.placeBlock("left", "block", new CFrame(-2, 0, 0))
				.placeBlock("middle", "block", new CFrame(0, 0, 0))
				.placeBlock("right", "block", new CFrame(2, 0, 0))
				.placeBlock("gyro", "gyroscope", new CFrame(0, 2, 0), {
					gyroMode: { type: "enum", config: "followAngle" },
				})
				.highlightBlock("gyro", "The Gyroscope turns whatever it is built on toward an angle");

			const gyro = s.model<GyroBlockModel>("gyro");
			for (const ring of rings) ringsPlaced.set(ring, s.at("gyro", gyro.Model[ring]).Rotation);
		})
		.step(4, (s) => {
			s.configure("gyro", { enabled: { type: "bool", config: false } }).highlightBlock(
				"gyro",
				"With Enable off it does nothing, and the machine tips over",
			);

			Motion.timed(s, 0.8, Enum.EasingStyle.Quad, Enum.EasingDirection.In, (fall) =>
				pose(s, tipEdge(s), CFrame.Angles(math.rad(70) * fall, 0, 0), CFrame.identity),
			);
		})
		.step(5, (s) => {
			s.configure("gyro", { enabled: { type: "bool", config: true } }).highlightBlock(
				"gyro",
				"Follow Angle turns it back to Target Angle, here (0, 0, 0)",
			);

			Motion.timed(s, 1.5, Enum.EasingStyle.Cubic, Enum.EasingDirection.Out, (risen) =>
				pose(s, tipEdge(s), CFrame.Angles(math.rad(70) * (1 - risen), 0, 0), CFrame.identity),
			);
		})
		.step(10, (s) => {
			s.configure("gyro", { gyroMode: { type: "enum", config: "followCamera" } }).highlightBlock(
				"gyro",
				"Follow Camera turns it to match your camera: drag the view to turn it",
			);

			let yaw = 0;
			s.loop((dt) => {
				const look = PerspectiveService.cameraCFrame()!.LookVector;
				const target = math.atan2(-look.X, -look.Z);
				// the shorter way round, so it never spins the long way past the half turn
				const delta = ((target - yaw + math.pi) % (2 * math.pi)) - math.pi;
				yaw += delta * (1 - math.exp(-dt * 4));

				const rotation = CFrame.Angles(0, yaw, 0);
				pose(s, new CFrame(s.at("middle").Position), rotation, rotation);
			});
		});
});

const page = BlockCreation.page((article) => {
	article.addPage("Colors");
	article.addHeader("Reading the gyroscope");
	article.addBody(
		"Each color is one axis: <b>red</b> is X, <b>green</b> is Y and <b>blue</b> is Z. The ring of a color turns around its axis.",
	);
	article.addBody("On each axis, the bright side faces forward and the pale side faces aft.");

	article.addPage("Modes");
	article.addHeader("What it turns toward");
	article.addBody(
		"<b>Follow Angle</b> turns the gyroscope to <b>Target Angle</b>, in degrees, in world axes. <b>Follow Camera</b> turns it to match your camera. <b>Follow Cursor</b> turns it to face where your cursor points.",
	);
	article.addBody(
		"<b>Velocity Angle</b> does not hold an angle. Every frame, it pushes the gyroscope to spin around its own right, up and front directions. The X, Y and Z of <b>Target Angle</b> set how hard each push is. <b>Torque</b> sets the most the push can be.",
	);
	article.addBody("Only <b>Follow Angle</b> and <b>Velocity Angle</b> use <b>Target Angle</b>.");

	article.addPage("Strength");
	article.addHeader("Torque and Responsiveness");
	article.addBody(
		`In the follow modes, <b>Torque</b> is the most turning force the gyroscope can use. It goes up to ${definition.input.torque.types.number.clamp.max}. <b>Responsiveness</b> is how quickly the gyroscope turns toward the target. It goes from 0 to ${definition.input.responsiveness.types.number.clamp.max}.`,
	);
	article.addBody("When <b>Enable</b> is false, the gyroscope stops working completely.");

	article.addPage("Update Angle");
	article.addHeader("Leaving axes free");
	article.addBody(
		"In the follow modes, an axis with its <b>Update Angle</b> switch off is free to turn. With all 3 off, the gyroscope does nothing. In <b>Velocity Angle</b>, an axis that is switched off gets no push.",
	);
	article.addBody(
		"The Legacy modes keep how gyroscopes used to work. <b>Follow Angle (Legacy)</b> holds all 3 axes, whatever the switches say. <b>Follow Camera (Legacy)</b> and <b>Follow Cursor (Legacy)</b> hold a switched-off axis at 0 instead of leaving it free.",
	);
});

export const GyroscopeBlock = {
	...BlockCreation.defaults,
	id: "gyroscope",
	displayName: "Gyroscope",
	description: "Makes your things rotate to desired angle. Has different modes.",
	limit: 40,
	boosted: true,

	logic: { definition, ctor: Logic },
	ponder,
	page,
} as const satisfies BlockBuilder;
