import { Component } from "engine/shared/component/Component";
import { Instances } from "engine/shared/fixes/Instances";
import { JSON } from "engine/shared/fixes/Json";
import { Lock } from "engine/shared/fixes/Lock";
import { errorResponse } from "engine/shared/Responses";
import { t } from "engine/shared/t";
import { PlacementValidation } from "server/building/PlacementValidation";
import { Kafka } from "server/kafka/Kafka";
import { BlockGroups } from "shared/building/BlockGroups";
import { BlockManager } from "shared/building/BlockManager";
import { SharedBuilding } from "shared/building/SharedBuilding";
import type { AchievementController } from "server/AchievementController";
import type { ServerSlotRequestController } from "server/building/ServerSlotRequestController";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { PlayerId } from "server/PlayerId";
import type { BuildingPlot } from "shared/building/BuildingPlot";
import type { SharedPlot } from "shared/building/SharedPlot";
import type { SharedPlots } from "shared/building/SharedPlots";
import type { PlayerDataStorageRemotesBuilding } from "shared/remotes/PlayerDataRemotes";

const errBuildingNotPermitted = errorResponse("Building is not permitted");
const errInvalid = errorResponse("Invalid request");

const configUpdateType = t.array(t.strictInterface({ block: t.instance("Model"), scfg: t.string }));
const customDataUpdateType = t.array(t.strictInterface({ block: t.instance("Model"), sdata: t.string }));
const partPathType = t.array(t.string);
const weldType = t.array(
	t.strictInterface({
		thisUuid: t.string,
		thisPart: partPathType,
		otherUuid: t.string,
		otherPart: partPathType,
		welded: t.boolean,
	}),
);
const recollideType = t.array(t.strictInterface({ uuid: t.string, enabled: t.boolean }));
const regroupType = t.array(
	t.strictInterface({
		uuid: t.string,
		group: t.custom((v): v is string | undefined => v === undefined || BlockGroups.isValidPath(v)),
	}),
);

/** Refusals a player meets in normal building; every other one is reported, to learn whether any unmodified client sends it */
const gameplayRefusals = ["Can't be placed here", "Type limit exceeded"];

const isBlockOnPlot = (block: BlockModel, plot: PlotModel): boolean => block.IsDescendantOf(plot);
const areAllBlocksOnPlot = (blocks: readonly BlockModel[], plot: PlotModel): boolean => {
	for (const block of blocks) {
		if (!isBlockOnPlot(block, plot)) {
			return false;
		}
	}

	return true;
};

@injectable
export class ServerBuildingRequestController extends Component {
	constructor(
		@inject buildingRemotes: PlayerDataStorageRemotesBuilding,
		@inject private readonly playerId: PlayerId,
		@inject private readonly plot: SharedPlot,
		@inject private readonly blocks: BuildingPlot,

		@inject private readonly plots: SharedPlots,
		@inject private readonly blockList: BlockList,
		@inject private readonly database: PlayerDatabase,
		@inject private readonly playModes: PlayModeController,
		@inject private readonly slotRequests: ServerSlotRequestController,
		@inject private readonly achievements: AchievementController,
	) {
		super();

		// placing yields between blocks, so without it two requests at once both pass the limits counted before either
		const lock = new Lock();
		const guarded =
			<A, R extends Response>(handler: (arg: A) => R) =>
			(_: Player, arg: A): R | ErrorResponse =>
				lock.execute(() => {
					// riding already while ride mode starts, before the mode is recorded
					if (this.playModes.getPlayerModeById(this.playerId) === "ride" || this.slotRequests.isRiding()) {
						return errBuildingNotPermitted;
					}
					if (this.slotRequests.isRebuilding()) return errorResponse("Still loading a build");

					return this.slotRequests.build(() => handler(arg));
				});

		const b = buildingRemotes;
		b.placeBlocks.subscribe(guarded((arg) => this.placeBlocks(arg)));
		b.deleteBlocks.subscribe(guarded((arg) => this.deleteBlocks(arg)));
		b.editBlocks.subscribe(guarded((arg) => this.editBlocks(arg)));
		b.logicConnect.subscribe(guarded((arg) => this.logicConnect(arg)));
		b.logicDisconnect.subscribe(guarded((arg) => this.logicDisconnect(arg)));
		b.paintBlocks.subscribe(guarded((arg) => this.paintBlocks(arg)));
		b.updateConfig.subscribe(guarded((arg) => this.updateConfig(arg)));
		b.updateCustomData.subscribe(guarded((arg) => this.updateCustomData(arg)));
		b.resetConfig.subscribe(guarded((arg) => this.resetConfig(arg)));
		b.weld.subscribe(guarded((arg) => this.weld(arg)));
		b.recollide.subscribe(guarded((arg) => this.recollide(arg)));
		b.regroup.subscribe(guarded((arg) => this.regroup(arg)));
	}

	private placeBlocks(request: PlaceBlocksRequest): MultiBuildResponse {
		if (!this.plots.isBuildingAllowed(request.plot, this.playerId)) {
			return errBuildingNotPermitted;
		}

		return this._placeBlocks(this.plot, this.blocks, request.blocks);
	}
	private _placeBlocks(
		plot: SharedPlot,
		bplot: BuildingPlot,
		blocks: readonly PlaceBlockRequest[],
	): MultiBuildResponse {
		const refused = PlacementValidation.validatePlaceBatch(blocks, {
			blockList: this.blockList,
			playerId: this.playerId,
			limits: this.database.get(this.playerId).blocks,
			achieved: (id) => this.achievements.completed(this.playerId, id),
			plot,
			joining: bplot,
		});
		if (refused !== undefined) return this.refuse("place", refused);

		const response = bplot.multiPlaceOperation.execute(blocks);
		if (response.success) Kafka.countInSession(this.playerId, "blocksPlaced", blocks.size());
		return response;
	}
	private refuse(operation: string, reason: string) {
		if (!gameplayRefusals.any((r) => reason.startsWith(r))) {
			Kafka.reportSuspicion(this.playerId, `${operation}_refused`, reason);
		} else Kafka.tally("refusals", reason);

		return errorResponse(reason);
	}

	private deleteBlocks(request: DeleteBlocksRequest): Response {
		if (!this.plots.isBuildingAllowed(request.plot, this.playerId)) {
			return errBuildingNotPermitted;
		}
		if (request.blocks !== "all" && !areAllBlocksOnPlot(request.blocks, request.plot)) {
			return errBuildingNotPermitted;
		}

		return this.blocks.deleteOperation.execute(request.blocks);
	}
	private editBlocks(request: EditBlocksRequest): Response {
		if (!this.plots.isBuildingAllowed(request.plot, this.playerId)) {
			return errBuildingNotPermitted;
		}
		for (const { instance } of request.blocks) {
			if (!isBlockOnPlot(instance, request.plot)) {
				return errBuildingNotPermitted;
			}
		}

		const validationError = PlacementValidation.validateEdit(request.blocks);
		if (validationError !== undefined) return this.refuse("edit", validationError);

		return this.blocks.editOperation.execute(request.blocks);
	}

	private logicConnect(request: LogicConnectRequest): LogicWireResponse {
		if (!this.plots.isBuildingAllowed(request.plot, this.playerId)) {
			return errBuildingNotPermitted;
		}
		if (!isBlockOnPlot(request.inputBlock, request.plot)) {
			return errBuildingNotPermitted;
		}
		if (!isBlockOnPlot(request.outputBlock, request.plot)) {
			return errBuildingNotPermitted;
		}
		if (!typeIs(request.inputConnection, "string") || !typeIs(request.outputConnection, "string"))
			return errInvalid;

		const config = BlockManager.manager.config.get(request.inputBlock) ?? {};
		const configError = PlacementValidation.checkConfig(
			{ ...config, [request.inputConnection]: {} as never },
			undefined,
		);
		if (configError !== undefined) return this.refuse("connect", configError);

		return this.blocks.logicConnect(request);
	}
	private logicDisconnect(request: LogicDisconnectRequest): LogicWireResponse {
		if (!this.plots.isBuildingAllowed(request.plot, this.playerId)) {
			return errBuildingNotPermitted;
		}
		if (!isBlockOnPlot(request.inputBlock, request.plot)) {
			return errBuildingNotPermitted;
		}
		if (!typeIs(request.inputConnection, "string")) return errInvalid;

		return this.blocks.logicDisconnect(request);
	}
	private paintBlocks(request: PaintBlocksRequest): Response {
		if (!this.plots.isBuildingAllowed(request.plot, this.playerId)) {
			return errBuildingNotPermitted;
		}
		if (request.blocks !== "all" && !areAllBlocksOnPlot(request.blocks, request.plot)) {
			return errBuildingNotPermitted;
		}

		const validationError = PlacementValidation.validatePaint(request);
		if (validationError !== undefined) return this.refuse("paint", validationError);

		return this.blocks.paintBlocks(request);
	}
	private updateConfig(request: ConfigUpdateRequest): Response {
		if (!this.plots.isBuildingAllowed(request.plot, this.playerId)) {
			return errBuildingNotPermitted;
		}
		if (!t.typeCheck(request.configs, configUpdateType)) return errInvalid;
		for (const config of request.configs) {
			if (!isBlockOnPlot(config.block, request.plot)) {
				return errBuildingNotPermitted;
			}

			const [ok, decoded] = pcall(() => JSON.deserialize(config.scfg));
			if (!ok) return errInvalid;
			const configError = PlacementValidation.checkConfig(
				decoded as never,
				this.blockList.blocks[BlockManager.manager.id.get(config.block)],
			);
			if (configError !== undefined) return this.refuse("config", configError);
		}

		return this.blocks.updateConfig(request.configs);
	}
	private updateCustomData(request: CustomDataUpdateRequest): Response {
		if (!this.plots.isBuildingAllowed(request.plot, this.playerId)) {
			return errBuildingNotPermitted;
		}
		if (!t.typeCheck(request.datas, customDataUpdateType)) return errInvalid;
		for (const data of request.datas) {
			if (!isBlockOnPlot(data.block, request.plot)) {
				return errBuildingNotPermitted;
			}

			const [ok, decoded] = pcall(() => JSON.deserialize(data.sdata));
			if (!ok || (decoded !== undefined && !typeIs(decoded, "table"))) return errInvalid;
		}

		return this.blocks.updateCustomData(request.datas);
	}
	private resetConfig(request: ConfigResetRequest): Response {
		if (!this.plots.isBuildingAllowed(request.plot, this.playerId)) {
			return errBuildingNotPermitted;
		}
		if (!areAllBlocksOnPlot(request.blocks, request.plot)) {
			return errBuildingNotPermitted;
		}

		return this.blocks.resetConfig(request.blocks);
	}
	private weld(request: WeldRequest): Response {
		if (!this.plots.isBuildingAllowed(request.plot, this.playerId)) {
			return errBuildingNotPermitted;
		}

		if (!t.typeCheck(request.datas, weldType)) return errInvalid;
		for (const { thisUuid, thisPart, otherUuid, otherPart } of request.datas) {
			const thisBlock = this.plot.tryGetBlock(thisUuid);
			if (!thisBlock || !isBlockOnPlot(thisBlock, request.plot)) {
				return errBuildingNotPermitted;
			}

			const otherBlock = this.plot.tryGetBlock(otherUuid);
			if (!otherBlock || !isBlockOnPlot(otherBlock, request.plot)) {
				return errBuildingNotPermitted;
			}

			// each entry is stored on the block and replicated, so only a weld that exists may be named
			const part0 = Instances.findChild(thisBlock, ...thisPart);
			const part1 = Instances.findChild(otherBlock, ...otherPart);
			if (!part0 || !part1 || !SharedBuilding.findWeld(part0, part1)) return errInvalid;
		}

		return this.blocks.weld(request.datas);
	}
	private recollide(request: RecollideRequest): Response {
		if (!this.plots.isBuildingAllowed(request.plot, this.playerId)) {
			return errBuildingNotPermitted;
		}

		if (!t.typeCheck(request.datas, recollideType)) return errInvalid;
		for (const { uuid } of request.datas) {
			const block = this.plot.tryGetBlock(uuid);
			if (!block || !isBlockOnPlot(block, request.plot)) {
				return errBuildingNotPermitted;
			}
		}

		return this.blocks.recollide(request.datas);
	}
	private regroup(request: RegroupRequest): Response {
		if (!this.plots.isBuildingAllowed(request.plot, this.playerId)) {
			return errBuildingNotPermitted;
		}

		if (!t.typeCheck(request.datas, regroupType)) return errInvalid;
		if (request.order !== undefined && !BlockGroups.isValidOrder(request.order)) return errInvalid;
		for (const { uuid } of request.datas) {
			const block = this.plot.tryGetBlock(uuid);
			if (!block || !isBlockOnPlot(block, request.plot)) {
				return errBuildingNotPermitted;
			}
		}

		if (request.order !== undefined) BlockGroups.setOrder(this.blocks.instance, request.order);
		return this.blocks.regroup(request.datas);
	}
}
