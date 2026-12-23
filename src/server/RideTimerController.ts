import { DataStoreService, Players, UserService, Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { ArgsSignal } from "engine/shared/event/Signal";
import { Instances } from "engine/shared/fixes/Instances";
import { KeyedLock } from "engine/shared/fixes/Lock";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { BlockManager } from "shared/building/BlockManager";
import { Courses } from "shared/Courses";
import { getTriggerList } from "shared/CourseTriggers";
import { CustomRemotes } from "shared/Remotes";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { SharedPlots } from "shared/building/SharedPlots";
import type { CourseDefinition } from "shared/Courses";
import type { RideTimerBoard } from "shared/Remotes";

/** A board template's rows are a twentieth of its list each, so twenty fill it */
const BOARD_SIZE = 20;
/** How long a course's board is reused before it is read again; each read is one GetSortedAsync */
const BOARD_SECONDS = 60;
/**
 * A marker touched again this soon after it counted is the same pass through it: every body part touches it as the
 * character passes through
 */
const SAME_PASS_SECONDS = 3;
const DEFAULT_CUT_PENALTY = 5;
const DEFAULT_BOUNDS_RADIUS = 300;
/** How long a run may stay out of bounds before it is cancelled */
const OUT_OF_BOUNDS_SECONDS = 10;
/** How often the runners' positions are checked against the bounds */
const BOUNDS_CHECK_SECONDS = 0.2;

type Course = {
	readonly name: string;
	/** The folder in `Workspace.Triggers` the markers are in; a reversible folder holds two courses */
	readonly folder: string;
	/** Run from the folder's last marker to `trigger00` */
	readonly reversed: boolean;
	readonly markers: number;
	/** Each marker's position, in order */
	readonly points: readonly Vector3[];
	/** Further than this from every line between the markers is out of bounds */
	readonly boundsRadius: number;
	readonly laps: number;
	/** Seconds added per marker skipped */
	readonly cutPenalty: number;
	/** More cuts than this void the run; undefined for no limit */
	readonly maxCuts: number | undefined;
};
/** A course's leaderboard for one category: builds with a thrust block, or without */
type Ladder = {
	readonly course: Course;
	readonly boosted: boolean;
	/** Each player's best time in milliseconds, keyed `User_<UserId>`; undefined where data stores are unavailable */
	readonly store: OrderedDataStore | undefined;
	/** Each player's best on this server, by user id: what the board shows when the store cannot be read */
	readonly serverBests: Map<number, { readonly name: string; readonly ms: number }>;
};
type Run = {
	readonly course: Course;
	/** The category the build was in as it crossed the first marker */
	readonly ladder: Ladder;
	readonly startedAt: number;
	next: number;
	lap: number;
	/** When the first marker last started the run or a lap */
	passedFirstAt: number;
	cuts: number;
	/** Seconds the cuts add to the time */
	penalty: number;
	/** The penalty parts already counted against this run, each only once */
	readonly penaltiesHit: Set<BasePart>;
	/** When the runner last went out of bounds; undefined while in bounds */
	outSince: number | undefined;
};
type Board = Omit<RideTimerBoard, "own">;

const keyOf = (userId: number) => `User_${userId}`;

const distanceToSegment = (at: Vector3, a: Vector3, b: Vector3) => {
	const ab = b.sub(a);
	const lengthSquared = ab.Dot(ab);
	const t = lengthSquared === 0 ? 0 : math.clamp(at.sub(a).Dot(ab) / lengthSquared, 0, 1);
	return at.sub(a.add(ab.mul(t))).Magnitude;
};

/**
 * Fills the board part's list from its row named `Template`, which holds `Position`, `Player` and `Time` labels; the
 * template is hidden and each entry is a copy of it. Undefined when the part has no template
 */
const boardFiller = (part: BasePart) => {
	const template = part.FindFirstChild("Template", true);
	const list = template?.Parent;
	if (!template?.IsA("GuiObject") || !list) return;

	template.Visible = false;
	let rows: GuiObject[] = [];
	const addRow = (rank: number, position: string, player: string, time: string) => {
		const row = template.Clone();
		row.Name = `Row${rank}`;
		row.LayoutOrder = rank;
		row.Visible = true;
		for (const [name, text] of [
			["Position", position],
			["Player", player],
			["Time", time],
		] as const) {
			const label = row.FindFirstChild(name);
			if (label?.IsA("TextLabel")) label.Text = text;
		}
		row.Parent = list;
		rows.push(row);
	};

	return (board: Board) => {
		for (const row of rows) row.Destroy();
		rows = [];
		if (board.unavailable && board.entries.isEmpty()) addRow(1, "", "No times on this server yet", "");
		board.entries.forEach((entry, i) =>
			addRow(i + 1, tostring(i + 1), entry.name, Strings.stopwatchTime(entry.ms / 1000)),
		);
	};
};

/** Within the course's radius of a line between two consecutive markers, or of the line back to the first on a lap course */
const inBounds = ({ points, boundsRadius, laps }: Course, at: Vector3) => {
	const last = points.size() - 1;
	for (let i = 1; i <= last; i++) {
		if (distanceToSegment(at, points[i - 1], points[i]) <= boundsRadius) return true;
	}
	return laps > 1 && distanceToSegment(at, points[last], points[0]) <= boundsRadius;
};

/**
 * Times runs on the courses in {@link Courses}: a run starts at the course's first marker and finishes at its last.
 *
 * A corner cut is a touch of a part named `penalty<n>` in the course's folder, which adds n seconds the first time in a
 * run and nothing after, or a marker skipped, or a lap line crossed before the lap's last marker, each adding the
 * course's cut penalty. More cuts than its limit void the run. Only runs without cuts are kept, across servers, in an
 * ordered data store per course and category: boosted when the build has a thrust block (Movement › Propulsion) as it
 * crosses the first marker, unboosted otherwise.
 *
 * A run further than the course's bounds radius from the course line for 10 seconds straight is cancelled. The boards
 * a course names fill their `Template` row's copies with that category's best times, under a header from its title
 */
@injectable
export class RideTimerController extends HostedService {
	private readonly _finished = new ArgsSignal<[player: Player, course: string, ms: number, cuts: number]>();
	/** A run reached its last marker; `ms` includes the penalties for its `cuts` */
	readonly finished = this._finished.asReadonly();

	constructor(@inject playModes: PlayModeController, @inject plots: SharedPlots, @inject blockList: BlockList) {
		super();

		const folder = Workspace.FindFirstChild("Triggers");
		if (!folder) return;
		const boardFolder = Instances.findChild(Workspace, "Map", "Unloadables", "Leaderboards");

		const runs = new Map<Player, Run>();
		/** Each player's last finished run, by when it finished */
		const finishes = new Map<Player, { readonly course: Course; readonly at: number }>();
		const bests = new Map<Player, Map<Ladder, number | false>>();
		const boards = new Map<Ladder, { readonly board: Board; readonly at: number }>();
		const boardLock = new KeyedLock<Ladder>();
		const ladders = new Map<Course, { readonly boosted: Ladder; readonly unboosted: Ladder }>();

		/** Whether the player's build has a thrust block: anything in Movement › Propulsion */
		const isBoosted = (player: Player) =>
			(plots.tryGetPlotByOwnerID(player.UserId)?.getBlocks() ?? []).some((block) => {
				const category = blockList.blocks[BlockManager.manager.id.get(block)]?.category;
				return category?.[0] === "Movement" && category[1] === "Propulsion";
			});
		const names = new Map<number, string>();

		const readBoard = (ladder: Ladder): Board =>
			boardLock.execute(ladder, () => {
				const cached = boards.get(ladder);
				if (cached && os.clock() - cached.at < BOARD_SECONDS) return cached.board;

				const { course, boosted, store } = ladder;
				const [ok, page] = pcall(() => store?.GetSortedAsync(true, BOARD_SIZE).GetCurrentPage());
				const kept: { readonly name: string; readonly ms: number }[] = [];
				for (const [, best] of ladder.serverBests) kept.push(best);
				kept.sort((a, b) => a.ms < b.ms);
				let board: Board = {
					course: course.name,
					boosted,
					entries: kept.filter((_, i) => i < BOARD_SIZE),
					unavailable: true,
				};
				if (ok && page) {
					const ids: number[] = [];
					const times: number[] = [];
					for (const entry of page) {
						const [id] = entry.key.match("^User_(%d+)$");
						const userId = tonumber(id);
						if (userId === undefined || !typeIs(entry.value, "number")) continue;

						ids.push(userId);
						times.push(entry.value);
					}

					const unnamed = ids.filter((id) => !names.has(id));
					if (unnamed.size() > 0) {
						const [named, infos] = pcall(() => UserService.GetUserInfosByUserIdsAsync(unnamed));
						if (named) for (const info of infos) names.set(info.Id, info.Username);
					}

					board = {
						course: course.name,
						boosted,
						entries: ids.map((id, i) => ({ name: names.get(id) ?? `#${id}`, ms: times[i] })),
					};
				}

				boards.set(ladder, { board, at: os.clock() });
				return board;
			});

		const ownBest = (player: Player, ladder: Ladder): number | undefined => {
			const known = bests.get(player)?.get(ladder);
			if (known !== undefined) return known === false ? undefined : known;

			const store = ladder.store;
			const [ok, value] = pcall(() => store?.GetAsync(keyOf(player.UserId)));
			if (player.Parent !== Players) return;
			if (!ok || !store) return ladder.serverBests.get(player.UserId)?.ms;

			const best = typeIs(value, "number") ? value : undefined;
			bests.getOrSet(player, () => new Map()).set(ladder, best ?? false);
			return best;
		};

		const sendBoard = (player: Player, ladder: Ladder) =>
			task.spawn(() => {
				const board = readBoard(ladder);
				if (player.Parent !== Players) return;

				const own = ownBest(player, ladder);
				if (player.Parent !== Players) return;

				CustomRemotes.rideTimer.board.send(player, { ...board, own });
			});

		/** The board parts placed for each course in the leaderboards folder, by what fills in a column */
		const physicalBoards = new Map<Course, ((board: Board) => void)[]>();
		const refreshBoard = (ladder: Ladder) => {
			const draws = physicalBoards.get(ladder.course);
			if (!draws) return;

			task.spawn(() => {
				const board = readBoard(ladder);
				for (const draw of draws) draw(board);
			});
		};

		const record = (player: Player, ladder: Ladder, ms: number) =>
			task.spawn(() => {
				const kept = ladder.serverBests.get(player.UserId);
				const serverBest = !kept || ms < kept.ms;
				if (serverBest) ladder.serverBests.set(player.UserId, { name: player.Name, ms });

				const store = ladder.store;
				// undefined leaves a faster stored time as it is
				const [ok] = pcall(() =>
					store?.UpdateAsync(keyOf(player.UserId), (old) =>
						old !== undefined && old <= ms ? undefined : ms,
					),
				);
				if (player.Parent !== Players) return;
				if (ok && store) {
					const own = bests.getOrSet(player, () => new Map());
					const known = own.get(ladder);
					if (!typeIs(known, "number") || ms < known) {
						own.set(ladder, ms);
						boards.delete(ladder);
						refreshBoard(ladder);
					}
				} else if (serverBest) {
					// the board falls back on this server's times
					boards.delete(ladder);
					refreshBoard(ladder);
				}

				sendBoard(player, ladder);
			});

		const sendRun = (player: Player, run: Run) =>
			CustomRemotes.rideTimer.run.send(player, {
				course: run.course.name,
				folder: run.course.folder,
				reversed: run.course.reversed,
				startedAt: run.startedAt,
				lap: run.lap,
				laps: run.course.laps,
				next: run.next,
				cuts: run.cuts,
				penalty: run.penalty,
				boosted: run.ladder.boosted,
			});

		/** False when the cuts voided the run; the caller sends the run otherwise */
		const addCuts = (player: Player, run: Run, count: number, seconds: number): boolean => {
			run.cuts += count;
			run.penalty += seconds;
			const max = run.course.maxCuts;
			if (max === undefined || run.cuts <= max) return true;

			runs.delete(player);
			CustomRemotes.rideTimer.voided.send(player, {
				course: run.course.name,
				reason: "cuts",
				cuts: run.cuts,
				max,
			});
			return false;
		};

		let checkingBounds = false;
		const checkBounds = () => {
			if (checkingBounds) return;

			checkingBounds = true;
			task.spawn(() => {
				while (runs.size() > 0 && !this.isDestroyed()) {
					task.wait(BOUNDS_CHECK_SECONDS);
					const now = Workspace.GetServerTimeNow();
					for (const [player, run] of runs) {
						const root = player.Character?.FindFirstChild("HumanoidRootPart");
						if (!root?.IsA("BasePart")) continue;

						const course = run.course.name;
						if (inBounds(run.course, root.Position)) {
							if (run.outSince === undefined) continue;

							run.outSince = undefined;
							CustomRemotes.rideTimer.bounds.send(player, { course });
							continue;
						}

						if (run.outSince === undefined) {
							run.outSince = now;
							CustomRemotes.rideTimer.bounds.send(player, {
								course,
								cancelsAt: now + OUT_OF_BOUNDS_SECONDS,
							});
							continue;
						}
						if (now - run.outSince < OUT_OF_BOUNDS_SECONDS) continue;

						runs.delete(player);
						CustomRemotes.rideTimer.voided.send(player, {
							course,
							reason: "bounds",
							seconds: OUT_OF_BOUNDS_SECONDS,
						});
					}
				}
				checkingBounds = false;
			});
		};

		const startLap = (run: Run, now: number) => {
			run.lap++;
			run.next = 1;
			run.passedFirstAt = now;
		};

		/** The run reached `index`, the next marker or a later one; the ones between are cut */
		const advance = (player: Player, run: Run, index: number, now: number) => {
			const course = run.course;
			const missed = index - run.next;
			run.next = index + 1;
			if (missed > 0 && !addCuts(player, run, missed, missed * course.cutPenalty)) return;
			if (run.next >= course.markers && run.lap < course.laps) run.next = 0;
			if (run.next < course.markers) {
				sendRun(player, run);
				return;
			}

			runs.delete(player);
			finishes.set(player, { course, at: now });
			const elapsed = now - run.startedAt + run.penalty;
			const ms = math.floor(elapsed * 1000 + 0.5);
			CustomRemotes.rideTimer.finished.send(player, { course: course.name, ms, cuts: run.cuts });
			this._finished.Fire(player, course.name, ms, run.cuts);
			if (run.cuts === 0) record(player, run.ladder, ms);
			else sendBoard(player, run.ladder);
		};

		const hit = (player: Player, course: Course, index: number) => {
			const now = Workspace.GetServerTimeNow();
			const run = runs.get(player);
			const onCourse = run?.course === course ? run : undefined;

			if (index === 0) {
				if (onCourse && onCourse.next === 0) {
					startLap(onCourse, now);
					sendRun(player, onCourse);
					return;
				}
				if (onCourse && onCourse.next === 1 && now - onCourse.passedFirstAt < SAME_PASS_SECONDS) return;
				if (onCourse && onCourse.next > 1 && onCourse.lap < course.laps) {
					const missed = course.markers - onCourse.next;
					startLap(onCourse, now);
					if (addCuts(player, onCourse, missed, missed * course.cutPenalty)) sendRun(player, onCourse);
					return;
				}

				// on a reversible course this marker is also the other direction's last, and the pass ends that run
				if (run && run.course.folder === course.folder) return;
				const finished = finishes.get(player);
				if (
					finished &&
					finished.course !== course &&
					finished.course.folder === course.folder &&
					now - finished.at < SAME_PASS_SECONDS
				) {
					return;
				}

				const pair = ladders.get(course)!;
				const started: Run = {
					course,
					ladder: isBoosted(player) ? pair.boosted : pair.unboosted,
					startedAt: now,
					next: 1,
					lap: 1,
					passedFirstAt: now,
					cuts: 0,
					penalty: 0,
					penaltiesHit: new Set(),
					outSince: undefined,
				};
				runs.set(player, started);
				sendRun(player, started);
				sendBoard(player, started.ladder);
				checkBounds();
				return;
			}

			if (!onCourse) return;
			if (onCourse.next === 0) {
				// the rest of the pass through the last marker, which ended the lap
				if (index === course.markers - 1) return;

				// the lap line was skipped: the next lap starts here, with the line and the markers before this one cut
				onCourse.lap++;
				onCourse.passedFirstAt = now;
			} else if (index < onCourse.next) {
				return;
			}

			advance(player, onCourse, index, now);
		};

		const cutTouched = (player: Player, course: Course, part: BasePart, seconds: number) => {
			const run = runs.get(player);
			if (!run || run.course !== course) return;

			if (run.penaltiesHit.has(part)) return;

			run.penaltiesHit.add(part);
			if (addCuts(player, run, 1, seconds)) sendRun(player, run);
		};

		const playerTouching = (part: BasePart): Player | undefined => {
			const character = part.Parent;
			const player = character && Players.GetPlayerFromCharacter(character);
			if (!player || playModes.getPlayerMode(player) !== "ride") return;
			return player;
		};

		const register = (name: string, definition: CourseDefinition) => {
			const group = folder.FindFirstChild(definition.folder);
			const inOrder = getTriggerList(definition.folder);
			if (!group || !inOrder || inOrder.size() < 2) return;

			const reversed = definition.reversed === true;
			const markers = reversed ? inOrder.map((_, i) => inOrder[inOrder.size() - 1 - i]) : inOrder;
			const course: Course = {
				name,
				folder: definition.folder,
				reversed,
				markers: markers.size(),
				points: markers.map((marker) => marker.Position),
				boundsRadius: math.max(0, definition.boundsRadius ?? DEFAULT_BOUNDS_RADIUS),
				laps: math.max(1, math.floor(definition.laps ?? 1)),
				cutPenalty: math.max(0, definition.cutPenalty ?? DEFAULT_CUT_PENALTY),
				maxCuts: definition.maxCuts !== undefined ? math.max(0, math.floor(definition.maxCuts)) : undefined,
			};
			const ladderFor = (boosted: boolean): Ladder => {
				const [ok, store] = pcall(() =>
					DataStoreService.GetOrderedDataStore(`RideTimes_${name}_${boosted ? "Boosted" : "Unboosted"}`),
				);
				return { course, boosted, store: ok ? store : undefined, serverBests: new Map() };
			};
			ladders.set(course, { boosted: ladderFor(true), unboosted: ladderFor(false) });

			const draws: ((board: Board) => void)[] = [];
			for (const [boosted, boardName, category] of [
				[true, definition.boards?.boosted, " - Boosted"],
				[false, definition.boards?.unboosted, " - Unboosted"],
				[true, definition.board, ""],
			] as const) {
				const boardPart = boardName !== undefined ? boardFolder?.FindFirstChild(boardName) : undefined;
				const fill = boardPart?.IsA("BasePart") ? boardFiller(boardPart) : undefined;
				if (!boardPart || !fill) continue;

				const header = boardPart.FindFirstChild("Header", true);
				if (header?.IsA("TextLabel")) {
					header.Text = `Global ${definition.title}${category}`;
				}
				draws.push((board) => {
					if (board.boosted === boosted) fill(board);
				});
			}
			if (draws.size() > 0) physicalBoards.set(course, draws);

			markers.forEach((marker, index) => {
				this.event.subscribe(marker.Touched, (part) => {
					const player = playerTouching(part);
					if (player) hit(player, course, index);
				});
			});

			// corner cuts sit among the triggers, each named for the seconds it adds: penalty5
			for (const cut of group.GetChildren()) {
				const [match] = cut.Name.match("^penalty(%d+%.?%d*)$");
				const seconds = tonumber(match);
				if (!cut.IsA("BasePart") || seconds === undefined) continue;

				this.event.subscribe(cut.Touched, (part) => {
					const player = playerTouching(part);
					if (player) cutTouched(player, course, cut, seconds);
				});
			}
		};

		for (const [name, definition] of pairs(Courses as { readonly [name: string]: CourseDefinition })) {
			register(name as string, definition);
		}

		if (physicalBoards.size() > 0) {
			const each = (func: (ladder: Ladder) => void) => {
				for (const [course] of physicalBoards) {
					const pair = ladders.get(course)!;
					func(pair.unboosted);
					func(pair.boosted);
				}
			};
			each(refreshBoard);
			// records set on other servers
			this.event.loop(BOARD_SECONDS, () =>
				each((ladder) => {
					boards.delete(ladder);
					refreshBoard(ladder);
				}),
			);
		}

		this.event.subscribe(playModes.playerModeChanged, (player, mode) => {
			if (mode === "ride" || !runs.has(player)) return;

			runs.delete(player);
			CustomRemotes.rideTimer.cancelled.send(player);
		});
		this.event.subscribe(Players.PlayerRemoving, (player) => {
			runs.delete(player);
			finishes.delete(player);
			bests.delete(player);
		});
	}
}
