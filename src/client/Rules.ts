export type Rule = {
	readonly Header: string;
	readonly Content: readonly string[];
};

// fixme: placeholder text until the real rules are written
export const rules: readonly Rule[] = [
	{
		Header: "Be respectful",
		Content: ["- No harassment, slurs or hate speech"],
	},
	{
		Header: "Play fair",
		Content: ["- No exploits or cheating"],
	},
];
