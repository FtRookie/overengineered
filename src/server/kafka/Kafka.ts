import { ConfigService, HttpService, RunService } from "@rbxts/services";
import { JSON } from "engine/shared/fixes/Json";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { Lazy } from "engine/shared/Lazy";
import { studioConfig } from "server/StudioConfig";

/** oe-bun-kafka-client behind the same host as the database; nginx strips the /kafka prefix */
const PRODUCTION_URL = "https://www.ftrookie.com/kafka";
/** The client accepts 500 per request; 100 capped messages stay well under Roblox's request body limit */
const BATCH_SIZE = 100;
/** An outage must not grow the queue forever, so the oldest events go first past this */
const MAX_QUEUED = 1000;
/** Queue length past which events a client caused are refused, so a flood of them cannot push out the server's own */
const MAX_QUEUED_FROM_CLIENTS = MAX_QUEUED / 2;
/** Matches the topic schemas in oe-bun-kafka-client */
const MAX_MESSAGE = 2000;
const MAX_STACK = 4000;
/** Off in Studio so a test session publishes nothing to the production feed; set true or false to override */
const USE_KAFKA = !RunService.IsStudio();

export type KafkaEnvelope = {
	readonly eventId: string;
	readonly topic: string;
	readonly at: number;
	readonly server?: { readonly jobId: string; readonly placeVersion: number };
	readonly data: unknown;
};

export type ErrorSource = "script" | "datastore" | "save" | "client";

const baseUrl = new Lazy((): string => {
	// Studio only, so a stray value can never redirect a live server
	const override = RunService.IsStudio() ? Strings.nonEmpty(studioConfig.get().kafkaurl) : undefined;
	if (override === undefined) return PRODUCTION_URL;

	warn(`[Kafka] Talking to ${override} instead of production.`);
	return override.sub(-1) === "/" ? override.sub(1, override.size() - 1) : override;
});

// cached even when missing: GetConfigAsync yields, and re-reading it per request stalls
const token = new Lazy((): string | undefined => {
	if (!USE_KAFKA) return undefined;
	if (RunService.IsStudio()) return Strings.nonEmpty(studioConfig.get().kafkatoken);

	let value: string | undefined;
	try {
		value = Strings.nonEmpty(ConfigService.GetConfigAsync().GetValue("KAFKATOKEN") as string | undefined);
	} catch (err) {
		$err(`Could not read the Kafka token: ${err}`);
	}

	// warn, not $log: log macros are off by default
	if (value === undefined)
		warn("[Kafka] No KAFKATOKEN: game events are not published and commands come only by push.");
	return value;
});

const queue: KafkaEnvelope[] = [];
/** Identical errors between two flushes, merged into one event with a count */
const errors = new Map<string, { source: ErrorSource; message: string; stack?: string; count: number }>();
/** Suspicion signals between two flushes, one event per player and rule with a count and the latest details */
const suspicions = new Map<string, { userId: number; kind: string; details?: string; count: number }>();
let flushing = false;
let reachable = false;
/** Messages lost since the last `takeHealth`: past the queue's cap, or refused by the client */
let dropped = 0;
/** Counts by group and key between two `server_stats` events, such as which block limits players hit */
const tallies = new Map<string, Map<string, number>>();
/** Keys a group may hold, so a client cannot grow one without bound; block ids are the largest real group */
const MAX_TALLY_KEYS = 500;

/** One player's time on this server, summarized in their leave event; times are `os.clock()` */
type Session = {
	readonly started: number;
	readonly counts: Map<string, number>;
	readonly modeSeconds: Map<string, number>;
	mode?: string;
	modeSince: number;
};
const sessions = new Map<number, Session>();

/**
 * `map` as a plain table, or undefined when it is empty: HttpService.JSONEncode, which `JSON.serialize` ends in,
 * writes an empty table as `[]`, which an object schema refuses
 */
const plainOrUndefined = <V>(map: ReadonlyMap<string, V>, keyOf = (key: string) => key) => {
	if (map.size() === 0) return undefined;

	const plain: { [key in string]: V } = {};
	for (const [key, value] of map) plain[keyOf(key)] = value;
	return plain;
};

const envelope = (topic: string, data: unknown, eventId?: string): KafkaEnvelope => ({
	eventId: eventId ?? HttpService.GenerateGUID(false),
	topic,
	at: DateTime.now().UnixTimestampMillis,
	// a Studio session has an empty JobId, which the client rejects
	server: { jobId: game.JobId !== "" ? game.JobId : "studio", placeVersion: game.PlaceVersion },
	data,
});

const request = (options: RequestAsyncRequest): RequestAsyncResponse | undefined => {
	const [ok, result] = pcall(() => HttpService.RequestAsync(options));
	const response = ok ? (result as RequestAsyncResponse) : undefined;

	reachable = response !== undefined && response.StatusCode < 500;
	return response;
};

/** Undefined when they hold something JSON cannot */
const encode = (messages: readonly KafkaEnvelope[]): string | undefined => {
	const [ok, text] = pcall(() => JSON.serialize({ messages }));
	return ok ? text : undefined;
};

/**
 * "retry" keeps the messages for the next flush; "dropped" ones can never be taken, so they are not kept.
 * Removes from `messages` those that cannot be encoded, as one of them fails the whole batch
 */
const send = (messages: KafkaEnvelope[]): "accepted" | "dropped" | "retry" => {
	const key = token.get();
	if (key === undefined) return "dropped";

	let encoded = encode(messages);
	if (encoded === undefined) {
		for (let i = messages.size() - 1; i >= 0; i--) {
			if (encode([messages[i]]) !== undefined) continue;

			warn(`[Kafka] Dropping a ${messages[i].topic} message that cannot be encoded`);
			messages.remove(i);
			dropped++;
		}

		encoded = messages.isEmpty() ? undefined : encode(messages);
		if (encoded === undefined) return "dropped";
	}

	const response = request({
		Url: `${baseUrl.get()}/messages`,
		Method: "POST",
		Headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
		Body: encoded,
	});
	if (!response || !reachable) return "retry";

	// a refused token or a malformed body fails the same way on every retry
	if (!response.Success) {
		warn(`[Kafka] ${response.StatusCode}, dropping ${messages.size()} message(s): ${response.Body.sub(1, 300)}`);
		dropped += messages.size();
		return "dropped";
	}

	const [ok, body] = pcall(() =>
		JSON.deserialize<{ rejected?: { eventId: string; error: string }[] }>(response.Body),
	);
	const rejected = ok ? body.rejected : undefined;
	if (rejected && !rejected.isEmpty()) {
		warn(`[Kafka] ${rejected.size()} message(s) rejected, first: ${rejected[0].error}`);
		dropped += rejected.size();
		return rejected.size() === messages.size() ? "dropped" : "accepted";
	}
	return "accepted";
};

const takeMerged = () => {
	for (const [, { source, message, stack, count }] of errors) {
		const data = { source, message, stack, count };
		if (source === "client") Kafka.publishFromClient("game.error", data);
		else Kafka.publish("game.error", data);
	}
	errors.clear();

	for (const [, { userId, kind, details, count }] of suspicions) {
		Kafka.publish("game.anticheat", { userId, kind, details, count });
	}
	suspicions.clear();
};

export namespace Kafka {
	export const enabled = () => token.get() !== undefined;

	/** At most `max` bytes, cut on a character boundary; bytes never undercount the client's UTF-16 length */
	export const truncate = (text: string, max: number) => text.sub(1, Strings.utf8SafeEnd(text, max));

	/** Whether the last request reached the client. False before the first one */
	export const isReachable = () => reachable;

	/** Sent with the next batch, at most a flush interval later */
	export function publish(topic: string, data: unknown, eventId?: string) {
		if (!enabled()) return;

		queue.push(envelope(topic, data, eventId));
		if (queue.size() > MAX_QUEUED) {
			queue.shift();
			dropped++;
		}
	}

	/** `publish` for an event a client caused, refused once the queue is half full */
	export function publishFromClient(topic: string, data: unknown) {
		if (!enabled()) return;
		if (queue.size() >= MAX_QUEUED_FROM_CLIENTS) {
			dropped++;
			return;
		}

		publish(topic, data);
	}

	/** Starts the record a player's leave event summarizes */
	export function startSession(userId: number) {
		const now = os.clock();
		sessions.set(userId, { started: now, counts: new Map(), modeSeconds: new Map(), modeSince: now });
	}

	/** Adds `amount` to `key` in the player's session record, if they have one */
	export function countInSession(userId: number, key: string, amount = 1) {
		const session = sessions.get(userId);
		if (!session) return;

		session.counts.set(key, (session.counts.get(key) ?? 0) + amount);
	}

	/** Closes the time spent in the previous play mode and opens `mode` */
	export function setSessionMode(userId: number, mode: string | undefined) {
		const session = sessions.get(userId);
		if (!session) return;

		const now = os.clock();
		if (session.mode !== undefined) {
			session.modeSeconds.set(
				session.mode,
				(session.modeSeconds.get(session.mode) ?? 0) + now - session.modeSince,
			);
		}
		session.mode = mode;
		session.modeSince = now;
	}

	/** The player's session summary, removing the record; undefined when none was started */
	export function takeSession(userId: number) {
		setSessionMode(userId, undefined);
		const session = sessions.get(userId);
		if (!session) return undefined;
		sessions.delete(userId);

		const minutes = (seconds: number) => math.round(seconds / 6) / 10;
		const modeMinutes = new Map<string, number>();
		for (const [mode, seconds] of session.modeSeconds) modeMinutes.set(mode, minutes(seconds));

		return {
			minutes: minutes(os.clock() - session.started),
			modeMinutes: plainOrUndefined(modeMinutes),
			counts: plainOrUndefined(session.counts),
		};
	}

	/** A kick the game makes on its own, not a moderator or the anticheat: `reason` says which rule */
	export function reportSystemKick(userId: number, reason: string) {
		publish("game.player_kick", { userId, source: "system", privateReason: truncate(reason, 1000) });
	}

	/** Counts `key` in `group`, for the next `server_stats`; a group holds at most MAX_TALLY_KEYS keys */
	export function tally(group: string, key: string) {
		let counts = tallies.get(group);
		if (!counts) tallies.set(group, (counts = new Map()));

		const count = counts.get(key);
		if (count !== undefined) counts.set(key, count + 1);
		else if (counts.size() < MAX_TALLY_KEYS) counts.set(key, 1);
	}

	/** Every group's counts since the last call, as plain tables; undefined when nothing was counted */
	export function takeTallies() {
		if (tallies.size() === 0) return undefined;

		const result: { [group in string]: { [key in string]: number } } = {};
		for (const [group, counts] of tallies) result[group] = plainOrUndefined(counts, (key) => truncate(key, 64))!;
		tallies.clear();
		return result;
	}

	/** Messages waiting to be sent, and those lost since the last call */
	export function takeHealth() {
		const health = { queued: queue.size(), dropped };
		dropped = 0;
		return health;
	}

	/**
	 * Sent with the next batch without the server, and with its time rounded down to the hour: a server's id and an
	 * exact time would match its join and leave events and name the sender. For topics that take no server
	 */
	export function publishAnonymous(topic: string, data: unknown) {
		if (!enabled()) return;

		const hour = 60 * 60 * 1000;
		const full = envelope(topic, data);
		queue.push({ eventId: full.eventId, topic: full.topic, at: full.at - (full.at % hour), data: full.data });
		if (queue.size() > MAX_QUEUED) {
			queue.shift();
			dropped++;
		}
	}

	/** Sent right away, bypassing the queue. False when the client did not take it */
	export function publishNow(topic: string, data: unknown): boolean {
		if (!enabled()) return false;
		return send([envelope(topic, data)]) === "accepted";
	}

	/** Counted rather than sent: the same error thrown every frame becomes one event per flush */
	export function reportError(source: ErrorSource, message: string, stack?: string, count = 1) {
		if (!enabled()) return;

		const shortMessage = truncate(message, MAX_MESSAGE);
		const shortStack = stack === undefined ? undefined : truncate(stack, MAX_STACK);
		const key = `${source}\n${shortMessage}\n${shortStack ?? ""}`;
		const existing = errors.get(key);
		if (existing) {
			existing.count += count;
			return;
		}

		errors.set(key, { source, message: shortMessage, stack: shortStack, count });
	}

	/**
	 * A sign of a modified client, recorded and never acted on: `kind` names the rule, `details` what was measured
	 * against it. Counted like errors, so a client repeating it every frame costs one event per flush
	 */
	export function reportSuspicion(userId: number, kind: string, details?: string) {
		if (!enabled()) return;

		const key = `${userId}\n${kind}`;
		const existing = suspicions.get(key);
		if (existing) {
			existing.count++;
			existing.details = details === undefined ? undefined : truncate(details, MAX_MESSAGE);
			return;
		}

		suspicions.set(key, {
			userId,
			kind: truncate(kind, 100),
			details: details === undefined ? undefined : truncate(details, MAX_MESSAGE),
			count: 1,
		});
	}

	/**
	 * Sends everything queued, in batches; stops at the first batch the client could not take.
	 * `waitForRunning` first lets a flush already in flight finish, so the shutdown flush is not skipped by it.
	 */
	export function flush(waitForRunning = false) {
		if (!enabled()) return;
		if (waitForRunning) while (flushing) task.wait();
		if (flushing) return;
		flushing = true;

		try {
			takeMerged();
			while (!queue.isEmpty()) {
				const batch: KafkaEnvelope[] = [];
				while (batch.size() < BATCH_SIZE && !queue.isEmpty()) batch.push(queue.shift()!);

				if (send(batch) === "retry") {
					// back to the front, in order, for the next flush
					for (let i = batch.size() - 1; i >= 0; i--) queue.unshift(batch[i]);
					break;
				}
			}
		} finally {
			flushing = false;
		}
	}

	/** Messages of `topic` with `at` after `since`; undefined when the client could not be read */
	export function readSince(topic: string, since: number): readonly KafkaEnvelope[] | undefined {
		const key = token.get();
		if (key === undefined) return undefined;

		const response = request({
			Url: `${baseUrl.get()}/messages/${topic}?since=${since}`,
			Method: "GET",
			Headers: { Authorization: `Bearer ${key}` },
		});
		if (!response || !response.Success) return undefined;

		const [ok, body] = pcall(() => JSON.deserialize<{ messages: KafkaEnvelope[] }>(response.Body));
		return ok ? body.messages : undefined;
	}
}
