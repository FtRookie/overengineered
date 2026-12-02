import { Base64 } from "@rbxts/crypto";
import { Players } from "@rbxts/services";
import { SoundController } from "client/controller/SoundController";
import { BugReportPopup } from "client/gui/popup/BugReportPopup";
import { ButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { JSON } from "engine/shared/fixes/Json";
import { GameDefinitions } from "shared/data/GameDefinitions";
import type { TextCopyPopupDefinition } from "client/gui/popup/TextCopyPopup";
import type { PopupController } from "client/gui/PopupController";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

const processDataForJsonSerializationForSubmit = (data: unknown): unknown => {
	if (typeIs(data, "Instance")) {
		return {
			__type: "Instance",
			instanceType: data.ClassName,
			name: data.Name,
			attributes: data.GetAttributes(),
			tags: data.GetTags(),
		};
	}

	if (typeIs(data, "table")) {
		const toserialize: Partial<Record<string | number | symbol, unknown>> = {};
		for (const [key, value] of pairs(data)) {
			toserialize[key as keyof typeof toserialize] = processDataForJsonSerializationForSubmit(value);
		}

		return toserialize;
	}

	return data;
};

const serialize = (data: unknown): string => {
	const str = JSON.serialize(data);
	return Base64.Encode(str);
};

export class ReportSubmitPopup extends Control<TextCopyPopupDefinition> {
	constructor(data: unknown, text?: string, okFunc?: () => void) {
		const gui = Interface.getInterface<{
			Popups: { Crossplatform: { ReportSubmit: TextCopyPopupDefinition } };
		}>().Popups.Crossplatform.ReportSubmit.Clone();
		super(gui);

		const okButton = this.parent(new Control(gui.Content.Buttons.OkButton));
		okButton.addButtonAction(() => {
			okFunc?.();
			this.hide();
		});
		this.event.focusOnGamepad(okButton.instance);

		this.parent(new ButtonControl(gui.Heading.CloseButton, () => this.hide()));

		// sends the same data straight to the developers, as a bug report the player can add to
		const sendButton = gui.Content.Buttons.OkButton.Clone() as TextButton & {
			readonly TextLabel: TextLabel;
			readonly Gamepad: ImageLabel;
		};
		sendButton.Name = "SendReport";
		sendButton.TextLabel.Text = "SEND REPORT";
		sendButton.Gamepad.Visible = false;
		// a Frame in the template, typed as a plain table by the popup's definition
		sendButton.Parent = gui.Content.Buttons as unknown as Frame;
		let popups: PopupController | undefined;
		this.parent(
			new ButtonControl(sendButton, () => {
				if (!popups) return;

				const [decoded, details] = pcall(() => Base64.Decode(gui.Content.TextBox.Text));
				this.hide();
				popups.showPopup(
					new BugReportPopup(popups, decoded ? details : gui.Content.TextBox.Text, "An error popped up"),
				);
			}),
		);

		this.onEnable(() => SoundController.getUISounds().Warning.Play());

		gui.Content.Text.Text =
			text ??
			"An error has happened.\nPlease copy the text below and submit a bug report in our community server, or send it with Send Report.";

		this.$onInjectAuto((playerDataStorage: PlayerDataStorage, popupController: PopupController) => {
			popups = popupController;
			if (typeIs(data, "table")) {
				data = {
					...data,
					loadedSlotIdx: playerDataStorage.loadedSlot.get(),
					data: playerDataStorage.data.get(),
					// loadedSlot: this.plot.getBlocks(), // too much text
				};
			}

			try {
				gui.Content.TextBox.Text = serialize({
					uid: Players.LocalPlayer.UserId,
					uname: Players.LocalPlayer.Name,
					udname: Players.LocalPlayer.DisplayName,
					text: text ?? "Never gonna give you up",
					env: GameDefinitions.getEnvironmentInfo(),
					trace: debug.traceback(undefined, 1)?.split("\n"),
					data: processDataForJsonSerializationForSubmit(data),
				});
			} catch {
				try {
					gui.Content.TextBox.Text = serialize({
						uid: Players.LocalPlayer.UserId,
						uname: Players.LocalPlayer.Name,
						udname: Players.LocalPlayer.DisplayName,
						env: GameDefinitions.getEnvironmentInfo(),
						data: processDataForJsonSerializationForSubmit(data),
					});
				} catch {
					try {
						gui.Content.TextBox.Text = serialize({
							uid: Players.LocalPlayer.UserId,
							uname: Players.LocalPlayer.Name,
							udname: Players.LocalPlayer.DisplayName,
							trace: debug.traceback(undefined, 1)?.split("\n"),
						});
					} catch {
						gui.Content.TextBox.Text = serialize("[ERRTOOLONG]");
					}
				}
			}
		});
	}
}
