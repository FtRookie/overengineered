import { RunService } from "@rbxts/services";
import { Component } from "engine/shared/component/Component";
import { ServerBuildingRequestController } from "server/building/ServerBuildingRequestController";
import { ServerSlotRequestController } from "server/building/ServerSlotRequestController";
import { asPlayerId } from "server/PlayerId";
import { ServerPlotController } from "server/plots/ServerPlotController";
import { ServerPlayerDataRemotesController } from "server/ServerPlayerDataRemotesController";
import { BlocksSerializer } from "shared/building/BlocksSerializer";
import { CustomRemotes } from "shared/Remotes";
import { PlayerDataRemotes } from "shared/remotes/PlayerDataRemotes";
import { SlotsMeta } from "shared/SlotsMeta";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { SlotDatabase } from "server/database/SlotDatabase";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { BuildingPlot } from "shared/building/BuildingPlot";
import type { SharedPlot } from "shared/building/SharedPlot";
import type { PlayerDataStorageRemotes } from "shared/remotes/PlayerDataRemotes";

@injectable
export class ServerPlayerController extends Component {
	readonly remotesFolder: Instance;
	readonly remotes: PlayerDataStorageRemotes;
	readonly autosave: () => void;

	readonly plotController;
	readonly slotRequests;

	constructor(
		@inject readonly player: Player,
		@inject readonly plot: SharedPlot,
		@inject playModeController: PlayModeController,
		@inject slots: SlotDatabase,
		@inject playerData: PlayerDatabase,
		@inject di: DIContainer,
	) {
		super();

		const playerId = player.UserId;
		$log(`Creating server player controller for ${playerId} ${player.Name}`);
		this.onDestroy(() => $log(`Destroying server player controller for ${playerId} ${player.Name}`));

		const dataController = this.parent(ServerPlayerDataRemotesController.create(di, playerId));
		this.remotesFolder = dataController.remotesFolder;
		const buildingRemotes = PlayerDataRemotes.createBuilding(this.remotesFolder);
		this.cacheDI(buildingRemotes);

		this.remotes = {
			slots: dataController.slotRemotes,
			player: dataController.playerRemotes,
			building: buildingRemotes,
		};

		di = di.beginScope((builder) => {
			builder.registerSingletonValue(asPlayerId(playerId));

			builder.registerSingletonValue(dataController.slotRemotes);
			builder.registerSingletonValue(dataController.playerRemotes);
			builder.registerSingletonValue(buildingRemotes);
			builder.registerSingletonValue(this.remotes);

			builder.registerSingletonClass(ServerPlotController);

			builder.registerSingletonClass(ServerBuildingRequestController);

			builder.registerSingletonClass(ServerSlotRequestController);
			builder.registerSingletonValue(plot);
			builder.registerSingletonFunc((ctx) => ctx.resolve<ServerPlotController>().blocks);
		});

		this.plotController = this.parent(di.resolve<ServerPlotController>());
		const slotRequests = (this.slotRequests = this.parent(di.resolve<ServerSlotRequestController>()));
		this.parent(di.resolve<ServerBuildingRequestController>());

		const blocks = di.resolve<BuildingPlot>();

		// quit / autosave go to the external db like any other slot: the datastore dies with the experience.
		//
		// Never in Studio, though. A Studio session runs its own server against the PRODUCTION database —
		// there is no staging one — so a developer who opened the place to test something unrelated would
		// have their real Autosave and Last exit slots overwritten with whatever was on the plot, without
		// touching anything. Manual Save still works, because that one is asked for.
		const autosavesEnabled = !RunService.IsStudio();

		// Otherwise the build is lastRun's copy. While a mode switch runs the recorded mode is stale: ride start has
		// already moved the blocks to the spawn point, and it writes lastRun before moving them
		const plotIsTheBuild = () =>
			!playModeController.isSwitching(playerId) &&
			playModeController.getPlayerModeById(playerId) === "build" &&
			blocks.getBlocks().size() !== 0;

		const savePlot = () => {
			// a half-built plot is copied from where it is being built from; an import has no such slot
			const halfBuilt = slotRequests.halfBuilt();
			if (halfBuilt) {
				if (halfBuilt.from === undefined) return;

				slots.setBlocksFromAnotherSlot(playerId, SlotsMeta.quitSlotIndex, halfBuilt.from);
				return;
			}

			const save = plotIsTheBuild();
			const layoutFrom = slotRequests.getLoadedIndex();

			const written = save
				? slots.setBlocks(playerId, SlotsMeta.quitSlotIndex, BlocksSerializer.serializeToObject(blocks))
				: slots.setBlocksFromAnotherSlot(playerId, SlotsMeta.quitSlotIndex, SlotsMeta.lastRunSlotIndex);
			if (written.ok) slotRequests.copyLayoutTo(SlotsMeta.quitSlotIndex, layoutFrom);
		};
		if (autosavesEnabled) {
			this.onDestroy(savePlot);
		}

		const autosave = () => {
			if (!autosavesEnabled) return;
			if (slotRequests.halfBuilt()) return; // the next one, 5 minutes later, sees the whole build
			$log(`Saving ${player.Name} plot to autosave...`);

			const save = plotIsTheBuild();
			const layoutFrom = slotRequests.getLoadedIndex();
			const written = save
				? slots.setBlocks(playerId, SlotsMeta.autosaveSlotIndex, BlocksSerializer.serializeToObject(blocks))
				: slots.setBlocksFromAnotherSlot(playerId, SlotsMeta.autosaveSlotIndex, SlotsMeta.lastRunSlotIndex);
			if (written.ok) slotRequests.copyLayoutTo(SlotsMeta.autosaveSlotIndex, layoutFrom);

			CustomRemotes.updateSaves.send(player, playerData.get(player.UserId).slots ?? []);
		};
		this.autosave = autosave;
		this.event.loop(5 * 60, autosave);
	}
}
