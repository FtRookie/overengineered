/** What `:name:` in a message is drawn as. Fixed, so a player can never put an asset of their own on another screen */
export const chatImages: readonly { readonly name: string; readonly id: string }[] = [
	{ name: "wave", id: "10993876141" },
	{ name: "fire", id: "89747760666734" },
	{ name: "overheat", id: "75746597939007" },
	{ name: "extinguisher", id: "95009037532190" },
	{ name: "bucket", id: "92371646247437" },
	{ name: "rocket", id: "105060915517150" },
	{ name: "plane", id: "101267722343574" },
	{ name: "race", id: "103876818849553" },
	{ name: "speed", id: "84161963549773" },
	{ name: "build", id: "80735728329955" },
	{ name: "box", id: "134462992139717" },
	{ name: "map", id: "111212518009456" },
	{ name: "money", id: "114581487428395" },
	{ name: "look", id: "80192428651955" },
	{ name: "wait", id: "100755497882706" },
	{ name: "spin", id: "92339654002947" },
	{ name: "gavel", id: "76517691012059" },
	{ name: "helmet", id: "129519370592474" },
	{ name: "banana", id: "132805406903978" },
	{ name: "lua", id: "93831558669845" },
	{ name: "ptp", id: "72104882766716" },
	{ name: "flowerptp", id: "131442568291599" },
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
