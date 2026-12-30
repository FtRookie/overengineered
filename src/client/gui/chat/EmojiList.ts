export type Emoji = {
	/** Image id, not the id of a decal */
	readonly icon: string;
	/** Emojis picked by holding this one down, in that order, in place of being in the menu themselves */
	readonly variants?: readonly string[];
};

/**
 * What `:id:` in a chat message is drawn as, by its id in lowercase. Fixed, so a player can never put an asset of their
 * own on another screen
 */
export const EmojiList: { readonly [id in string]?: Emoji } = {
	cee: { icon: "111950662534833" },
	clueless: { icon: "114607091730350" },
	drool: { icon: "111505314293469" },
	durr: { icon: "84028111831214" },
	flowerptp: { icon: "131442568291599" },
	mux: { icon: "111399173664653" },
	nails: { icon: "127848500608112" },
	ptp: {
		icon: "72104882766716",
		variants: ["redptp", "orangeptp", "yellowptp", "greenptp", "cyanptp", "blueptp", "purpleptp"],
	},
	redptp: { icon: "125167962433802" },
	orangeptp: { icon: "132389172761835" },
	yellowptp: { icon: "100518761445907" },
	greenptp: { icon: "96992389635901" },
	cyanptp: { icon: "72390184309642" },
	blueptp: { icon: "139818885545820" },
	purpleptp: { icon: "120416459786489" },
	ue: { icon: "86716823764445" },
};
