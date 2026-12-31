export type Emoji = {
	/** Emojis of one group are next to each other in the menu, which has the groups in alphabetical order */
	readonly group: string;
	/** Image id, not the id of a decal */
	readonly icon: string;
	/** Emojis picked by holding this one down, in that order, in place of being in the menu themselves */
	readonly variants?: readonly string[];
	/** Not in other players' menu, and left as text in their messages */
	readonly devOnly?: true;
};

/**
 * What `:id:` in a chat message is drawn as, by its id in lowercase. Fixed, so a player can never put an asset of their
 * own on another screen
 */
export const EmojiList: { readonly [id in string]?: Emoji } = {
	angry: { group: "bunger", icon: "86540679394619", devOnly: true },
	bungs_up: { group: "bunger", icon: "103883330694054", devOnly: true },
	earless: { group: "bunger", icon: "125726891647476", devOnly: true },
	flat: { group: "bunger", icon: "71143960547062", devOnly: true },
	judgment: { group: "bunger", icon: "132283309070107", devOnly: true },
	thinker: { group: "bunger", icon: "77838915880404", devOnly: true },

	cee: { group: "cats", icon: "111950662534833" },
	drool: { group: "cats", icon: "111505314293469" },
	gloopy: { group: "cats", icon: "100543309715070" },
	peak: { group: "cats", icon: "103831079513743" },
	wajaja: { group: "cats", icon: "81290646994154" },

	bob: { group: "faces", icon: "115392966285887" },
	clueless: { group: "faces", icon: "114607091730350" },
	dang: { group: "faces", icon: "101805898070715" },
	durr: { group: "faces", icon: "84028111831214" },
	mad: { group: "faces", icon: "78596648543730" },
	mass_gaming: { group: "faces", icon: "91748439154411" },
	nails: { group: "faces", icon: "127848500608112" },
	xoom: { group: "faces", icon: "84843465220387" },

	flowerptp: { group: "ptp", icon: "131442568291599" },
	ptp: {
		group: "ptp",
		icon: "72104882766716",
		variants: ["redptp", "orangeptp", "yellowptp", "greenptp", "cyanptp", "blueptp", "purpleptp"],
	},
	redptp: { group: "ptp", icon: "125167962433802" },
	orangeptp: { group: "ptp", icon: "132389172761835" },
	yellowptp: { group: "ptp", icon: "100518761445907" },
	greenptp: { group: "ptp", icon: "96992389635901" },
	cyanptp: { group: "ptp", icon: "72390184309642" },
	blueptp: { group: "ptp", icon: "139818885545820" },
	purpleptp: { group: "ptp", icon: "120416459786489" },

	ibm: { group: "signs", icon: "71437852782005" },
	luau: { group: "signs", icon: "81957196071605" },
	mux: { group: "signs", icon: "111399173664653" },
	ue: { group: "signs", icon: "86716823764445" },
};

/** The ids in the menu: by group and then by id, both alphabetically. Variants are left to the emoji they belong to */
export function emojiMenu(byDev: boolean): readonly string[] {
	const variants = new Set<string>();
	for (const [, emoji] of pairs(EmojiList)) {
		for (const id of emoji.variants ?? []) variants.add(id);
	}

	const ids: string[] = [];
	for (const [id, { devOnly }] of pairs(EmojiList)) {
		if (!variants.has(id as string) && (byDev || !devOnly)) ids.push(id as string);
	}
	return ids.sort((a, b) => {
		const [left, right] = [EmojiList[a]!.group, EmojiList[b]!.group];
		return left === right ? a < b : left < right;
	});
}
