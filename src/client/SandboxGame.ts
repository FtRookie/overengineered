import { Players, RunService, Workspace } from "@rbxts/services";
import { AtmosphereService } from "client/AtmosphereService";
import { ClientEffectCreator } from "client/ClientEffectCreator";
import { ClientTelemetry } from "client/ClientTelemetry";
import { AchievementController } from "client/controller/AchievementController";
import { FestiveLightController } from "client/controller/airport/FestiveLightController";
import { ILSLightController } from "client/controller/airport/ILSLightController";
import { PAPIController } from "client/controller/airport/PAPIController";
import { RunwayGuardLightController } from "client/controller/airport/RunwayGuardLightController";
import { RunwayLightController } from "client/controller/airport/RunwayLightController";
import { SequencedFlasherController } from "client/controller/airport/SequencedFlasherController";
import { AnnouncementController } from "client/controller/AnnouncementController";
import { AuroraController } from "client/controller/AuroraController";
import { BeaconController } from "client/controller/BeaconController";
import { BlockConnectionPulseController } from "client/controller/BlockConnectionPulseController";
import { BlurController } from "client/controller/BlurController";
import { CameraController } from "client/controller/CameraController";
import { ChatController } from "client/controller/ChatController";
import { ChatWindowController } from "client/controller/ChatWindowController";
import { DayCycleController } from "client/controller/DayCycleController";
import { EngineGlowController } from "client/controller/EngineGlowController";
import { EnvBlacklistsController } from "client/controller/EnvBlacklistsController";
import { FoliageController } from "client/controller/FoliageController";
import { FreecamController } from "client/controller/FreecamController";
import { GameEnvironmentController } from "client/controller/GameEnvironmentController";
import { GraphicsSettingsController } from "client/controller/GraphicsSettingsController";
import { HelpController } from "client/controller/HelpController";
import { KeybindsController } from "client/controller/KeybindsController";
import { LoadingController } from "client/controller/LoadingController";
import { LocalPlayerController } from "client/controller/LocalPlayerController";
import { MaksCubeSpin } from "client/controller/MaksCubeSpin";
import { MapCrusherController } from "client/controller/MapCrusherController";
import { MapCrusherDoors } from "client/controller/MapCrusherDoors";
import { NametagController } from "client/controller/NametagController";
import { NightLightController } from "client/controller/NightLightController";
import { ObstaclesController } from "client/controller/ObstaclesController";
import { OtherPlayersController } from "client/controller/OtherPlayersController";
import { PublicEffectsController } from "client/controller/PublicEffectsController";
import { RagdollController } from "client/controller/RagdollController";
import { RailClack } from "client/controller/RailClack";
import { RailCrossingBooms } from "client/controller/RailCrossingBooms";
import { RankLabelController } from "client/controller/RankLabelController";
import { RideTimerController } from "client/controller/RideTimerController";
import { RulesPopupController } from "client/controller/RulesPopupController";
import { SaveImportController } from "client/controller/SaveImportController";
import { ShiftLockController } from "client/controller/ShiftLockController";
import { ShockConeController } from "client/controller/ShockConeController";
import { SkyEffectsController } from "client/controller/SkyEffectsController";
import { MusicController } from "client/controller/sound/MusicController";
import { SoundMixer } from "client/controller/sound/SoundMixer";
import { SpacialAudio } from "client/controller/sound/SpacialAudio";
import { SoundController } from "client/controller/SoundController";
import { SurveyController } from "client/controller/SurveyController";
import { SuspensionTestController } from "client/controller/SuspensionTestController";
import { TipsController } from "client/controller/TipsController";
import { TouchButtonController } from "client/controller/TouchButtonController";
import { TrackSwitchController } from "client/controller/TrackSwitchController";
import { UpdatePopupController } from "client/controller/UpdatePopupController";
import { WeatherController } from "client/controller/WeatherController";
import { WindsockSwing } from "client/controller/WindsockSwing";
import { WindTurbineSpin } from "client/controller/WindTurbineSpin";
import { CursorService } from "client/CursorService";
import { ShowAdminGui } from "client/gui/AdminGui";
import { FpsCounterController } from "client/gui/FpsCounterController";
import { GraphController } from "client/gui/graph/GraphController";
import { GuiAutoScaleController } from "client/gui/GuiAutoScaleController";
import { HideInterfaceController } from "client/gui/HideInterfaceController";
import { MainScene } from "client/gui/MainScene";
import { MainScreenLayout } from "client/gui/MainScreenLayout";
import { AlertPopup } from "client/gui/popup/AlertPopup";
import { PopupController } from "client/gui/PopupController";
import { RainbowGuiController } from "client/gui/RainbowGuiController";
import { LogControl } from "client/gui/static/LogControl";
import { WindowPositionController } from "client/gui/WindowPositions";
import { LuaCircuitWorkers } from "client/luaCircuit/LuaCircuitWorkers";
import { PlayModeController } from "client/modes/PlayModeController";
import { PlayerDataStorage } from "client/PlayerDataStorage";
import { Cutscene } from "client/scene/Cutscene";
import {
	updateCutscene,
	updateCutsceneEnabled,
	updateCutsceneId,
	updateCutsceneMusic,
} from "client/scene/UpdateCutscene";
import { AsteroidFieldController } from "client/space/AsteroidFieldController";
import { TerrainController } from "client/terrain/TerrainController";
import { AgentClientCommands } from "client/test/AgentClientCommands";
import { Theme } from "client/Theme";
import { ThemeAutoSetter } from "client/ThemeAutoSetter";
import { ToolController } from "client/tools/ToolController";
import { BasicCarTutorial } from "client/tutorial/tutorials/BasicCarTutorial";
import { BasicPlaneTutorial } from "client/tutorial/tutorials/BasicPlaneTutorial";
import { NewBasicPlaneTutorial } from "client/tutorial/tutorials/NewBasicPlaneTutorial";
import { TutorialServiceInitializer } from "client/tutorial/TutorialService";
import { CarTutorial } from "client/tutorial2/tutorials/CarTutorial";
import { PlaneTutorial } from "client/tutorial2/tutorials/PlaneTutorial";
import { PlaneTutorialV3 } from "client/tutorial2/tutorials/PlaneTutorialV3";
import { QuadcopterTutorial } from "client/tutorial2/tutorials/QuadcopterTutorial";
import { SuspensionCarTutorial } from "client/tutorial2/tutorials/SuspensionCarTutorial";
import { TutorialServiceInitializer as Tutorial2ServiceInitializer } from "client/tutorial2/TutorialService";
import { InputController } from "engine/client/InputController";
import { Keybinds } from "engine/client/Keybinds";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { BlockDamageController } from "engine/shared/BlockDamageController";
import { ReadonlyPlot } from "shared/building/ReadonlyPlot";
import { SharedPlots } from "shared/building/SharedPlots";
import { Colors } from "shared/Colors";
import { AgentMode } from "shared/debug/AgentMode";
import { MapLoadingConfigurator } from "shared/MapLoadingConfigurator";
import { RemoteEvents } from "shared/RemoteEvents";
import { CustomRemotes } from "shared/Remotes";
import { PlayerDataRemotes } from "shared/remotes/PlayerDataRemotes";
import { CreateSandboxBlocks } from "shared/SandboxBlocks";
import { SlotsMeta } from "shared/SlotsMeta";
import { TagUtils } from "shared/utils/TagUtils";
import { WeaponEffects } from "shared/weaponProjectiles/WeaponEffects";
import { WeaponModuleSystem } from "shared/weaponProjectiles/WeaponModuleSystem";
import type { BuildingMode } from "client/modes/build/BuildingMode";
import type { TutorialDescriber } from "client/tutorial/TutorialController";
import type { GameHostBuilder } from "engine/shared/GameHostBuilder";
import type { SharedPlot } from "shared/building/SharedPlot";
import type { EffectCreator } from "shared/effects/EffectBase";

export namespace SandboxGame {
	let cutscenePending = false;
	/** Plays the update's cutscene, if this player is due it; call once the services are running */
	export function playCutscene(di: DIContainer) {
		if (!cutscenePending) return;

		try {
			Cutscene.play(updateCutscene, updateCutsceneMusic, di, () => {
				// it held the character through build mode's own first teleport
				const buildingMode = di.resolve<BuildingMode>();
				if (!buildingMode.isEnabled()) return;
				buildingMode.teleportToPlot(di.resolve<PlayerDataStorage>().config.get().plot.autoPlotTeleportCenter);
			});
		} finally {
			CustomRemotes.cutscenePlaying.send(false);
		}
	}

	export function initialize(builder: GameHostBuilder) {
		print("Initializing services..");
		LoadingController.run("Pre-pre-pre-init", () => {
			builder.services.registerService(RagdollController);
			builder.services.registerService(WindowPositionController);
			builder.services.registerService(TouchButtonController);
		});

		LoadingController.run("Waiting for server", () => {
			while (!(Workspace.HasTag(TagUtils.allTags.GAME_LOADED) as boolean | undefined)) {
				task.wait();
			}
		});

		LoadingController.run("Pre-pre-init", () => {
			const result = CustomRemotes.initPlayer.send();
			if (!result.success) {
				throw `Error while initializing the game: ${result.message}`;
			}

			const remotes = PlayerDataRemotes.fromFolder(result.remotes);
			const data = PlayerDataStorage.convertData(result.data);
			builder.services.registerSingletonValue(remotes);
			builder.services.registerSingletonValue(remotes.building);
			builder.services.registerSingletonValue(remotes.player);
			builder.services.registerSingletonValue(remotes.slots);
			builder.services
				.registerSingletonClass(PlayerDataStorage) //
				.withArgs([data]);

			// marked first, so leaving partway through does not show it again; Studio plays it only when previewing
			if (RunService.IsStudio()) {
				cutscenePending = Workspace.GetAttribute("CutscenePreview") === true;
			} else if (updateCutsceneEnabled && data.data.lastSeenCutscene !== updateCutsceneId) {
				remotes.player.updateData.send({ key: "lastSeenCutscene", value: updateCutsceneId });
				cutscenePending = true;
			}
			if (cutscenePending) {
				CustomRemotes.cutscenePlaying.send(true);
				Cutscene.prepare();
			}
		});

		LoadingController.run("Pre-init", () => {
			LocalPlayerController.initializeDisablingFluidForces(builder);
			LocalPlayerController.initializeMovementLogic(builder);
			LocalPlayerController.initializeCameraMaxZoomDistance(builder, 512);
			OtherPlayersController.initializeMassless(builder);

			builder.services
				.registerSingletonClass(ClientEffectCreator) //
				.as<EffectCreator>();
			RemoteEvents.initializeVisualEffects(builder);
			WeaponEffects.initialize(builder);

			builder.services.registerSingletonClass(Theme);
			builder.services.registerService(ThemeAutoSetter);
			builder.services.registerSingletonValue(LocalPlayer.playerInfo);
		});

		builder.services.registerSingletonClass(Keybinds);
		builder.services
			.registerService(KeybindsController) //
			.autoInit();
		builder.services.registerSingletonFunc(() => SharedPlots.initialize());

		builder.services.registerSingletonFunc((ctx) =>
			ctx.resolve<SharedPlots>().waitForPlot(Players.LocalPlayer.UserId),
		);

		builder.services.registerSingletonFunc((ctx): ReadonlyPlot => {
			const plot = ctx.resolve<SharedPlot>();
			return new ReadonlyPlot(plot.instance.WaitForChild("Blocks"), plot.getCenter(), plot.bounds);
		});

		builder.services.registerSingletonFunc(CreateSandboxBlocks);
		PlayModeController.initialize(builder);

		builder.services
			.registerService(MainScene) //
			.autoInit();
		builder.services.registerService(ToolController);

		builder.services.registerService(FreecamController);
		builder.services.registerService(ShiftLockController);
		builder.services.registerService(GameEnvironmentController);
		builder.services.registerService(WeatherController);
		builder.services.registerService(EnvBlacklistsController);
		builder.services.registerService(SaveImportController);
		SoundController.initializeAll(builder);
		builder.services
			.registerService(SoundMixer) //
			.autoInit();
		builder.services.registerService(ObstaclesController);
		builder.services.registerService(MapCrusherController);
		builder.services.registerService(SuspensionTestController);
		builder.services.registerService(MapCrusherDoors);
		builder.services.registerService(RankLabelController);
		builder.services.registerService(RideTimerController);
		builder.services.registerService(EngineGlowController);
		builder.services.registerService(NametagController);
		ShowAdminGui.initializeIfAdminOrStudio(builder);

		builder.services.registerService(DayCycleController);
		builder.services.registerService(BeaconController);
		builder.services.registerService(GraphicsSettingsController);
		builder.services.registerService(CameraController);
		builder.services.registerService(MapLoadingConfigurator);
		builder.services.registerService(TerrainController);
		builder.services.registerService(AsteroidFieldController);
		builder.services.registerService(AuroraController);
		builder.services.registerService(SkyEffectsController);
		builder.services.registerService(NightLightController);
		builder.services.registerService(MaksCubeSpin);
		builder.services.registerService(WindTurbineSpin);
		builder.services.registerService(ShockConeController);
		builder.services.registerService(WindsockSwing);
		builder.services.registerService(ILSLightController);
		builder.services.registerService(RunwayLightController);
		builder.services.registerService(RunwayGuardLightController);
		builder.services.registerService(PAPIController);
		builder.services.registerService(SequencedFlasherController);
		builder.services.registerService(FestiveLightController);
		builder.services.registerService(TrackSwitchController);
		builder.services.registerService(RailCrossingBooms);
		builder.services.registerService(RailClack);
		builder.services.registerService(FoliageController);
		builder.services.registerService(MusicController);
		builder.services.registerService(SpacialAudio);
		builder.services.registerService(GuiAutoScaleController);
		builder.services.registerService(HideInterfaceController);
		builder.services.registerService(GraphController);
		builder.services.registerService(WeaponModuleSystem);
		builder.services.registerService(CursorService);
		builder.services.registerService(LuaCircuitWorkers);
		builder.services.registerService(BlockConnectionPulseController);
		builder.services.registerService(FpsCounterController);
		builder.services.registerService(TipsController);
		builder.services.registerService(ClientTelemetry);
		builder.services.registerService(RainbowGuiController);
		builder.services.registerService(BlurController);
		builder.services.registerService(AtmosphereService);
		builder.services
			.registerSingletonClass(MainScreenLayout)
			.autoInit()
			.onInit((c) => c.enable());

		builder.services.registerService(UpdatePopupController);
		builder.services.registerService(RulesPopupController);
		builder.services.registerService(SurveyController);
		builder.services.registerService(HelpController);
		ChatController.initializeAdminPrefix();
		ChatController.initializeRejoinCommand();
		builder.services.registerService(ChatWindowController);
		builder.services.registerService(PopupController);
		builder.services.registerSingletonValue(LogControl.instance);
		builder.services.registerService(AchievementController);
		builder.services.registerService(AnnouncementController);
		builder.services.registerService(PublicEffectsController);
		builder.services.registerService(BlockDamageController);
		builder.services.registerService(MusicController);

		builder.enabled.Connect((di) => {
			LogControl.instance.enable();

			InputController.inputType.subscribe((newInputType) =>
				LogControl.instance.addLine("New input type set to " + newInputType, Colors.yellow),
			);
			RemoteEvents.initialize();
			// Atmosphere.initialize(); (replaced by AtmosphereService)

			{
				const playerData = di.resolve<PlayerDataStorage>();
				let missingNotice: { destroy(): void } | undefined;
				let recovered = false;

				CustomRemotes.playerDataRecovered.invoked.Connect((data) => {
					playerData.applyRecovered(data);
					CustomRemotes.playerDataRecoveredAck.send();

					recovered = true;
					missingNotice?.destroy();
					di.resolve<PopupController>().showPopup(
						new AlertPopup(
							"YOUR SAVES ARE BACK\n\n" +
								"Everything you do is saved again. Settings you changed while they were missing " +
								"went back to your saved ones.",
						),
					);
				});

				// The status check is a remote call and yields.
				task.spawn(() => {
					if (playerData.getDatabaseStatus().dataLoaded) return;
					// ignore if they came back while the status check was in flight
					if (recovered) return;

					missingNotice = di
						.resolve<PopupController>()
						.showPopup(
							new AlertPopup(
								"DO NOT PANIC!\n\n" +
									"WE CAN'T FIND YOUR SAVES RIGHT NOW\n\n" +
									"The place where your builds are kept isn't answering. That's a problem on our " +
									"side, not yours, and nothing of yours has been deleted.\n\n" +
									"Because we can't SEE your builds, we're not allowed to CHANGE them. So for now:\n\n" +
									"  •  You can build and fly as much as you want\n" +
									"  •  But nothing will be saved until they're back\n" +
									"  •  Your old builds are safe and will come back\n\n" +
									"We keep trying in the background. You'll get a message the moment your saves " +
									"are back, and saving will work again. You don't need to rejoin.",
							),
						);
				});

				if (playerData.config.get().plot.autoLoad) {
					const slots = playerData.slots.get();

					const autoloadIndices = [
						SlotsMeta.autosaveSlotIndex,
						SlotsMeta.lastRunSlotIndex,
						SlotsMeta.quitSlotIndex,
					];
					const f = autoloadIndices
						.mapFiltered((c) => slots[c])
						.filter((v) => v.blocks !== 0)
						.sort(
							(l, r) =>
								(l.saveTime ?? autoloadIndices.indexOf(l.index)) >
								(r.saveTime ?? autoloadIndices.indexOf(r.index)),
						);
					$log(`Autosave load order: ${f.map((c) => c.index).join(", ")}`);

					const first = f.first();
					if (first) {
						task.spawn(() => playerData.loadPlayerSlot(first.index, `Loading ${first.name}`));
					}
				}
			}
		});

		{
			const tutorials: (new (...args: any[]) => TutorialDescriber)[] = [
				BasicCarTutorial,
				NewBasicPlaneTutorial,
				BasicPlaneTutorial,
			];

			// still behind the settings and help menus; the second system starts new players
			TutorialServiceInitializer.initialize(builder, {
				tutorials,
				tutorialToRunWhenNoSlots: undefined,
			});

			Tutorial2ServiceInitializer.initialize(builder, {
				// RadarTrackerTutorial and TrainTutorial come back once their steps are recorded
				tutorials: [PlaneTutorialV3, PlaneTutorial, CarTutorial, QuadcopterTutorial, SuspensionCarTutorial],
				tutorialToRunWhenNoSlots: PlaneTutorialV3,
			});
		}

		// the server half is `AgentCommands`
		if (AgentMode) builder.services.registerService(AgentClientCommands);

		// if (RunService.IsStudio() && Players.LocalPlayer.Name === "hyprlandd") {
		// 	builder.enabled.Connect((di, host) => {
		// 		const stepController = new TutorialStarter();
		// 		TestTutorial.start(stepController, true);
		// 		host.parent(stepController);
		// 	});
		// }
	}
}
