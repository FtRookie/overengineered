import { ReportForm } from "client/gui/popup/BugReportPopup";
import { Control } from "engine/client/gui/Control";
import { CustomRemotes, PLAYER_REPORT_LIMITS } from "shared/Remotes";
import type { FakePlayer } from "client/gui/controls/PlayerSelectorListControl";
import type { ReportFormDefinition } from "client/gui/popup/BugReportPopup";
import type { PopupController } from "client/gui/PopupController";

/**
 * One player reporting another on this server: a short reason and what happened, sent to the moderators through the
 * server, which adds both players, which server and when. Built from the same parts as the bug report
 */
export class PlayerReportPopup extends Control<ReportFormDefinition> {
	constructor(popupController: PopupController, target: FakePlayer) {
		super(ReportForm.template());

		ReportForm.build(this, popupController, {
			heading: `REPORT ${target.DisplayName}`,
			question: `What did @${target.Name} do?`,
			topic: { placeholder: 'Reason, like "griefing" or "harassment"', max: PLAYER_REPORT_LIMITS.reason },
			body: { placeholder: "What happened? Moderators read every report.", max: PLAYER_REPORT_LIMITS.body },
			send: (reason, body) => CustomRemotes.playerReport.submit.send({ targetId: target.UserId, reason, body }),
			thanks: "Thank you. The moderators will look into it.",
		});
	}
}
