import { Workspace } from "@rbxts/services";
import { LoadingController } from "client/controller/LoadingController";
import { TutorialStarter } from "client/tutorial2/TutorialStarter";
import { InputController } from "engine/client/InputController";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { HostedService } from "engine/shared/di/HostedService";
import { BlocksSerializer } from "shared/building/BlocksSerializer";
import { CustomRemotes } from "shared/Remotes";
import { SlotsMeta } from "shared/SlotsMeta";
import type { PopupController } from "client/gui/PopupController";
import type { BuildingMode } from "client/modes/build/BuildingMode";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { TutorialDescription } from "client/tutorial2/TutorialDescription";
import type { GameHostBuilder } from "engine/shared/GameHostBuilder";

/** From the middle of the plot, where the lessons build: clear of the blocks, and aside so the player does not hide them */
const startOffset = new Vector3(7, 0, 20);

/** Runs one tutorial at a time and reports its outcome to the server */
@injectable
class TutorialService extends HostedService {
	private running?: TutorialStarter;

	constructor(
		readonly allTutorials: readonly TutorialDescription[],
		@inject private readonly buildingMode: BuildingMode,
		@inject private readonly blockList: BlockList,
		@inject private readonly playerData: PlayerDataStorage,
	) {
		super();
	}

	isRunning(): boolean {
		return this.running !== undefined;
	}
	getRunning(): TutorialStarter | undefined {
		return this.running;
	}

	// ride mode reads the layout of the slot last loaded, the Last run slot when none was
	private giveTouchControls(touchControls: TouchControlInfo | undefined): void {
		if (!touchControls) return;

		const result = this.playerData.sendPlayerSlot({
			index: SlotsMeta.lastRunSlotIndex,
			touchControls,
			save: false,
		});
		if (!result.success) $warn(result.message);
	}

	/** Stands the player by the middle of the plot, facing it */
	private moveToStart(): void {
		this.buildingMode.teleportToPlot(true, startOffset);

		const root = LocalPlayer.rootPart.get();
		const camera = Workspace.CurrentCamera;
		if (!root || !camera) return;

		// the camera scripts keep the direction they find
		camera.CFrame = root.CFrame.mul(new CFrame(0, 8, 14)).mul(CFrame.Angles(math.rad(-15), 0, 0));
	}

	/** Yields while switching to build mode */
	run(tutorial: TutorialDescription, firstTime = false): void {
		if (this.running) {
			$log("Another tutorial is already running");
			return;
		}

		const starter = new TutorialStarter();
		this.running = starter;

		try {
			LoadingController.run("Starting tutorial", () => CustomRemotes.modes.set.send({ mode: "build" }));
		} catch {
			// empty
		}
		if (starter.isDestroyed()) return;

		this.buildingMode.switchTutorialMode(true);
		this.moveToStart();
		starter.onDestroy(() => {
			this.buildingMode.switchTutorialMode(false);
			this.running = undefined;
		});

		starter.event.subscribe(starter.stepSkipped, () => CustomRemotes.tutorial.skipped.send());
		starter.completed.Connect((outcome) => {
			if (outcome === "finished") CustomRemotes.tutorial.finished.send();
			else CustomRemotes.tutorial.cancelled.send();
		});

		this.giveTouchControls(tutorial.touchControls);
		tutorial.start(starter, firstTime);
		starter.event.subscribeObservable(
			starter.runner.current,
			(step) => {
				const total = starter.runner.count();
				CustomRemotes.tutorial.progress.send({ tutorial: tutorial.name, step, total, firstTime });
			},
			true,
		);
		this.parent(starter);
	}

	/** Yields while switching to build mode, then places the build the tutorial ends with; undefined when nothing was tried */
	placeFinished(tutorial: TutorialDescription) {
		if (!tutorial.finished || this.running) return undefined;

		try {
			LoadingController.run("Loading", () => CustomRemotes.modes.set.send({ mode: "build" }));
		} catch {
			// empty
		}

		const plot = this.buildingMode.targetPlot.get();
		const blocks = tutorial
			.finished(this.blockList, InputController.inputType.get())
			.map((block) => BlocksSerializer.serializedBlockToPlaceRequest(block, plot.origin));
		const response = this.buildingMode.building.placeOperation.execute({ plot, blocks });
		this.giveTouchControls(tutorial.finishedTouchControls ?? tutorial.touchControls);
		return response;
	}
}
export type { TutorialService };

export namespace TutorialServiceInitializer {
	type InitializeConfiguration = {
		readonly tutorials: readonly TutorialDescription[];
		/** Tutorial to run when the player has no slots on join */
		readonly tutorialToRunWhenNoSlots: TutorialDescription | undefined;
		/** Tutorial whose finished build is placed, instead of running it, when the player has no slots on join */
		readonly finishedBuildWhenNoSlots?: TutorialDescription;
	};

	export function initialize(host: GameHostBuilder, config: InitializeConfiguration): void {
		host.services.registerService(TutorialService).withArgs([config.tutorials]);

		const runTutorial = config.tutorialToRunWhenNoSlots;
		const placeTutorial = config.finishedBuildWhenNoSlots;
		if (!runTutorial && !placeTutorial) return;

		host.enabled.Connect((di) => {
			const playerData = di.resolve<PlayerDataStorage>();
			const service = di.resolve<TutorialService>();
			const popupController = di.resolve<PopupController>();
			service.onEnable(() => {
				task.delay(0, () => {
					// saves that failed to load read as no slots, which would look like a new player
					if (!playerData.getDatabaseStatus().dataLoaded) return;
					if (asMap(playerData.slots.get()).any((k, s) => s.blocks !== 0)) return;

					if (placeTutorial) {
						service.placeFinished(placeTutorial);
						return;
					}

					// the tutorial draws over popups, and a new player gets the rules
					LoadingController.isNotLoading.waitOnceFor(
						(loaded) => loaded,
						() =>
							task.delay(0, () =>
								popupController.isShown.waitOnceFor(
									(shown) => !shown,
									() => task.spawn(() => service.run(runTutorial!, true)),
								),
							),
					);
				});
			});
		});
	}
}
