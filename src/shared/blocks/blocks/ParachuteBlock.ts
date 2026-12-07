import { AssetService, ReplicatedStorage, RunService, Workspace } from "@rbxts/services";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: ["deploy", "canopySize"],
	input: {
		deploy: {
			displayName: "Deploy",
			types: { bool: { config: false } },
		},
		canopySize: {
			displayName: "Canopy Size",
			unit: "studs",
			types: { number: { config: 24, clamp: { showAsSlider: true, min: 8, max: 64 } } },
			connectorHidden: true,
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type ParachuteModel = BlockModel & {
	Pack: BasePart;
};

const inflateSeconds = 1;
// fixme: prototype tuning — the drag coefficient of a round canopy is commonly given as about 1.5, but this has not been compared against how the game's other drag feels
const dragCoefficient = 1.5;
/** Live EditableMesh canopies this client will hold before it shows the simplified model instead */
const maxEditableCanopies = 8;
const collapsedScale = 0.1;
/** Pack-local X of the point the lines meet, taken from the canopy as arranged against the pack in Studio */
const apexX = -1.65;

const sizeClamp = definition.input.canopySize.types.number.clamp;

/** The canopy at its modelled size; the lines run along X with the apex at +X, the canopy opens across Y and Z */
const template = () => ReplicatedStorage.Assets.Effects.ParachuteCanopy;

const openedScale = (amount: number) => collapsedScale + (1 - collapsedScale) * amount;

interface Canopy {
	readonly part: BasePart;
	/** Sets how far the canopy has opened, 0 to 1 */
	readonly inflate: (amount: number) => void;
	readonly destroy: () => void;
}

let editableCanopies = 0;

/** Loads the canopy mesh as an EditableMesh; undefined when the client is out of editable memory or the APIs are off */
const createEditableCanopy = (source: MeshPart, size: Vector3): Canopy | undefined => {
	if (editableCanopies >= maxEditableCanopies) return;
	editableCanopies++;

	let mesh: EditableMesh | undefined;
	let part: MeshPart;
	try {
		mesh = AssetService.CreateEditableMeshAsync(Content.fromUri(source.MeshId));
		part = AssetService.CreateMeshPartAsync(Content.fromObject(mesh), {
			CollisionFidelity: Enum.CollisionFidelity.Box,
		});
	} catch {
		mesh?.Destroy();
		editableCanopies--;
		return;
	}

	const loaded = mesh;
	const center = loaded.GetCenter();
	const full = new Map<number, Vector3>();
	for (const id of loaded.GetVertices()) {
		full.set(id, loaded.GetPosition(id));
	}

	part.Size = size;
	part.Color = source.Color;
	part.Material = source.Material;

	return {
		part,
		inflate: (amount) => {
			const across = openedScale(amount);
			for (const [id, position] of full) {
				loaded.SetPosition(
					id,
					new Vector3(
						position.X,
						center.Y + (position.Y - center.Y) * across,
						center.Z + (position.Z - center.Z) * across,
					),
				);
			}
		},
		destroy: () => {
			editableCanopies--;
			part.Destroy();
			loaded.Destroy();
		},
	};
};

const createSimplifiedCanopy = (source: MeshPart, size: Vector3): Canopy => {
	const part = source.Clone();
	return {
		part,
		inflate: (amount) => {
			const across = openedScale(amount);
			part.Size = new Vector3(size.X, size.Y * across, size.Z * across);
		},
		destroy: () => part.Destroy(),
	};
};

const canopies = new Map<ParachuteModel, Canopy>();
let canopyFolder: Folder | undefined;

const removeCanopy = (block: ParachuteModel) => {
	canopies.get(block)?.destroy();
	canopies.delete(block);
};

const deployCanopy = (block: ParachuteModel, canopySize: number) => {
	const pack = block.Pack;
	const source = template();
	const scale = math.clamp(canopySize, sizeClamp.min, sizeClamp.max) / math.max(source.Size.Y, source.Size.Z);
	const size = source.Size.mul(scale);

	const canopy = createEditableCanopy(source, size) ?? createSimplifiedCanopy(source, size);
	// the block may have been stowed or destroyed while the mesh was loading
	if (canopies.has(block) || pack.Parent === undefined) {
		canopy.destroy();
		return;
	}
	canopies.set(block, canopy);

	const part = canopy.part;
	part.Name = "Canopy";
	part.Anchored = false;
	part.CanCollide = false;
	part.CanQuery = false;
	part.CanTouch = false;
	part.Massless = true;
	part.EnableFluidForces = false;
	part.CFrame = pack.CFrame.mul(new CFrame(apexX - size.X / 2, 0, 0));

	const weld = new Instance("WeldConstraint");
	weld.Part0 = pack;
	weld.Part1 = part;
	weld.Parent = part;

	canopyFolder ??= (() => {
		const folder = new Instance("Folder");
		folder.Name = "Parachutes";
		folder.Parent = Workspace;
		return folder;
	})();
	part.Parent = canopyFolder;
	pack.Destroying.Once(() => removeCanopy(block));

	canopy.inflate(0);
	const started = os.clock();
	const opening = RunService.Heartbeat.Connect(() => {
		const amount = math.min((os.clock() - started) / inflateSeconds, 1);
		if (canopies.get(block) !== canopy) {
			opening.Disconnect();
			return;
		}

		canopy.inflate(amount);
		if (amount >= 1) opening.Disconnect();
	});
};

const updateType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<ParachuteModel>(),
	deployed: t.boolean,
	size: t.number,
});

const update = ({ block, deployed, size }: t.Infer<typeof updateType>) => {
	if (!block.FindFirstChild("Pack")) return;
	if (!deployed) {
		removeCanopy(block);
		return;
	}
	if (canopies.has(block)) return;

	// CreateMeshPartAsync yields, and the synchronizer runs its handlers inline
	task.spawn(() => deployCanopy(block, size));
};

const events = {
	update: new BlockSynchronizer("b_parachute_update", updateType, update),
} as const;

class Logic extends InstanceBlockLogic<typeof definition, ParachuteModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		let canopySize: number = definition.input.canopySize.types.number.config;
		this.onkFirstInputs(["canopySize"], ({ canopySize: value }) => (canopySize = value));

		let drag: VectorForce | undefined;
		let step: RBXScriptConnection | undefined;
		const stow = () => {
			step?.Disconnect();
			step = undefined;
			drag?.Destroy();
			drag = undefined;
		};
		this.onDisable(stow);

		const deploy = () => {
			if (step) return;

			const pack = this.instance.Pack;
			const attachment = new Instance("Attachment");
			const force = new Instance("VectorForce");
			force.RelativeTo = Enum.ActuatorRelativeTo.World;
			force.ApplyAtCenterOfMass = false;
			force.Attachment0 = attachment;
			force.Force = Vector3.zero;
			force.Parent = pack;
			attachment.Parent = pack;
			drag = force;

			const radius = math.clamp(canopySize, sizeClamp.min, sizeClamp.max) / 2;
			const area = math.pi * radius * radius;
			const started = os.clock();
			let lastForce = Vector3.zero;
			step = RunService.PostSimulation.Connect(() => {
				const velocity = pack.AssemblyLinearVelocity;
				const speed = velocity.Magnitude;
				const opened = math.min((os.clock() - started) / inflateSeconds, 1);
				const target =
					speed < 0.01
						? Vector3.zero
						: velocity.mul(-0.5 * Workspace.AirDensity * dragCoefficient * area * opened * speed);
				if (target === lastForce) return;

				lastForce = target;
				force.Force = target;
			});
		};

		this.onk(["deploy"], ({ deploy: deployed }) => {
			events.update.sendOrBurn({ block: this.instance, deployed, size: canopySize }, this);
			if (!RunService.IsClient()) return;

			if (deployed) deploy();
			else stow();
		});
	}
}

export const ParachuteBlock = {
	...BlockCreation.defaults,
	id: "parachute",
	displayName: "Parachute",
	description: "Opens a canopy that slows the machine down",
	search: { partialAliases: ["chute", "drag"] },

	logic: { definition, ctor: Logic, events },
} as const satisfies BlockBuilder;
