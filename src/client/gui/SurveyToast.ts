import { SoundController } from "client/controller/SoundController";
import { setSquareIcon } from "client/gui/graph/GraphManagerWindow";
import { LogControl } from "client/gui/static/LogControl";
import { ButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import { InputController } from "engine/client/InputController";
import { Transforms } from "engine/shared/component/Transforms";
import { Element } from "engine/shared/Element";
import { Colors } from "shared/Colors";
import { CustomRemotes, SURVEY_MAX_CHARACTERS } from "shared/Remotes";
import type { Theme } from "client/Theme";

const WIDTH = 420;
const STAR_SIZE = 52;
/** Below the achievement notification, which slides in at 180 and is 116 tall */
const TOP = 306;
/** Seconds it waits for a first star before it leaves by itself */
const TIMEOUT = 45;
const THANKS_DURATION = 3;

const fontFamily = "rbxassetid://12187365364";
const regular = new Font(fontFamily, Enum.FontWeight.Regular);
const semiBold = new Font(fontFamily, Enum.FontWeight.SemiBold);
const bold = new Font(fontFamily, Enum.FontWeight.Bold);

/** Left of the tools' buttons on the right, which reach 140 in from the edge */
const shown = new UDim2(1, -160, 0, TOP);
const away = new UDim2(1, WIDTH + 20, 0, TOP);

/**
 * Asks how the game is going: 1 to 5 stars and, once one is picked, an optional comment. It slides in at the right edge
 * and leaves everything else usable. While disabled its timeout stands still
 */
export class SurveyToast extends Control<Frame> {
	private leaving = false;

	constructor(theme: Theme) {
		// fixme: should be a Studio asset
		const gui = Element.create("Frame", {
			Name: "SurveyToast",
			Size: UDim2.fromOffset(WIDTH, 0),
			AutomaticSize: Enum.AutomaticSize.Y,
			AnchorPoint: new Vector2(1, 0),
			Position: away,
			BackgroundColor3: theme.get("buttonNormal").get(),
			BackgroundTransparency: 0.05,
			BorderSizePixel: 0,
			Active: true,
		});
		super(gui);

		Element.create("UICorner", { CornerRadius: new UDim(0, 15), Parent: gui });
		Element.create("UIPadding", {
			PaddingTop: new UDim(0, 12),
			PaddingBottom: new UDim(0, 12),
			PaddingLeft: new UDim(0, 16),
			PaddingRight: new UDim(0, 16),
			Parent: gui,
		});
		Element.create("UIListLayout", {
			SortOrder: Enum.SortOrder.LayoutOrder,
			Padding: new UDim(0, 8),
			Parent: gui,
		});

		const addText = (parent: GuiObject, name: string, text: string, size: number, order: number) =>
			Element.create("TextLabel", {
				Name: name,
				Size: new UDim2(1, 0, 0, size + 4),
				BackgroundTransparency: 1,
				FontFace: regular,
				Text: text,
				TextSize: size,
				TextColor3: Colors.white,
				TextXAlignment: Enum.TextXAlignment.Left,
				LayoutOrder: order,
				Parent: parent,
			});

		const heading = addText(gui, "Heading", "How are you enjoying the game?", 24, 1);
		heading.FontFace = bold;
		const close = Element.create("ImageButton", {
			Name: "CloseButton",
			AnchorPoint: new Vector2(1, 0.5),
			// reaches into the frame's padding, so the icon ends where the text does
			Position: new UDim2(1, 9, 0.5, 0),
			Size: UDim2.fromOffset(46, 46),
			BackgroundTransparency: 1,
			Parent: heading,
		});
		setSquareIcon(close, "rbxassetid://17319896424");

		const starRow = Element.create("Frame", {
			Name: "Stars",
			Size: new UDim2(1, 0, 0, STAR_SIZE),
			BackgroundTransparency: 1,
			LayoutOrder: 2,
			Parent: gui,
		});
		Element.create("UIListLayout", {
			SortOrder: Enum.SortOrder.LayoutOrder,
			FillDirection: Enum.FillDirection.Horizontal,
			HorizontalAlignment: Enum.HorizontalAlignment.Center,
			Padding: new UDim(0, 12),
			Parent: starRow,
		});

		const hint = addText(gui, "Hint", "You can turn these off in Settings, Interface", 16, 3);
		hint.TextTransparency = 0.4;

		const box = Element.create("TextBox", {
			Name: "Comment",
			Size: new UDim2(1, 0, 0, 84),
			BackgroundColor3: theme.get("backgroundSecondary").get(),
			BorderSizePixel: 0,
			FontFace: regular,
			Text: "",
			TextSize: 20,
			TextColor3: Colors.white,
			TextWrapped: true,
			TextXAlignment: Enum.TextXAlignment.Left,
			TextYAlignment: Enum.TextYAlignment.Top,
			PlaceholderText: `Anything you'd like to tell us? Optional, up to ${SURVEY_MAX_CHARACTERS} characters`,
			PlaceholderColor3: Color3.fromRGB(205, 217, 221),
			ClearTextOnFocus: false,
			MultiLine: true,
			Visible: false,
			LayoutOrder: 4,
			Parent: gui,
		});
		Element.create("UICorner", { CornerRadius: new UDim(0, 8), Parent: box });
		Element.create("UIPadding", {
			PaddingTop: new UDim(0, 8),
			PaddingBottom: new UDim(0, 8),
			PaddingLeft: new UDim(0, 10),
			PaddingRight: new UDim(0, 10),
			Parent: box,
		});
		this.event.subscribe(box.GetPropertyChangedSignal("Text"), () => {
			const [length] = utf8.len(box.Text);
			if (!typeIs(length, "number") || length <= SURVEY_MAX_CHARACTERS) return;

			box.Text = box.Text.sub(1, utf8.offset(box.Text, SURVEY_MAX_CHARACTERS + 1)! - 1);
		});

		const send = Element.create("TextButton", {
			Name: "SendButton",
			Size: new UDim2(1, 0, 0, 40),
			BackgroundColor3: theme.get("buttonActive").get(),
			BorderSizePixel: 0,
			FontFace: semiBold,
			Text: "SEND",
			TextSize: 20,
			TextColor3: Colors.white,
			Visible: false,
			LayoutOrder: 5,
			Parent: gui,
		});
		Element.create("UICorner", { CornerRadius: new UDim(0, 8), Parent: send });

		let rating = 0;
		const stars: TextButton[] = [];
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
				FontFace: regular,
				LayoutOrder: i,
				Parent: starRow,
			});
			stars.push(star);

			this.parent(
				new ButtonControl(star, () => {
					rating = i;
					paint();
					hint.Visible = false;
					box.Visible = send.Visible = true;
				}),
			);
		}
		paint();

		let sending = false;
		this.parent(
			new ButtonControl(send, () => {
				if (sending || rating === 0) return;
				sending = true;

				// yields while the server filters the comment
				const response = CustomRemotes.survey.submit.send({
					rating,
					text: box.Text,
					device: InputController.inputType.get(),
				});
				if (this.isDestroyed()) return;

				if (!response.success) {
					LogControl.instance.addLine(response.message, Colors.red);
					this.leave();
					return;
				}

				heading.Text = "Thank you for your feedback!";
				close.Visible = starRow.Visible = box.Visible = send.Visible = false;
				task.delay(THANKS_DURATION, () => this.leave());
			}),
		);
		this.parent(new ButtonControl(close, () => this.leave()));

		let waited = 0;
		this.event.loop(1, () => {
			if (rating !== 0) return;

			waited++;
			if (waited > TIMEOUT) this.leave();
		});

		SoundController.getUISounds().Start.Play();
		Transforms.create() //
			.move(gui, shown, { duration: 1, style: "Exponential" })
			.run(gui);
	}

	/** Slides out, then destroys itself */
	leave() {
		if (this.leaving || this.isDestroyed()) return;
		this.leaving = true;

		Transforms.create()
			.move(this.instance, away, { duration: 1, direction: "In", style: "Exponential" })
			.then()
			.func(() => this.destroy())
			.run(this.instance, true);
	}
}
