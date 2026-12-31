import { DataStoreService, ServerScriptService, Workspace } from "@rbxts/services";

import { DataStoreDatabaseBackend } from "engine/server/backend/DataStoreDatabaseBackend";
import { InMemoryDatabaseBackend } from "engine/server/backend/InMemoryDatabaseBackend";
import { Instances } from "engine/shared/fixes/Instances";
import { Logger } from "engine/shared/Logger";
import { PlayerRank } from "engine/shared/PlayerRank";
import { AchievementController } from "server/AchievementController";
import { AirHeatingController } from "server/AirHeatingController";
import { AnnouncementController } from "server/AnnouncementController";
import { AvatarReskinController } from "server/AvatarReskinController";
import { BadgeController } from "server/BadgeController";
import { ServerBlockLogicController } from "server/blocks/ServerBlockLogicController";
import { CatalogueController } from "server/building/CatalogueController";
import { ImageIdController } from "server/building/ImageIdController";
import { BuildStreamingController } from "server/BuildStreamingController";
import { CommandController } from "server/CommandController";
import { CutsceneStreamingController } from "server/CutsceneStreamingController";
import { BuildNumbers } from "server/database/BuildNumbers";
import { ExternalDatabase } from "server/database/ExternalDatabase";
import { DatabaseLoader } from "server/database/ExternalDatabaseLoader";
import { PlayerDatabase } from "server/database/PlayerDatabase";
import { SlotDatabase } from "server/database/SlotDatabase";
import { KafkaController } from "server/kafka/KafkaController";
import { MapCrusherController } from "server/MapCrusherController";
import { PlayModeController as PlayModeController } from "server/modes/PlayModeController";
import { MortalityController } from "server/MortalityController";
import { UnreliableRemoteController } from "server/network/event/UnreliableRemoteHandler";
import { PlayerConfigUpdater } from "server/PlayerConfigVersioning";
import { ServerPlots } from "server/plots/ServerPlots";
import { RagdollController } from "server/RagdollController";
import { RailCrossingController } from "server/RailCrossingController";
import { RideTimerController } from "server/RideTimerController";
import { ServerBlockDamageController } from "server/ServerBlockDamageController";
import { ServerEffectCreator } from "server/ServerEffectCreator";
import { ServerPlayersController } from "server/ServerPlayersController";
import { ServerWeapons } from "server/ServerWeapons";
import { SmiteCloudController } from "server/SmiteCloudController";
import { SpreadingFireController } from "server/SpreadingFireController";
import { getFallbackStaff } from "server/StaffFallback";
import { studioTestSettings } from "server/StudioConfig";
import { AgentCommands } from "server/test/AgentCommands";
import { UsernameGuiController } from "server/UsernameGuiController";
import { SharedPlots } from "shared/building/SharedPlots";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { AgentMode, PlaceholderSavesAttribute, PlaceholderSession } from "shared/debug/AgentMode";
import { DonationController } from "shared/Donations";
import { RemoteEvents } from "shared/RemoteEvents";
import { CreateSandboxBlocks } from "shared/SandboxBlocks";
import { WeaponEffects } from "shared/weaponProjectiles/WeaponEffects";
import type { GameHostBuilder } from "engine/shared/GameHostBuilder";
import type { StaffList } from "engine/shared/PlayerRank";
import type { PlayerDatabaseData } from "server/database/PlayerDatabase";
import type { EffectCreator } from "shared/effects/EffectBase";

const usePlaceHolderSaves = false;
const useExternalSaves = true;

export namespace SandboxGame {
	export function initialize(builder: GameHostBuilder) {
		// private anticheat and staff list, a submodule at server/anticheat; the game runs without it
		const anticheatModule = Instances.findChild<ModuleScript>(ServerScriptService, "TS", "anticheat", "Anticheat");
		const anticheat =
			anticheatModule &&
			(
				require(anticheatModule) as {
					Anticheat: { readonly staff: StaffList; init: (builder: GameHostBuilder) => void };
				}
			).Anticheat;
		// before anything asks for a rank
		PlayerRank.setStaff(anticheat?.staff ?? getFallbackStaff());

		// private anywaymachines services
		const awm = Instances.findChild<ModuleScript>(ServerScriptService, "anywaymachines", "SandboxGame");
		if (awm) {
			(require(awm) as { SandboxGame: { init: (builder: GameHostBuilder) => void } }).SandboxGame.init(builder);
		} else if (game.PlaceId === 0 && (usePlaceHolderSaves || PlaceholderSession)) {
			// if local file
			ExternalDatabase.forceReadOnly();
			if (PlaceholderSession) Workspace.SetAttribute(PlaceholderSavesAttribute, "active");
			builder.services
				.registerSingletonClass(PlayerDatabase) //
				.withArgs([
					new InMemoryDatabaseBackend(() => ({
						slots: [
							{
								blocks: 0,
								color: "fafafa",
								index: -2,
								name: "sus",
								saveTime: 0,
								touchControls: {},
								order: undefined,
							},
						],
					})),
				]);
			builder.services
				.registerSingletonClass(SlotDatabase) //
				.withArgs([new InMemoryDatabaseBackend()]);
		} else if (game.PlaceId === 0 && useExternalSaves) {
			// Both empty means External will automatically load them. A test account (Player1, Player2, ...) has a
			// negative id and starts from a row of its own instead, held only here, so a session starts from the
			// same settings whatever an earlier one saved
			builder.services
				.registerSingletonClass(PlayerDatabase) //
				.withArgs([
					new InMemoryDatabaseBackend<PlayerDatabaseData>(([userId]) =>
						(userId as number) < 0
							? {
									settings: {
										...studioTestSettings.get(),
										version: PlayerConfigUpdater.currentVersion,
									} as PlayerDatabaseData["settings"],
								}
							: undefined,
					),
				]);
			builder.services
				.registerSingletonClass(SlotDatabase) //
				.withArgs([new InMemoryDatabaseBackend()]);
		} else {
			// Regular Datastore (cannot be accessed in *Local* Studio Place, but can for *Published*)
			builder.services
				.registerSingletonClass(PlayerDatabase) //
				.withArgs([new DataStoreDatabaseBackend(DataStoreService.GetDataStore("players"))]);
			builder.services
				.registerSingletonClass(SlotDatabase) //
				.withArgs([new DataStoreDatabaseBackend(DataStoreService.GetDataStore("slots"))]);
		}

		// a local place file has no DataStores
		builder.services
			.registerSingletonClass(BuildNumbers) //
			.withArgs([
				game.PlaceId === 0
					? new InMemoryDatabaseBackend<string>()
					: new DataStoreDatabaseBackend<string>(DataStoreService.GetDataStore("build_numbers")),
			]);

		for (const line of GameDefinitions.getEnvironmentInfo()) {
			Logger.info(line);
		}

		builder.services.registerService(ServerPlayersController);
		anticheat?.init(builder);
		builder.services.registerService(SpreadingFireController);

		builder.services.registerSingletonClass(DatabaseLoader).autoInit();

		builder.services
			.registerSingletonClass(ServerEffectCreator) //
			.as<EffectCreator>();
		RemoteEvents.initializeVisualEffects(builder);
		WeaponEffects.initialize(builder);

		builder.services.registerSingletonFunc(() => SharedPlots.initialize());
		builder.services.registerSingletonFunc(CreateSandboxBlocks);

		builder.services.registerService(ServerPlots);
		builder.services.registerService(AvatarReskinController);
		builder.services.registerService(UsernameGuiController);
		PlayModeController.initialize(builder);
		builder.services.registerService(ServerBlockLogicController);
		builder.services.registerService(ServerBlockDamageController);
		builder.services.registerService(ServerWeapons);
		builder.services.registerService(AirHeatingController);
		builder.services.registerService(MortalityController);
		builder.services.registerService(UnreliableRemoteController);
		builder.services.registerService(RagdollController);
		builder.services.registerService(DonationController);
		builder.services.registerService(AchievementController);
		builder.services.registerService(RideTimerController);
		builder.services.registerService(AnnouncementController);
		builder.services.registerService(CommandController);
		builder.services.registerService(KafkaController);
		builder.services.registerService(BadgeController);
		builder.services.registerService(CutsceneStreamingController);
		builder.services.registerService(RailCrossingController);
		builder.services.registerService(SmiteCloudController);
		builder.services.registerService(MapCrusherController);
		builder.services.registerService(BuildStreamingController);
		builder.services.registerService(ImageIdController);
		builder.services.registerService(CatalogueController);

		// the client half is `AgentClientCommands`
		if (AgentMode) builder.services.registerService(AgentCommands);
	}
}
