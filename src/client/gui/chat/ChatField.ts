import {
	codesToGlyphs,
	glyphIcon,
	glyphPattern,
	glyphsToCodes,
	standardCodesToEmojis,
} from "client/gui/chat/ChatImages";
import { Component } from "engine/shared/component/Component";

export type ChatFieldDefinition = Frame & {
	readonly TextBox: TextBox;
	// Never shown
	readonly Measure: TextLabel;
	// Laid over the character that stands for the image, in the field's own color
	readonly Emoji: Frame & { readonly ImageLabel: ImageLabel };
};

/** Room after the text for the cursor, without which the box would scroll by itself */
const cursorRoom = 6;

/**
 * The box a message is written in, with its emojis drawn. A TextBox draws only text, so in there an emoji is one
 * character with its image laid over it. How far a TextBox has scrolled cannot be read, so this one is as wide as its text
 * and moves within the field instead.
 */
export class ChatField extends Component {
	readonly box: TextBox;
	private readonly template: ChatFieldDefinition["Emoji"];
	private readonly images: ChatFieldDefinition["Emoji"][] = [];
	private scroll = 0;

	/** `maxLength` counts an emoji as its code, which is what gets sent */
	constructor(
		private readonly field: ChatFieldDefinition,
		private readonly byDev: boolean,
		private readonly maxLength: number,
		touch: boolean,
	) {
		super();
		const box = (this.box = field.TextBox);
		this.template = field.Emoji;
		this.template.Parent = undefined;
		this.onDestroy(() => this.template.Destroy());

		// a phone shows its own box while typing, which would show the characters without their images
		const asCodes = () => touch && box.IsFocused();
		const convert = () => {
			const text = this.cut(
				asCodes()
					? standardCodesToEmojis(glyphsToCodes(box.Text), this.byDev)
					: codesToGlyphs(box.Text, this.byDev),
			);
			if (text === box.Text) return;

			const cursor = box.CursorPosition;
			const before = codesToGlyphs(box.Text.sub(1, cursor - 1), this.byDev);
			box.Text = text;
			if (cursor !== -1 && !asCodes()) box.CursorPosition = math.min(before.size(), text.size()) + 1;
		};
		this.event.subscribe(box.GetPropertyChangedSignal("Text"), () => {
			convert();
			this.redraw();
		});
		this.event.subscribe(box.Focused, convert);
		this.event.subscribe(box.FocusLost, convert);
		this.event.subscribe(box.GetPropertyChangedSignal("CursorPosition"), () => this.redraw());
		this.event.subscribe(field.GetPropertyChangedSignal("AbsoluteSize"), () => this.redraw());
	}

	/** What is written, with every emoji as its code */
	getText(): string {
		return glyphsToCodes(this.box.Text);
	}

	private cut(text: string): string {
		let length = utf8.len(glyphsToCodes(text))[0];
		if (!typeIs(length, "number")) return text;

		while (length > this.maxLength) {
			const last = utf8.offset(text, -1)!;
			const char = text.sub(last);
			length -= glyphIcon(char) === undefined ? 1 : glyphsToCodes(char).size();
			text = text.sub(1, last - 1);
		}
		return text;
	}

	private widthOf(text: string): number {
		const { Measure } = this.field;
		// spaces at the end are left out of the bounds
		Measure.Text = "|";
		const bar = Measure.TextBounds.X;
		Measure.Text = `${text}|`;
		return Measure.TextBounds.X - bar;
	}

	private redraw() {
		const { box, field } = this;
		const text = box.Text;
		const padding = field.FindFirstChildOfClass("UIPadding");
		const room =
			field.AbsoluteSize.X -
			(padding ? padding.PaddingLeft.Offset + padding.PaddingRight.Offset : 0) -
			cursorRoom;
		const width = this.widthOf(text);

		const at = box.CursorPosition === -1 ? undefined : this.widthOf(text.sub(1, box.CursorPosition - 1));
		if (at !== undefined) this.scroll = math.clamp(this.scroll, at - room, at);
		this.scroll = math.clamp(this.scroll, 0, math.max(width - room, 0));

		box.Position = UDim2.fromOffset(-this.scroll, 0);
		box.Size = new UDim2(0, math.max(width, room) + cursorRoom, 1, 0);

		let shown = 0;
		for (const [start, glyph] of text.gmatch(`()(${glyphPattern})`)) {
			const icon = glyphIcon(glyph as string);
			if (icon === undefined) continue;

			const left = this.widthOf(text.sub(1, (start as number) - 1));
			const right = this.widthOf(text.sub(1, (start as number) - 1 + (glyph as string).size()));
			let image = this.images[shown];
			if (!image) {
				image = this.images[shown] = this.template.Clone();
				image.Parent = field;
			}
			image.ImageLabel.Image = `rbxassetid://${icon}`;
			image.Position = new UDim2(0, (left + right) / 2 - this.scroll, 0.5, 0);
			// no wider than its character, or each emoji of a row covers the one before it
			const size = right - left;
			image.Size = new UDim2(0, size, image.Size.Y.Scale, image.Size.Y.Offset);
			image.ImageLabel.Size = UDim2.fromOffset(size, size);
			shown++;
		}
		for (let i = this.images.size() - 1; i >= shown; i--) this.images.remove(i)!.Destroy();
	}
}
