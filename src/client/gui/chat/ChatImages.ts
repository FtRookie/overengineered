/** What `:name:` in a message is drawn as. Fixed, so a player can never put an asset of their own on another screen */
export const chatImages: readonly { readonly name: string; readonly id: string }[] = [
	{ name: "ue", id: "86716823764445" },
	{ name: "ptp", id: "72104882766716" },
	{ name: "flowerptp", id: "131442568291599" },
	{ name: "cee", id: "111950662534833" },
];
const idOf = new Map(chatImages.map(({ name, id }) => [name, id] as const));

export type ChatPart = { readonly text: string } | { readonly image: string };

/** A longer run without spaces is cut, so that it can wrap */
const maxWordLength = 24;

/**
 * Rich text cut into words and images, for a row that lays them out one after another. Each word carries the tags
 * that were open around it. Undefined when there is no image in it: one label can then hold the whole text.
 */
export function splitChatText(rich: string): readonly ChatPart[] | undefined {
	const parts: ChatPart[] = [];
	const open: { readonly tag: string; readonly close: string }[] = [];
	let hasImage = false;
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
		const image = code !== undefined ? idOf.get((code as string).lower()) : undefined;
		if (image !== undefined) {
			flush();
			parts.push({ image });
			hasImage = true;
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

	return hasImage ? parts : undefined;
}

/** A row that lays out words and images one after another, wrapping */
export type ChatFlowDefinition = Frame & {
	readonly WordTemplate: TextLabel;
	readonly ImageTemplate: ImageLabel;
};

/** Puts the parts in a clone of the row, in place of its templates */
export function fillChatFlow(flow: ChatFlowDefinition, parts: readonly ChatPart[], transparency = 0) {
	const { WordTemplate, ImageTemplate } = flow;
	WordTemplate.Parent = undefined;
	ImageTemplate.Parent = undefined;
	parts.forEach((part, i) => {
		if ("text" in part) {
			const word = WordTemplate.Clone();
			word.Text = part.text;
			word.TextTransparency = transparency;
			word.LayoutOrder = i;
			word.Parent = flow;
		} else {
			const image = ImageTemplate.Clone();
			image.Image = `rbxassetid://${part.image}`;
			image.ImageTransparency = transparency;
			image.LayoutOrder = i;
			image.Parent = flow;
		}
	});
	WordTemplate.Destroy();
	ImageTemplate.Destroy();
}
