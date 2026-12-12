/** How much a build looks like a lag machine; the bot's /detect lag and its lag machine alert read it from the game */
export type LagScore = {
	readonly score: number;
	readonly kind: string;
	readonly count: number;
	readonly kinds: number;
};

export namespace LagScore {
	/** On 2026-12-08 every confirmed lag machine scored 95 or more, and 576 normal saves 40 or less */
	export const flagAt = 50;

	/** The heaviest kind's count times its `lagWeight`, over how many kinds the build has; 0 when nothing is weighted */
	export function of(ids: readonly string[], blockList: BlockList): LagScore {
		const counts = new Map<string, number>();
		for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);

		let kind = "";
		let count = 0;
		let heaviest = 0;
		for (const [id, n] of counts) {
			const weighed = n * (blockList.blocks[id as BlockId]?.lagWeight ?? 0);
			if (weighed < heaviest || weighed === 0) continue;
			if (weighed === heaviest && n <= count) continue;

			kind = id;
			count = n;
			heaviest = weighed;
		}

		const kinds = counts.size();
		return { score: kinds > 0 ? heaviest / kinds : 0, kind, count, kinds };
	}
}
