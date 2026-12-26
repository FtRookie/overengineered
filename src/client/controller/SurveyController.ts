import { SurveyToast } from "client/gui/SurveyToast";
import { updateLogs } from "client/UpdateLogs";
import { Interface } from "engine/client/gui/Interface";
import { InstanceComponent } from "engine/shared/component/InstanceComponent";
import { HostedService } from "engine/shared/di/HostedService";
import type { PopupController } from "client/gui/PopupController";
import type { PlayModeController } from "client/modes/PlayModeController";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { Theme } from "client/Theme";
import type { TutorialsService } from "client/tutorial/TutorialService";
import type { TutorialService } from "client/tutorial2/TutorialService";

/** Seconds of play before the survey may ask; then a check every CHECK_INTERVAL until it is a good moment */
const ASK_AFTER = 10 * 60;
const CHECK_INTERVAL = 30;

/**
 * Asks once per update, as the update log names it (the header `lastSeenLog` also holds), after a while of play, at a
 * quiet moment: in build mode, with no popup open and no tutorial running. Closing it counts as asked. The server
 * allows one answer per place version on its own, since the stamp is the client's word
 */
@injectable
export class SurveyController extends HostedService {
	private readonly toasts;

	constructor(
		@inject playerData: PlayerDataStorage,
		@inject popupController: PopupController,
		@inject private readonly playModes: PlayModeController,
		@inject private readonly theme: Theme,
		@inject tutorials: TutorialService,
		@inject oldTutorials: TutorialsService,
	) {
		super();

		this.toasts = this.parent(new InstanceComponent(Interface.getInterface<{ Floating: GuiObject }>().Floating));

		const update = updateLogs[0]?.Header;
		const asked = () => {
			const data = playerData.data.get().data;
			return data.survey === update || data.surveyedVersion === game.PlaceVersion;
		};

		this.onEnable(() => {
			if (update === undefined || asked()) return;

			task.delay(ASK_AFTER, () => {
				if (this.isDestroyed()) return;

				let stopped = false;
				const checking = this.event.loop(CHECK_INTERVAL, () => {
					if (stopped) {
						checking.Disconnect();
						return;
					}
					if (asked()) {
						stopped = true;
						return;
					}
					if (!playerData.config.get().interface.surveys) return;
					if (playModes.playmode.get() !== "build") return;
					if (tutorials.isRunning() || oldTutorials.isRunning()) return;
					if (popupController.getShown().size() > 0) return;

					stopped = true;
					playerData.sendPlayerDataValue("survey", update);
					this.show();
				});
			});
		});
	}

	/** Only visible in build mode: a ride started meanwhile puts it aside until it ends */
	show() {
		const toast = this.toasts.parent(new SurveyToast(this.theme));
		const mode = this.playModes.playmode.subscribe((mode) => toast.setVisibleAndEnabled(mode === "build"), true);
		toast.onDestroy(() => mode.Disconnect());
	}
}
