import { Players } from "@rbxts/services";
import { rules } from "client/Rules";
import { ButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { PartialControl } from "engine/client/gui/PartialControl";
import { ancestry } from "engine/client/gui/WindowGeometry";

type RuleDefinition = GuiObject & {
	readonly Header: TextLabel;
	readonly Subtext: TextLabel;
};
type RuleListDefinition = GuiObject & {
	readonly Rule: RuleDefinition;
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
	readonly RuleList: RuleListDefinition;
};

/** The rules, closed by agreeing to them; declining disconnects the player */
export class RulesPopup extends PartialControl<RulesPopupParts> {
	constructor(onAccepted: () => void) {
		super(template.Clone());

		this.onEnable(() => {
			const accept = this.parent(
				new ButtonControl(this.parts.AcceptButton, () => {
					onAccepted();
					this.destroy();
				}),
			);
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

			const ruleTemplate = this.asTemplate(this.parts.RuleList.Rule);
			const list = this.parent(new Control(this.parts.RuleList));
			rules.forEach(({ header, text }, i) => {
				const gui = ruleTemplate();
				gui.Header.Text = `${i + 1}. ${header}`;
				gui.Subtext.Text = `| ${text}`;
				const rule = list.add(new Control(gui));

				// AutomaticSize measures wrapped text wrong under the interface's UIScale, and TextBounds stops at the
				// label's height, so the label keeps room for more lines than it has
				const textTop = gui.Size.Y.Offset - gui.Subtext.Size.Y.Offset;
				gui.Subtext.AnchorPoint = Vector2.zero;
				gui.Subtext.Position = UDim2.fromOffset(0, textTop);
				gui.Subtext.Size = new UDim2(1, 0, 0, 150);
				gui.Subtext.TextYAlignment = Enum.TextYAlignment.Top;
				const fit = () => {
					const [scale] = ancestry(gui);
					gui.Size = new UDim2(1, 0, 0, textTop + gui.Subtext.TextBounds.Y / math.max(scale, 0.001));
				};
				rule.event.subscribe(gui.Subtext.GetPropertyChangedSignal("TextBounds"), fit);
				fit();
			});
		});
	}
}
