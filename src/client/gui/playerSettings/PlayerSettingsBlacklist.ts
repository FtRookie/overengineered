import { Players, RunService } from "@rbxts/services";
import { ConfigControlBlacklist } from "client/gui/configControls/ConfigControlBlacklist";
import { ConfigControlList } from "client/gui/configControls/ConfigControlsList";
import { studioFakePlayers } from "client/gui/controls/PlayerSelectorListControl";
import { PlayerReportPopup } from "client/gui/popup/PlayerReportPopup";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { Objects } from "engine/shared/fixes/Objects";
import { CustomRemotes } from "shared/Remotes";
import type {
	ConfigControlListDefinition,
	ConfigControlTemplateList,
} from "client/gui/configControls/ConfigControlsList";
import type { FakePlayer } from "client/gui/controls/PlayerSelectorListControl";
import type { PopupController } from "client/gui/PopupController";
import type { SharedPlot } from "shared/building/SharedPlot";

export class PlayerSettingsBlacklist extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList, value: ObservableValue<PlayerConfig>) {
		super(gui);

		this.$onInjectAuto((plot: SharedPlot, popupController: PopupController) => {
			const isolationMode = this.event.addObservable(plot.isolationMode.fWithDefault(false));
			const blacklistedPlayers = this.event.addObservable(plot.blacklistedPlayers.fWithDefault(Objects.empty));

			const isolation = this.addToggle("Isolation mode") //
				.initToObservable(isolationMode)
				.setDescription("Blacklist everyone");
			isolation.submittedMulti((value) =>
				CustomRemotes.gui.settings.permissions.isolationMode.send(value ?? false),
			);

			const blacklist = this.parent(new ConfigControlBlacklist(this.clone(gui.Blacklist), "Blacklist")) //
				.initToObservable(blacklistedPlayers);
			blacklist.submittedMulti((players) =>
				CustomRemotes.gui.settings.permissions.updateBlacklist.send(players ?? []),
			);

			this.event.subscribeObservable(plot.isolationMode, (value) => blacklist.setVisibleAndEnabled(!value), true);

			// the players on this server now, plus the blacklist's stand-ins in Studio; the tab is built anew each time
			this.addCategory("Report a Player");
			const others: FakePlayer[] = Players.GetPlayers().filter((p) => p !== Players.LocalPlayer);
			if (RunService.IsStudio()) for (const fake of studioFakePlayers) others.push(fake);
			if (others.isEmpty()) {
				this.addLine("Nobody else is on this server");
				return;
			}

			const chosen = new ObservableValue<string>(tostring(others[0].UserId));
			this.addDropdown<string>(
				"Player",
				others.map((p) => [tostring(p.UserId), { name: `${p.DisplayName} (@${p.Name})` }] as const),
			).initToObservable(chosen);
			this.addButton("Report this player", () => {
				const target = others.find((p) => tostring(p.UserId) === chosen.get());
				if (!target) return;

				popupController.showPopup(new PlayerReportPopup(popupController, target));
			})
				.setDescription("Moderators see the report with both of your names, the server and the time")
				.button.setButtonText("Report");
		});
	}
}
