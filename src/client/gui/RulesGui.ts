import { Players } from "@rbxts/services";
import { rules } from "client/Rules";
import { ButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { PartialControl } from "engine/client/gui/PartialControl";

type RuleDefinition = GuiObject & {
	readonly Content: GuiObject & {
		readonly Top: GuiObject & {
			readonly Date: GuiObject & {
				readonly PrettyDateText: TextLabel;
				readonly DateText: TextLabel;
			};
		};
		readonly Details: TextLabel;
	};
};
type ListDefinition = GuiObject & {
	readonly LogTemplate: RuleDefinition;
};

/** Seconds before the rules can be accepted */
const acceptDelay = 15;

const template = Interface.getInterface<{
	Popups: { Crossplatform: { Rules: GuiObject } };
}>().Popups.Crossplatform.Rules;
template.Visible = false;

type ChoiceButton = TextButton & { readonly TextLabel: TextLabel };
type RulesPopupParts = {
	readonly AcceptButton: ChoiceButton;
	readonly CancelButton: ChoiceButton;
	readonly LogList: ListDefinition;
};

/** The rules, closed by agreeing to them; declining disconnects the player */
export class RulesPopup extends PartialControl<RulesPopupParts> {
	constructor() {
		super(template.Clone());

		this.onEnable(() => {
			const accept = this.parent(new ButtonControl(this.parts.AcceptButton, () => this.destroy()));
			this.parent(
				new ButtonControl(this.parts.CancelButton, () =>
					Players.LocalPlayer.Kick("You need to accept the rules to play."),
				),
			);
			this.event.focusOnGamepad(this.parts.AcceptButton);

			accept.setButtonInteractable(false);
			const label = this.parts.AcceptButton.TextLabel;
			const labelText = label.Text;
			task.spawn(() => {
				for (let left = acceptDelay; left > 0; left--) {
					label.Text = `${labelText} (${left})`;
					task.wait(1);
					if (this.isDestroyed()) return;
				}
				label.Text = labelText;
				accept.setButtonInteractable(true);
			});

			const ruleTemplate = this.asTemplate(this.parts.LogList.LogTemplate);
			const list = this.parent(new Control(this.parts.LogList));

			for (const rule of rules) {
				const gui = ruleTemplate();
				list.add(new Control(gui));

				gui.Content.Top.Date.DateText.Text = rule.Header;
				gui.Content.Top.Date.PrettyDateText.Text = "";

				const newLine = this.asTemplate(gui.Content.Details);
				const content = this.parent(new Control(gui.Content));
				for (const line of rule.Content) {
					const nextLine = newLine();
					content.add(new Control(nextLine));
					nextLine.Text = line;
				}
			}
		});
	}
}
