import { ClientTelemetry } from "client/ClientTelemetry";
import { SettingsPopup } from "client/gui/popup/SettingsPopup";
import { Scene } from "client/gui/Scene";
import { Action } from "engine/client/Action";
import { Keybinds } from "engine/client/Keybinds";
import type { HelpController } from "client/controller/HelpController";
import type { MainScreenLayout } from "client/gui/MainScreenLayout";
import type { PopupController } from "client/gui/PopupController";
import type { Theme } from "client/Theme";

const settingsKeybind = Keybinds.registerDefinition("settings", ["Settings"], []);

@injectable
export class MainScene extends Scene {
	readonly openSettingsAction: Action;

	constructor(
		@inject mainScreen: MainScreenLayout,
		@inject popupController: PopupController,
		@inject theme: Theme,
		@inject help: HelpController,
		@inject keybinds: Keybinds,
	) {
		super();

		const helpButton = this.parent(mainScreen.top.main.addButton("Help", { iconId: 98943721557973 }))
			.themeButton(theme, "buttonNormal")
			.addButtonAction(() => help.show())
			.subscribeVisibilityFrom({ main_enabled: this.enabledState });
		helpButton.instance.LayoutOrder = 1;

		this.openSettingsAction = this.parent(
			new Action(() => {
				ClientTelemetry.featureUsed("settings");
				popupController.showPopup(new SettingsPopup());
			}),
		);
		this.openSettingsAction.initKeybind(keybinds.fromDefinition(settingsKeybind));
		this.parent(mainScreen.top.main.addButton("Settings", { iconId: 18626485941 })) //
			.subscribeToAction(this.openSettingsAction)
			.subscribeVisibilityFrom({ main_enabled: this.enabledState });
	}
}
