import { RunService } from "@rbxts/services";
import { GameMaterials } from "engine/shared/data/Materials";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { GameEnvironment } from "shared/data/GameEnvironment";
import { RemoteEvents } from "shared/RemoteEvents";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { Component } from "engine/shared/component/Component";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type {
	BlockLogicFullBothDefinitions,
	GenericBlockLogic,
	InstanceBlockLogicArgs,
} from "shared/blockLogic/BlockLogic";
import type { BlockBuildersWithoutIdAndDefaults, BlockLogicInfo } from "shared/blocks/Block";

const definition = {
	input: {
		enabled: {
			displayName: "Enabled",
			tooltip: "Turn off to remove its aerodynamics and use it for other purposes",
			types: {
				bool: {
					config: true,
				},
			},
			connectorHidden: true,
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

export type WingBlock = BlockModel & {
	readonly WingSurface:
		| BasePart
		| (UnionOperation & {
				readonly VectorForce: VectorForce;
		  });
};

// Constants
const FORCE_MULTIPLIER = -20.5; // F = -ρ * A * v * CL, ~~ -(5 * 5.3 * 4)
const HEIGHT_FACTOR_EXPONENT = 2; // for h = 1 - (y/H)^exp
const MIN_HORIZONTAL_SPEED = 30; // Minimum horizontal speed for full lift (studs/sec) - lower for easier gliding
const MIN_SPEED = 0.1; // optimization n shit
/** Steps ahead a wing's angle is worked out for */
const FORCE_LEAD = 1;
/** Lift from the angle of attack, as a share of what the air pushing on the wing's face gives */
const ANGLE_LIFT = 0.6;
/**
 * How hard level wings push against the craft turning about its up axis, as a share of the lift the same speed gives.
 * Measured in Studio: this doubles what a pair of wings resists yaw by without it
 */
const YAW_DAMPING = 0.003;

/** Aerofoil geometry, for the lift solver and the jet exhaust wash. */
export namespace WingGeometry {
	/**
	 * The aerofoil: the face perpendicular to the part's thinnest axis, with its outward direction and area.
	 * Taken from the geometry rather than the class — a wedge wing's surface is a plain Part thin along X,
	 * where a panel is thin along Y, so `IsA("WedgePart")` answers neither.
	 */
	export function face(wing: BasePart): { readonly normal: Vector3; readonly area: number } {
		const size = wing.Size;
		const cframe = wing.CFrame;
		if (size.X <= size.Y && size.X <= size.Z) return { normal: cframe.RightVector, area: size.Y * size.Z };
		if (size.Y <= size.Z) return { normal: cframe.UpVector, area: size.X * size.Z };

		return { normal: cframe.LookVector, area: size.X * size.Y };
	}

	function isWedge(wing: BasePart): boolean {
		return wing.IsA("WedgePart") || (wing.IsA("Part") && wing.Shape === Enum.PartType.Wedge);
	}

	/** The part's own axis its lift acts along, whatever its scale: a wedge's triangle faces X, a panel's flat side Y */
	export function liftAxis(wing: BasePart): "X" | "Y" {
		return isWedge(wing) ? "X" : "Y";
	}

	/** Per-axis area the lift force is scaled by: the face's area along the lift axis, its thickness along the others */
	export function effectiveSurface(wing: BasePart): Vector3 {
		const size = wing.Size;
		const axis = liftAxis(wing);
		const thickness = size[axis];
		const area = (size.X * size.Y * size.Z) / thickness;
		const surface = new Vector3(axis === "X" ? area : thickness, axis === "Y" ? area : thickness, thickness);

		// wedge area acts as lift, divided by 2 for balance
		return isWedge(wing) ? surface.div(2) : surface;
	}
}

let lastSeat: { readonly blocks: Instance; readonly at: number; readonly seat: BasePart | undefined } | undefined;
/** The build's Driver seat, which tells the craft's up; looked for once for all the wings of a ride, asking in one frame */
const driverSeatOf = (block: BlockModel): BasePart | undefined => {
	const blocks = block.Parent;
	if (!blocks) return;

	if (lastSeat?.blocks !== blocks || os.clock() - lastSeat.at > 1) {
		const seatBlock = blocks
			.GetChildren()
			.find((b) => BlockManager.manager.id.get(b as BlockModel) === ("vehicleseat" as BlockId));
		const seat = seatBlock?.FindFirstChild("VehicleSeat") as BasePart | undefined;
		lastSeat = { blocks, at: os.clock(), seat };
	}
	return lastSeat.seat;
};

/**
 * Weights each new lift by its rate of change: a change that goes on the same way passes at once, one that flips back
 * and forth between steps is cut. The force is held for a whole step, so on a craft light for its wings an uncut one
 * overshoots more every step until the craft spins apart.
 */
const createLiftSmoothing = (): ((lift: Vector3) => Vector3) => {
	// simulated on one wing pushing a mass: stable to 1.6 times the lift per mass an even average is, with less delay
	const trendShare = 0.3;
	const minWeight = 0.2;

	let smoothed = Vector3.zero;
	let last = Vector3.zero;
	let trend = Vector3.zero;
	let activity = 0;

	return (lift) => {
		const change = lift.sub(last);
		last = lift;

		const rate = change.Magnitude;
		trend = trend.Lerp(change, trendShare);
		activity = math.max(activity + (rate - activity) * trendShare, rate);

		const steadiness = activity > 0 ? math.min(trend.Magnitude / activity, 1) : 1;
		smoothed = smoothed.Lerp(lift, minWeight + (1 - minWeight) * steadiness);
		return smoothed;
	};
};

// fixme: picked, not measured on real builds
const flutter = {
	swing: 60, // studs per second of air against the face that the lift has to change by, one way and then back
	turns: 12, // that many changes of direction within so many seconds break the wing
	seconds: 1,
	spinSmoothing: 0.5, // seconds to cover 63% of a new spin
	// share of its turning that has to go one way for a body to be a rotor, whose blades meet the wind in turns
	rotorShare: 0.5,
} as const;
/** Tells when a wing's lift swings back and forth violently. `lift` is in studs per second of air against its face */
const createFlutterWatch = (): ((lift: number, spin: Vector3, dt: number) => boolean) => {
	const turns: number[] = [];
	let now = 0;
	let rising = true;
	let extreme = 0;
	let spun = Vector3.zero;
	let spunAnyWay = 0;

	return (lift, spin, dt) => {
		now += dt;
		const follow = math.min(dt / flutter.spinSmoothing, 1);
		spun = spun.Lerp(spin, follow);
		spunAnyWay += (spin.Magnitude - spunAnyWay) * follow;

		if (rising ? lift > extreme : lift < extreme) extreme = lift;
		if (math.abs(lift - extreme) < flutter.swing) return false;

		rising = !rising;
		extreme = lift;
		turns.push(now);
		if (turns.size() > flutter.turns) turns.shift();
		if (turns.size() < flutter.turns || now - turns[0] > flutter.seconds) return false;

		return spun.Magnitude < spunAnyWay * flutter.rotorShare;
	};
};

/** The aerodynamics input every wing block has */
export const WingAerodynamicsInput = definition.input.enabled;

/** Simplified aerodynamics: lift on a wing surface, for as long as {@link owner} is enabled */
export namespace WingLift {
	/** Share of the force at sea level that a wing gives at a global height, in air of a density setting */
	export function airAt(y: number, airDensity: number): number {
		const height = (y - GameDefinitions.HEIGHT_OFFSET) / GameEnvironment.ZeroAirHeight;
		const factor = math.clamp(1 - math.pow(height, HEIGHT_FACTOR_EXPONENT), 0, 1);
		// builds are tuned to lift that fades with height by this much
		return (airDensity * factor) / (2 - factor);
	}

	/** @param breaks Whether the wing comes off once its lift swings back and forth violently */
	export function simulate(
		owner: Component,
		wing: BasePart,
		block: BlockModel,
		airDensity: number,
		breaks: boolean,
	): void {
		// Create force constraints
		const attachment = new Instance("Attachment");
		attachment.Parent = wing;
		const vectorForce = new Instance("VectorForce");
		vectorForce.Parent = wing;
		vectorForce.RelativeTo = Enum.ActuatorRelativeTo.Attachment0;
		vectorForce.Attachment0 = attachment;

		// Set up wing material properties
		const density = math.max(0.7, GameMaterials.get(BlockManager.manager.material.get(block)).physics.density / 2);
		wing.CustomPhysicalProperties = new PhysicalProperties(density, 0.3, 0.5, 1, 1);

		const effectiveSurface = WingGeometry.effectiveSurface(wing);
		const faceNormal = WingGeometry.liftAxis(wing) === "X" ? Vector3.xAxis : Vector3.yAxis;
		// the airflow along the face keeps 5% of its share, so gliding loses little speed
		const alongFaceShare = 0.05;
		const airflowShare = faceNormal.add(Vector3.one.sub(faceNormal).mul(alongFaceShare));

		if (RunService.IsStudio()) vectorForce.Visible = true;

		const area = effectiveSurface.Dot(faceNormal);
		const seat = driverSeatOf(block);

		let lastForceEnabled: boolean | undefined;
		let lastForce = vectorForce.Force;
		const smoothLift = createLiftSmoothing();
		let isFluttering = breaks ? createFlutterWatch() : undefined;

		const step = (dt: number) => {
			if (wing.Parent === undefined) {
				return;
			}

			// Step 1: Calculate effective velocity including rotation
			// Linear velocity component
			const linearVelocity = wing.AssemblyLinearVelocity;

			// Angular velocity contribution: v = ω × r (cross product)
			// where r is the vector from center of mass to wing position
			const angularVelocity = wing.AssemblyAngularVelocity;
			const wingPosition = wing.Position;
			let wingCFrame = wing.CFrame;
			let relativePosition = wingPosition.sub(wing.AssemblyCenterOfMass);

			// The force is held until the next step, and one for the angle the wing had swings a short plane harder and
			// harder at speed, so it is worked out for the angle the wing is turning to. Its place on the craft turns
			// along, as a propeller's blade would lose thrust otherwise
			const turn = angularVelocity.mul(dt * FORCE_LEAD);
			const angle = turn.Magnitude;
			if (angle > 0) {
				const ahead = CFrame.fromAxisAngle(turn, angle);
				wingCFrame = ahead.mul(wingCFrame.Rotation).add(wingPosition);
				relativePosition = ahead.mul(relativePosition);
			}
			const rotationalVelocity = angularVelocity.Cross(relativePosition);

			// Total effective velocity
			const effectiveVelocity = linearVelocity.add(rotationalVelocity);

			// Step 2: Calculate horizontal speed for lift scaling
			const horizontalVelocity = new Vector3(effectiveVelocity.X, 0, effectiveVelocity.Z);
			const horizontalSpeed = horizontalVelocity.Magnitude;

			// Gradual lift dropoff using smoothstep curve
			// Provides smooth transition from 0 to full lift
			const speedRatio = math.min(horizontalSpeed / MIN_HORIZONTAL_SPEED, 1);
			const speedFactor = speedRatio * speedRatio * (3 - 2 * speedRatio); // Smoothstep interpolation

			// Step 3: Convert to local space
			const relativeVelocity = wingCFrame.PointToObjectSpace(wingPosition.add(effectiveVelocity));
			let yawForce = Vector3.zero;
			// a wing that turns apart from the seat is a propeller, a rotor or a control surface
			if (seat && seat.AssemblyRootPart === wing.AssemblyRootPart) {
				const up = seat.CFrame.UpVector;
				const level = wingCFrame.VectorToWorldSpace(faceNormal).Dot(up) ** 2;
				const yawVelocity = up.mul(angularVelocity.Dot(up)).Cross(relativePosition);
				yawForce = wingCFrame.VectorToObjectSpace(
					yawVelocity.mul(FORCE_MULTIPLIER * YAW_DAMPING * level * area),
				);
			}

			// Step 4: Reduce drag along the face to prevent speed loss during gliding
			const adjustedVelocity = relativeVelocity.mul(airflowShare);

			// Step 5: Apply force multiplier to adjusted velocity
			const velocityForce = adjustedVelocity.mul(FORCE_MULTIPLIER);

			// Step 6: Calculate lift force based on effective surface
			const liftForce = effectiveSurface.mul(velocityForce).add(yawForce);

			// Step 7: Add the lift the angle of attack gives, across the airflow: it adds no drag
			const speed = effectiveVelocity.Magnitude;
			let angleLift = Vector3.zero;
			if (speed > MIN_SPEED) {
				const direction = effectiveVelocity.div(speed);
				const normal = wingCFrame.VectorToWorldSpace(faceNormal);
				const sine = direction.Dot(normal);
				const across = normal.sub(direction.mul(sine));
				angleLift = wingCFrame.VectorToObjectSpace(
					across.mul(FORCE_MULTIPLIER * ANGLE_LIFT * area * speed * sine),
				);
			}
			const scaledLiftForce = liftForce.add(angleLift).mul(speedFactor);

			// Step 8: Cut short spikes, keep lasting changes
			const smoothedForce = smoothLift(scaledLiftForce);

			// Step 9: Apply the air's thinning with height, and its density setting
			const air = airAt(wingPosition.Y, airDensity);
			const finalForce = smoothedForce.mul(air);
			if (
				isFluttering?.((scaledLiftForce.Dot(faceNormal) * air) / (FORCE_MULTIPLIER * area), angularVelocity, dt)
			) {
				isFluttering = undefined;
				// nothing can be sent from inside a physics step
				task.defer(() => RemoteEvents.ImpactBreak.send([wing]));
			}

			const enabled = speed > MIN_SPEED;
			if (lastForceEnabled !== enabled) {
				lastForceEnabled = enabled;
				vectorForce.Enabled = enabled;
			}
			// A constraint write dirties the physics solver, so a wing holding steady — parked, or level in
			// still air — should not pay for one. Vector3 compares by value, so this only skips a no-op.
			if (lastForce !== finalForce) {
				lastForce = finalForce;
				vectorForce.Force = finalForce;
			}
		};
		// 60 times a second whatever the frame rate: held for a whole frame at 30 FPS, the force spun short planes apart
		owner.event.eventHandler.register(RunService.BindToSimulation(step));
	}
}

export type { Logic as WingsBlockLogic };
@injectable
class Logic extends InstanceBlockLogic<typeof definition, WingBlock> {
	constructor(block: InstanceBlockLogicArgs, @tryInject playerData?: PlayerDataStorage) {
		super(definition, block);

		const physics = playerData?.config.get().environment.physics;
		const fluidForcesEnabled = !physics?.simplified_aerodynamics;
		if (fluidForcesEnabled) {
			this.instance.WingSurface.EnableFluidForces = true;
		}

		this.onkFirstInputs(["enabled"], ({ enabled }) => {
			if (!enabled) {
				this.instance.WingSurface.EnableFluidForces = false;
				this.disable();
				return;
			}
			if (fluidForcesEnabled) return;

			WingLift.simulate(
				this,
				this.instance.WingSurface,
				this.instance,
				physics.airDensityMultiplier,
				physics.impactDestruction.enabled,
			);
		});
	}

	initializeInputs(config: PlacedBlockConfig, allBlocks: ReadonlyMap<BlockUuid, GenericBlockLogic>): void {
		super.initializeInputs(config, allBlocks);
	}
}

const logic: BlockLogicInfo = { definition, ctor: Logic };

const page = BlockCreation.page((article) => {
	article.addPage("Stall angle");
	{
		article.addHeader("Angle of attack");
		article.addBody(
			"A wing's angle of attack is the angle between its flat face and the direction it moves through the air. Lift grows with it up to the stall angle. Past the stall angle, lift gets smaller.",
		);
		article.addBody("The stall angle depends on <b>Aerodynamics</b> in Settings, Physics:");
		article.addBody("<b>Realistic</b>: 20°.");
		article.addBody("<b>Simplified</b>: 45°. Past it, lift fades gradually instead of dropping suddenly.");
	}
	article.addPage("Simplified lift");
	{
		article.addHeader("Speed, size and height");
		article.addBody(
			`With <b>Simplified</b> aerodynamics, a wing gives full lift only when its level speed is ${MIN_HORIZONTAL_SPEED} studs per second or faster. Level speed counts only movement across the ground, not up or down. Below that speed, lift gets smaller, down to nothing at a level speed of 0.`,
		);
		article.addBody("A bigger wing face gives more lift.");
		article.addBody(
			"In a build with a Driver seat, level wings fixed to the same body as the seat also push against yaw, which is turning the nose left or right. The bigger they are and the further out, the more they push.",
		);
		article.addBody(
			`Lift gets weaker as the wing goes higher, and is gone at an altitude of ${GameEnvironment.ZeroAirHeight} studs. <b>Air density</b> in Settings, Physics scales it too.`,
		);
	}
});
const list: BlockBuildersWithoutIdAndDefaults = {
	wing1x1: {
		displayName: "Wing Panel",
		description: "A part with advanced aerodynamic properties",
		limitFamily: "wing",
		logic,
		page,
		mirror: { behaviour: "wedgeWing" },
		search: { aliases: ["wing1x2", "wing 1x2", "wing1x3", "wing 1x3", "wing1x4", "wing 1x4"] },
	},
	wing1x2: {
		displayName: "Wing 1x2",
		description: "A part with advanced aerodynamic properties but a bit longer",
		hidden: true,
		limitFamily: "wing",
		logic,
		page,
		mirror: { behaviour: "wedgeWing" },
	},
	wing1x3: {
		displayName: "Wing 1x3",
		description: "A part with advanced aerodynamic properties but two bits longer",
		hidden: true,
		limitFamily: "wing",
		logic,
		page,
		mirror: { behaviour: "wedgeWing" },
	},
	wing1x4: {
		displayName: "Wing 1x4",
		description: "A part with advanced aerodynamic properties but the joke is overused",
		hidden: true,
		limitFamily: "wing",
		logic,
		page,
		mirror: { behaviour: "wedgeWing" },
	},
	wedgewing1x1: {
		displayName: "Wedge Wing",
		description: "A wedge shaped wing",
		limitFamily: "wing",
		logic,
		page,
		mirror: { behaviour: "wedgeWing" },
		search: {
			aliases: [
				"wedgewing1x2",
				"wedge wing 1x2",
				"wedgewing1x3",
				"wedge wing 1x3",
				"wedgewing1x4",
				"wedge wing 1x4",
			],
		},
	},
	wedgewing1x2: {
		displayName: "Wedge Wing 1x2",
		description: "A wedge shaped wing but longer",
		hidden: true,
		limitFamily: "wing",
		logic,
		page,
		mirror: { behaviour: "wedgeWing" },
	},
	wedgewing1x3: {
		displayName: "Wedge Wing 1x3",
		description: "A wedge shaped wing but much longer",
		hidden: true,
		limitFamily: "wing",
		logic,
		page,
		mirror: { behaviour: "wedgeWing" },
	},
	wedgewing1x4: {
		displayName: "Wedge Wing 1x4",
		description: "A humongously long wedge shaped wing",
		hidden: true,
		limitFamily: "wing",
		logic,
		page,
		mirror: { behaviour: "wedgeWing" },
	},
	wingrounding: {
		displayName: "Wing Rounding",
		description: "A wing rounding. Literally rounds your wing",
	},
	wingsharpening: {
		displayName: "Wing Sharper",
		description: "An evil brother of the wing rounding",
	},
};
export const WingBlocks = BlockCreation.arrayFromObject(list);
