import { ClientBlockControls } from "client/blocks/ClientBlockControls";
import { LogicHeatVisualizer, LogicStats } from "client/blocks/LogicHeatVisualizer";
import { LogicVisualizer } from "client/blocks/LogicVisualizer";
import { LogControl } from "client/gui/static/LogControl";
import { Colors } from "engine/shared/Colors";
import { ComponentChildren } from "engine/shared/component/ComponentChildren";
import { BlockConfig } from "shared/blockLogic/BlockConfig";
import { SharedMachine } from "shared/blockLogic/SharedMachine";
import type { IClientBlockControl } from "client/blocks/ClientBlockControls";
import type { LogicHeatKind, LogicStatDefinition } from "client/blocks/LogicHeatVisualizer";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { ImpactController } from "shared/block/impact/ImpactController";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { ILogicValueStorage } from "shared/blockLogic/BlockLogicValueStorage";

/** An input of a block that answers to keys */
export type KeyedInput = {
	readonly instance: BlockModel;
	readonly block: string;
	readonly input: string;
	readonly keys: readonly string[];
};

@injectable
export class ClientMachine extends SharedMachine {
	readonly logicInputs = this.parent(new ComponentChildren<IClientBlockControl>());
	readonly keyedInputs: KeyedInput[] = [];

	constructor(
		@inject private readonly playerData: PlayerDataStorage,
		@inject private readonly clientBlockList: BlockList,
		@inject di: DIContainer,
	) {
		super(clientBlockList, di);
	}

	getLogicInputs() {
		return this.logicInputs.getAll();
	}

	createVisualizer() {
		return new LogicVisualizer(
			this.runner,
			this.blocksMap.map((k, v) => v.logic),
			this.playerData,
		);
	}

	createHeatVisualizer(kind: LogicHeatKind) {
		return new LogicHeatVisualizer(
			this.runner,
			this.blocksMap.map((k, v) => v.logic),
			kind,
			this.playerData,
		);
	}

	createLogicStats(activity: LogicStatDefinition, frameTime: LogicStatDefinition) {
		return new LogicStats(
			this.runner,
			this.blocksMap.map((k, v) => v.logic),
			activity,
			frameTime,
		);
	}

	protected initialize(blocks: readonly PlacedBlockData[], startLogicImmediately: boolean) {
		super.initialize(blocks, startLogicImmediately);
		this.initializeControls();
	}
	protected createImpactControllerIfNeeded(blocks: readonly PlacedBlockData[]): ImpactController | undefined {
		if (!this.playerData.config.get().environment.physics.impactDestruction.enabled) {
			return undefined;
		}

		return super.createImpactControllerIfNeeded(blocks);
	}

	initializeControls() {
		for (const [, { block, logic }] of this.blocksMap) {
			const config = BlockConfig.addDefaults(block.config, logic.definition.input);
			for (const [k, v] of pairs(config)) {
				const cfg = config[k];
				if (!cfg) continue;

				if (!(v.type in ClientBlockControls)) {
					continue;
				}

				const input = logic.input[k] as
					(typeof logic)["input"][typeof k] | ILogicValueStorage<keyof BlockLogicTypes.Primitives>;
				if (!input) {
					$warn(`Found nil input key ${k} for logic ${block.id}`);
					LogControl.instance.addLine(
						`Found nil input key ${k} for logic ${block.id}. Place re-place your ${block.id}`,
						Colors.red,
					);
					continue;
				}

				if (!("set" in input)) continue;

				const def = logic.definition.input[k].types[cfg.type] as
					BlockLogicTypes.Primitives[keyof BlockLogicTypes.Controls] | undefined;
				if (!def) continue;
				if (!def.control) continue;
				if (!cfg.controlConfig) continue;
				if (!cfg.controlConfig.enabled) continue;

				const ctor = ClientBlockControls[v.type as keyof typeof ClientBlockControls];
				if (!ctor) continue;

				const control = ctor(input, cfg.controlConfig, def as MakeRequired<typeof def, "control">);
				this.parent(control);

				this.logicInputs.add(control);

				const keys = control
					.getTouchButtonDatas()
					.map((b) => b.name)
					.filter((name) => name !== "");
				if (!keys.isEmpty()) {
					this.keyedInputs.push({
						instance: block.instance,
						block: this.clientBlockList.blocks[block.id]?.displayName ?? block.id,
						input: logic.definition.input[k].displayName,
						keys,
					});
				}

				this.event.subscribeObservable(
					this.occupiedByLocalPlayer,
					(enabled) => {
						if (enabled) control.enable();
						else control.disable();
					},
					true,
				);
			}
		}
	}
}
