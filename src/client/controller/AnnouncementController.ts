import { AlertPopup } from "client/gui/popup/AlertPopup";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { HostedService } from "engine/shared/di/HostedService";
import { CustomRemotes } from "shared/Remotes";
import type { PopupController } from "client/gui/PopupController";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

@injectable
export class AnnouncementController extends HostedService {
	constructor(@inject popupController: PopupController, @inject playerData: PlayerDataStorage) {
		super();

		this.event.subscribe(CustomRemotes.chat.announcePopup.invoked, (payload) => {
			popupController.showPopup(new AlertPopup(payload.text));
		});
		this.event.subscribe(CustomRemotes.chat.privateMessage.invoked, (payload) => {
			popupController.showPopup(new AlertPopup(payload.text, undefined, 10));
		});
		this.event.subscribe(CustomRemotes.chat.flung.invoked, ({ velocity, spin }) => {
			const root = LocalPlayer.rootPart.get();
			if (!root) return;

			root.AssemblyLinearVelocity = velocity;
			root.AssemblyAngularVelocity = spin;
		});

		let warnedLoud = false;
		this.event.subscribe(CustomRemotes.telemetry.loudSpeaker.sent, () => {
			if (warnedLoud || !playerData.config.get().sound.loudWarning) return;

			warnedLoud = true;
			popupController.showPopup(
				new AlertPopup(
					"Your speaker is playing a very loud sound, which can hurt other players' ears. Please lower its Volume or choose a quieter sound.\n\nYou can turn this warning off in Settings, under Sounds.",
				),
			);
		});
	}
}
