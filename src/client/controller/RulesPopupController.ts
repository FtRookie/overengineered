import { LoadingController } from "client/controller/LoadingController";
import { RulesPopup } from "client/gui/RulesGui";
import { HostedService } from "engine/shared/di/HostedService";
import type { PopupController } from "client/gui/PopupController";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

/** Shows the rules at every join until the player accepts them */
@injectable
export class RulesPopupController extends HostedService {
	constructor(@inject playerDataStorage: PlayerDataStorage, @inject popupController: PopupController) {
		super();

		this.onEnable(() => {
			if (playerDataStorage.data.get().data.rulesAccepted) return;

			const accepted = () => playerDataStorage.sendPlayerDataValue("rulesAccepted", true);

			LoadingController.isNotLoading.waitOnceFor(
				(loaded) => loaded,
				() => popupController.showPopup(new RulesPopup(accepted)),
			);
		});
	}
}
