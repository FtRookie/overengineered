export type Rule = {
	readonly header: string;
	readonly text: string;
};

/** Shown in this order, numbered from 1 */
export const rules: readonly Rule[] = [
	{ header: "Do not harass other players", text: "Dont be stinky" },
	{ header: "Do not exploit or cheat", text: "No modified clients, scripts or abusing bugs" },
];
