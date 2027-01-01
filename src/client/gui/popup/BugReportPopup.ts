import { SoundController } from "client/controller/SoundController";
import { SwitchControlNullable } from "client/gui/controls/SwitchControl";
import { AlertPopup } from "client/gui/popup/AlertPopup";
import { ButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { InputController } from "engine/client/InputController";
import { Transforms } from "engine/shared/component/Transforms";
import { Element } from "engine/shared/Element";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { Colors } from "shared/Colors";
import { BUG_REPORT_LIMITS, bugSeverities, CustomRemotes } from "shared/Remotes";
import type { TextCopyPopupDefinition } from "client/gui/popup/TextCopyPopup";
import type { PopupController } from "client/gui/PopupController";
import type { Theme } from "client/Theme";
import type { BugSeverity } from "shared/Remotes";

/** The `ReportSubmit` template as a report form uses it */
export type ReportFormDefinition = TextCopyPopupDefinition & {
	readonly Content: TextCopyPopupDefinition["Content"] & {
		readonly Buttons: Frame & { readonly OkButton: TextButton & { readonly TextLabel: TextLabel } };
	};
};

/** Height the topic box adds to the template: the box and the content list's 20 of padding */
const TOPIC_HEIGHT = 40;
/** Room the bug report's body box gains to show its four-point placeholder whole */
const BODY_EXTRA_HEIGHT = 100;
/** The spawn picker's button height */
const TAG_HEIGHT = 45;

/** Cuts `box` back to `max` characters as the player types */
const limitTo = (box: TextBox, max: number) => () => {
	const [length] = utf8.len(box.Text);
	if (!typeIs(length, "number") || length <= max) return;

	box.Text = box.Text.sub(1, utf8.offset(box.Text, max + 1)! - 1);
};

/**
 * The parts a report popup is put together from: the `ReportSubmit` template's question, its text box for what
 * happened, a one-line box cloned from that for the topic, and its button as Send, enabled once both are filled in
 */
export namespace ReportForm {
	export const template = () =>
		Interface.getInterface<{
			Popups: { Crossplatform: { ReportSubmit: ReportFormDefinition } };
		}>().Popups.Crossplatform.ReportSubmit.Clone();

	export type Options = {
		readonly heading: string;
		readonly question: string;
		readonly topic: { readonly placeholder: string; readonly max: number; readonly text?: string };
		readonly body: { readonly placeholder: string; readonly max: number };
		/** Yields; the popup closes on success, and shows the message otherwise */
		readonly send: (topic: string, body: string) => Response;
		readonly thanks: string;
	};

	export function build(popup: Control<ReportFormDefinition>, popupController: PopupController, options: Options) {
		const gui = popup.instance;
		gui.Size = gui.Size.add(UDim2.fromOffset(0, TOPIC_HEIGHT + 20));
		gui.Heading.TitleLabel.Text = `<uc>${options.heading}</uc>`;
		gui.Content.Text.Text = options.question;

		const content = gui.Content;
		content.FindFirstChildOfClass("UIListLayout")!.SortOrder = Enum.SortOrder.LayoutOrder;

		const body = content.TextBox;
		// a box of its own, as the settings' number fields are; the template's matches the popup behind it
		Element.create("UICorner", { CornerRadius: new UDim(0, 8), Parent: body });
		Element.create("UIPadding", {
			PaddingLeft: new UDim(0, 10),
			PaddingRight: new UDim(0, 10),
			PaddingTop: new UDim(0, 6),
			PaddingBottom: new UDim(0, 6),
			Parent: body,
		});
		const title = body.Clone();
		popup.onInject((di) =>
			popup.event.subscribeObservable(
				di.resolve<Theme>().get("backgroundSecondary"),
				(color) => {
					body.BackgroundColor3 = color;
					title.BackgroundColor3 = color;
				},
				true,
			),
		);
		title.Name = "Topic";
		title.Size = new UDim2(1, 0, 0, TOPIC_HEIGHT);
		title.Parent = content;

		content.Text.LayoutOrder = 1;
		title.LayoutOrder = 2;
		body.LayoutOrder = 3;
		content.Buttons.LayoutOrder = 4;

		const setUp = (box: TextBox, placeholder: string, max: number, multiLine: boolean) => {
			box.Text = "";
			box.PlaceholderText = placeholder;
			box.ClearTextOnFocus = false;
			box.TextEditable = true;
			box.MultiLine = multiLine;
			// the template's box shows long export codes in small print
			box.TextScaled = false;
			box.TextSize = 28;
			box.TextWrapped = true;
			popup.event.subscribe(box.GetPropertyChangedSignal("Text"), limitTo(box, max));
		};
		setUp(title, options.topic.placeholder, options.topic.max, false);
		setUp(body, options.body.placeholder, options.body.max, true);
		if (options.topic.text !== undefined) title.Text = options.topic.text;

		const okTemplate = content.Buttons.OkButton;
		okTemplate.TextLabel.Text = "SEND";
		const send = popup.parent(new Control(okTemplate));
		const refresh = () =>
			send.buttonInteractabilityComponent().setInteractable(title.Text.size() > 0 && body.Text.size() > 0);
		popup.event.subscribe(title.GetPropertyChangedSignal("Text"), refresh);
		popup.event.subscribe(body.GetPropertyChangedSignal("Text"), refresh);
		refresh();
		popup.event.focusOnGamepad(title);

		let sending = false;
		send.addButtonAction(() => {
			if (sending || title.Text.size() === 0 || body.Text.size() === 0) return;
			sending = true;
			let response: Response;
			try {
				response = options.send(title.Text, body.Text);
			} finally {
				sending = false;
			}

			if (!response.success) {
				popupController.showPopup(new AlertPopup(response.message, undefined, 0));
				return;
			}

			popup.hideThenDestroy();
			popupController.showPopup(new AlertPopup(options.thanks, undefined, 0));
		});

		popup.parent(new ButtonControl(gui.Heading.CloseButton, () => popup.hideThenDestroy()));
		popup.onEnable(() => SoundController.getUISounds().Start.Play());
	}
}

/**
 * A bug report the player writes, a topic and what happened, sent to the developers through the server, which adds
 * who sent it, from which server and when. `details` rides along unseen, such as the data of a failed operation
 */
export class BugReportPopup extends Control<ReportFormDefinition> {
	constructor(popupController: PopupController, details?: string, topic?: string) {
		super(ReportForm.template());
		const gui = this.instance;

		const content = gui.Content;
		// the spawn picker's switch: one severity, and Model Error beside it on its own
		const tags = Interface.getInterface<{
			Floating: { Switch: { Control: { Switch: { Control: GuiObject & { readonly Template: TextButton } } } } };
		}>().Floating.Switch.Control.Switch.Control.Clone();
		tags.Name = "Tags";
		tags.Size = new UDim2(1, 0, 0, TAG_HEIGHT);
		tags.Template.TextSize = 20;
		const modelErrorButton = tags.Template.Clone();

		const severity = this.parent(
			new SwitchControlNullable<BugSeverity>(
				tags,
				bugSeverities.map((s) => [s, {}] as const),
			),
		);
		severity.value.set(undefined);

		const modelError = new ObservableValue(false);
		modelErrorButton.Text = "Model Error";
		modelErrorButton.Parent = tags;
		const colorSelected = new ObservableValue(Colors.accent);
		const colorDeselected = new ObservableValue(Colors.accentDark);
		this.onInject((di) => {
			const theme = di.resolve<Theme>();
			this.event.subscribeObservable(theme.get("buttonActive"), (c) => colorSelected.set(c), true);
			this.event.subscribeObservable(theme.get("buttonNormal"), (c) => colorDeselected.set(c), true);
		});
		this.parent(new Control(modelErrorButton))
			.addButtonAction(() => modelError.toggle())
			.valuesComponent()
			.get("BackgroundColor3")
			.addTransitionBetweenBoolObservables(
				this.event,
				modelError,
				colorSelected,
				colorDeselected,
				Transforms.quadOut02,
			);

		modelErrorButton.LayoutOrder += 1;

		ReportForm.build(this, popupController, {
			heading: "REPORT A BUG",
			question: "What went wrong, and how bad is it?",
			topic: {
				placeholder: 'Topic, like "my build fell apart in ride mode"',
				max: BUG_REPORT_LIMITS.topic,
				text: topic,
			},
			body: {
				placeholder:
					"1. What went wrong?\n2. What were you doing right before it happened?\n3. Can you make it happen again? How?\n4. Any red errors? Press F9, or type /console in chat on mobile, and write them down here.",
				max: BUG_REPORT_LIMITS.body,
			},
			send: (title, body) => {
				const picked = severity.value.get();
				if (!picked) return { success: false, message: "Pick how bad the bug is" };

				return CustomRemotes.bugReport.submit.send({
					topic: title,
					body,
					details,
					device: InputController.inputType.get(),
					severity: picked,
					modelError: modelError.get(),
				});
			},
			thanks: "Thank you! The report reached the developers.",
		});

		tags.LayoutOrder = 4;
		content.Buttons.LayoutOrder = 5;
		tags.Parent = content;
		content.TextBox.Size = content.TextBox.Size.add(UDim2.fromOffset(0, BODY_EXTRA_HEIGHT));
		gui.Size = gui.Size.add(UDim2.fromOffset(0, TAG_HEIGHT + 20 + BODY_EXTRA_HEIGHT));
	}
}
