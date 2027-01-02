import { TextChatService } from "@rbxts/services";
import { EmojiList } from "client/gui/chat/EmojiList";
import { standardEmoji } from "client/gui/chat/StandardEmojis";

export type ChatPart = { readonly text: string } | { readonly image: string };

/** What a message says, in the reader's language if they have translation on and Roblox translated it */
export function chatTextOf(message: TextChatMessage): string {
	return TextChatService.ChatTranslationEnabled && message.Translation !== "" ? message.Translation : message.Text;
}

/** The icon of the emoji a code like `:ptp:` names, if whoever wrote it may use it */
const iconOf = (id: string, byDev: boolean): string | undefined => {
	const emoji = EmojiList[id.lower()];
	return emoji && (byDev || !emoji.devOnly) ? emoji.icon : undefined;
};

/** Private-use characters, all as wide as each other in the font: one for each emoji while it is being written */
const firstGlyph = 0xf0000;
const trailing = `[${string.char(0x80)}-${string.char(0xbf)}]`;
export const glyphPattern = `${string.char(0xf3, 0xb0)}${trailing}${trailing}`;
const glyphIds = asMap(EmojiList)
	.keys()
	.sort((a, b) => a < b);
const glyphs = new Map(glyphIds.map((id, i) => [id, utf8.char(firstGlyph + i)] as const));
const idOf = (glyph: string): string | undefined => glyphIds[utf8.codepoint(glyph)[0] - firstGlyph];

export const glyphIcon = (glyph: string): string | undefined => {
	const id = idOf(glyph);
	return id === undefined ? undefined : EmojiList[id]?.icon;
};
export function glyphsToCodes(text: string): string {
	return text.gsub(glyphPattern, (glyph) => {
		const id = idOf(glyph);
		return id === undefined ? "" : `:${id}:`;
	})[0];
}
function replaceCodes(text: string, replacementOf: (code: string) => string | undefined): string {
	let result = "";
	let at = 1;
	while (at <= text.size()) {
		const [code] = text.match("^:([%w_%+%-]+):", at);
		const replacement = code === undefined ? undefined : replacementOf(code as string);
		if (replacement !== undefined) {
			result += replacement;
			at += (code as string).size() + 2;
			continue;
		}

		result += text.sub(at, at);
		at++;
	}
	return result;
}
/** Emojis of the game become their glyph, and Roblox's the character itself */
export function codesToGlyphs(text: string, byDev: boolean): string {
	return replaceCodes(text, (code) =>
		iconOf(code, byDev) === undefined ? standardEmoji(code) : glyphs.get(code.lower()),
	);
}
/** Only Roblox's emojis become characters, and the game's stay codes */
export function standardCodesToEmojis(text: string, byDev: boolean): string {
	return replaceCodes(text, (code) => (iconOf(code, byDev) === undefined ? standardEmoji(code) : undefined));
}

/** A longer run without spaces is cut, so that it can wrap */
const maxWordLength = 24;

/** The same as `cutChatText`, or undefined when there is no image in it: one label can then hold the whole text */
export function splitChatText(rich: string, byDev: boolean): readonly ChatPart[] | undefined {
	const parts = cutChatText(rich, byDev);
	return parts.some((part) => "image" in part) ? parts : undefined;
}

/**
 * Rich text cut into words and images, for a row that lays them out one after another. Each word carries the tags
 * that were open around it. `byDev` when a developer wrote it, whose own emojis are drawn too.
 */
export function cutChatText(rich: string, byDev: boolean): readonly ChatPart[] {
	const parts: ChatPart[] = [];
	const open: { readonly tag: string; readonly close: string }[] = [];
	let word = "";
	let length = 0;

	const flush = () => {
		if (length > 0) {
			let text = word;
			for (let i = open.size() - 1; i >= 0; i--) text += open[i].close;
			parts.push({ text });
		}

		word = open.map((o) => o.tag).join("");
		length = 0;
	};

	let at = 1;
	while (at <= rich.size()) {
		const [tag] = rich.match("^<[^>]+>", at);
		if (tag !== undefined) {
			const text = tag as string;
			at += text.size();

			const [name] = text.match("^<(%a+)");
			if (text.sub(1, 2) === "</") {
				open.pop();
				word += text;
			} else if (text.sub(-2) === "/>") {
				flush();
			} else {
				open.push({ tag: text, close: `</${name}>` });
				word += text;
			}
			continue;
		}

		const [code] = rich.match("^:([%w_]+):", at);
		const image = code !== undefined ? iconOf(code as string, byDev) : undefined;
		if (image !== undefined) {
			flush();
			parts.push({ image });
			at += (code as string).size() + 2;
			continue;
		}

		const [space] = rich.match("^%s+", at);
		if (space !== undefined) {
			flush();
			at += (space as string).size();
			continue;
		}

		const [entity] = rich.match("^&%w+;", at);
		const [char] = rich.match(`^${utf8.charpattern}`, at);
		const piece = (entity ?? char ?? rich.sub(at, at)) as string;
		word += piece;
		at += piece.size();
		length++;
		if (length >= maxWordLength) flush();
	}
	flush();

	return parts;
}

/** A row that lays out words and images one after another, wrapping */
export type ChatFlowDefinition = Frame & {
	readonly WordTemplate: TextLabel;
	readonly ImageTemplate: ImageLabel;
};

/** Puts the parts in a clone of the row, in place of its templates. Returns what each became */
export function fillChatFlow(
	flow: ChatFlowDefinition,
	parts: readonly ChatPart[],
	transparency = 0,
): readonly GuiObject[] {
	const { WordTemplate, ImageTemplate } = flow;
	WordTemplate.Parent = undefined;
	ImageTemplate.Parent = undefined;
	const drawn = parts.map((part, i): GuiObject => {
		if ("text" in part) {
			const word = WordTemplate.Clone();
			word.Text = part.text;
			word.TextTransparency = transparency;
			word.LayoutOrder = i;
			word.Parent = flow;
			return word;
		}

		const image = ImageTemplate.Clone();
		image.Image = `rbxassetid://${part.image}`;
		image.ImageTransparency = transparency;
		image.LayoutOrder = i;
		image.Parent = flow;
		return image;
	});
	WordTemplate.Destroy();
	ImageTemplate.Destroy();
	return drawn;
}
