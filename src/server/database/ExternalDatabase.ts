import { ConfigService, HttpService, Players, RunService } from "@rbxts/services";
import { JSON } from "engine/shared/fixes/Json";
import { Objects } from "engine/shared/fixes/Objects";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { Lazy } from "engine/shared/Lazy";
import { t } from "engine/shared/t";
import { ZstdSave } from "server/database/ZstdSave";
import { Kafka } from "server/kafka/Kafka";
import { studioConfig } from "server/StudioConfig";
import { BlocksSerializer } from "shared/building/BlocksSerializer";
import type { PlayerBlockLimits, PlayerDatabaseData } from "server/database/PlayerDatabase";
import type { LatestSerializedBlocks } from "shared/building/BlocksSerializer";

type ErrType =
	| "HTTP" //
	| "OUT_OF_INDEX"
	| "NOT_FOUND"
	| "INCORRECT_TOKEN"
	| "CONFLICT";
type ExternalError = {
	error: string;
	err_type: ErrType;
};
// hash: of the row as now stored, for the next write's ifUnchanged; absent from a backend that does not check writes
type ExternalWritten = { status: string; hash?: string };
type SlotKeys = [ownerID: number, slotID: number];

type BuiltBodies = { readonly ok: true; readonly bodies: string[] } | { readonly ok: false; readonly oversize: number };

/**
 * A ban the bot keeps in the backend's row, in the shape the old backend answered `playerBanned` with: `until` is a
 * Unix time in milliseconds, absent for a permanent ban, and `soft` keeps the player out of public servers only
 */
export const PlayerBan = t.interface({ reason: t.string, until: t.number.orUndefined(), soft: t.boolean });
export type PlayerBan = t.Infer<typeof PlayerBan>;

/** What the backend answers, with a 403, in place of a banned player's row */
export const PlayerBanned = t.interface({
	errorCode: t.const("playerBanned"),
	reason: t.string,
	until: t.number.orUndefined(),
	soft: t.boolean.orUndefined(),
});
export type PlayerBanned = t.Infer<typeof PlayerBanned>;

/** Keeps "answered, no slot" (datastore fallback safe) apart from "unreachable" (fallback lethal). */
export type ExternalRead<T> =
	| { readonly ok: true; readonly value: T | undefined } //
	| { readonly ok: false; readonly error: string };

type PlayerRead = ExternalRead<PlayerDatabaseData> & { readonly banned?: PlayerBanned };

export type ExternalSaveRead =
	| {
			readonly ok: true;
			readonly value: ExternalSave | undefined;
			readonly hashes: RowHashes;
			/** Some backend did not answer, so it may hold a newer copy */
			readonly partial: boolean;
	  }
	| { readonly ok: false; readonly error: string };

export type ExternalWrite =
	// zstd: SaveSlot sent the save as Zstd. hashes: of the rows as now stored, for the next write's ifUnchanged
	| { readonly ok: true; readonly zstd?: boolean; readonly hashes?: RowHashes }
	// conflict: refused for ifUnchanged, the row having changed since it was read; the backend is up
	| { readonly ok: false; readonly error: string; readonly conflict?: true };

type Failed = { readonly ok: false; readonly error: string; readonly conflict?: true };
type BackendWrite = { readonly ok: true; readonly zstd: boolean; readonly hash: string | undefined } | Failed;

const writeAnswer = (body: string, zstd: boolean): BackendWrite => {
	const answer = JSON.deserialize<ExternalError | ExternalWritten>(body);
	if ("error" in answer) {
		return answer.err_type === "CONFLICT"
			? { ok: false, error: answer.error, conflict: true }
			: { ok: false, error: answer.error };
	}

	return { ok: true, zstd, hash: typeIs(answer.hash, "string") ? answer.hash : undefined };
};
/** By backend address, the hash of a slot's row as last read or written there; one that did not answer has none */
export type RowHashes = ReadonlyMap<string, string>;
export type ExternalSlot = {
	index: number;
	blocks: BlocksSerializer.JsonSerializedBlocks;
	blob: buffer; // the same save as Zstd, sent instead when the backend takes it
	zstdOnly?: boolean; // refused rather than sent as JSON when the backend does not take Zstd
	ifUnchanged?: RowHashes | "unread"; // the rows as read; a backend refuses the write if its row changed since
};
export type ExternalSave = {
	readonly blocks: LatestSerializedBlocks;
	readonly measured?: { readonly characters: number; readonly stored: number }; // undefined for a JSON row
	readonly text: string; // the row as served, for zstdCopy
};

export type MigrationResponse = {
	metadata: "SUCCESS" | "FAIL";
	saves: "SUCCESS" | "FAIL";
};

/**
 * The main one, then its backup. Every save goes to all of these, and the newest copy is the one loaded; the last wins a
 * tie
 */
const productionUrls = [
	"https://oe.butterco.ru:1367/overengineered",
	"https://www.ftrookie.com/overengineered",
] as const;
const Outage = {
	cooldown: 30, // seconds; fail fast: the quit-save runs per player inside a ~30s shutdown budget
	patience: 6, // seconds the other backends get once one has answered, before they count as down
} as const;

const Transfer = {
	maxPages: 512, // backend serves big saves in 1MB pages
	fullPage: 999_997, // the backend cuts at 1,000,000 bytes, up to 3 earlier so as not to split a character
	maxBody: 900_000, // nginx refuses bodies past its default 1MB; measured before gzip, so it holds for any body
	minChunk: 32_000, // smaller means something is pathological
} as const;

// a busy server's own traffic keeps `status.healthy` current; a quiet one may not dial for an hour
const Probe = {
	playerThreshold: 5,
	interval: 120, // seconds
} as const;

const migrationFailed: MigrationResponse = { metadata: "FAIL", saves: "FAIL" };

class Backend {
	healthy = true; // observed state; isDown() expiring means retry, not recovered
	private downUntil = 0;
	private lastError = "no requests have failed"; // shown by downError(), else callers only see "unavailable"
	/** What it supports, asked before the first save */
	readonly offers = {
		negotiated: false,
		gzip: false,
		zstd: false,
		ifUnchanged: false,
		// a save read is served as stored, Zstd included, only when asked with ?zstd=true; without, as JSON
		zstdReads: false,
	};

	constructor(readonly url: string) {}

	isDown() {
		return os.clock() < this.downUntil;
	}
	downError() {
		return `The database is unavailable (${this.lastError})`;
	}

	markDown(reason: string) {
		this.healthy = false;
		this.lastError = reason;
		this.downUntil = os.clock() + Outage.cooldown;

		warn(`[ExternalDatabase] ${this.url}: ${reason}`);
		Kafka.reportError("save", `${this.url}: ${reason}`);
	}
	markUp() {
		this.healthy = true;
		this.downUntil = 0;
	}
}

const backends = new Lazy((): readonly Backend[] => {
	const live = () => productionUrls.map((url) => new Backend(url));

	// Studio only, so a stray value can never redirect a live server
	const override = RunService.IsStudio() ? Strings.nonEmpty(studioConfig.get().baseurl) : undefined;
	if (override === undefined) return live();

	const urls = override.split(",").map((url) => (url.sub(-1) === "/" ? url.sub(1, url.size() - 1) : url));
	// a bare host fails the same way a downed backend does, so reject it by name
	const bare = urls.find((url) => !url.startsWith("http://") && !url.startsWith("https://"));
	if (bare !== undefined) {
		warn(
			`[ExternalDatabase] Ignoring baseurl "${bare}": it needs the scheme and the base path, ` +
				`e.g. "${productionUrls[0]}". Using production.`,
		);
		return live();
	}

	warn(`[ExternalDatabase] Talking to ${urls.join(", ")} instead of production.`);
	return urls.map((url) => new Backend(url));
});
const urlsText = () =>
	backends
		.get()
		.map((backend) => backend.url)
		.join(", ");
/** Where the Discord bot's bans, block limits and storage grants count; the others are backups of it */
const mainBackend = () => backends.get()[0];

/**
 * Asks every backend at once and returns the answers in their order. Once one has succeeded the others get
 * {@link Outage}.patience, as a hanging one would otherwise hold up every load and quit-save
 */
const askAll = <T extends { readonly ok: true }>(ask: (backend: Backend) => T | Failed): readonly (T | Failed)[] => {
	const all = backends.get();
	if (all.size() === 1) return [ask(all[0])];

	const answers = new Map<Backend, T | Failed>();
	for (const backend of all) {
		task.spawn(() => {
			const [ran, answer] = pcall(() => ask(backend));
			answers.set(backend, ran ? (answer as T | Failed) : { ok: false, error: tostring(answer) });
		});
	}

	let succeededAt: number | undefined;
	while (answers.size() < all.size()) {
		if (succeededAt === undefined) {
			if (all.any((backend) => answers.get(backend)?.ok === true)) succeededAt = os.clock();
		} else if (os.clock() - succeededAt > Outage.patience) {
			// not marked down: one slow request is no outage, and a request that fails marks its backend itself
			break;
		}

		task.wait();
	}

	return all.map((backend) => answers.get(backend) ?? { ok: false, error: `${backend.url} did not answer in time` });
};

// cached even when missing: GetConfigAsync yields, and re-reading it per write stalls
const writeToken = new Lazy((): string | undefined => {
	// not PlaceId === 0: Studio on a published place has a real PlaceId and no ConfigService TOKEN
	if (RunService.IsStudio()) {
		const token = Strings.nonEmpty(studioConfig.get().writetoken);

		// warn, not $log: log macros are off by default
		warn(
			token === undefined
				? "[ExternalDatabase] No write token: Studio is READ-ONLY against the external database. Loads " +
						"work; saves queue in the datastore and never leave this session. Put a writetoken in " +
						".env as WRITETOKEN to write for real."
				: `[ExternalDatabase] WRITES ARE LIVE: this Studio session will save into ${urlsText()}`,
		);
		return token;
	}

	let token: string | undefined;
	try {
		token = Strings.nonEmpty(ConfigService.GetConfigAsync().GetValue("TOKEN") as string | undefined);
	} catch (err) {
		$err(`Could not read the write token: ${err}`);
	}

	if (token !== undefined) return token;

	warn(
		"[ExternalDatabase] No write token. NOTHING can be saved to the external database — every " +
			"save will queue in the datastore instead.",
	);
	return undefined;
});

const request = (options: RequestAsyncRequest): RequestAsyncResponse => {
	const started = os.clock();
	const [ok, result] = pcall(() => HttpService.RequestAsync(options));

	// a bad URL, throttling and a dead backend look identical without status and timing
	if (RunService.IsStudio()) {
		const took = math.floor((os.clock() - started) * 1000);
		const response = result as RequestAsyncResponse;
		const outcome = ok ? `HTTP ${response.StatusCode}, ${response.Body.size()} bytes` : `FAILED -> ${result}`;

		print(`[db] ${options.Method ?? "GET"} ${options.Url}\n     -> ${outcome} (${took}ms)`);
	}

	if (!ok) throw result;
	return result as RequestAsyncResponse;
};

const negotiate = (backend: Backend) => {
	if (backend.isDown()) return;

	try {
		const response = request({ Method: "GET", Url: `${backend.url}/capabilities` });
		if (response.StatusCode !== 200 && response.StatusCode !== 404) return; // keep what was negotiated, or the baseline

		// a 404 is a backend from before negotiation, upstream's included
		const offered: {
			readonly gzip?: unknown;
			readonly zstd?: unknown;
			readonly ifUnchanged?: unknown;
			readonly zstdReads?: unknown;
		} = response.StatusCode === 200 ? JSON.deserialize(response.Body) : {};

		backend.offers.gzip = offered.gzip === true;
		backend.offers.zstd = offered.zstd === true;
		backend.offers.ifUnchanged = offered.ifUnchanged === true;
		backend.offers.zstdReads = offered.zstdReads === true;
		backend.offers.negotiated = true;
	} catch (err) {
		backend.markDown(tostring(err));
	}
};
const negotiated = (backend: Backend) => {
	if (!backend.offers.negotiated) negotiate(backend);
	return backend.offers;
};
const compression = (backend: Backend) => (backend.offers.gzip ? Enum.HttpCompression.Gzip : Enum.HttpCompression.None);

const errTypeOf = (body: string | undefined): string | undefined => {
	if (body === undefined || body === "") return undefined;

	const [ok, parsed] = pcall(() => JSON.deserialize(body));
	if (!ok || !typeIs(parsed, "table")) return undefined;

	const errType = (parsed as { readonly err_type?: unknown }).err_type;
	return typeIs(errType, "string") ? errType : undefined;
};

const reportStatus = (backend: Backend, status: number, what: string, body?: string): string => {
	// one corrupt row is not an outage, and no retry fixes it
	if (status >= 500 && errTypeOf(body) === "CORRUPT_ROW") {
		const reason = `${what} is stored corrupted and cannot be read`;
		warn(`[ExternalDatabase] ${reason}`);

		return reason;
	}

	const reason =
		status === 413
			? `${what} is too large for the database (over ~1MB) — HTTP 413`
			: `Got HTTP ${status} from ${backend.url}`;

	// a 4xx is this request's fault; marking down on it would refuse every player's slots over one oversized build
	if (status >= 500) {
		backend.markDown(reason);
	} else {
		warn(`[ExternalDatabase] ${reason}`);
	}

	return reason;
};

type DecodedSave = Omit<ExternalSave, "text">;

/** `decoded`: by Zstd payload, what another backend's copy of the same save already decoded to */
const parseData = (data: string, decoded?: Map<string, DecodedSave>): ExternalSave | undefined => {
	try {
		let node: unknown = JSON.deserialize(data);
		let measured: ExternalSave["measured"];
		let payload: string | undefined;

		// stored rows carry several historical wrappings, a Zstd save one more; unwrap to { version, blocks },
		// bounded against junk
		for (let i = 0; i < 8; i++) {
			if (typeIs(node, "string")) {
				node = JSON.deserialize(node);
				continue;
			}
			if (!typeIs(node, "table")) break;

			const tbl = node as { readonly blocks?: unknown; readonly data?: unknown; readonly zstd?: unknown };
			if (tbl.blocks !== undefined) break;

			if (typeIs(tbl.zstd, "string")) {
				const known = decoded?.get(tbl.zstd);
				if (known) return { ...known, text: data };

				payload = tbl.zstd;
				const inflated = ZstdSave.decode(tbl.zstd);
				measured = { characters: inflated.json.size(), stored: buffer.len(inflated.blob) };
				node = JSON.deserialize(inflated.json);
				continue;
			}

			if (tbl.data === undefined) break;
			node = tbl.data;
		}

		const save: DecodedSave = {
			blocks: BlocksSerializer.jsonToObject(node as BlocksSerializer.JsonSerializedBlocks),
			measured,
		};
		if (payload !== undefined) decoded?.set(payload, save);
		return { ...save, text: data };
	} catch (what) {
		// returned, not thrown: "unreadable" must stay distinguishable from "unreachable"
		$err(`Failed to parse external save data: ${what}`);
		return undefined;
	}
};

// HttpService, not JSON: JSON.deserialize turns tagged values into float32 datatypes, so re-encoding would change them
const storedJson = (text: string): string | undefined => {
	let node: unknown = HttpService.JSONDecode(text);
	for (let i = 0; i < 8; i++) {
		if (typeIs(node, "string")) {
			node = HttpService.JSONDecode(node);
			continue;
		}
		if (!typeIs(node, "table")) return;

		const tbl = node as { readonly blocks?: unknown; readonly data?: unknown; readonly zstd?: unknown };
		if (tbl.zstd !== undefined) return;
		if (tbl.blocks !== undefined) return HttpService.JSONEncode(node);
		if (tbl.data === undefined) return;

		node = tbl.data;
	}
};

const readPageError = (body: string): string | undefined => {
	try {
		return JSON.deserialize<{ error?: string; err_type?: ErrType }>(body)?.error;
	} catch {
		return undefined; // raw save pages are not JSON
	}
};

const buildUploadBodies = (
	UID: number,
	slot: ExternalSlot,
	ifUnchanged: string | undefined,
	uploadID: string,
	payload: string,
	token: string,
	chunk: number,
): BuiltBodies => {
	// the envelope carries the part count, so every cut is found before encoding
	const ends: number[] = [];
	let at = 1;
	while (at <= payload.size()) {
		let stop = Strings.utf8SafeEnd(payload, at + chunk - 1);

		// chunk shorter than one character: take the whole character so `at` advances
		if (stop < at) {
			const nextChar = utf8.offset(payload, 2, at);
			stop = nextChar === undefined ? payload.size() : nextChar - 1;
		}

		ends.push(stop);
		at = stop + 1;
	}

	const bodies: string[] = [];
	let start = 1;

	for (let i = 0; i < ends.size(); i++) {
		const body = JSON.serialize({
			playerID: tostring(UID),
			index: tostring(slot.index),
			uploadID,
			part: i,
			parts: ends.size(),
			data: payload.sub(start, ends[i]),
			token,
			ifUnchanged,
		});

		if (body.size() > Transfer.maxBody) return { ok: false, oversize: body.size() }; // first overflow sizes the next try

		bodies.push(body);
		start = ends[i] + 1;
	}

	return { ok: true, bodies };
};

const uploadInChunks = (
	backend: Backend,
	UID: number,
	slot: ExternalSlot,
	ifUnchanged: string | undefined,
	payload: string,
	token: string,
	zstd: boolean,
): BackendWrite => {
	const uploadID = HttpService.GenerateGUID(false);

	// every part is sized before any is sent; the first try assumes no JSON escaping, its overflow measures it
	let chunk: number = Transfer.maxBody;
	let bodies: string[] | undefined;

	for (let attempt = 0; attempt < 8; attempt++) {
		const built = buildUploadBodies(UID, slot, ifUnchanged, uploadID, payload, token, chunk);
		if (built.ok) {
			bodies = built.bodies;
			break;
		}

		// the fixed envelope makes body size non-linear in chunk, hence the 1024 margin
		const fitted = math.floor((chunk * Transfer.maxBody) / built.oversize) - 1024;
		if (fitted < Transfer.minChunk || fitted >= chunk) break;

		chunk = fitted;
	}

	if (bodies === undefined) {
		return { ok: false, error: "This build cannot be split small enough to send" };
	}

	// the last part's answer is the commit's
	let written: BackendWrite = { ok: false, error: "Nothing was sent" };
	for (const body of bodies) {
		const response = request({
			Method: "POST",
			Headers: { "Content-Type": "application/json" },
			Url: `${backend.url}/save/chunk`,
			Body: body,
			Compress: compression(backend),
		});

		if (response.StatusCode !== 200) {
			return { ok: false, error: reportStatus(backend, response.StatusCode, "This build", response.Body) };
		}

		backend.markUp();

		written = writeAnswer(response.Body, zstd);
		if (!written.ok) return written;
	}

	return written;
};

// the backend hashes the row it serves the same way
const hashOf = (text: string): string => {
	const encoding = game.GetService("EncodingService");
	const digest = encoding.ComputeStringHash(text, Enum.HashAlgorithm.Sha256);
	return buffer.tostring(encoding.Base64Encode(buffer.fromstring(digest)));
};

// a session holding stand-in data must never push it upstream, whatever token it was given
let forcedReadOnly = false;
const liveWriteToken = () => (forcedReadOnly ? undefined : writeToken.get());

// print, not $log: log macros are off by default
if (RunService.IsStudio()) {
	task.spawn(() => {
		print(`[db] base urls ..: ${urlsText()}`);
		print(`[db] writes .....: ${writeToken.get() !== undefined ? "LIVE" : "off (read-only)"}`);
		print(`[db] http enabled: ${HttpService.HttpEnabled}`);
	});
}

export namespace ExternalDatabase {
	/** Stores Zstd and refuses a write to a row changed since it was read: rewriting a row as Zstd needs both. */
	export const canCompress = () => {
		for (const backend of backends.get()) {
			const offered = negotiated(backend);
			if (!offered.zstd || !offered.ifUnchanged) return false;
		}
		return true;
	};

	/** Refuses a write with ifUnchanged to a row changed since it was read, and returns each written row's hash */
	export const checksWrites = () => backends.get().any((backend) => negotiated(backend).ifUnchanged);

	/**
	 * A JSON row's save as Zstd, unchanged apart from the encoding; undefined for a Zstd row, or unless the copy loads as
	 * exactly the same save.
	 */
	export const zstdCopy = (
		before: ExternalSave,
	): { readonly blob: buffer; readonly characters: number } | undefined => {
		const json = storedJson(before.text);
		if (json === undefined) return;

		const blob = ZstdSave.compress(json);
		const after = parseData(HttpService.JSONEncode({ zstd: ZstdSave.toBase64(blob) }));
		if (after === undefined) return;

		// deep, not by serialized text: table key order is not kept, so equal saves serialize differently
		const loads = (save: ExternalSave) => BlocksSerializer.objectToJson(save.blocks);
		return Objects.deepEquals(loads(before), loads(after)) ? { blob, characters: json.size() } : undefined;
	};

	/** Refuses every write for the rest of the session, token or not. */
	export const forceReadOnly = () => {
		forcedReadOnly = true;
		warn(
			"[ExternalDatabase] Forced READ-ONLY: this session holds placeholder saves, so nothing is written upstream.",
		);
	};

	/** Reachable and writable: reads work without a token, so a tokenless server would load slots and drop every save. */
	/** False from a request that marked it down until one succeeds again */
	export const isHealthy = () => backends.get().any((backend) => backend.healthy);
	export const isAvailable = () => isHealthy() && (RunService.IsStudio() || writeToken.get() !== undefined);

	/**
	 * The main backend's, or a backup's while that one is down or has none. A player is new only when every backend says
	 * so: a blank row would replace the real one
	 */
	export const GetPlayer = (UID: number): PlayerRead => {
		let failed: PlayerRead | undefined;
		for (const backend of backends.get()) {
			const read = getPlayer(backend, UID);
			if (read.banned || (read.ok && read.value !== undefined)) return read;
			if (!read.ok) failed ??= read;
		}
		return failed ?? { ok: true, value: undefined };
	};
	const getPlayer = (backend: Backend, UID: number): PlayerRead => {
		if (backend.isDown()) return { ok: false, error: backend.downError() };

		try {
			const response = request({
				Method: "GET",
				// a soft ban keeps the player off public servers only, and a reserved server has an id too
				Url: `${backend.url}/player/${UID}${game.PrivateServerId !== "" ? "?private=true" : ""}`,
			});

			if (response.StatusCode === 403) {
				const [parsed, banned] = pcall(() => JSON.deserialize(response.Body));
				if (parsed && t.typeCheck(banned, PlayerBanned)) {
					backend.markUp();
					return { ok: false, error: "The player is banned", banned };
				}
			}

			if (response.StatusCode !== 200 && response.StatusCode !== 404) {
				return {
					ok: false,
					error: reportStatus(backend, response.StatusCode, "The player row", response.Body),
				};
			}

			backend.markUp();
			if (response.StatusCode === 404) return { ok: true, value: undefined };

			// backend answers a miss with HTTP 200 and `{ error }`
			const body = JSON.deserialize(response.Body) as {
				readonly error?: string;
				readonly data?: PlayerDatabaseData | string;
			};
			if (body.error !== undefined || body.data === undefined) return { ok: true, value: undefined };

			const value = typeIs(body.data, "string") ? JSON.deserialize<PlayerDatabaseData>(body.data) : body.data;

			return { ok: true, value };
		} catch (err) {
			backend.markDown(tostring(err));
			return { ok: false, error: tostring(err) };
		}
	};

	/** Goes to every backend; the answer is the main one's, as that is the row {@link GetPlayer} reads */
	export const SetPlayer = (UID: number, data: PlayerDatabaseData): ExternalWrite => {
		const answers = askAll((backend) => setPlayer(backend, UID, data));
		return answers[0];
	};
	const setPlayer = (backend: Backend, UID: number, data: PlayerDatabaseData): { readonly ok: true } | Failed => {
		if (backend.isDown()) return { ok: false, error: backend.downError() };

		const token = liveWriteToken();
		if (!token) return { ok: false, error: "No write token was found" };

		try {
			const response = request({
				Method: "POST",
				Headers: {
					"Content-Type": "application/json",
				},
				Url: `${backend.url}/player`,
				Body: JSON.serialize({
					playerID: tostring(UID),
					data,
					token,
				}),
			});

			if (response.StatusCode !== 200) {
				return {
					ok: false,
					error: reportStatus(backend, response.StatusCode, "The player row", response.Body),
				};
			}

			backend.markUp();

			const body = JSON.deserialize<ExternalError | { status: string }>(response.Body);
			if ("error" in body) return { ok: false, error: body.error };

			return { ok: true };
		} catch (err) {
			backend.markDown(tostring(err));
			return { ok: false, error: tostring(err) };
		}
	};

	/** Row keys the backend changed and this game has not pushed back yet; empty when there are none. */
	export const GetPendingChanges = (UID: number): ExternalRead<Partial<PlayerDatabaseData>> => {
		const backend = mainBackend();
		if (backend.isDown()) return { ok: false, error: backend.downError() };

		try {
			const response = request({
				Method: "GET",
				Url: `${backend.url}/player/${UID}/pending`,
			});

			if (response.StatusCode !== 200) {
				return {
					ok: false,
					error: reportStatus(backend, response.StatusCode, "The pending changes", response.Body),
				};
			}

			backend.markUp();
			return { ok: true, value: JSON.deserialize<Partial<PlayerDatabaseData>>(response.Body) };
		} catch (err) {
			backend.markDown(tostring(err));
			return { ok: false, error: tostring(err) };
		}
	};

	/** Sets one block limit upstream, pending until a mirror carries it; undefined removes it. */
	export const SetBlockLimit = (
		UID: number,
		blockId: string,
		limit: number | undefined,
	): ExternalRead<PlayerBlockLimits> => {
		const backend = mainBackend();
		if (backend.isDown()) return { ok: false, error: backend.downError() };

		const token = liveWriteToken();
		if (!token) return { ok: false, error: "No write token was found" };

		try {
			const response = request({
				Method: "POST",
				Headers: {
					"Content-Type": "application/json",
				},
				Url: `${backend.url}/player/blocks`,
				Body: JSON.serialize({
					playerID: tostring(UID),
					blockId,
					limit,
					token,
				}),
			});

			if (response.StatusCode !== 200) {
				return {
					ok: false,
					error: reportStatus(backend, response.StatusCode, "The block limit", response.Body),
				};
			}

			backend.markUp();

			const body = JSON.deserialize<ExternalError | { blocks: PlayerBlockLimits }>(response.Body);
			if ("error" in body) return { ok: false, error: body.error };

			return { ok: true, value: body.blocks };
		} catch (err) {
			backend.markDown(tostring(err));
			return { ok: false, error: tostring(err) };
		}
	};

	/** A stored slot's text, as a save page joined back together, in any of the wrappings it has been stored in */
	export const parseSave = (data: string) => parseData(data);

	/** The newest copy any backend has. Never throws. */
	export const GetSave = (keys: SlotKeys): ExternalSaveRead => {
		const started = os.clock();
		const result = newestSave(keys);
		Kafka.publish("game.slot_op", {
			userId: keys[0],
			slot: keys[1],
			op: "load",
			ms: math.round((os.clock() - started) * 1000),
			// the row as served; absent for a slot that does not exist
			bytes: result.ok ? result.value?.text.size() : undefined,
			error: result.ok ? undefined : Kafka.truncate(result.error, 500),
		});
		return result;
	};
	const newestSave = (keys: SlotKeys): ExternalSaveRead => {
		const decoded = new Map<string, DecodedSave>();
		const answers = askAll((backend) => getSave(backend, keys, decoded));
		const hashes = new Map<string, string>();
		let newest: ExternalSave | undefined;
		let failure: string | undefined;

		backends.get().forEach((backend, i) => {
			const answer = answers[i];
			if (!answer.ok) {
				failure ??= answer.error;
				return;
			}

			hashes.set(backend.url, hashOf(answer.value?.text ?? ""));
			if (answer.value === undefined) return;
			// legacy rows have no savedAt and count as oldest; on a tie the later wins, as the game only wrote those there
			if (newest === undefined || (answer.value.blocks.savedAt ?? 0) >= (newest.blocks.savedAt ?? 0)) {
				newest = answer.value;
			}
		});

		if (hashes.isEmpty()) return { ok: false, error: failure ?? "No database answered" };
		return { ok: true, value: newest, hashes, partial: failure !== undefined };
	};
	const getSave = (
		backend: Backend,
		[ownerID, slotID]: SlotKeys,
		decoded?: Map<string, DecodedSave>,
	): { readonly ok: true; readonly value: ExternalSave | undefined } | Failed => {
		if (backend.isDown()) return { ok: false, error: backend.downError() };
		const query = negotiated(backend).zstdReads ? "?zstd=true" : "";
		if (backend.isDown()) return { ok: false, error: backend.downError() }; // negotiating can be what found it down

		let body: string;
		let reported = false;

		try {
			const fetchPage = (page: number) => {
				const response = request({
					Method: "GET",
					Url: `${backend.url}/save/${ownerID}/${slotID}/${page}${query}`,
				});
				// thrown, so "unreadable" never reads as "no slot"
				if (response.StatusCode !== 200 && response.StatusCode !== 404) {
					reported = true;
					throw reportStatus(backend, response.StatusCode, "The slot", response.Body);
				}
				return response;
			};

			const first = fetchPage(0);
			if (first.StatusCode === 404) return { ok: true, value: undefined };
			if (readPageError(first.Body) !== undefined) return { ok: true, value: undefined };

			body = first.Body;
			let last = first.Body;

			for (let page = 1; page < Transfer.maxPages; page++) {
				// a row is one JSON object: a page that is not full and closes it is the last
				if (last.size() < Transfer.fullPage && last.sub(-1) === "}") break;

				const response = fetchPage(page);
				if (response.StatusCode === 404) break;
				if (readPageError(response.Body) !== undefined) break;

				last = response.Body;
				body += last;
			}
		} catch (err) {
			if (!reported) backend.markDown(tostring(err)); // only a dead socket arrives unreported

			return { ok: false, error: tostring(err) };
		}

		backend.markUp();

		const value = parseData(body, decoded);
		if (value === undefined) {
			// "no slot" here would let the player overwrite it
			return { ok: false, error: "Failed to parse the external save data" };
		}

		return { ok: true, value };
	};

	/** Never throws; the caller decides what to do when the backend is down. */
	export const SaveSlot = (UID: number, slot: ExternalSlot): ExternalWrite => {
		const started = os.clock();
		const result = saveEverywhere(UID, slot);
		Kafka.publish("game.slot_op", {
			userId: UID,
			slot: slot.index,
			op: "save",
			ms: math.round((os.clock() - started) * 1000),
			// the save as Zstd, whichever form was sent
			bytes: buffer.len(slot.blob),
			error: result.ok ? undefined : Kafka.truncate(result.error, 500),
		});
		return result;
	};
	/** One backend taking it is enough: a load compares them all, and SlotDatabase knows when one it cannot reach is newer */
	const saveEverywhere = (UID: number, slot: ExternalSlot): ExternalWrite => {
		const answers = askAll((backend) => saveSlot(backend, UID, slot));

		// a row changed somewhere since it was read, so the caller has to compare the copies before anything stands
		const conflict = answers.find((answer) => !answer.ok && answer.conflict === true);
		if (conflict && !conflict.ok) return conflict;

		const hashes = new Map<string, string>();
		let zstd = true;
		let failure: Failed | undefined;
		let taken = false;
		backends.get().forEach((backend, i) => {
			const answer = answers[i];
			if (!answer.ok) {
				failure ??= answer;
				return;
			}

			taken = true;
			zstd = zstd && answer.zstd;
			if (answer.hash !== undefined) hashes.set(backend.url, answer.hash);
		});

		if (!taken) return failure ?? { ok: false, error: "No database answered" };
		return { ok: true, zstd, hashes };
	};
	/** The condition for one backend's write; one that did not answer the caller's read is read now */
	const expectedRow = (backend: Backend, UID: number, slot: ExternalSlot): string | undefined | Failed => {
		if (slot.ifUnchanged === undefined || slot.ifUnchanged === "unread") return slot.ifUnchanged;

		const known = slot.ifUnchanged.get(backend.url);
		if (known !== undefined) return known;

		const read = getSave(backend, [UID, slot.index]);
		if (!read.ok) return read;
		if ((read.value?.blocks.savedAt ?? 0) > (slot.blocks.savedAt ?? 0)) {
			return { ok: false, error: `${backend.url} has a newer save`, conflict: true };
		}
		return hashOf(read.value?.text ?? "");
	};
	const saveSlot = (backend: Backend, UID: number, slot: ExternalSlot): BackendWrite => {
		if (backend.isDown()) return { ok: false, error: backend.downError() };

		const token = liveWriteToken();
		if (!token) return { ok: false, error: "No write token was found" };

		const offered = negotiated(backend);
		const zstd = offered.zstd;
		if (backend.isDown()) return { ok: false, error: backend.downError() }; // negotiating can be what found it down
		if (slot.zstdOnly && !zstd) return { ok: false, error: "The database does not take Zstd" };
		// sent only where offered; a backend that does not check would ignore it at best
		const ifUnchanged = offered.ifUnchanged ? expectedRow(backend, UID, slot) : undefined;
		if (typeIs(ifUnchanged, "table")) return ifUnchanged;

		try {
			// { version, blocks }, the shape the stored rows hold, or that as Zstd; parseData reads both
			const data = zstd ? { zstd: ZstdSave.toBase64(slot.blob) } : slot.blocks;
			const body = JSON.serialize({
				playerID: tostring(UID),
				index: tostring(slot.index),
				data,
				token,
				ifUnchanged,
			});

			// chunking costs a round trip per part
			if (body.size() > Transfer.maxBody) {
				return uploadInChunks(backend, UID, slot, ifUnchanged, JSON.serialize(data), token, zstd);
			}

			const response = request({
				Method: "POST",
				Headers: {
					"Content-Type": "application/json",
				},
				Url: `${backend.url}/save`,
				Body: body,
				Compress: compression(backend),
			});

			if (response.StatusCode !== 200) {
				return { ok: false, error: reportStatus(backend, response.StatusCode, "This build", response.Body) };
			}

			backend.markUp();
			return writeAnswer(response.Body, zstd);
		} catch (err) {
			backend.markDown(tostring(err));
			return { ok: false, error: tostring(err) };
		}
	};

	/** Never throws: the result is the reply to an admin's destructive op, and a throw leaves it unanswered. */
	export const MigratePlayer = (fromPlayer: number, toPlayer: number): MigrationResponse => {
		// on every backend or none: a copy left out would hold the old saves, and a load could pick them
		if (backends.get().any((backend) => backend.isDown())) return migrationFailed;

		let result: MigrationResponse = { metadata: "SUCCESS", saves: "SUCCESS" };
		for (const backend of backends.get()) {
			const answer = migratePlayer(backend, fromPlayer, toPlayer);
			result = {
				metadata: answer.metadata === "SUCCESS" ? result.metadata : "FAIL",
				saves: answer.saves === "SUCCESS" ? result.saves : "FAIL",
			};
		}
		return result;
	};
	const migratePlayer = (backend: Backend, fromPlayer: number, toPlayer: number): MigrationResponse => {
		const token = liveWriteToken();
		if (!token) return migrationFailed;

		print(`Migrating saves from ${fromPlayer} to ${toPlayer}`);

		// curl -X POST -H "Content-Type: application/json" -d '{"fromID":"238427763", "toID":"10897692300", "token":""}' https://ftrookie.com/overengineered/migrate
		try {
			const response = request({
				Method: "POST",
				Headers: {
					"Content-Type": "application/json",
				},
				Url: `${backend.url}/migrate`,
				Body: JSON.serialize({
					fromID: tostring(fromPlayer),
					toID: tostring(toPlayer),
					token,
				}),
			});

			if (response.StatusCode !== 200) {
				reportStatus(backend, response.StatusCode, "The migration", response.Body);
				return migrationFailed;
			}

			backend.markUp();
			return JSON.deserialize<MigrationResponse>(response.Body);
		} catch (err) {
			backend.markDown(`Could not migrate ${fromPlayer} to ${toPlayer}: ${err}`);
			return migrationFailed;
		}
	};

	task.defer(() => {
		while (true as boolean) {
			for (const backend of backends.get()) {
				negotiate(backend); // a backend upgraded or rolled back under a running server
				if (Players.GetPlayers().size() < Probe.playerThreshold) {
					getPlayer(backend, 0); // a miss: the cheapest answer, and it still exercises the whole path
				}
			}

			task.wait(Probe.interval);
		}
	});
}
