import { Players, RunService } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { t } from "engine/shared/t";
import { catalogueGenres, CustomRemotes } from "shared/Remotes";
import { Serializer } from "shared/Serializer";
import type { CatalogueBuild, CatalogueGenre, CatalogueSearch } from "shared/Remotes";

const pageSize = 24;

const searchType = t.intersection(
	t.interface({
		query: t.string,
		sort: t.union(t.const("Newest"), t.const("Popular")),
		page: t.numberWithBounds(0, 1000, 1),
	}),
	t.partial({
		mine: t.boolean,
		creator: t.string,
		genres: t.array(t.string).as<CatalogueGenre[]>(),
		minBlocks: t.number,
		maxBlocks: t.number,
	}),
);

// fixme: stands in for the backend's list, to have something to show in Studio
const makeUpBuilds = (player: Player): readonly CatalogueBuild[] => {
	const names = [
		"Cargo Plane",
		"Race Car",
		"Submarine",
		"Walking Robot",
		"Moon Lander",
		"Tank",
		"Ferris Wheel",
		"Train",
	];
	const authors = ["Builder", "Tinkerer", "Pilot", "Engineer"];
	const random = new Random(1);
	const builds: CatalogueBuild[] = [];
	for (let i = 0; i < 90; i++) {
		const mine = i % 15 === 0;
		const blocks = math.floor(10 ** random.NextNumber(1.3, 3.9));
		builds.push({
			number: tostring(random.NextInteger(10_000_000, 99_999_999)),
			name: `${names[random.NextInteger(0, names.size() - 1)]} ${random.NextInteger(1, 9)}`,
			description: i % 4 === 0 ? "" : "Made-up build. Hold W to go, and press F to drop the cargo.",
			color: Serializer.Color3Serializer.serialize(Color3.fromHSV(random.NextNumber(), 0.6, 1)),
			author: mine
				? { id: player.UserId, name: player.Name }
				: { id: i + 1, name: authors[random.NextInteger(0, authors.size() - 1)] },
			blocks,
			size: blocks * random.NextInteger(150, 400),
			genres: catalogueGenres.filter(() => random.NextNumber() < 0.25),
			loads: math.floor(10 ** random.NextNumber(0, 4)),
			publishedAt: DateTime.now().UnixTimestamp - random.NextInteger(0, 90 * 86400),
		});
	}
	return builds;
};

/** The builds players publish for everyone to load */
@injectable
export class CatalogueController extends HostedService {
	constructor() {
		super();

		const builds = new Map<Player, readonly CatalogueBuild[]>();
		this.event.subscribe(Players.PlayerRemoving, (player) => builds.delete(player));
		this.event.subscribeRegistration(() =>
			CustomRemotes.catalogue.search.subscribe((player, search) => {
				if (!t.typeCheck(search, searchType)) return { success: false, message: "Invalid search" };
				if (!RunService.IsStudio()) return { success: false, message: "Creations are not available yet" };

				const found = this.find(
					player,
					builds.getOrSet(player, () => makeUpBuilds(player)),
					search,
				);
				const start = search.page * pageSize;
				return {
					success: true,
					builds: found.filter((_, i) => i >= start && i < start + pageSize),
					more: found.size() > start + pageSize,
				};
			}),
		);
	}

	private find(
		player: Player,
		builds: readonly CatalogueBuild[],
		search: CatalogueSearch,
	): readonly CatalogueBuild[] {
		const { query, sort, mine, creator = "", genres = [], minBlocks = 0, maxBlocks = math.huge } = search;
		const has = (text: string, part: string) => text.lower().find(part.lower(), 1, true)[0] !== undefined;

		return builds
			.filter(
				({ name, author, blocks, genres: own }) =>
					(!mine || author.id === player.UserId) &&
					(has(name, query) || has(author.name, query)) &&
					has(author.name, creator) &&
					genres.all((genre) => own.includes(genre)) &&
					blocks >= minBlocks &&
					blocks <= maxBlocks,
			)
			.sort((a, b) => (sort === "Popular" ? a.loads > b.loads : a.publishedAt > b.publishedAt));
	}
}
