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

export type ExternalWrite =
	// zstd: SaveSlot sent the save as Zstd. hash: of the row as now stored, for the next write's ifUnchanged
	| { readonly ok: true; readonly zstd?: boolean; readonly hash?: string }
	// conflict: refused for ifUnchanged, the row having changed since it was read; the backend is up
	| { readonly ok: false; readonly error: string; readonly conflict?: true };

const writeAnswer = (body: string, zstd: boolean): ExternalWrite => {
	const answer = JSON.deserialize<ExternalError | ExternalWritten>(body);
	if ("error" in answer) {
		return answer.err_type === "CONFLICT"
			? { ok: false, error: answer.error, conflict: true }
			: { ok: false, error: answer.error };
	}

	return { ok: true, zstd, hash: typeIs(answer.hash, "string") ? answer.hash : undefined };
};
export type ExternalSlot = {
	index: number;
	blocks: BlocksSerializer.JsonSerializedBlocks;
	blob: buffer; // the same save as Zstd, sent instead when the backend takes it
	zstdOnly?: boolean; // refused rather than sent as JSON when the backend does not take Zstd
	ifUnchanged?: string; // hashOf the row as read; the backend refuses the write if the row has changed since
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

const PRODUCTION_URL = "https://www.ftrookie.com/overengineered";
const Outage = {
	cooldown: 30, // seconds; fail fast: the quit-save runs per player inside a ~30s shutdown budget
} as const;

const Transfer = {
	maxPages: 512, // backend serves big saves in 1MB pages
	maxBody: 900_000, // nginx refuses bodies past its default 1MB; measured before gzip, so it holds for any body
	minChunk: 32_000, // smaller means something is pathological
} as const;

// a busy server's own traffic keeps `status.healthy` current; a quiet one may not dial for an hour
const Probe = {
	playerThreshold: 5,
	interval: 120, // seconds
} as const;

const migrationFailed: MigrationResponse = { metadata: "FAIL", saves: "FAIL" };

const status = {
	healthy: true, // observed state; isDown() expiring means retry, not recovered
	downUntil: 0,
	lastError: "no requests have failed", // shown by downError(), else callers only see "unavailable"
};

// probe the DB for compression support
const capabilities = {
	negotiated: false,
	gzip: false,
	zstd: false,
	ifUnchanged: false,
	// a save read is served as stored, Zstd included, only when asked with ?zstd=true; without, as JSON
	zstdReads: false,
};

const baseUrl = new Lazy((): string => {
	// Studio only, so a stray value can never redirect a live server
	const override = RunService.IsStudio() ? Strings.nonEmpty(studioConfig.get().baseurl) : undefined;
	if (override === undefined) return PRODUCTION_URL;

	// a bare host fails the same way a downed backend does, so reject it by name
	if (!override.startsWith("http://") && !override.startsWith("https://")) {
		warn(
			`[ExternalDatabase] Ignoring baseurl "${override}": it needs the scheme and the base path, ` +
				`e.g. "https://www.ftrookie.com/overengineered". Using production.`,
		);
		return PRODUCTION_URL;
	}

	const url = override.sub(-1) === "/" ? override.sub(1, override.size() - 1) : override;
	warn(`[ExternalDatabase] Talking to ${url} instead of production.`);

	return url;
});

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
				: `[ExternalDatabase] WRITES ARE LIVE: this Studio session will save into ${baseUrl.get()}`,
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

const isDown = () => os.clock() < status.downUntil;
const downError = () => `The database is unavailable (${status.lastError})`;

const markDown = (reason: string) => {
	status.healthy = false;
	status.lastError = reason;
	status.downUntil = os.clock() + Outage.cooldown;

	warn(`[ExternalDatabase] ${reason}`);
	Kafka.reportError("save", reason);
};
const markUp = () => {
	status.healthy = true;
	status.downUntil = 0;
};

const negotiate = () => {
	if (isDown()) return;

	try {
		const response = request({ Method: "GET", Url: `${baseUrl.get()}/capabilities` });
		if (response.StatusCode !== 200 && response.StatusCode !== 404) return; // keep what was negotiated, or the baseline

		// a 404 is a backend from before negotiation, upstream's included
		const offered: {
			readonly gzip?: unknown;
			readonly zstd?: unknown;
			readonly ifUnchanged?: unknown;
			readonly zstdReads?: unknown;
		} = response.StatusCode === 200 ? JSON.deserialize(response.Body) : {};

		capabilities.gzip = offered.gzip === true;
		capabilities.zstd = offered.zstd === true;
		capabilities.ifUnchanged = offered.ifUnchanged === true;
		capabilities.zstdReads = offered.zstdReads === true;
		capabilities.negotiated = true;
	} catch (err) {
		markDown(tostring(err));
	}
};
const negotiated = () => {
	if (!capabilities.negotiated) negotiate();
	return capabilities;
};
const compression = () => (capabilities.gzip ? Enum.HttpCompression.Gzip : Enum.HttpCompression.None);

const errTypeOf = (body: string | undefined): string | undefined => {
	if (body === undefined || body === "") return undefined;

	const [ok, parsed] = pcall(() => JSON.deserialize(body));
	if (!ok || !typeIs(parsed, "table")) return undefined;

	const errType = (parsed as { readonly err_type?: unknown }).err_type;
	return typeIs(errType, "string") ? errType : undefined;
};

const reportStatus = (status: number, what: string, body?: string): string => {
	// one corrupt row is not an outage, and no retry fixes it
	if (status >= 500 && errTypeOf(body) === "CORRUPT_ROW") {
		const reason = `${what} is stored corrupted and cannot be read`;
		warn(`[ExternalDatabase] ${reason}`);

		return reason;
	}

	const reason =
		status === 413
			? `${what} is too large for the database (over ~1MB) — HTTP 413`
			: `Got HTTP ${status} from ${baseUrl.get()}`;

	// a 4xx is this request's fault; marking down on it would refuse every player's slots over one oversized build
	if (status >= 500) {
		markDown(reason);
	} else {
		warn(`[ExternalDatabase] ${reason}`);
	}

	return reason;
};

const parseData = (data: string): ExternalSave | undefined => {
	try {
		let node: unknown = JSON.deserialize(data);
		let measured: ExternalSave["measured"];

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
				const decoded = ZstdSave.decode(tbl.zstd);
				measured = { characters: decoded.json.size(), stored: buffer.len(decoded.blob) };
				node = JSON.deserialize(decoded.json);
				continue;
			}

			if (tbl.data === undefined) break;
			node = tbl.data;
		}

		return {
			blocks: BlocksSerializer.jsonToObject(node as BlocksSerializer.JsonSerializedBlocks),
			measured,
			text: data,
		};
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
			ifUnchanged: slot.ifUnchanged,
		});

		if (body.size() > Transfer.maxBody) return { ok: false, oversize: body.size() }; // first overflow sizes the next try

		bodies.push(body);
		start = ends[i] + 1;
	}

	return { ok: true, bodies };
};

const uploadInChunks = (
	UID: number,
	slot: ExternalSlot,
	payload: string,
	token: string,
	zstd: boolean,
): ExternalWrite => {
	const uploadID = HttpService.GenerateGUID(false);

	// every part is sized before any is sent; the first try assumes no JSON escaping, its overflow measures it
	let chunk: number = Transfer.maxBody;
	let bodies: string[] | undefined;

	for (let attempt = 0; attempt < 8; attempt++) {
		const built = buildUploadBodies(UID, slot, uploadID, payload, token, chunk);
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
	let written: ExternalWrite = { ok: false, error: "Nothing was sent" };
	for (const body of bodies) {
		const response = request({
			Method: "POST",
			Headers: { "Content-Type": "application/json" },
			Url: `${baseUrl.get()}/save/chunk`,
			Body: body,
			Compress: compression(),
		});

		if (response.StatusCode !== 200) {
			return { ok: false, error: reportStatus(response.StatusCode, "This build", response.Body) };
		}

		markUp();

		written = writeAnswer(response.Body, zstd);
		if (!written.ok) return written;
	}

	return written;
};

// a session holding stand-in data must never push it upstream, whatever token it was given
let forcedReadOnly = false;
const liveWriteToken = () => (forcedReadOnly ? undefined : writeToken.get());

// print, not $log: log macros are off by default
if (RunService.IsStudio()) {
	task.spawn(() => {
		print(`[db] base url ...: ${baseUrl.get()}`);
		print(`[db] writes .....: ${writeToken.get() !== undefined ? "LIVE" : "off (read-only)"}`);
		print(`[db] http enabled: ${HttpService.HttpEnabled}`);
	});
}

export namespace ExternalDatabase {
	/** Stores Zstd and refuses a write to a row changed since it was read: rewriting a row as Zstd needs both. */
	export const canCompress = () => {
		const offered = negotiated();
		return offered.zstd && offered.ifUnchanged;
	};

	/** Refuses a write with ifUnchanged to a row changed since it was read, and returns each written row's hash */
	export const checksWrites = () => negotiated().ifUnchanged;

	/** For ExternalSlot.ifUnchanged, of ExternalSave.text: the backend hashes the row it serves the same way. */
	export const hashOf = (text: string): string => {
		const encoding = game.GetService("EncodingService");
		const digest = encoding.ComputeStringHash(text, Enum.HashAlgorithm.Sha256);
		return buffer.tostring(encoding.Base64Encode(buffer.fromstring(digest)));
	};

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
	export const isHealthy = () => status.healthy;
	export const isAvailable = () => status.healthy && (RunService.IsStudio() || writeToken.get() !== undefined);

	export const GetPlayer = (UID: number): ExternalRead<PlayerDatabaseData> & { readonly banned?: PlayerBanned } => {
		if (isDown()) return { ok: false, error: downError() };

		try {
			const response = request({
				Method: "GET",
				// a soft ban keeps the player off public servers only, and a reserved server has an id too
				Url: `${baseUrl.get()}/player/${UID}${game.PrivateServerId !== "" ? "?private=true" : ""}`,
			});

			if (response.StatusCode === 403) {
				const [parsed, banned] = pcall(() => JSON.deserialize(response.Body));
				if (parsed && t.typeCheck(banned, PlayerBanned)) {
					markUp();
					return { ok: false, error: "The player is banned", banned };
				}
			}

			if (response.StatusCode !== 200 && response.StatusCode !== 404) {
				return { ok: false, error: reportStatus(response.StatusCode, "The player row", response.Body) };
			}

			markUp();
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
			markDown(tostring(err));
			return { ok: false, error: tostring(err) };
		}
	};

	export const SetPlayer = (UID: number, data: PlayerDatabaseData): ExternalWrite => {
		if (isDown()) return { ok: false, error: downError() };

		const token = liveWriteToken();
		if (!token) return { ok: false, error: "No write token was found" };

		try {
			const response = request({
				Method: "POST",
				Headers: {
					"Content-Type": "application/json",
				},
				Url: `${baseUrl.get()}/player`,
				Body: JSON.serialize({
					playerID: tostring(UID),
					data,
					token,
				}),
			});

			if (response.StatusCode !== 200) {
				return { ok: false, error: reportStatus(response.StatusCode, "The player row", response.Body) };
			}

			markUp();

			const body = JSON.deserialize<ExternalError | { status: string }>(response.Body);
			if ("error" in body) return { ok: false, error: body.error };

			return { ok: true };
		} catch (err) {
			markDown(tostring(err));
			return { ok: false, error: tostring(err) };
		}
	};

	/** Row keys the backend changed and this game has not pushed back yet; empty when there are none. */
	export const GetPendingChanges = (UID: number): ExternalRead<Partial<PlayerDatabaseData>> => {
		if (isDown()) return { ok: false, error: downError() };

		try {
			const response = request({
				Method: "GET",
				Url: `${baseUrl.get()}/player/${UID}/pending`,
			});

			if (response.StatusCode !== 200) {
				return { ok: false, error: reportStatus(response.StatusCode, "The pending changes", response.Body) };
			}

			markUp();
			return { ok: true, value: JSON.deserialize<Partial<PlayerDatabaseData>>(response.Body) };
		} catch (err) {
			markDown(tostring(err));
			return { ok: false, error: tostring(err) };
		}
	};

	/** Sets one block limit upstream, pending until a mirror carries it; undefined removes it. */
	export const SetBlockLimit = (
		UID: number,
		blockId: string,
		limit: number | undefined,
	): ExternalRead<PlayerBlockLimits> => {
		if (isDown()) return { ok: false, error: downError() };

		const token = liveWriteToken();
		if (!token) return { ok: false, error: "No write token was found" };

		try {
			const response = request({
				Method: "POST",
				Headers: {
					"Content-Type": "application/json",
				},
				Url: `${baseUrl.get()}/player/blocks`,
				Body: JSON.serialize({
					playerID: tostring(UID),
					blockId,
					limit,
					token,
				}),
			});

			if (response.StatusCode !== 200) {
				return { ok: false, error: reportStatus(response.StatusCode, "The block limit", response.Body) };
			}

			markUp();

			const body = JSON.deserialize<ExternalError | { blocks: PlayerBlockLimits }>(response.Body);
			if ("error" in body) return { ok: false, error: body.error };

			return { ok: true, value: body.blocks };
		} catch (err) {
			markDown(tostring(err));
			return { ok: false, error: tostring(err) };
		}
	};

	/** A stored slot's text, as a save page joined back together, in any of the wrappings it has been stored in */
	export const parseSave = parseData;

	export const GetSave = (keys: SlotKeys): ExternalRead<ExternalSave> => {
		const started = os.clock();
		const result = getSave(keys);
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
	const getSave = ([ownerID, slotID]: SlotKeys): ExternalRead<ExternalSave> => {
		if (isDown()) return { ok: false, error: downError() };
		const query = negotiated().zstdReads ? "?zstd=true" : "";
		if (isDown()) return { ok: false, error: downError() }; // negotiating can be what found it down

		let body: string;
		let reported = false;

		try {
			const fetchPage = (page: number) => {
				const response = request({
					Method: "GET",
					Url: `${baseUrl.get()}/save/${ownerID}/${slotID}/${page}${query}`,
				});
				// thrown, so "unreadable" never reads as "no slot"
				if (response.StatusCode !== 200 && response.StatusCode !== 404) {
					reported = true;
					throw reportStatus(response.StatusCode, "The slot", response.Body);
				}
				return response;
			};

			const first = fetchPage(0);
			if (first.StatusCode === 404) return { ok: true, value: undefined };
			if (readPageError(first.Body) !== undefined) return { ok: true, value: undefined };

			body = first.Body;

			for (let page = 1; page < Transfer.maxPages; page++) {
				const response = fetchPage(page);
				if (response.StatusCode === 404) break;
				if (readPageError(response.Body) !== undefined) break;

				body += response.Body;
			}
		} catch (err) {
			if (!reported) markDown(tostring(err)); // only a dead socket arrives unreported

			return { ok: false, error: tostring(err) };
		}

		markUp();

		const value = parseData(body);
		if (value === undefined) {
			// "no slot" here would let the player overwrite it
			return { ok: false, error: "Failed to parse the external save data" };
		}

		return { ok: true, value };
	};

	/** Never throws; the caller decides what to do when the backend is down. */
	export const SaveSlot = (UID: number, slot: ExternalSlot): ExternalWrite => {
		const started = os.clock();
		const result = saveSlot(UID, slot);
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
	const saveSlot = (UID: number, slot: ExternalSlot): ExternalWrite => {
		if (isDown()) return { ok: false, error: downError() };

		const token = liveWriteToken();
		if (!token) return { ok: false, error: "No write token was found" };

		const { zstd, ifUnchanged } = negotiated();
		if (isDown()) return { ok: false, error: downError() }; // negotiating can be what found it down
		if (slot.zstdOnly && !zstd) return { ok: false, error: "The database does not take Zstd" };
		// sent only where offered; a backend that does not check would ignore it at best
		if (!ifUnchanged) slot = { ...slot, ifUnchanged: undefined };

		try {
			// { version, blocks }, the shape the stored rows hold, or that as Zstd; parseData reads both
			const data = zstd ? { zstd: ZstdSave.toBase64(slot.blob) } : slot.blocks;
			const body = JSON.serialize({
				playerID: tostring(UID),
				index: tostring(slot.index),
				data,
				token,
				ifUnchanged: slot.ifUnchanged,
			});

			// chunking costs a round trip per part
			if (body.size() > Transfer.maxBody) {
				return uploadInChunks(UID, slot, JSON.serialize(data), token, zstd);
			}

			const response = request({
				Method: "POST",
				Headers: {
					"Content-Type": "application/json",
				},
				Url: `${baseUrl.get()}/save`,
				Body: body,
				Compress: compression(),
			});

			if (response.StatusCode !== 200) {
				return { ok: false, error: reportStatus(response.StatusCode, "This build", response.Body) };
			}

			markUp();
			return writeAnswer(response.Body, zstd);
		} catch (err) {
			markDown(tostring(err));
			return { ok: false, error: tostring(err) };
		}
	};

	/** Never throws: the result is the reply to an admin's destructive op, and a throw leaves it unanswered. */
	export const MigratePlayer = (fromPlayer: number, toPlayer: number): MigrationResponse => {
		if (isDown()) return migrationFailed;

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
				Url: `${baseUrl.get()}/migrate`,
				Body: JSON.serialize({
					fromID: tostring(fromPlayer),
					toID: tostring(toPlayer),
					token,
				}),
			});

			if (response.StatusCode !== 200) {
				reportStatus(response.StatusCode, "The migration", response.Body);
				return migrationFailed;
			}

			markUp();
			return JSON.deserialize<MigrationResponse>(response.Body);
		} catch (err) {
			markDown(`Could not migrate ${fromPlayer} to ${toPlayer}: ${err}`);
			return migrationFailed;
		}
	};

	task.defer(() => {
		while (true as boolean) {
			negotiate(); // a backend upgraded or rolled back under a running server
			if (Players.GetPlayers().size() < Probe.playerThreshold) {
				GetPlayer(0); // a miss: the cheapest answer, and it still exercises the whole path
			}

			task.wait(Probe.interval);
		}
	});
}
