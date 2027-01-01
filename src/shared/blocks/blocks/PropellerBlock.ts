import { RunService } from "@rbxts/services";
import { GameMaterials } from "engine/shared/data/Materials";
import { Instances } from "engine/shared/fixes/Instances";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { WingLift } from "shared/blocks/blocks/grouped/WingsBlocks";
import { BlockManager } from "shared/building/BlockManager";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const minBlades = 2;
const maxBlades = 20;
const maxPitch = 90;

const definition = {
	input: {
		blades: {
			displayName: "Blades",
			tooltip: "More blades push more air, and are harder to turn",
			types: {
				number: {
					config: 3,
					clamp: { showAsSlider: true, min: minBlades, max: maxBlades, step: 1 },
				},
			},
			connectorHidden: true,
		},
		pitch: {
			displayName: "Pitch",
			tooltip: "How far the blades are turned. Below 0 they push the other way",
			unit: "degrees",
			types: {
				number: {
					config: 45,
					clamp: { showAsSlider: true, min: -maxPitch, max: maxPitch },
				},
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type PropellerModel = BlockModel & {
	Hub: BasePart;
	Blade: MeshPart; // along the hub's X, and not seen once placed: the blades seen are drawn around the hub
};

/** Measured on the mesh: how far the blade is turned at 0.75 of its length (12 by the hub, 30 at the tip), and its mean width over its widest */
const bladePitch = 23.5; // degrees
const meanWidth = 0.75;
/** Where along the blade its speed stands for all of it, as a share of the way from the axis to the tip */
const workingRadius = 0.75;

/** Of a wing's force on its face, and the lift its angle adds to that as a share; see WingLift */
const faceForce = 20.5;
const angleLift = 0.6;
/** Studs a second at which a blade works in full, as a wing does */
const fullSpeed = 30;

type Visual = {
	blades: number;
	pitch: number;
	readonly clones: BasePart[];
	readonly connections: RBXScriptConnection[];
	queued: boolean;
};
const visuals = new Map<PropellerModel, Visual>();
const looks = ["Color", "Material", "MaterialVariant", "Reflectance"] as const;

const lookType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<PropellerModel>(),
	blades: t.numberWithBounds(minBlades, maxBlades),
	pitch: t.numberWithBounds(-maxPitch, maxPitch),
});
type PropellerLook = t.Infer<typeof lookType>;

/** Spreads the blades around the hub, each turned along its length to the pitch, on this client only and without weight */
const layOut = (model: PropellerModel, visual: Visual) => {
	const hub = model.FindFirstChild("Hub") as BasePart | undefined;
	const first = model.FindFirstChild("Blade") as MeshPart | undefined;
	if (!hub || !first) return;

	// not LocalTransparencyModifier, which leaves it in the outline of a selected block
	first.Transparency = 1;
	const transparency = 1 - BlockManager.manager.color.get(model).alpha;
	while (visual.clones.size() > visual.blades) visual.clones.pop()!.Destroy();
	while (visual.clones.size() < visual.blades) {
		const clone = first.Clone();
		clone.ClearAllChildren();
		clone.Name = `DrawnBlade${visual.clones.size()}`;
		clone.Anchored = false;
		clone.Massless = true;
		clone.CanCollide = false;
		clone.CanQuery = false;
		clone.CanTouch = false;
		clone.EnableFluidForces = false;

		const weld = new Instance("Weld");
		weld.Part0 = hub;
		weld.Part1 = clone;
		weld.Parent = clone;
		visual.clones.push(clone);
	}

	const turn = CFrame.Angles(math.rad(bladePitch - visual.pitch), 0, 0);
	const offset = hub.CFrame.ToObjectSpace(first.CFrame).mul(turn);
	visual.clones.forEach((clone, i) => {
		clone.Size = first.Size;
		clone.Transparency = transparency;
		for (const look of looks) (clone as unknown as Record<string, unknown>)[look] = first[look];
		(clone.FindFirstChild("Weld") as Weld).C0 = CFrame.Angles(0, (i / visual.blades) * 2 * math.pi, 0).mul(offset);
		if (clone.Parent !== model) clone.Parent = model;
	});
};

const show = ({ block, blades, pitch }: PropellerLook) => {
	if (!RunService.IsClient()) return;

	const known = visuals.get(block);
	if (known) {
		known.blades = blades;
		known.pitch = pitch;
		layOut(block, known);
		return;
	}

	const first = block.FindFirstChild("Blade");
	if (!first?.IsA("MeshPart")) return;

	const visual: Visual = { blades, pitch, clones: [], connections: [], queued: false };
	visuals.set(block, visual);

	// painting and scaling change several of these at once
	const queue = () => {
		if (visual.queued) return;
		visual.queued = true;
		task.defer(() => {
			visual.queued = false;
			if (visuals.get(block) === visual) layOut(block, visual);
		});
	};
	for (const property of ["Size", "Transparency", ...looks] as const) {
		visual.connections.push(first.GetPropertyChangedSignal(property).Connect(queue));
	}
	block.Destroying.Once(() => {
		visuals.delete(block);
		for (const connection of visual.connections) connection.Disconnect();
	});
	layOut(block, visual);
};

const events = {
	look: new BlockSynchronizer("b_propeller_look", lookType, show),
} as const;

/** Minimum seconds between sends; a wired Pitch can change every tick */
const sendInterval = 0.1;

export type { Logic as PropellerBlockLogic };
@injectable
class Logic extends InstanceBlockLogic<typeof definition, PropellerModel> {
	static readonly events = events;

	constructor(block: InstanceBlockLogicArgs, @tryInject playerData?: PlayerDataStorage) {
		super(definition, block);

		let blades: number | undefined;
		let pitch: number = definition.input.pitch.types.number.config;

		let waiting = false;
		let lastSend = -math.huge;
		const send = () => {
			waiting = false;
			if (blades === undefined || !this.isEnabled()) return;

			lastSend = time();
			events.look.sendOrBurn({ block: this.instance, blades, pitch }, this);
		};
		const update = () => {
			if (blades === undefined) return;
			show({ block: this.instance, blades, pitch });
			if (waiting) return;

			const waitSeconds = lastSend + sendInterval - time();
			if (waitSeconds <= 0) return send();
			waiting = true;
			task.delay(waitSeconds, send);
		};

		this.onk(["pitch"], (inputs) => {
			if (inputs.pitch !== inputs.pitch) return; // NaN passes the input's clamp
			pitch = inputs.pitch;
			update();
		});
		this.onkFirstInputs(["blades"], (inputs) => {
			blades = math.round(inputs.blades);
			update();
			this.simulate(blades, () => pitch, playerData?.config.get().environment.physics.airDensityMultiplier ?? 1);
		});
	}

	/** The blades push as wings of their size would, summed up at the hub: along its axis, and against its turning */
	private simulate(blades: number, getPitch: () => number, airDensity: number) {
		const { Hub: hub, Blade: blade } = this.instance;

		// a second part across from the blade balances it, and the two weigh as much as all the blades
		const counterweight = blade.Clone();
		counterweight.ClearAllChildren();
		counterweight.Name = "Counterweight";
		counterweight.Transparency = 1;
		counterweight.Anchored = false;
		counterweight.CanQuery = false;
		const weld = new Instance("Weld");
		weld.Part0 = hub;
		weld.Part1 = counterweight;
		weld.C0 = CFrame.Angles(0, math.pi, 0).mul(hub.CFrame.ToObjectSpace(blade.CFrame));
		weld.Parent = counterweight;
		counterweight.Parent = this.instance;

		const material = GameMaterials.get(BlockManager.manager.material.get(this.instance)).physics;
		const density = math.min((math.max(0.7, material.density / 2) * blades) / 2, 100);
		for (const part of [blade, counterweight]) {
			part.CustomPhysicalProperties = new PhysicalProperties(density, 0.3, 0.5, 1, 1);
			part.EnableFluidForces = false;
		}

		const attachment = new Instance("Attachment");
		attachment.Parent = hub;
		const thrust = new Instance("VectorForce");
		thrust.RelativeTo = Enum.ActuatorRelativeTo.Attachment0;
		thrust.Attachment0 = attachment;
		thrust.Force = Vector3.zero;
		thrust.Parent = hub;
		const drag = new Instance("Torque");
		drag.RelativeTo = Enum.ActuatorRelativeTo.Attachment0;
		drag.Attachment0 = attachment;
		drag.Torque = Vector3.zero;
		drag.Parent = hub;

		const size = blade.Size;
		const scale = BlockManager.manager.scale.get(this.instance) ?? Vector3.one;
		const radius = (hub.CFrame.PointToObjectSpace(blade.Position).X + size.X / 2) * workingRadius;
		// a blade scaled thicker than wide slopes more than its mesh
		const ownSlope = math.atan((math.tan(math.rad(bladePitch)) * scale.Y) / scale.Z);
		const force = faceForce * size.X * size.Z * meanWidth * blades;
		const inertia = (blade.Mass * 2 * size.X ** 2) / 3;

		const step = (dt: number) => {
			if (!hub.Parent) return;

			const axis = hub.CFrame.UpVector;
			const spin = hub.AssemblyAngularVelocity;
			const arm = hub.Position.sub(hub.AssemblyCenterOfMass);
			const along = hub.AssemblyLinearVelocity.add(spin.Cross(arm)).Dot(axis);
			// of the first blade, towards its local Z
			const around = -spin.Dot(axis) * radius;

			const speed = math.sqrt(along * along + around * around);
			if (speed < 0.1) {
				if (thrust.Force !== Vector3.zero) thrust.Force = Vector3.zero;
				if (drag.Torque !== Vector3.zero) drag.Torque = Vector3.zero;
				return;
			}

			const slope = ownSlope + math.rad(getPitch() - bladePitch);
			const [sin, cos] = [math.sin(slope), math.cos(slope)];
			const ratio = math.min(speed / fullSpeed, 1);
			const share = ratio * ratio * (3 - 2 * ratio) * WingLift.airAt(hub.Position.Y, airDensity);
			// onto the blade's face, and as a share of the whole speed
			const onto = along * cos - around * sin;
			const sine = onto / speed;
			const push = -force * onto * share;
			const forward = push * (cos + angleLift * (cos - (along / speed) * sine));
			const sideways = push * (-sin - angleLift * (sin + (around / speed) * sine));

			// held for a whole step, the full drag would throw a light propeller past a standstill and back
			const turning = -sideways * radius;
			const damping = math.abs(turning / math.max(math.abs(around / radius), 0.01));
			thrust.Force = new Vector3(0, forward, 0);
			drag.Torque = new Vector3(0, turning / (1 + (damping * dt) / inertia), 0);
		};
		this.event.eventHandler.register(RunService.BindToSimulation(step));
	}
}

const immediate = BlockCreation.immediate(definition, (block: PropellerModel, config) => {
	Instances.waitForChild(block, "Hub");
	Instances.waitForChild(block, "Blade");

	events.look.send({
		block,
		blades: math.round(
			BlockCreation.defaultIfWiredUnset(config?.blades, definition.input.blades.types.number.config),
		),
		pitch: BlockCreation.defaultIfWiredUnset(config?.pitch, definition.input.pitch.types.number.config),
	});
});

const page = BlockCreation.page(
	(article) => {
		article.addPage("The propeller");
		{
			article.addHeader("Turning it");
			article.addBody(
				"A Propeller does nothing by itself. Put the bottom of its hub on a Motor: as it turns, its blades push air and pull your build along the hub. Turned the other way, it pushes back.",
			);
			article.addHeader("Blades");
			article.addBody(
				`<b>Blades</b> sets how many it has, from ${minBlades} to ${maxBlades}. Each one adds push and weight, and makes the propeller harder to turn, so give the Motor more torque.`,
			);
			article.addHeader("Pitch");
			article.addBody(
				`<b>Pitch</b> is how far the blades are turned, in degrees, measured three quarters of the way out. They are flatter by the hub and steeper at the tip. A build standing still is pushed most at 45, and a faster one needs more. At 0 and at 90 they do not push, and a higher pitch is always harder to turn. Below 0 they push the other way. It can be wired and changed in ride mode, from ${-maxPitch} to ${maxPitch}.`,
			);
			article.addBody(
				"Each blade pushes as much as a wing of its size and speed, so a larger Propeller pushes much more.",
			);
		}
		article.addPage("Turning the build");
		{
			article.addHeader("Two that cancel out");
			article.addBody(
				"The air holds the blades back, which turns the rest of your build the other way. Use two propellers that turn opposite ways to cancel it out. Give one of them a <b>Pitch</b> below 0, or it pushes the wrong way.",
			);
			article.addBody("The air gets thinner with height, and the push gets weaker with it.");
		}
	},
	{ related: ["motorblock"] },
);

export const PropellerBlock = {
	...BlockCreation.defaults,
	id: "propeller",
	displayName: "Propeller",
	description: "Pulls your build along when a motor turns it",
	limitFamily: "engine",
	search: { partialAliases: ["fan", "rotor", "airscrew", "blade"] },
	page,

	logic: { definition, ctor: Logic, immediate, events },
} as const satisfies BlockBuilder;
