export type Rule = {
	readonly header: string;
	readonly text: string;
};

/** Shown in this order, numbered from 1 */
export const rules = [
	{
		header: "Do not harass or bully other players",
		text: "Like flinging, blowing them up without a mutual PVP agreement, 1d softban",
	},
	{
		header: "Do not lag servers",
		text: "Excessive amounts of TNT, Mechanical blocks, 1d softban",
	},
	{
		header: "No inappropriate builds",
		text: "Assets unsafe for the roblox platform will result in swift action",
	},
	{
		header: "No recreation of tragedies",
		text: "3 day hard ban, it's not funny",
	},
	{
		header: "Do not exploit or cheat",
		text: "No modified clients, injected tools, or autobuild: Permanent Ban",
	},
] satisfies readonly Rule[];
