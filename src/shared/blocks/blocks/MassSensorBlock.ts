import { ArgsSignal } from "engine/shared/event/Signal";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BuildingManager } from "shared/building/BuildingManager";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { RemoteEvents } from "shared/RemoteEvents";
import { PartUtils } from "shared/utils/PartUtils";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";
import type { WeightUnit } from "shared/data/GameDefinitions";

const _assemblySplit = new ArgsSignal<[block: BlockModel]>();
/**
 * Called by blocks that deliberately split an assembly — the disconnector and the propellant charge — so
 * every live sensor recalculates. Fires only on the client that triggered it, which is the machine's owner.
 */
export const notifyAssemblySplit = (block: BlockModel) => _assemblySplit.Fire(block);

const definition = {
	input: {
		assemblyonly: {
			displayName: "Assembly Only",
			types: {
				bool: {
					config: false,
				},
			},
			connectorHidden: true,
		},
		unit: {
			displayName: "Unit",
			types: {
				enum: {
					config: "rmu",
					elementOrder: ["rmu", "kgs", "lbs"],
					elements: {
						rmu: { displayName: "RMU", tooltip: "Weight of a 1x1x1 part with a density of 1" },
						kgs: { displayName: "Kilograms", tooltip: "Standard metric unit of weight" },
						lbs: { displayName: "Pounds", tooltip: "The standard imperial unit of weight" },
					},
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		result: {
			displayName: "Mass",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as MassSensorBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const assemblyOnlyCache = this.initializeConfigCache("assemblyonly");
		const unitCache = this.initializeConfigCache("unit");

		const update = () => {
			if (!this.instance.PrimaryPart) {
				this.disable();
				return;
			}

			const assemblyOnly = assemblyOnlyCache.get();
			const unit = unitCache.get() as WeightUnit;
			if (!unit) return;

			const out = assemblyOnly ? this.instance.PrimaryPart.AssemblyMass : this.getBuildingMass();
			this.output.result.set("number", out * GameDefinitions.RMU_TO[unit]);
		};

		this.event.subscribe(_assemblySplit, update);
		this.event.subscribe(RemoteEvents.ImpactBreak.senderInvoked, update);

		this.onFirstInputs(update);
		this.unsetOutputsOnDisable();
	}

	private getBuildingMass() {
		let mass = 0;
		const add = (part: BasePart) => (mass += part.Mass);
		const blocks = new Set(BuildingManager.getMachineBlocks(this.instance));
		for (const block of blocks) PartUtils.applyToAllDescendantsOfType("BasePart", block, add);
		for (const [, merged] of BuildingManager.merged) {
			if (blocks.has(merged.blocks[0])) add(merged.weight);
		}

		return mass;
	}
}

const page = BlockCreation.page(
	(article) => {
		article.addPage("Mass");
		article.addHeader("What it weighs");
		article.addBody(
			"With Assembly Only off, Mass adds up every part of the blocks connected to the sensor. With it on, Mass is only the rigid group the sensor is fixed to.",
		);
		article.addBody(`Unit picks RMU, kilograms or pounds. One RMU is ${GameDefinitions.RMU_TO_KG} kilograms.`);

		article.addPage("When it updates");
		article.addHeader("When mass is measured");
		article.addBody(
			"Mass is measured when ride mode starts, not every tick. It is measured again when a Disconnector or a Propellant Charge splits your machine. It is also measured again when one of your motor, servo, hinge or turntable joints breaks.",
		);
	},
	{ related: ["disconnectblock", "propellantblock", "motorblock", "servomotorblock", "hingeblock"] },
);

export const MassSensorBlock = {
	...BlockCreation.defaults,
	id: "masssensor",
	displayName: "Mass Sensor",
	description: "Returns the current contraption/assembly mass",

	logic: { definition, ctor: Logic },
	page,
} as const satisfies BlockBuilder;
