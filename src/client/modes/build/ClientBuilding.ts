import { LoadingController } from "client/controller/LoadingController";
import { openBlockGroup } from "client/CursorService";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { JSON } from "engine/shared/fixes/Json";
import { Operation } from "engine/shared/Operation";
import { BlockConfigStore } from "shared/building/BlockConfigStore";
import { BlockGroups } from "shared/building/BlockGroups";
import { BlockManager } from "shared/building/BlockManager";
import { SharedBuilding } from "shared/building/SharedBuilding";
import { Color4 } from "shared/Color4";
import type { ActionController } from "client/modes/build/ActionController";
import type { GameMaterialId } from "engine/shared/data/Materials";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { SharedPlot } from "shared/building/SharedPlot";
import type { PlayerDataStorageRemotes } from "shared/remotes/PlayerDataRemotes";

export namespace ClientBuildingTypes {
	export type PlaceBlocksArgs = {
		readonly plot: SharedPlot;
		readonly blocks: readonly PlaceBlockRequest[];
	};

	export type DeleteBlocksArgs = {
		readonly plot: SharedPlot;
		readonly blocks: readonly BlockModel[] | "all";
	};

	export type EditBlockInfoBase = {
		readonly origPosition: CFrame;
		readonly newPosition?: CFrame;
		readonly origScale?: Vector3;
		readonly newScale?: Vector3;
	};
	export type EditBlockInfo = EditBlockInfoBase & { readonly instance: BlockModel };
	export type EditBlockRequestInfo = EditBlocksRequest["blocks"][number];
	export type EditBlocksArgs = {
		readonly plot: SharedPlot;
		readonly blocks: readonly EditBlockInfo[];
	};

	export type BlockPaint = {
		readonly material: GameMaterialId;
		readonly color: Color4;
		readonly unpainted: boolean | undefined;
	};
	export type PaintBlocksArgs = {
		readonly plot: SharedPlot;
		readonly blocks: readonly BlockModel[] | "all";
		readonly material: GameMaterialId | undefined;
		readonly color: Color4 | undefined;
		readonly original?: ReadonlyMap<BlockModel, BlockPaint>;
	};

	export type UpdateConfigArgs = {
		readonly plot: SharedPlot;
		readonly configs: readonly {
			readonly block: BlockModel;
			readonly cfg: PlacedBlockConfig;
		}[];
	};

	export type UpdateCustomDataArgs = {
		readonly plot: SharedPlot;
		readonly datas: readonly {
			readonly block: BlockModel;
			readonly data: PlacedBlockData["customData"];
		}[];
	};

	export type ResetConfigArgs = {
		readonly plot: SharedPlot;
		readonly blocks: readonly BlockModel[];
	};

	export type LogicConnectArgs = {
		readonly plot: SharedPlot;
		readonly inputBlock: BlockModel;
		readonly inputConnection: BlockConnectionName;
		readonly outputBlock: BlockModel;
		readonly outputConnection: BlockConnectionName;
	};

	export type LogicDisconnectArgs = {
		readonly plot: SharedPlot;
		readonly inputBlock: BlockModel;
		readonly inputConnection: BlockConnectionName;
	};

	export type WeldArgs = {
		readonly plot: SharedPlot;
		readonly datas: readonly {
			readonly thisUuid: BlockUuid;
			readonly thisPart: readonly string[];
			readonly otherUuid: BlockUuid;
			readonly otherPart: readonly string[];
			readonly welded: boolean;
		}[];
	};

	export type RecollideArgs = {
		readonly plot: SharedPlot;
		readonly datas: readonly {
			readonly uuid: BlockUuid;
			readonly enabled: boolean;
		}[];
	};

	export type RegroupArgs = {
		readonly plot: SharedPlot;
		readonly blocks: readonly BlockModel[];
		/** The new group, or a function from each block's group to its new one */
		readonly group: string | undefined | ((group: string | undefined) => string | undefined);
		/** The undo entry's name, when the group is a function */
		readonly description?: string;
		/** The groups' new order, where it changes too */
		readonly order?: readonly string[];
	};
}

/** Methods to send building requests to the server, with undo/redo support. No validation is performed. */
@injectable
export class ClientBuilding {
	private readonly _pendingBlocks = new ObservableValue(0);
	/** Placements and deletions the server has not finished, until which the plot's blocks and configs do not match */
	readonly pendingBlocks = this._pendingBlocks.asReadonly();

	readonly placeOperation = new Operation((args: ClientBuildingTypes.PlaceBlocksArgs) =>
		this.whilePending(() => this.placeBlocks(args)),
	);
	readonly deleteOperation = new Operation((args: ClientBuildingTypes.DeleteBlocksArgs) =>
		this.whilePending(() => this.deleteBlocks(args)),
	);
	readonly editOperation = new Operation(this.editBlocks.bind(this));
	readonly paintOperation = new Operation(this.paintBlocks.bind(this));
	readonly updateConfigOperation = new Operation(this.updateConfig.bind(this));
	readonly resetConfigOperation = new Operation(this.resetConfig.bind(this));
	readonly logicConnectOperation = new Operation(this.logicConnect.bind(this));
	readonly logicDisconnectOperation = new Operation(this.logicDisconnect.bind(this));
	readonly weldOperation = new Operation(this.weld.bind(this));
	readonly recollideOperation = new Operation(this.recollide.bind(this));
	readonly regroupOperation = new Operation(this.regroup.bind(this));

	private readonly building;

	constructor(
		@inject private readonly actionController: ActionController,
		@inject remotes: PlayerDataStorageRemotes,
	) {
		this.building = remotes.building;
	}

	private whilePending<T>(func: () => T): T {
		this._pendingBlocks.set(this._pendingBlocks.get() + 1);
		try {
			return func();
		} finally {
			this._pendingBlocks.set(this._pendingBlocks.get() - 1);
		}
	}

	/** Places the blocks, waits for them to arrive and caches their configs, which do not replicate */
	private place(
		plot: SharedPlot,
		blocks: readonly PlaceBlockRequest[],
	): Response<{ readonly uuids: readonly BlockUuid[]; readonly models: readonly BlockModel[] }> {
		const response = this.building.placeBlocks.send({ plot: plot.instance, blocks });
		if (!response.success) return response;

		const models = plot.waitForBlocks(response.uuids);
		const configs = new Map(response.uuids.map((uuid, i) => [uuid, blocks[i].config] as const));
		for (const model of models) {
			const config = configs.get(BlockManager.manager.uuid.get(model));
			if (config !== undefined) BlockManager.manager.config.set(model, config);
		}

		return { success: true, uuids: response.uuids, models };
	}

	placeBlocks({ plot, blocks: requested }: ClientBuildingTypes.PlaceBlocksArgs) {
		const group = openBlockGroup.get();
		// a mirrored or pasted block keeps the group it has inside the open one
		const blocks =
			group === undefined
				? requested
				: requested.map((b) => ({ ...b, group: BlockGroups.isIn(b.group, group) ? b.group : group }));
		let placed: readonly BlockUuid[];
		const result = this.actionController.execute(
			"Place blocks",
			() => {
				const execute = () =>
					this.building.deleteBlocks.send({
						plot: plot.instance,
						blocks: placed.map((uuid) => plot.getBlock(uuid)),
					});

				if (blocks.size() > 10) {
					return LoadingController.run("Deleting blocks", execute);
				}

				return execute();
			},
			() => {
				const execute = () => {
					// a redo places under the first placement's uuids, which later steps in the history refer to
					const request = placed !== undefined ? blocks.map((b, i) => ({ ...b, uuid: placed[i] })) : blocks;
					const response = this.place(plot, request);
					if (response.success) placed = response.uuids;

					return response;
				};

				if (blocks.size() > 10) {
					return LoadingController.run("Placing blocks", execute);
				}
				return execute();
			},
		);

		if (result.success) {
			for (const model of result.models) {
				while (!model.PrimaryPart && model.Parent) {
					task.wait();
				}
			}
		}

		task.wait();
		plot.changed.Fire();
		return result;
	}

	deleteBlocks({ plot, blocks: _blocks }: ClientBuildingTypes.DeleteBlocksArgs) {
		const uuids = _blocks === "all" ? "all" : _blocks.map(BlockManager.manager.uuid.get);
		const blockCount = uuids === "all" ? plot.getBlocks().size() : uuids.size();

		type SavedConnection = {
			readonly inputBlock: BlockUuid;
			readonly outputBlock: BlockUuid;
			readonly inputConnection: BlockConnectionName;
			readonly outputConnection: BlockConnectionName;
		};
		const connectedByLogic: SavedConnection[] = [];

		if (uuids !== "all") {
			const connections = SharedBuilding.getBlocksConnectedByLogicToMulti(plot.getBlockDatas(), new Set(uuids));

			for (const [blockUuid, c] of connections) {
				for (const [otherblock, connectionName, connection] of c) {
					connectedByLogic.push({
						inputBlock: otherblock.uuid,
						outputBlock: blockUuid,
						inputConnection: connectionName,
						outputConnection: connection.connectionName,
					});
				}
			}
		}

		const undo = (_blocks === "all" ? plot.getBlocks() : _blocks).map((block): PlaceBlockRequest => {
			const data = BlockManager.getBlockDataByBlockModel(block);

			return {
				...data,
				location: block.GetPivot(),
				["instance" as never]: undefined,
			};
		});

		const getBlocks = (): readonly BlockModel[] | "all" =>
			uuids === "all" ? ("all" as const) : uuids.map((uuid) => plot.getBlock(uuid));
		const getConnectRequest = (connection: SavedConnection): LogicConnectRequest => {
			return {
				plot: plot.instance,
				inputBlock: plot.getBlock(connection.inputBlock),
				inputConnection: connection.inputConnection,
				outputBlock: plot.getBlock(connection.outputBlock),
				outputConnection: connection.outputConnection,
			};
		};

		const result = this.actionController.execute(
			uuids === "all" ? "Clear plot" : "Remove blocks",
			() => {
				const execute = (): Response => {
					const response = this.place(plot, undo);
					if (!response.success) {
						return response;
					}

					for (const connection of connectedByLogic) {
						const response = this.building.logicConnect.send(getConnectRequest(connection));

						if (!response.success) {
							return response;
						}

						BlockManager.manager.config.set(plot.getBlock(connection.inputBlock), response.config);
					}

					for (const model of response.models) {
						while (!model.PrimaryPart) {
							task.wait();
						}
					}

					return { success: true };
				};

				if (blockCount > 10) {
					return LoadingController.run("Placing blocks", execute);
				}

				return execute();
			},
			() => {
				const execute = () => {
					const response = this.building.deleteBlocks.send({ plot: plot.instance, blocks: getBlocks() });
					if (!response.success) return response;

					// the server un-wires the survivors and drops the deleted configs; mirror it in our cache
					const folder = plot.instance.WaitForChild("Blocks");
					if (uuids === "all") {
						BlockConfigStore.dropPlot(folder);
					} else {
						for (const connection of connectedByLogic) {
							const inputBlock = plot.tryGetBlock(connection.inputBlock);
							if (!inputBlock) continue;

							BlockManager.manager.config.set(
								inputBlock,
								SharedBuilding.withLogicDisconnected(
									BlockManager.manager.config.get(inputBlock),
									connection.inputConnection,
								),
							);
						}
						for (const uuid of uuids) {
							BlockConfigStore.unset(folder, uuid);
						}
					}

					return response;
				};

				if (blockCount > 10) {
					return LoadingController.run("Removing blocks", execute);
				}

				return execute();
			},
		);

		plot.changed.Fire();
		return result;
	}

	editBlocks({ plot, blocks: _blocks }: ClientBuildingTypes.EditBlocksArgs) {
		const blocks = _blocks.map((b): ClientBuildingTypes.EditBlockInfoBase & { readonly uuid: BlockUuid } => ({
			uuid: BlockManager.manager.uuid.get(b.instance),
			newPosition: b.newPosition,
			origPosition: b.origPosition,
			origScale: b.origScale,
			newScale: b.newScale,
		}));

		const getOrigBlocks = (): readonly ClientBuildingTypes.EditBlockRequestInfo[] =>
			blocks.map((b): ClientBuildingTypes.EditBlockRequestInfo => ({
				instance: plot.getBlock(b.uuid),
				position: b.origPosition,
				scale: b.origScale,
			}));
		const getBlocks = (): readonly ClientBuildingTypes.EditBlockRequestInfo[] =>
			blocks.map((b): ClientBuildingTypes.EditBlockRequestInfo => ({
				instance: plot.getBlock(b.uuid),
				position: b.newPosition,
				scale: b.newScale,
			}));

		const result = this.actionController.execute(
			"Edit blocks",
			() => {
				const execute = () => this.building.editBlocks.send({ plot: plot.instance, blocks: getOrigBlocks() });

				if (blocks.size() > 10) {
					return LoadingController.run("Editing blocks", execute);
				}
				return execute();
			},
			() => {
				const execute = () => this.building.editBlocks.send({ plot: plot.instance, blocks: getBlocks() });

				if (blocks.size() > 10) {
					return LoadingController.run("Editing blocks", execute);
				}
				return execute();
			},
		);

		plot.changed.Fire();
		return result;
	}

	paintBlocks({ plot, blocks: _blocks, material, color, original: _original }: ClientBuildingTypes.PaintBlocksArgs) {
		$trace("Executing painting operation", { plot, _blocks, material, color, _original });

		const origData = _original
			? new ReadonlyMap(_original.map((block, value) => [BlockManager.manager.uuid.get(block), value] as const))
			: new ReadonlyMap(
					(_blocks === "all" ? plot.getBlocks() : _blocks).map(
						(b) =>
							[
								BlockManager.manager.uuid.get(b),
								{
									material: BlockManager.manager.material.get(b),
									color: BlockManager.manager.color.get(b),
									unpainted: BlockManager.manager.unpainted.get(b),
								},
							] as const,
					),
				);
		const getBlocks = (): readonly BlockModel[] => origData.map((uuid) => plot.getBlock(uuid));

		const result = this.actionController.execute(
			"Paint blocks",
			() => {
				const grouped = new Map<GameMaterialId, Map<string, BlockUuid[]>>();
				const unpainted: BlockModel[] = [];
				for (const [uuid, { material, color, unpainted: wasUnpainted }] of origData) {
					if (wasUnpainted) {
						unpainted.push(plot.getBlock(uuid));
						continue;
					}

					grouped
						.getOrSet(material, () => new Map())
						.getOrSet(Color4.toHex(color), () => [])
						.push(uuid);
				}

				if (!unpainted.isEmpty()) {
					const result = this.building.paintBlocks.send({
						plot: plot.instance,
						blocks: unpainted,
						unpainted: true,
					});
					if (!result.success) return result;
				}

				for (const [material, colorgroup] of grouped) {
					for (const [color, uuids] of colorgroup) {
						const blocks = uuids.map((uuid) => plot.getBlock(uuid));

						const result = this.building.paintBlocks.send({
							plot: plot.instance,
							material,
							color: Color4.fromHex(color),
							blocks,
						});

						if (!result.success) {
							return result;
						}
					}
				}

				return { success: true };
			},
			() =>
				this.building.paintBlocks.send({
					plot: plot.instance,
					material,
					color,
					blocks: getBlocks(),
				}),
		);

		plot.changed.Fire();
		return result;
	}

	updateCustomData({ plot, datas: _datas }: ClientBuildingTypes.UpdateCustomDataArgs) {
		// {} rather than nothing: a table cannot hold the key of a missing value
		const newDatas = asObject(_datas.mapToMap((c) => $tuple(BlockManager.manager.uuid.get(c.block), c.data ?? {})));
		const origDatas = asObject(
			_datas.mapToMap((c) =>
				$tuple(BlockManager.manager.uuid.get(c.block), BlockManager.manager.customData.get(c.block) ?? {}),
			),
		);

		const getBlocks = (
			data: Record<BlockUuid, PlacedBlockData["customData"]>,
		): { readonly block: BlockModel; readonly sdata: string }[] => {
			return asMap(data).map((k, v) => ({ block: plot.getBlock(k), sdata: JSON.serialize(v) }));
		};

		const send = (data: Record<BlockUuid, PlacedBlockData["customData"]>) =>
			this.building.updateCustomData.send({ plot: plot.instance, datas: getBlocks(data) });
		return this.actionController.execute(
			"Update block data",
			() => send(origDatas),
			() => send(newDatas),
		);
	}

	updateConfig({ plot, configs: _configs }: ClientBuildingTypes.UpdateConfigArgs) {
		const newConfigs = asObject(_configs.mapToMap((c) => $tuple(BlockManager.manager.uuid.get(c.block), c.cfg)));
		const origConfigs = asObject(
			_configs.mapToMap((c) =>
				$tuple(BlockManager.manager.uuid.get(c.block), BlockManager.manager.config.get(c.block)),
			),
		);

		const getBlocks = (
			data: Record<BlockUuid, PlacedBlockConfig>,
		): { readonly block: BlockModel; readonly scfg: string }[] => {
			return asMap(data).map((k, v) => ({ block: plot.getBlock(k), scfg: JSON.serialize(v) }));
		};

		const cacheConfigs = (data: Record<BlockUuid, PlacedBlockConfig>) => {
			for (const [uuid, cfg] of pairs(data)) {
				const block = plot.tryGetBlock(uuid);
				if (block) BlockManager.manager.config.set(block, cfg);
			}
		};

		return this.actionController.execute(
			"Update config",
			() => {
				const response = this.building.updateConfig.send({
					plot: plot.instance,
					configs: getBlocks(origConfigs),
				});
				if (response.success) cacheConfigs(origConfigs);
				return response;
			},
			() => {
				const response = this.building.updateConfig.send({
					plot: plot.instance,
					configs: getBlocks(newConfigs),
				});
				if (response.success) cacheConfigs(newConfigs);
				return response;
			},
		);
	}

	resetConfig({ plot, blocks: _blocks }: ClientBuildingTypes.ResetConfigArgs) {
		const origConfigs = asObject(
			_blocks.mapToMap((b) => $tuple(BlockManager.manager.uuid.get(b), BlockManager.manager.config.get(b))),
		);

		const getBlocks = (
			data: Record<BlockUuid, PlacedBlockConfig>,
		): { readonly block: BlockModel; readonly scfg: string }[] => {
			return asMap(data).map((k, v) => ({ block: plot.getBlock(k), scfg: JSON.serialize(v) }));
		};

		return this.actionController.execute(
			"Reset config",
			() => {
				const response = this.building.updateConfig.send({
					plot: plot.instance,
					configs: getBlocks(origConfigs),
				});
				if (response.success) {
					for (const [uuid, cfg] of pairs(origConfigs)) {
						const block = plot.tryGetBlock(uuid);
						if (block) BlockManager.manager.config.set(block, cfg);
					}
				}
				return response;
			},
			() => {
				const response = this.building.resetConfig.send({ plot: plot.instance, blocks: _blocks });
				if (response.success) {
					for (const block of _blocks) {
						BlockManager.manager.config.set(block, undefined);
					}
				}
				return response;
			},
		);
	}

	logicConnect({
		plot,
		inputBlock: _inputBlock,
		inputConnection,
		outputBlock: _outputBlock,
		outputConnection,
	}: ClientBuildingTypes.LogicConnectArgs) {
		const inputBlock = BlockManager.manager.uuid.get(_inputBlock);
		const outputBlock = BlockManager.manager.uuid.get(_outputBlock);

		return this.actionController.execute(
			"Connect logic",
			() => {
				const response = this.building.logicDisconnect.send({
					plot: plot.instance,
					inputBlock: plot.getBlock(inputBlock),
					inputConnection,
				});
				if (response.success) BlockManager.manager.config.set(plot.getBlock(inputBlock), response.config);
				return response;
			},
			() => {
				const response = this.building.logicConnect.send({
					plot: plot.instance,
					inputBlock: plot.getBlock(inputBlock),
					inputConnection,
					outputBlock: plot.getBlock(outputBlock),
					outputConnection,
				});
				if (response.success) BlockManager.manager.config.set(plot.getBlock(inputBlock), response.config);
				return response;
			},
		);
	}

	logicDisconnect({ plot, inputBlock: _inputBlock, inputConnection }: ClientBuildingTypes.LogicDisconnectArgs) {
		const inputBlock = BlockManager.manager.uuid.get(_inputBlock);
		const disconnect = () => {
			const response = this.building.logicDisconnect.send({
				plot: plot.instance,
				inputBlock: plot.getBlock(inputBlock),
				inputConnection,
			});
			if (response.success) BlockManager.manager.config.set(plot.getBlock(inputBlock), response.config);
			return response;
		};

		// with no wire in this client's copy of the config, undo has nothing to reconnect
		const current = BlockManager.manager.config.get(_inputBlock)?.[inputConnection];
		if (current?.type !== "wire") return disconnect();
		const output = current.config as BlockLogicTypes.WireValue;

		return this.actionController.execute(
			"Disconnect logic",
			() => {
				const response = this.building.logicConnect.send({
					plot: plot.instance,
					inputBlock: plot.getBlock(inputBlock),
					inputConnection,
					outputBlock: plot.getBlock(output.blockUuid),
					outputConnection: output.connectionName,
				});
				if (response.success) BlockManager.manager.config.set(plot.getBlock(inputBlock), response.config);
				return response;
			},
			disconnect,
		);
	}

	weld({ plot, datas }: ClientBuildingTypes.WeldArgs) {
		return this.actionController.execute(
			"Toggle weld",
			() => {
				return this.building.weld.send({
					plot: plot.instance,
					datas: datas.map((c) => ({ ...c, welded: !c.welded })),
				});
			},
			() => {
				return this.building.weld.send({
					plot: plot.instance,
					datas,
				});
			},
		);
	}

	recollide({ plot, datas }: ClientBuildingTypes.RecollideArgs) {
		// the attribute is only written by the server's recollide, so it still holds each block's state from before
		const previous = datas.map((c) => ({
			uuid: c.uuid,
			enabled: BlockManager.manager.collidable.get(plot.getBlock(c.uuid)) ?? true,
		}));

		return this.actionController.execute(
			"Toggle collisions",
			() => {
				return this.building.recollide.send({ plot: plot.instance, datas: previous });
			},
			() => {
				return this.building.recollide.send({ plot: plot.instance, datas });
			},
		);
	}

	regroup({ plot, blocks, group, description, order }: ClientBuildingTypes.RegroupArgs) {
		const previousOrder = order && BlockGroups.getOrder(plot.instance.WaitForChild("Blocks"));
		const uuids = blocks.map((b) => BlockManager.manager.uuid.get(b));
		const previous = blocks.map((b, i) => ({ uuid: uuids[i], group: BlockManager.manager.group.get(b) }));
		const datas = previous.map(({ uuid, group: from }) => ({
			uuid,
			group: typeIs(group, "function") ? group(from) : group,
		}));

		const result = this.actionController.execute(
			description ?? (group === undefined ? "Ungroup blocks" : `Group blocks as ${group}`),
			() => this.building.regroup.send({ plot: plot.instance, datas: previous, order: previousOrder }),
			() => this.building.regroup.send({ plot: plot.instance, datas, order }),
		);
		plot.changed.Fire();

		return result;
	}
}
