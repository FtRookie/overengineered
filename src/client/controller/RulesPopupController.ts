import { HostedService } from "engine/shared/di/HostedService";
import type { PopupController } from "client/gui/PopupController";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

/** This game opened on 25 December 2026 at 00:00 PST, 08:00 UTC; a last join before then was to another game */
const opened = DateTime.fromUniversalTime(2026, 12, 25, 8).UnixTimestamp;

/** Shows the rules to a player whose first join to this game this is: no last join since it opened */
@injectable
export class RulesPopupController extends HostedService {
	constructor(@inject playerDataStorage: PlayerDataStorage, @inject popupController: PopupController) {
		super();

		this.onEnable(() => {
			const lastJoin = playerDataStorage.data.get().data.lastJoin;
			if (lastJoin !== undefined && lastJoin >= opened) return;

			//popupController.showPopup(new RulesPopup());
		});
	}
}
