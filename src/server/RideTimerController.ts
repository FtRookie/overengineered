import { DataStoreService, MessagingService, Players, RunService, UserService, Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { ArgsSignal } from "engine/shared/event/Signal";
import { Instances } from "engine/shared/fixes/Instances";
import { JSON } from "engine/shared/fixes/Json";
import { KeyedLock } from "engine/shared/fixes/Lock";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { t } from "engine/shared/t";
import { Kafka } from "server/kafka/Kafka";
import { VehicleSeatBlock } from "shared/blocks/blocks/VehicleSeatBlock";
import { BlockManager } from "shared/building/BlockManager";
import { Courses } from "shared/Courses";
import { getTriggerList } from "shared/CourseTriggers";
import { CustomRemotes } from "shared/Remotes";
import type { AnnouncementController } from "server/AnnouncementController";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { SharedPlots } from "shared/building/SharedPlots";
import type { CourseDefinition, CourseName } from "shared/Courses";
import type { RideTimerBoard } from "shared/Remotes";

/** A board template's rows are a twentieth of its list each, so twenty fill it */
const BOARD_SIZE = 20;
/** Rows in view at once: a template's list is twice as tall as its window */
const BOARD_ROWS_IN_VIEW = 10;
/** A new best time at this place or better is announced in the server's chat */
const ANNOUNCED_PLACES = 10;
/**
 * One board is read again this often, in turn. A server may call GetSortedAsync 5 times a minute plus 2 per player
 * (Creator Docs, data store limits), so 4 a minute fits a lone player; new records do not wait for it, see
 * {@link RECORD_TOPIC}
 */
const REREAD_SECONDS = 15;
/** A read keeps the times set this recently even when its list lacks them */
const FRESH_SECONDS = 60;
/** A new record, sent to every other server for its boards */
const RECORD_TOPIC = "riderecord";
const recordMessage = t.interface({
	course: t.string,
	boosted: t.boolean,
	userId: t.number,
	name: t.string,
	ms: t.number,
	jobId: t.string,
	week: t.number,
});
type RecordMessage = t.Infer<typeof recordMessage>;
const lostMessage = t.interface({ startedAt: t.number, seconds: t.number });
/**
 * A marker touched again this soon after it counted is the same pass through it: every body part touches it as the
 * character passes through
 */
const SAME_PASS_SECONDS = 3;
const DEFAULT_CUT_PENALTY = 5;
const DEFAULT_BOUNDS_RADIUS = 300;
/** A clean run this close to the course's teleported time is reported */
const TELEPORT_MARGIN_SECONDS = 5;
/** A clean run whose client reported more than this share of it as lost to slow physics is reported */
const SUSPECT_LOST_SHARE = 0.25;
/** How long a run may stay out of bounds before it is cancelled */
const OUT_OF_BOUNDS_SECONDS = 10;
/** How often the runners' positions are checked against the bounds */
const BOUNDS_CHECK_SECONDS = 0.2;

const WEEK_SECONDS = 7 * 24 * 60 * 60;
/** Weeks since Monday 5 January 1970: every server moves to the next at the same moment, Monday 00:00 UTC */
const currentWeek = () => math.floor((Workspace.GetServerTimeNow() - 4 * 24 * 60 * 60) / WEEK_SECONDS);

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
	/** A clean run under this many seconds is reported for review, and still counts */
	readonly suspectSeconds: number;
};
type BoardTime = { readonly name: string; readonly ms: number; readonly at: number };
/** A course's leaderboard for one category, builds with a thrust block or without, over one week */
type Ladder = {
	readonly course: Course;
	readonly boosted: boolean;
	/** The week shown, see {@link currentWeek}; a new one starts the ladder empty with its own store */
	week: number;
	/** Each player's best time in milliseconds, keyed `User_<UserId>`; undefined where data stores are unavailable */
	store: OrderedDataStore | undefined;
	/** The best times known here, by user id: this server's own until `loaded` */
	times: Map<number, BoardTime>;
	/** The store has been read */
	loaded: boolean;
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
	/** Seconds the runner's physics fell behind real time, which the time leaves out; reported by their client */
	lost: number;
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
		if (board.entries.isEmpty()) {
			addRow(1, "", board.unavailable ? "No times on this server yet" : "No times yet", "");
		}
		board.entries.forEach((entry, i) =>
			addRow(i + 1, tostring(i + 1), entry.name, Strings.stopwatchTime(entry.ms / 1000)),
		);
		// zooming with the mouse wheel over a board scrolls it, which hid a short list above the window
		if (list.IsA("ScrollingFrame")) list.ScrollingEnabled = rows.size() > BOARD_ROWS_IN_VIEW;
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
 * ordered data store per course, category and week, so the boards start empty every Monday 00:00 UTC: boosted when the
 * build has a thrust block (Movement › Propulsion) or one marked `boosted` as it crosses the first marker, unboosted
 * otherwise.
 *
 * The time is that of the runner's physics: a client simulates at most 1/15 s a frame, so below 15 frames a second its
 * build moves in slow motion, and the seconds it falls behind are left out.
 *
 * Markers and corner cuts count only for a player in the Driver seat of their own build.
 *
 * A run further than the course's bounds radius from the course line for 10 seconds straight is cancelled. The boards
 * a course names fill their `Template` row's copies with that category's best times, under a header from its title
 */
@injectable
export class RideTimerController extends HostedService {
	private readonly _finished = new ArgsSignal<[player: Player, course: string, ms: number, cuts: number]>();
	/** A run reached its last marker; `ms` includes the penalties for its `cuts` */
	readonly finished = this._finished.asReadonly();

	constructor(
		@inject playModes: PlayModeController,
		@inject plots: SharedPlots,
		@inject blockList: BlockList,
		@inject announcements: AnnouncementController,
	) {
		super();

		const folder = Workspace.FindFirstChild("Triggers");
		if (!folder) return;
		const boardFolder = Instances.findChild(Workspace, "Map", "Unloadables", "Leaderboards");

		const runs = new Map<Player, Run>();
		/** Each player's last finished run, by when it finished */
		const finishes = new Map<Player, { readonly course: Course; readonly at: number }>();
		const bests = new Map<Player, Map<Ladder, number | false>>();
		const boardLock = new KeyedLock<Ladder>();
		const ladders = new Map<Course, { readonly boosted: Ladder; readonly unboosted: Ladder }>();

		/** Whether the player's build has a thrust block, anything in Movement › Propulsion, or one marked `boosted` */
		const isBoosted = (player: Player) =>
			(plots.tryGetPlotByOwnerID(player.UserId)?.getBlocks() ?? []).some((block) => {
				const definition = blockList.blocks[BlockManager.manager.id.get(block)];
				const category = definition?.category;
				return definition?.boosted || (category?.[0] === "Movement" && category[1] === "Propulsion");
			});
		const names = new Map<number, string>();

		const boardOf = ({ course, boosted, times, loaded }: Ladder): Board => {
			const entries: BoardTime[] = [];
			for (const [, entry] of times) entries.push(entry);
			entries.sort((a, b) => a.ms < b.ms);
			return {
				course: course.name,
				boosted,
				entries: entries.filter((_, i) => i < BOARD_SIZE).map(({ name, ms }) => ({ name, ms })),
				unavailable: loaded ? undefined : true,
			};
		};

		/** The parts in the leaderboards folder that show each ladder, by what fills them in */
		const physicalBoards = new Map<Ladder, ((board: Board) => void)[]>();
		const drawBoard = (ladder: Ladder) => {
			const draws = physicalBoards.get(ladder);
			if (!draws) return;

			const board = boardOf(ladder);
			for (const draw of draws) draw(board);
		};

		const storeOf = ({ name }: Course, boosted: boolean, week: number): OrderedDataStore | undefined => {
			const [ok, store] = pcall(() =>
				DataStoreService.GetOrderedDataStore(`RideTimes_${name}_${boosted ? "Boosted" : "Unboosted"}_W${week}`),
			);
			return ok ? store : undefined;
		};

		/** Empties the ladder when a new week has begun */
		const startWeek = (ladder: Ladder) => {
			const week = currentWeek();
			if (ladder.week === week) return;

			ladder.week = week;
			ladder.store = storeOf(ladder.course, ladder.boosted, week);
			ladder.times = new Map();
			ladder.loaded = false;
			for (const [, known] of bests) known.delete(ladder);
			drawBoard(ladder);
		};

		/** Reads the ladder's best times from the store; a failed read keeps the ones already known */
		const readBoard = (ladder: Ladder) =>
			boardLock.execute(ladder, () => {
				const { store, week } = ladder;
				const [ok, page] = pcall(() => store?.GetSortedAsync(true, BOARD_SIZE).GetCurrentPage());
				if (!ok || !page) return;

				const stored = new Map<number, number>();
				for (const entry of page) {
					const [id] = entry.key.match("^User_(%d+)$");
					const userId = tonumber(id);
					if (userId === undefined || !typeIs(entry.value, "number")) continue;

					stored.set(userId, entry.value);
				}

				const unnamed: number[] = [];
				for (const [id] of stored) if (!names.has(id)) unnamed.push(id);
				if (unnamed.size() > 0) {
					const [named, infos] = pcall(() => UserService.GetUserInfosByUserIdsAsync(unnamed));
					if (named) for (const info of infos) names.set(info.Id, info.Username);
				}

				if (ladder.week !== week) return;
				const times = new Map<number, BoardTime>();
				for (const [id, ms] of stored) times.set(id, { name: names.get(id) ?? `#${id}`, ms, at: 0 });
				for (const [id, known] of ladder.times) {
					if (os.clock() - known.at > FRESH_SECONDS) continue;

					const listed = times.get(id);
					if (!listed || known.ms < listed.ms) times.set(id, known);
				}
				ladder.times = times;
				ladder.loaded = true;
			});

		/** Puts a time on the board if it is the player's best known one; false if it is not */
		const addTime = (ladder: Ladder, userId: number, name: string, ms: number): boolean => {
			const known = ladder.times.get(userId);
			if (known && known.ms <= ms) return false;

			ladder.times.set(userId, { name, ms, at: os.clock() });
			drawBoard(ladder);
			return true;
		};

		const ownBest = (player: Player, ladder: Ladder): number | undefined => {
			const known = bests.get(player)?.get(ladder);
			if (known !== undefined) return known === false ? undefined : known;

			const { store, week } = ladder;
			const [ok, value] = pcall(() => store?.GetAsync(keyOf(player.UserId)));
			if (player.Parent !== Players || ladder.week !== week) return;
			if (!ok || !store) return ladder.times.get(player.UserId)?.ms;

			const best = typeIs(value, "number") ? value : undefined;
			bests.getOrSet(player, () => new Map()).set(ladder, best ?? false);
			return best;
		};

		const sendBoard = (player: Player, ladder: Ladder) =>
			task.spawn(() => {
				startWeek(ladder);
				if (!ladder.loaded) readBoard(ladder);
				if (player.Parent !== Players) return;

				const own = ownBest(player, ladder);
				if (player.Parent !== Players) return;

				CustomRemotes.rideTimer.board.send(player, { ...boardOf(ladder), own });
			});

		/** For a time the player just set, on a board that has been read */
		const announceRecord = (player: Player, ladder: Ladder, ms: number) => {
			let place = 1;
			for (const [id, time] of ladder.times) {
				if (id !== player.UserId && time.ms < ms) place++;
			}
			if (place > ANNOUNCED_PLACES) return;

			const { title, board } = Courses[ladder.course.name as CourseName] as CourseDefinition;
			const category = board !== undefined ? "" : ladder.boosted ? " (Boosted)" : " (Unboosted)";
			const time = Strings.stopwatchTime(ms / 1000);
			announcements.chat(`${player.DisplayName} is now #${place} on ${title}${category} with ${time}!`);
		};

		const record = (player: Player, ladder: Ladder, ms: number) =>
			task.spawn(() => {
				startWeek(ladder);
				const { store, course, boosted, week } = ladder;
				let best = ms;
				// undefined leaves a faster stored time as it is
				const [ok, err] = pcall(() =>
					store?.UpdateAsync(keyOf(player.UserId), (old) => {
						best = old !== undefined && old <= ms ? old : ms;
						return best === ms ? ms : undefined;
					}),
				);
				const saved = ok && store !== undefined;
				if (!saved) $warn(`${course.name} time of ${player.UserId} not saved: ${ok ? "no data store" : err}`);
				if (ladder.week !== week) return;
				// a global board does not show a time that was not saved
				if (saved || !ladder.loaded) {
					const isNew = addTime(ladder, player.UserId, player.Name, best);
					if (isNew && best === ms) {
						if (!ladder.loaded) readBoard(ladder);
						// Studio has no data store for a place that is a file, and ranks its own times
						const ranked = saved ? ladder.loaded : RunService.IsStudio();
						if (ranked && ladder.week === week) announceRecord(player, ladder, ms);
					}
					if (isNew && saved && best === ms && !RunService.IsStudio()) {
						const message: RecordMessage = {
							course: course.name,
							boosted,
							userId: player.UserId,
							name: player.Name,
							ms,
							jobId: game.JobId,
							week,
						};
						const [sent, err] = pcall(() =>
							MessagingService.PublishAsync(RECORD_TOPIC, JSON.serialize(message)),
						);
						if (!sent) $warn(`Record not sent to other servers: ${err}`);
					}
				}
				if (player.Parent !== Players) return;

				if (saved) bests.getOrSet(player, () => new Map()).set(ladder, best);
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
			const real = now - run.startedAt;
			const elapsed = real - run.lost + run.penalty;
			const ms = math.floor(elapsed * 1000 + 0.5);
			CustomRemotes.rideTimer.finished.send(player, { course: course.name, ms, cuts: run.cuts });
			this._finished.Fire(player, course.name, ms, run.cuts);
			if (run.cuts > 0) {
				sendBoard(player, run.ladder);
				return;
			}

			if (elapsed < course.suspectSeconds) {
				Kafka.reportSuspicion(
					player.UserId,
					"course_time",
					`${course.name}: ${ms} ms, floor ${course.suspectSeconds * 1000}`,
				);
			}
			if (run.lost > real * SUSPECT_LOST_SHARE) {
				Kafka.reportSuspicion(
					player.UserId,
					"course_lost_time",
					`${course.name}: ${ms} ms, and ${math.floor(run.lost * 1000)} ms lost`,
				);
			}
			record(player, run.ladder, ms);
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
				if (run && run.course !== course && run.course.folder === course.folder) return;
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
					lost: 0,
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

		const inOwnDriverSeat = (player: Player): boolean => {
			const seat = player.Character?.FindFirstChildOfClass("Humanoid")?.SeatPart;
			const block = BlockManager.tryGetBlockModelByPart(seat);
			if (!block || BlockManager.manager.id.get(block) !== VehicleSeatBlock.id) return false;

			const plot = plots.tryGetPlotByOwnerID(player.UserId)?.instance;
			return plot !== undefined && block.IsDescendantOf(plot);
		};

		/** The player in ride mode whose character the part is of, if they drive their own build */
		const driverTouching = (part: BasePart): Player | undefined => {
			const character = part.Parent;
			const player = character && Players.GetPlayerFromCharacter(character);
			if (!player || playModes.getPlayerMode(player) !== "ride" || !inOwnDriverSeat(player)) return;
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
				suspectSeconds: definition.teleportSeconds + TELEPORT_MARGIN_SECONDS,
			};
			const ladderFor = (boosted: boolean): Ladder => {
				const week = currentWeek();
				const store = storeOf(course, boosted, week);
				return { course, boosted, week, store, times: new Map(), loaded: false };
			};
			ladders.set(course, { boosted: ladderFor(true), unboosted: ladderFor(false) });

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
					header.Text = `Weekly ${definition.title}${category}`;
				}
				const pair = ladders.get(course)!;
				physicalBoards.getOrSet(boosted ? pair.boosted : pair.unboosted, () => []).push(fill);
			}

			markers.forEach((marker, index) => {
				this.event.subscribe(marker.Touched, (part) => {
					const player = driverTouching(part);
					if (player) hit(player, course, index);
				});
			});

			// corner cuts sit among the triggers, each named for the seconds it adds: penalty5
			for (const cut of group.GetChildren()) {
				const [match] = cut.Name.match("^penalty(%d+%.?%d*)$");
				const seconds = tonumber(match);
				if (!cut.IsA("BasePart") || seconds === undefined) continue;

				this.event.subscribe(cut.Touched, (part) => {
					const player = driverTouching(part);
					if (player) cutTouched(player, course, cut, seconds);
				});
			}
		};

		for (const [name, definition] of pairs(Courses as { readonly [name: string]: CourseDefinition })) {
			register(name as string, definition);
		}

		const shown: Ladder[] = [];
		for (const [ladder] of physicalBoards) shown.push(ladder);
		const reread = (ladder: Ladder) => {
			readBoard(ladder);
			drawBoard(ladder);
		};
		for (const ladder of shown) task.spawn(reread, ladder);
		if (shown.size() > 0) {
			let turn = 0;
			this.event.loop(REREAD_SECONDS, () => {
				for (const ladder of shown) startWeek(ladder);
				reread(shown[turn]);
				turn = (turn + 1) % shown.size();
			});
		}

		if (!RunService.IsStudio()) {
			task.spawn(() => {
				const [ok, result] = pcall(() =>
					MessagingService.SubscribeAsync(RECORD_TOPIC, (message) => {
						const raw = (message as { readonly Data: unknown }).Data;
						if (!typeIs(raw, "string")) return;

						const [decoded, data] = pcall(() => JSON.deserialize<unknown>(raw));
						if (!decoded || !t.typeCheck(data, recordMessage) || data.jobId === game.JobId) return;

						for (const [course, pair] of ladders) {
							if (course.name !== data.course) continue;

							const ladder = data.boosted ? pair.boosted : pair.unboosted;
							startWeek(ladder);
							if (ladder.week === data.week) addTime(ladder, data.userId, data.name, data.ms);
						}
					}),
				);
				if (!ok) $warn(`Records from other servers show only when a board is read again: ${result}`);
			});
		}

		this.event.subscribe(CustomRemotes.rideTimer.lost.invoked, (player, data) => {
			if (!t.typeCheck(data, lostMessage)) return;

			const run = runs.get(player);
			if (!run || run.startedAt !== data.startedAt) return;

			// only ever up, and never more than the run has lasted; false for NaN
			const real = Workspace.GetServerTimeNow() - run.startedAt;
			if (data.seconds > run.lost && data.seconds < real) run.lost = data.seconds;
		});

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
