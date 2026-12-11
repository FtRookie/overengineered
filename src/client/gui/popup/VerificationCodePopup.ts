import { SoundController } from "client/controller/SoundController";
import { TextCopyPopup } from "client/gui/popup/TextCopyPopup";
import { ButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import type { ButtonDefinition } from "engine/client/gui/Button";

type VerificationCodePopupDefinition = GuiObject & {
	readonly Content: Frame & {
		readonly Text: TextLabel;
		// the whole command, hidden under the boxes, is what a player selects and copies
		readonly Command: TextBox & {
			readonly Boxes: Frame & {
				readonly Char: Frame & { readonly Label: TextLabel };
				readonly Dash: TextLabel;
			};
		};
		readonly Buttons: {
			readonly OkButton: TextButton;
		};
	};
	readonly Heading: {
		readonly CloseButton: ButtonDefinition;
	};
};

export class VerificationCodePopup extends Control<VerificationCodePopupDefinition> {
	constructor(code: string, minutes: number) {
		const gui = Interface.getInterface<{
			Popups: { Crossplatform: { VerificationCode: VerificationCodePopupDefinition } };
		}>().Popups.Crossplatform.VerificationCode.Clone();
		super(gui);

		const okButton = this.parent(new Control(gui.Content.Buttons.OkButton));
		okButton.addButtonAction(() => this.hideThenDestroy());
		this.event.focusOnGamepad(okButton.instance);

		this.parent(new ButtonControl(gui.Heading.CloseButton, () => this.hideThenDestroy()));

		this.onEnable(() => SoundController.getUISounds().Start.Play());

		gui.Content.Text.Text = `Run this in our Community Server (linked on the game's page) within ${minutes} minutes to link your account.`;

		const command = gui.Content.Command;
		command.Text = `/verify code:${code}`;
		TextCopyPopup.selectAllOnClick(this, command);

		const boxes = command.Boxes;
		const idle = boxes.Char.BackgroundColor3;
		const selected = gui.Content.Buttons.OkButton.BackgroundColor3;
		const charTemplate = this.asTemplate(boxes.Char);
		const chars: Frame[] = [];
		for (let i = 0; i < code.size(); i++) {
			const character = code.sub(i + 1, i + 1);
			if (character === "-") {
				boxes.Dash.LayoutOrder = i + 1;
				continue;
			}

			const box = charTemplate();
			box.Label.Text = character;
			box.LayoutOrder = i + 1;
			box.Parent = boxes;
			chars.push(box);
		}

		// the command's text is hidden under the boxes and draws no selection, so the boxes show it; focusing selects all
		const showSelected = (on: boolean) => {
			for (const box of chars) box.BackgroundColor3 = on ? selected : idle;
		};
		this.event.subscribe(command.Focused, () => showSelected(true));
		this.event.subscribe(command.FocusLost, () => showSelected(false));
	}
}
