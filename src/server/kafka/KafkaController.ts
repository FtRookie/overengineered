import {
	MarketplaceService,
	Players,
	RunService,
	ScriptContext,
	Stats,
	TextChatService,
	TextService,
	Workspace,
} from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { RemoteTraffic } from "engine/shared/event/PERemoteEvent";
import { t } from "engine/shared/t";
import { LagScore } from "server/blocks/LagScore";
import { serverRegion, serverType } from "server/CommandController";
import { ExternalDatabase } from "server/database/ExternalDatabase";
import { Kafka } from "server/kafka/Kafka";
import { BlockManager } from "shared/building/BlockManager";
import {
	BUG_REPORT_LIMITS,
	bugSeverities,
	CustomRemotes,
	MAX_ERRORS_PER_BATCH,
	PLAYER_REPORT_LIMITS,
	SURVEY_MAX_CHARACTERS,
	telemetryFeatures,
} from "shared/Remotes";
import { MalformedRemote } from "shared/remotes/MalformedRemote";
import { AssetUtils } from "shared/utils/AssetUtils";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { SharedPlots } from "shared/building/SharedPlots";
import type { DonationController } from "shared/Donations";

/** Seconds a game event may wait in the queue; command acknowledgements skip it */
const FLUSH_INTERVAL = 10;
const STATS_INTERVAL = 60;
/** Seconds between counts of the instances under each container, which walk the whole game */
const INSTANCE_COUNT_INTERVAL = 10 * 60;
/** Containers with fewer instances than this are left out of the count */
const MIN_COUNTED_INSTANCES = 100;
const MAX_COUNTED_CONTAINERS = 30;
/** Seconds a reported message id is remembered; one send calls the delivery callback for every recipient at once */
const CHAT_DEDUPE_SECONDS = 10;
/** Seconds of once-a-second samples a health summary covers */
const HEALTH_WINDOW = 60;
/** Mean physics rate over the window below which a server counts as under high load; an idle server measured 60 */
const HIGH_LOAD_FPS = 45;
/** Server frames the 1% low is taken over: the health window at 60 a second, longer while frames are slow */
const FRAME_WINDOW = HEALTH_WINDOW * 60;
/** A server frame longer than this, in seconds, counts towards the slow seconds: under 20 fps */
const SLOW_FRAME_SECONDS = 0.05;
/** Calls one player may make to one remote in a burst window before it is reported: one a frame at 60, sustained */
const BURST_WINDOW = 10;
const BURST_CALLS = 600;
/**
 * Remotes a client sends once a rendered frame while a machine is in ride mode, which a frame rate above 60 passes
 * without anything unusual going on; this limit covers 240 fps. bs_batch has its own cap on what a call carries, and
 * burn is sent once per part that touches lava, so a large build falling into it sends many at once
 */
const PER_FRAME_BURST_CALLS = 2400;
const perFrameRemotes = new ReadonlySet([
	"bs_batch",
	"particle_effect_c2s",
	"sound_effect_c2s",
	"block_damage",
	"weapon_hit",
	"burn",
]);
const MAX_IN_RIDE_MODE_REPORTED = 5;
/** Client errors and tutorial events one player may report on a server, across rejoins */
const CLIENT_REPORTS_PER_PLAYER = 200;
const MAX_ERROR_REPEATS = 10_000;
const MAX_TUTORIAL_STEPS = 100;
/** Different values of each kind one player's blocks may report on a server, across rejoins: logic can cycle a block every tick */
const CONTENT_PER_PLAYER = 100;
const MAX_CONTENT_LENGTH = 1000;
export type BlockContentKind = "image" | "sound" | "speech" | "loud";

/** TNT one player detonates within {@link TNT_WINDOW} seconds that warns moderators */
const TNT_WARN_COUNT = 30;
const TNT_WINDOW = 10;
/** Particles estimated alive from one player's Particle Emitters that warns moderators */
const PARTICLES_WARN_COUNT = 20_000;
/** Seconds before one player warns again of the same kind, while still over */
const HEAVY_EFFECT_COOLDOWN = 60;
const MAX_HEAVY_EFFECT_COUNT = 1e9;
/** Seconds before one player warns again of a lag machine, which they may start a ride with over and over */
const LAG_MACHINE_COOLDOWN = 600;
export type HeavyEffectKind = "tnt" | "particles";

/** Seconds below which a client's next performance sample is refused; clients send one a minute */
const MIN_SAMPLE_SPACING = 30;
/** Seconds after which a client's sample is too old to describe it */
const MAX_SAMPLE_AGE = 150;

const clientErrorsType = t.array(t.strictInterface({ message: t.string, stack: t.string, count: t.number }));
const clientSampleType = t.strictInterface({
	fps: t.number,
	memoryMb: t.number,
	device: t.union(t.const("Desktop"), t.const("Touch"), t.const("Gamepad")),
	quality: t.number,
	state: t.number,
});
/** Reports of each kind, bug or player, one player may send per window of seconds */
const REPORTS_PER_WINDOW = 3;
const REPORT_WINDOW = 10 * 60;
/** The bot keeps codes it reads back to 15 minutes, so a code outlives a bot restart only below that */
const LINK_CODE_MINUTES = 10;
/** A-Z and 0-9 without 0, O, 1 and I, which read alike, and without the vowels A, E, U and Y, so no code spells a word */
const LINK_CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ23456789";

const playerReportType = t.strictInterface({ targetId: t.number, reason: t.string, body: t.string });

const bugReportType = t.strictInterface({
	topic: t.string,
	body: t.string,
	details: t.string.orUndefined(),
	device: t.union(t.const("Desktop"), t.const("Touch"), t.const("Gamepad")),
	severity: t.string,
	modelError: t.boolean,
});
const surveyType = t.strictInterface({
	rating: t.number,
	text: t.string,
	device: t.union(t.const("Desktop"), t.const("Touch"), t.const("Gamepad")),
});
const tutorialProgressType = t.strictInterface({
	tutorial: t.string,
	step: t.number,
	total: t.number,
	firstTime: t.boolean,
});

export type ServerHealth = {
	readonly physicsFpsMean: number;
	readonly physicsFpsMin: number;
	readonly fpsLow1Percent: number; // frames per second over the slowest 1% of server frames
	readonly slowSeconds: number; // of the health window, spent in server frames slower than SLOW_FRAME_SECONDS
	readonly heartbeatMsMax: number;
	readonly physicsStepMsMax: number;
	readonly pingMsMedian?: number; // across the players on the server now; absent with nobody on it
	readonly pingMsMax?: number;
	readonly highLoad: boolean;
};

/** Sends the queued game events and the events no single other service owns */
@injectable
export class KafkaController extends HostedService {
	private readonly fps: number[] = [];
	private readonly heartbeatMs: number[] = [];
	private readonly physicsStepMs: number[] = [];
	private sampled = 0;
	private readonly frameSeconds: number[] = [];
	private frames = 0;
	private readonly slowSeconds: number[] = [];
	private slowThisSecond = 0;
	// The block and value pairs of each kind each user has shown, so each is reported once; kept past a rejoin
	private readonly contentShown = new Map<number, Map<BlockContentKind, Set<string>>>();
	// os.clock() of each user's detonations within the last TNT_WINDOW seconds, oldest first
	private readonly detonations = new Map<number, number[]>();
	// os.clock() each user last warned of each kind; kept past a rejoin, so leaving does not reset the cooldown
	private readonly heavyEffectWarnedAt = new Map<string, number>();
	// os.clock() each user last warned of a lag machine; kept past a rejoin, as above
	private readonly lagMachineWarnedAt = new Map<number, number>();
	private readonly knownAssets = new Set<number>();
	private readonly linkCodes = new Map<number, { readonly code: string; readonly expiresAt: number }>();
	private readonly linkCodesSending = new Set<number>();
	private readonly random = new Random();
	private instancesIn?: { readonly [container in string]: number }; // the latest count, until it is sent
	// Each player's latest performance sample, with the os.clock() it arrived at
	private readonly samples = new Map<
		Player,
		{
			readonly fps: number;
			readonly memoryMb: number;
			readonly device: InputType;
			readonly quality: number;
			readonly at: number;
		}
	>();

	constructor(
		@inject donations: DonationController,
		@inject private readonly playModes: PlayModeController,
		@inject private readonly plots: SharedPlots,
		@inject private readonly players: PlayerDatabase,
		@inject private readonly blockList: BlockList,
	) {
		super();

		this.event.subscribeRegistration(() =>
			CustomRemotes.survey.submit.subscribe((player, arg) => this.submitSurvey(player, arg)),
		);
		this.event.subscribeRegistration(() =>
			CustomRemotes.accountLink.request.subscribe((player) => this.requestLinkCode(player)),
		);
		this.event.subscribe(Players.PlayerRemoving, (player) => {
			this.linkCodes.delete(player.UserId);
			this.detonations.delete(player.UserId);
		});

		// os.clock() of each user's recent reports of each kind, for the rate limit; kept past a rejoin
		const reports = { bug: new Map<number, number[]>(), player: new Map<number, number[]>() };
		const limited = (sent: Map<number, number[]>, player: Player, submit: () => Response): Response => {
			const now = os.clock();
			const recent = (sent.get(player.UserId) ?? []).filter((at) => now - at < REPORT_WINDOW);
			if (recent.size() >= REPORTS_PER_WINDOW) {
				return { success: false, message: "You sent a few reports just now. Try again in a few minutes" };
			}

			const response = submit();
			if (response.success) recent.push(now);
			sent.set(player.UserId, recent);
			return response;
		};
		this.event.subscribeRegistration(() =>
			CustomRemotes.bugReport.submit.subscribe((player, arg) =>
				limited(reports.bug, player, () => this.submitBugReport(player, arg)),
			),
		);
		this.event.subscribeRegistration(() =>
			CustomRemotes.playerReport.submit.subscribe((player, arg) =>
				limited(reports.player, player, () => this.submitPlayerReport(player, arg)),
			),
		);

		this.event.loop(1, () => {
			const at = this.sampled % HEALTH_WINDOW;
			this.fps[at] = Workspace.GetRealPhysicsFPS();
			this.heartbeatMs[at] = Stats.HeartbeatTime * 1000;
			this.physicsStepMs[at] = Stats.PhysicsStepTime * 1000;
			this.slowSeconds[at] = this.slowThisSecond;
			this.slowThisSecond = 0;
			this.sampled++;
		});
		// not PostSimulation: its dt is simulated time, which can differ from the real time of a slow frame
		this.event.subscribe(RunService.Heartbeat, (dt) => {
			this.frameSeconds[this.frames % FRAME_WINDOW] = dt;
			this.frames++;
			if (dt > SLOW_FRAME_SECONDS) this.slowThisSecond += dt;
		});

		// reported once per window, as the count passes the limit
		const calls = new Map<Player, Map<string, number>>();
		this.event.subscribe(RemoteTraffic.received, (player, remote) => {
			let byRemote = calls.get(player);
			if (!byRemote) calls.set(player, (byRemote = new Map()));

			const count = (byRemote.get(remote) ?? 0) + 1;
			byRemote.set(remote, count);
			const limit = perFrameRemotes.has(remote) ? PER_FRAME_BURST_CALLS : BURST_CALLS;
			if (count === limit + 1) {
				Kafka.reportSuspicion(player.UserId, "remote_burst", `${remote}: over ${limit} in ${BURST_WINDOW}s`);
			}
		});
		this.event.loop(BURST_WINDOW, () => calls.clear());

		this.event.subscribe(donations.donated, (player, robux, receipt) =>
			// Roblox redelivers a receipt until it is granted, so the purchase id makes the event id
			Kafka.publish(
				"game.donation",
				{ userId: player.UserId, productId: receipt.ProductId, robux, purchaseId: receipt.PurchaseId },
				`donation-${receipt.PurchaseId}`,
			),
		);
		this.event.subscribe(MalformedRemote.kicked, (player, remote, details) =>
			Kafka.publish("game.malformed_remote", {
				userId: player.UserId,
				remote: Kafka.truncate(remote, 100),
				details: details === undefined ? undefined : Kafka.truncate(details, 2000),
			}),
		);
		this.event.subscribe(ScriptContext.Error, (message, stack) => Kafka.reportError("script", message, stack));
		this.event.subscribe(playModes.playerModeChanged, (player, mode) => {
			Kafka.setSessionMode(player.UserId, mode);
			if (mode === "ride") this.reportLagMachine(player);
		});

		// every prompt that closes, bought or not; `closedPurchased` is the prompt's word, the receipt (game.donation)
		// is the purchase
		this.event.subscribe(MarketplaceService.PromptProductPurchaseFinished, (userId, productId, purchased) =>
			Kafka.publish("game.purchase_prompt", {
				userId,
				kind: "product",
				id: productId,
				closedPurchased: purchased,
			}),
		);
		this.event.subscribe(MarketplaceService.PromptGamePassPurchaseFinished, (player, passId, purchased) =>
			Kafka.publish("game.purchase_prompt", {
				userId: player.UserId,
				kind: "pass",
				id: passId,
				closedPurchased: purchased,
			}),
		);

		// what a client tells about itself is taken only within a budget per user, kept past a rejoin, so one client
		// cannot fill a topic
		const budget = new Map<number, number>();
		const withinBudget = (player: Player) => {
			const used = (budget.get(player.UserId) ?? 0) + 1;
			budget.set(player.UserId, used);
			return used <= CLIENT_REPORTS_PER_PLAYER;
		};

		// a sample a minute per player, so they are not charged to the budget; one closer than half that is refused
		this.event.subscribe(Players.PlayerRemoving, (player) => this.samples.delete(player));
		this.event.subscribe(CustomRemotes.telemetry.sample.invoked, (player, arg) => {
			if (!t.typeCheck(arg, clientSampleType)) return;
			// a flagged sample is sent early with the previous measurement, and IntegrityMonitor kicks its sender
			if (arg.state !== 0) return;
			if (!(arg.fps >= 0 && arg.fps < 1000 && arg.memoryMb >= 0 && arg.memoryMb < 100_000)) return;
			if (!(arg.quality >= 0 && arg.quality <= 10)) return;

			const previous = this.samples.get(player);
			if (previous && os.clock() - previous.at < MIN_SAMPLE_SPACING) return;

			const { fps, memoryMb, device, quality } = arg;
			this.samples.set(player, { fps, memoryMb, device, quality, at: os.clock() });
		});
		this.event.subscribe(CustomRemotes.telemetry.featureUsed.invoked, (player, feature) => {
			if (!t.typeCheck(feature, t.string) || !telemetryFeatures.includes(feature as never)) return;
			if (!withinBudget(player)) return;

			Kafka.tally("features", feature);
		});

		this.event.subscribe(CustomRemotes.telemetry.errors.invoked, (player, errors) => {
			// before the shape check, which would otherwise walk a forged array of any length
			if (!typeIs(errors, "table") || (errors as unknown[]).size() > MAX_ERRORS_PER_BATCH) return;
			if (!t.typeCheck(errors, clientErrorsType)) return;

			for (const { message, stack, count } of errors) {
				if (!withinBudget(player)) return;
				if (!(count >= 1)) continue; // NaN fails every comparison

				Kafka.reportError("client", message, stack, math.min(math.floor(count), MAX_ERROR_REPEATS));
			}
		});

		// the tutorial a player is in, for the outcome remotes, which carry no arguments
		const inTutorial = new Map<
			Player,
			{ readonly tutorial: string; readonly step: number; readonly total: number }
		>();
		this.event.subscribe(Players.PlayerRemoving, (player) => inTutorial.delete(player));
		this.event.subscribe(CustomRemotes.tutorial.progress.invoked, (player, arg) => {
			if (!t.typeCheck(arg, tutorialProgressType) || !withinBudget(player)) return;
			if (!(arg.total >= 0 && arg.total <= MAX_TUTORIAL_STEPS && arg.step >= 0 && arg.step <= arg.total)) return;
			if (arg.step % 1 !== 0 || arg.total % 1 !== 0) return;

			const progress = { tutorial: Kafka.truncate(arg.tutorial, 50), step: arg.step, total: arg.total };
			inTutorial.set(player, progress);
			Kafka.publishFromClient("game.tutorial", {
				userId: player.UserId,
				event: "step",
				...progress,
				firstTime: arg.firstTime,
			});
		});
		const outcome = (event: "finished" | "stopped" | "skipped") => (player: Player) => {
			if (!withinBudget(player)) return;

			const progress = inTutorial.get(player);
			if (event !== "skipped") inTutorial.delete(player);
			Kafka.publishFromClient("game.tutorial", {
				userId: player.UserId,
				event,
				...(progress ?? { tutorial: "unknown" }),
			});
		};
		this.event.subscribe(CustomRemotes.tutorial.finished.invoked, outcome("finished"));
		this.event.subscribe(CustomRemotes.tutorial.cancelled.invoked, outcome("stopped"));
		this.event.subscribe(CustomRemotes.tutorial.skipped.invoked, outcome("skipped"));

		// ShouldDeliverCallback is the only server-side view of chat; it runs per recipient, so a message is
		// reported once by its id, and it always delivers
		const reported = new Set<string>();
		const watchChannel = (channel: Instance) => {
			if (!channel.IsA("TextChannel")) return;

			channel.ShouldDeliverCallback = (message) => {
				const source = message.TextSource;
				const id = message.MessageId;
				if (source && !reported.has(id)) {
					reported.add(id);
					task.delay(CHAT_DEDUPE_SECONDS, () => reported.delete(id));
					// chat callbacks must not yield, and the first publish reads the token from ConfigService
					task.spawn(() =>
						Kafka.publish("game.chat", {
							userId: source.UserId,
							channel: Kafka.truncate(channel.Name, 100),
							// "" under platform-integrated chat, which hides message text from code: then only who and where
							text: message.Text === "" ? undefined : Kafka.truncate(message.Text, 1000),
						}),
					);
				}
				return true;
			};
			// assumed to stay set after Destroy and hold the channel, as measured for OnServerInvoke
			channel.Destroying.Once(() => {
				channel.ShouldDeliverCallback = undefined!;
			});
		};
		for (const descendant of TextChatService.GetDescendants()) watchChannel(descendant);
		this.event.subscribe(TextChatService.DescendantAdded, watchChannel);

		this.event.loop(FLUSH_INTERVAL, () => Kafka.flush());
		this.event.loop(INSTANCE_COUNT_INTERVAL, () => (this.instancesIn = this.countInstances()));
		this.event.loop(STATS_INTERVAL, () => {
			Kafka.publish("game.server_stats", {
				players: Players.GetPlayers().size(),
				maxPlayers: Players.MaxPlayers,
				memoryMb: Stats.GetTotalMemoryUsageMb(),
				luauHeapMb: math.round(gcinfo() / 1024),
				region: serverRegion(),
				databaseUp: ExternalDatabase.isHealthy(),
				inRideMode: this.largestInRideMode(),
				instances: Stats.InstanceCount,
				instancesIn: this.instancesIn,
				memoryByTag: this.memoryByTag(),
				uptimeMinutes: math.floor(Workspace.DistributedGameTime / 60),
				kafka: Kafka.takeHealth(),
				tallies: Kafka.takeTallies(),
				clients: this.clientSummary(),
				...this.health(),
			});
			this.instancesIn = undefined;
		});

		// one attempt, no retries: shutdown shares its ~30s budget with every save
		game.BindToClose(() => {
			Kafka.publish("game.server_lifecycle", { state: "shutdown" });
			Kafka.flush(true);
		});
	}

	/**
	 * Player-typed content a block broadcast to other clients (an image or sound id, text to speak), or a sound its
	 * owner measured loud, once per player, block and value on this server
	 */
	reportBlockContent(
		player: Player,
		block: string,
		kind: BlockContentKind,
		value: string | number,
		volume?: number,
		loudness?: { readonly peak: number; readonly mean: number },
	) {
		const assetId = kind === "speech" ? undefined : AssetUtils.idOf(value);
		if (kind !== "speech" && assetId === undefined) {
			Kafka.tally("blockContent", `${kind} with an invalid id`);
			return;
		}

		const text = Kafka.truncate(tostring(value), MAX_CONTENT_LENGTH);
		const key = `${block}|${text}`;

		let byKind = this.contentShown.get(player.UserId);
		if (!byKind) this.contentShown.set(player.UserId, (byKind = new Map()));
		let shown = byKind.get(kind);
		if (!shown) byKind.set(kind, (shown = new Set()));

		if (shown.has(key)) return;
		if (shown.size() >= CONTENT_PER_PLAYER) {
			Kafka.tally("blockContent", `${kind} past the per-player cap`);
			return;
		}

		shown.add(key);
		if (volume !== volume) volume = undefined; // JSON has no NaN
		const userId = player.UserId;
		const data = {
			image: () => ({ userId, block, assetId: text }),
			sound: () => ({ userId, block, soundId: text, volume }),
			speech: () => ({ userId, block, text }),
			loud: () => ({
				userId,
				block,
				soundId: text,
				volume,
				peak: loudness?.peak ?? 0,
				mean: loudness?.mean ?? 0,
			}),
		}[kind]();
		if (assetId === undefined) {
			Kafka.publishFromClient(`game.block_content.${kind}`, data);
			return;
		}

		task.spawn(() => {
			if (!this.assetExists(assetId)) {
				Kafka.tally("blockContent", `${kind} of an asset that does not exist`);
				return;
			}
			Kafka.publishFromClient(`game.block_content.${kind}`, data);
		});
	}

	/** A TNT block the server let detonate; warns once a player's detonations within {@link TNT_WINDOW} reach the limit */
	reportDetonation(player: Player) {
		const now = os.clock();
		const times = this.detonations.getOrSet(player.UserId, () => []);
		times.push(now);
		while (times.size() > 0 && now - times[0] > TNT_WINDOW) times.shift();

		if (times.size() >= TNT_WARN_COUNT) this.warnHeavyEffect(player, "tnt", times.size(), TNT_WINDOW);
	}

	/** How many particles a player's Particle Emitters keep alive, by the server's estimate; warns past the limit */
	reportParticles(player: Player, alive: number, emitters: number) {
		if (alive >= PARTICLES_WARN_COUNT) this.warnHeavyEffect(player, "particles", alive, undefined, emitters);
	}

	/** Scores the build a player starts a ride with, as the bot scores a lagging server's builds; warns past the threshold */
	private reportLagMachine(player: Player) {
		// as the bot's lag machine alert, which skips private and reserved servers
		if (serverType() !== "public") return;
		const last = this.lagMachineWarnedAt.get(player.UserId);
		if (last !== undefined && os.clock() - last < LAG_MACHINE_COOLDOWN) return;

		const plot = this.plots.tryGetPlotByOwnerID(player.UserId);
		if (!plot) return;

		const lag = LagScore.of(
			plot.getBlocks().map((block) => BlockManager.manager.id.get(block)),
			this.blockList,
		);
		if (lag.score < LagScore.flagAt) return;

		this.lagMachineWarnedAt.set(player.UserId, os.clock());
		Kafka.publishFromClient("game.lag_machine", { userId: player.UserId, ...lag });
	}

	private warnHeavyEffect(player: Player, kind: HeavyEffectKind, count: number, seconds?: number, emitters?: number) {
		const key = `${player.UserId}|${kind}`;
		const now = os.clock();
		const last = this.heavyEffectWarnedAt.get(key);
		if (last !== undefined && now - last < HEAVY_EFFECT_COOLDOWN) return;

		this.heavyEffectWarnedAt.set(key, now);
		Kafka.publishFromClient("game.heavy_effects", {
			userId: player.UserId,
			kind,
			// a forged emit count can be any size
			count: math.round(math.min(count, MAX_HEAVY_EFFECT_COUNT)),
			seconds,
			emitters,
		});
	}

	/** Yields on the first lookup of an id. Only a found asset is remembered, so a failed request is retried next time */
	private assetExists(id: number): boolean {
		if (this.knownAssets.has(id)) return true;

		// throws when no asset has the id
		const [found] = pcall(() => MarketplaceService.GetProductInfoAsync(id, Enum.InfoType.Asset));
		if (found) this.knownAssets.add(id);
		return found;
	}

	/**
	 * One survey answer per player per game version. The version is marked answered before the filter yields, so a
	 * second submission sent meanwhile finds it taken; a comment the filter could not check is dropped, the stars kept
	 */
	private submitSurvey(player: Player, arg: unknown): Response {
		if (!t.typeCheck(arg, surveyType)) return { success: false, message: "Invalid answer" };
		if (!(arg.rating >= 1 && arg.rating <= 5 && arg.rating % 1 === 0)) {
			return { success: false, message: "Pick from 1 to 5 stars" };
		}

		const [characters] = utf8.len(arg.text);
		if (!typeIs(characters, "number") || characters > SURVEY_MAX_CHARACTERS) {
			return { success: false, message: `Keep it under ${SURVEY_MAX_CHARACTERS} characters` };
		}

		const row = this.players.get(player.UserId);
		const data = typeIs(row.data, "table") ? row.data : {};
		if (data.surveyedVersion === game.PlaceVersion) {
			return { success: false, message: "You already answered for this update. Thank you!" };
		}
		this.players.set(player.UserId, { ...row, data: { ...data, surveyedVersion: game.PlaceVersion } });

		let text: string | undefined = arg.text.trim();
		if (text !== "") {
			const [ok, filtered] = pcall(() =>
				TextService.FilterStringAsync(
					text!,
					player.UserId,
					Enum.TextFilterContext.PublicChat,
				).GetNonChatStringForBroadcastAsync(),
			);
			text = ok ? filtered : undefined;
		} else text = undefined;

		Kafka.publishAnonymous("game.survey", {
			rating: arg.rating,
			text,
			device: arg.device,
			placeVersion: game.PlaceVersion,
		});
		return { success: true };
	}

	/** The player's unexpired code, or a new one published for the bot; reused so asking twice gives the same code */
	private requestLinkCode(player: Player): Response<{ readonly code: string; readonly minutes: number }> {
		const userId = player.UserId;
		const now = DateTime.now().UnixTimestampMillis;
		const existing = this.linkCodes.get(userId);
		if (existing && existing.expiresAt - now > 60_000) {
			return { success: true, code: existing.code, minutes: math.floor((existing.expiresAt - now) / 60_000) };
		}
		if (this.linkCodesSending.has(userId)) return { success: false, message: "Your code is on its way" };

		let code = "";
		for (let i = 0; i < 8; i++) {
			if (i === 4) code += "-";
			const at = this.random.NextInteger(1, LINK_CODE_ALPHABET.size());
			code += LINK_CODE_ALPHABET.sub(at, at);
		}
		const expiresAt = now + LINK_CODE_MINUTES * 60_000;

		this.linkCodesSending.add(userId);
		try {
			if (!Kafka.publishNow("game.account_link", { userId, code, expiresAt })) {
				return { success: false, message: "Linking is unavailable right now. Try again later" };
			}
		} finally {
			this.linkCodesSending.delete(userId);
		}

		this.linkCodes.set(userId, { code, expiresAt });
		return { success: true, code, minutes: LINK_CODE_MINUTES };
	}

	/** A report the player wrote, with their id; the event's envelope says which server and when, to read it beside
	 * that server's errors. Not filtered: no player sees it, and a filter would hide names a report needs */
	private submitBugReport(player: Player, arg: unknown): Response {
		if (!t.typeCheck(arg, bugReportType)) return { success: false, message: "Invalid report" };
		if (!bugSeverities.includes(arg.severity as never)) return { success: false, message: "Invalid report" };

		const lengthOf = (text: string) => {
			const [length] = utf8.len(text);
			return typeIs(length, "number") ? length : math.huge;
		};
		const topicLength = lengthOf(arg.topic);
		const bodyLength = lengthOf(arg.body);
		if (topicLength === 0 || bodyLength === 0)
			return { success: false, message: "Fill in the topic and what happened" };
		if (topicLength > BUG_REPORT_LIMITS.topic || bodyLength > BUG_REPORT_LIMITS.body) {
			return { success: false, message: "That report is too long" };
		}

		Kafka.publish("game.bug_report", {
			userId: player.UserId,
			topic: arg.topic,
			body: arg.body,
			details: arg.details === undefined ? undefined : Kafka.truncate(arg.details, BUG_REPORT_LIMITS.details),
			device: arg.device,
			severity: arg.severity,
			modelError: arg.modelError,
		});
		return { success: true };
	}

	/**
	 * One player reporting another who is on this server now. Both ids go with it, the reported player's name as it is
	 * now (names change), and the envelope's server and time; not filtered, for the same reason as a bug report
	 */
	private submitPlayerReport(player: Player, arg: unknown): Response {
		if (!t.typeCheck(arg, playerReportType)) return { success: false, message: "Invalid report" };

		if (!(arg.targetId >= 1 && arg.targetId % 1 === 0)) return { success: false, message: "Invalid report" };
		const target = Players.GetPlayerByUserId(arg.targetId);
		// Studio lists the blacklist's stand-in players (studioFakePlayers), who are on no server
		if (!target && !RunService.IsStudio()) {
			return { success: false, message: "That player is not on this server anymore" };
		}
		if (target === player) return { success: false, message: "You can't report yourself" };

		const [reasonLength] = utf8.len(arg.reason);
		const [bodyLength] = utf8.len(arg.body);
		if (!typeIs(reasonLength, "number") || !typeIs(bodyLength, "number")) {
			return { success: false, message: "Invalid report" };
		}
		if (reasonLength === 0 || bodyLength === 0) {
			return { success: false, message: "Fill in the reason and what happened" };
		}
		if (reasonLength > PLAYER_REPORT_LIMITS.reason || bodyLength > PLAYER_REPORT_LIMITS.body) {
			return { success: false, message: "That report is too long" };
		}

		Kafka.publish("game.player_report", {
			reporterId: player.UserId,
			targetId: arg.targetId,
			targetName: target?.Name ?? "studio stand-in",
			reason: arg.reason,
			body: arg.body,
		});
		return { success: true };
	}

	/** The players' own frame rates and memory, per input device, from their latest samples */
	private clientSummary() {
		const byDevice = new Map<InputType, { fps: number[]; memoryMb: number[]; quality: number[] }>();
		for (const [, sample] of this.samples) {
			if (os.clock() - sample.at > MAX_SAMPLE_AGE) continue;

			let device = byDevice.get(sample.device);
			if (!device) byDevice.set(sample.device, (device = { fps: [], memoryMb: [], quality: [] }));
			device.fps.push(sample.fps);
			device.memoryMb.push(sample.memoryMb);
			device.quality.push(sample.quality);
		}

		const median = (values: number[]) => {
			const sorted = values.sort();
			const middle = math.floor(sorted.size() / 2);
			return sorted.size() % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
		};
		// left out when empty: an empty table encodes as [], which the schema's object refuses
		if (byDevice.size() === 0) return undefined;
		const summary: { [device in string]: object } = {};
		for (const [device, { fps, memoryMb, quality }] of byDevice) {
			summary[device] = {
				players: fps.size(),
				fpsMedian: median(fps),
				fpsMin: math.min(...fps),
				memoryMbMedian: median(memoryMb),
				qualityMedian: median(quality),
			};
		}
		return summary;
	}

	/** Megabytes by Roblox's own categories, those of at least one */
	private memoryByTag() {
		if (!Stats.MemoryTrackingEnabled) return undefined;

		const result: { [tag in string]: number } = {};
		for (const tag of Enum.DeveloperMemoryTag.GetEnumItems()) {
			const megabytes = Stats.GetMemoryUsageMbForTag(tag);
			if (megabytes >= 1) result[tag.Name] = math.round(megabytes);
		}
		return result;
	}

	/** Instances under each service, and under each child of Workspace; what is in none of them is in `instances` only */
	private countInstances() {
		const counts = new Map<string, number>();
		const add = (container: string, root: Instance) => {
			counts.set(container, (counts.get(container) ?? 0) + root.GetDescendants().size() + 1);
			// one container a frame: the largest took 8 ms
			task.wait();
		};

		for (const child of Workspace.GetChildren()) {
			// characters are named after their players
			const container = child.FindFirstChildOfClass("Humanoid") ? "characters" : child.Name.sub(1, 40);
			add(`Workspace/${container}`, child);
		}
		for (const service of game.GetChildren()) {
			if (service === Workspace) continue;
			// some services refuse to be read
			pcall(() => add(service.ClassName, service));
		}

		const result: { [container in string]: number } = {};
		const largest = [...counts].filter(([, count]) => count >= MIN_COUNTED_INSTANCES).sort((a, b) => a[1] > b[1]);
		for (const [container, count] of largest.filter((_, i) => i < MAX_COUNTED_CONTAINERS)) {
			result[container] = count;
		}
		return result;
	}

	/** The biggest builds in ride mode now, by block count, to read the server's load against */
	private largestInRideMode() {
		const builds: { readonly userId: number; readonly blocks: number }[] = [];
		for (const player of Players.GetPlayers()) {
			if (this.playModes.getPlayerMode(player) !== "ride") continue;

			const plot = this.plots.tryGetPlotByOwnerID(player.UserId);
			if (!plot) continue;

			const blocks = plot.getBlocks().size();
			builds.push({ userId: player.UserId, blocks });
		}

		return builds.sort((a, b) => a.blocks > b.blocks).filter((_, i) => i < MAX_IN_RIDE_MODE_REPORTED);
	}

	/** The last minute of server frames, and every current player's ping */
	health(): ServerHealth {
		let fpsSum = 0;
		let fpsMin = math.huge;
		let heartbeatMax = 0;
		let stepMax = 0;
		let slowSeconds = 0;
		const samples = this.fps.size();
		for (let i = 0; i < samples; i++) {
			slowSeconds += this.slowSeconds[i];
			fpsSum += this.fps[i];
			fpsMin = math.min(fpsMin, this.fps[i]);
			heartbeatMax = math.max(heartbeatMax, this.heartbeatMs[i]);
			stepMax = math.max(stepMax, this.physicsStepMs[i]);
		}
		const fpsMean = samples === 0 ? 60 : fpsSum / samples;

		const slowest = [...this.frameSeconds].sort((a, b) => a > b);
		const lowCount = math.min(slowest.size(), math.max(1, math.floor(slowest.size() / 100)));
		let lowSeconds = 0;
		for (let i = 0; i < lowCount; i++) lowSeconds += slowest[i];
		const fpsLow = slowest.size() === 0 ? 60 : lowCount / lowSeconds;

		// the median, so one player on a bad connection does not move it; it rises only once half of them are slow
		const pings = Players.GetPlayers()
			.map((player) => player.GetNetworkPing() * 1000)
			.sort();
		const count = pings.size();
		const anyone = count > 0;
		const middle = math.floor(count / 2);
		const pingMedian = !anyone
			? undefined
			: count % 2 === 1
				? pings[middle]
				: (pings[middle - 1] + pings[middle]) / 2;

		return {
			physicsFpsMean: fpsMean,
			physicsFpsMin: samples === 0 ? 60 : fpsMin,
			fpsLow1Percent: fpsLow,
			slowSeconds,
			heartbeatMsMax: heartbeatMax,
			physicsStepMsMax: stepMax,
			pingMsMedian: pingMedian,
			pingMsMax: anyone ? pings[count - 1] : undefined,
			// a full window first: the frames while the server starts up are slow on any server
			highLoad: samples === HEALTH_WINDOW && fpsMean < HIGH_LOAD_FPS,
		};
	}
}
