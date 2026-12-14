import { SoundController } from "client/controller/SoundController";
import { AlertPopup } from "client/gui/popup/AlertPopup";
import { ButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { InputController } from "engine/client/InputController";
import { Element } from "engine/shared/Element";
import { Colors } from "shared/Colors";
import { CustomRemotes, SURVEY_MAX_CHARACTERS } from "shared/Remotes";
import type { TextCopyPopupDefinition } from "client/gui/popup/TextCopyPopup";
import type { PopupController } from "client/gui/PopupController";

/** The `ReportSubmit` template as this popup uses it: the button row is a Frame it clones for the stars */
type SurveyDefinition = TextCopyPopupDefinition & {
	readonly Content: TextCopyPopupDefinition["Content"] & {
		readonly Buttons: Frame & { readonly OkButton: TextButton & { readonly TextLabel: TextLabel } };
	};
};

/** Each star's size, which is also the star row's height */
const STAR_SIZE = 44;
/** Height the star row adds to the template: the row and the content list's 20 of padding */
const STAR_ROW_HEIGHT = STAR_SIZE + 20;
const DISCLOSURE_HEIGHT = 22;

/**
 * Asks how the game is going: 1 to 5 stars and an optional comment, sent once per game version. Put together from the
 * `ReportSubmit` template: its text, its text box, its button row, and a second row cloned from that for the stars,
 * which are plain glyphs
 */
export class SurveyPopup extends Control<SurveyDefinition> {
	constructor(popupController: PopupController) {
		const gui = Interface.getInterface<{
			Popups: { Crossplatform: { ReportSubmit: SurveyDefinition } };
		}>().Popups.Crossplatform.ReportSubmit.Clone();
		super(gui);

		gui.Size = gui.Size.add(UDim2.fromOffset(0, STAR_ROW_HEIGHT + DISCLOSURE_HEIGHT + 20));
		gui.Heading.TitleLabel.Text = "<uc>SURVEY</uc>";
		gui.Content.Text.Text = "How are you enjoying the game?";

		const content = gui.Content;
		const list = content.FindFirstChildOfClass("UIListLayout")!;
		list.SortOrder = Enum.SortOrder.LayoutOrder;

		const okTemplate = content.Buttons.OkButton;
		// a plain row of star glyphs, centred, under the question
		const starRow = content.Buttons.Clone();
		starRow.Name = "Stars";
		starRow.OkButton.Destroy();
		starRow.Size = new UDim2(1, 0, 0, STAR_SIZE);
		const starList = starRow.FindFirstChildOfClass("UIListLayout")!;
		starList.HorizontalAlignment = Enum.HorizontalAlignment.Center;
		// the button row spreads its buttons over the whole width
		starList.HorizontalFlex = Enum.UIFlexAlignment.None;
		starList.Padding = new UDim(0, 0);
		starRow.Parent = content;

		// the question label grows to fill the free height, so the disclosure is a copy with a fixed one
		const disclosure = content.Text.Clone();
		disclosure.Name = "Disclosure";
		disclosure.FindFirstChildOfClass("UIFlexItem")?.Destroy();
		disclosure.Size = new UDim2(1, 0, 0, DISCLOSURE_HEIGHT);
		disclosure.TextScaled = false;
		disclosure.TextSize = DISCLOSURE_HEIGHT;
		disclosure.TextColor3 = Colors.accentLight;
		disclosure.Text = "You can turn these off in settings";
		disclosure.Parent = content;

		content.Text.LayoutOrder = 1;
		disclosure.LayoutOrder = 2;
		starRow.LayoutOrder = 3;
		content.TextBox.LayoutOrder = 4;
		content.Buttons.LayoutOrder = 5;

		let rating = 0;
		const stars: TextButton[] = [];
		const send = this.parent(new Control(okTemplate));
		send.buttonInteractabilityComponent().setInteractable(false);

		const paint = () => {
			for (let i = 0; i < stars.size(); i++) {
				stars[i].TextColor3 = i < rating ? Colors.yellow : Colors.accentDark;
			}
		};
		for (let i = 1; i <= 5; i++) {
			const star = Element.create("TextButton", {
				Name: `Star${i}`,
				Size: UDim2.fromOffset(STAR_SIZE, STAR_SIZE),
				BackgroundTransparency: 1,
				AutoButtonColor: false,
				Text: "★",
				TextScaled: true,
				FontFace: okTemplate.TextLabel.FontFace,
				LayoutOrder: i,
				Parent: starRow,
			});
			stars.push(star);

			this.parent(
				new ButtonControl(star, () => {
					rating = i;
					paint();
					send.buttonInteractabilityComponent().setInteractable(true);
				}),
			);
		}
		paint();
		this.event.focusOnGamepad(stars[stars.size() - 1]);

		const box = content.TextBox;
		box.Text = "";
		box.PlaceholderText = `Anything you'd like to tell us? Optional, up to ${SURVEY_MAX_CHARACTERS} characters`;
		box.ClearTextOnFocus = false;
		box.TextEditable = true;
		// the template's box shows long export codes in small print
		box.TextScaled = false;
		box.TextSize = 28;
		box.TextWrapped = true;
		this.event.subscribe(box.GetPropertyChangedSignal("Text"), () => {
			const [length] = utf8.len(box.Text);
			if (!typeIs(length, "number") || length <= SURVEY_MAX_CHARACTERS) return;

			box.Text = box.Text.sub(1, utf8.offset(box.Text, SURVEY_MAX_CHARACTERS + 1)! - 1);
		});

		okTemplate.TextLabel.Text = "SEND";
		let sending = false;
		send.addButtonAction(() => {
			if (sending || rating === 0) return;
			sending = true;

			// yields while the server filters the comment
			const response = CustomRemotes.survey.submit.send({
				rating,
				text: box.Text,
				device: InputController.inputType.get(),
			});
			sending = false;

			this.hideThenDestroy();
			popupController.showPopup(
				new AlertPopup(response.success ? "Thank you for your feedback!" : response.message, undefined, 0),
			);
		});

		this.parent(new ButtonControl(gui.Heading.CloseButton, () => this.hideThenDestroy()));
		this.onEnable(() => SoundController.getUISounds().Start.Play());
	}
}
