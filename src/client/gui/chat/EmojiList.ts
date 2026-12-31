export type Emoji = {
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
	bob: { icon: "115392966285887" },
	cee: { icon: "111950662534833" },
	clueless: { icon: "114607091730350" },
	drool: { icon: "111505314293469" },
	durr: { icon: "84028111831214" },
	flowerptp: { icon: "131442568291599" },
	gloopy: { icon: "100543309715070" },
	ibm: { icon: "71437852782005" },
	luau: { icon: "81957196071605" },
	mad: { icon: "78596648543730" },
	mass_gaming: { icon: "91748439154411" },
	mux: { icon: "111399173664653" },
	nails: { icon: "127848500608112" },
	peak: { icon: "103831079513743" },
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
	wajaja: { icon: "81290646994154" },
	xoom: { icon: "84843465220387" },

	angry: { icon: "86540679394619", devOnly: true },
	bungs_up: { icon: "103883330694054", devOnly: true },
	earless: { icon: "125726891647476", devOnly: true },
	flat: { icon: "71143960547062", devOnly: true },
	judgment: { icon: "132283309070107", devOnly: true },
	thinker: { icon: "77838915880404", devOnly: true },
};
