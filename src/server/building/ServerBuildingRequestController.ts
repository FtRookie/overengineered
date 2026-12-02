import { Component } from "engine/shared/component/Component";
import { errorResponse } from "engine/shared/Responses";
import { PlacementValidation } from "server/building/PlacementValidation";
import { Kafka } from "server/kafka/Kafka";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { PlayerId } from "server/PlayerId";
import type { BuildingPlot } from "shared/building/BuildingPlot";
import type { SharedPlot } from "shared/building/SharedPlot";
import type { SharedPlots } from "shared/building/SharedPlots";
import type { PlayerDataStorageRemotesBuilding } from "shared/remotes/PlayerDataRemotes";

const errBuildingNotPermitted = errorResponse("Building is not permitted");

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
	) {
		super();

		const b = buildingRemotes;
		b.placeBlocks.subscribe((p, arg) => this.placeBlocks(arg));
		b.deleteBlocks.subscribe((p, arg) => this.deleteBlocks(arg));
		b.editBlocks.subscribe((p, arg) => this.editBlocks(arg));
		b.logicConnect.subscribe((p, arg) => this.logicConnect(arg));
		b.logicDisconnect.subscribe((p, arg) => this.logicDisconnect(arg));
		b.paintBlocks.subscribe((p, arg) => this.paintBlocks(arg));
		b.updateConfig.subscribe((p, arg) => this.updateConfig(arg));
		b.updateCustomData.subscribe((p, arg) => this.updateCustomData(arg));
		b.resetConfig.subscribe((p, arg) => this.resetConfig(arg));
		b.weld.subscribe((p, arg) => this.weld(arg));
		b.recollide.subscribe((p, arg) => this.recollide(arg));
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

		return this.blocks.logicConnect(request);
	}
	private logicDisconnect(request: LogicDisconnectRequest): LogicWireResponse {
		if (!this.plots.isBuildingAllowed(request.plot, this.playerId)) {
			return errBuildingNotPermitted;
		}
		if (!isBlockOnPlot(request.inputBlock, request.plot)) {
			return errBuildingNotPermitted;
		}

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
		for (const config of request.configs) {
			if (!isBlockOnPlot(config.block, request.plot)) {
				return errBuildingNotPermitted;
			}
		}

		return this.blocks.updateConfig(request.configs);
	}
	private updateCustomData(request: CustomDataUpdateRequest): Response {
		if (!this.plots.isBuildingAllowed(request.plot, this.playerId)) {
			return errBuildingNotPermitted;
		}
		for (const config of request.datas) {
			if (!isBlockOnPlot(config.block, request.plot)) {
				return errBuildingNotPermitted;
			}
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

		for (const { thisUuid, otherUuid } of request.datas) {
			const thisBlock = this.plot.tryGetBlock(thisUuid);
			if (!thisBlock || !isBlockOnPlot(thisBlock, request.plot)) {
				return errBuildingNotPermitted;
			}

			const otherBlock = this.plot.tryGetBlock(otherUuid);
			if (!otherBlock || !isBlockOnPlot(otherBlock, request.plot)) {
				return errBuildingNotPermitted;
			}
		}

		return this.blocks.weld(request.datas);
	}
	private recollide(request: RecollideRequest): Response {
		if (!this.plots.isBuildingAllowed(request.plot, this.playerId)) {
			return errBuildingNotPermitted;
		}

		for (const { uuid } of request.datas) {
			const block = this.plot.tryGetBlock(uuid);
			if (!block || !isBlockOnPlot(block, request.plot)) {
				return errBuildingNotPermitted;
			}
		}

		return this.blocks.recollide(request.datas);
	}
}
