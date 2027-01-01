import { Players } from "@rbxts/services";
import { Db } from "engine/server/Database";
import { JSON } from "engine/shared/fixes/Json";
import { KeyedLock } from "engine/shared/fixes/Lock";
import { AdminCommands } from "server/BanAdminExploiter";
import { ExternalDatabase } from "server/database/ExternalDatabase";
import { ZstdSave } from "server/database/ZstdSave";
import { Kafka } from "server/kafka/Kafka";
import { BlocksSerializer } from "shared/building/BlocksSerializer";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { CustomRemotes } from "shared/Remotes";
import { SlotsMeta } from "shared/SlotsMeta";
import type { DatabaseBackend } from "engine/server/backend/DatabaseBackend";
import type {
	ExternalRead,
	ExternalSaveRead,
	ExternalWrite,
	MigrationResponse,
	RowHashes,
} from "server/database/ExternalDatabase";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { LatestSerializedBlocks } from "shared/building/BlocksSerializer";

/** Where a slot write actually landed — or why it landed nowhere. Never "probably saved". */
export type SlotWriteResult =
	{ readonly ok: true; readonly durable: "external" | "datastore" } | { readonly ok: false; readonly error: string };

/** If a slot is actually available externally, not just in the datastore */
export type ExportError =
	"NotExportable" | "StillSyncing" | "Unreachable" | "Empty" | "NoVersion" | "NotSynced" | "NumberUnavailable";
export type ExportRead =
	| { readonly ok: true; readonly value: LatestSerializedBlocks }
	| { readonly ok: false; readonly error: "LocalOnly"; readonly value: LatestSerializedBlocks }
	| { readonly ok: false; readonly error: ExportError };

/**
 * Within-session scratch, rewritten on EVERY ride start and never read again — HTTP would burn the quota.
 * The quit slot is deliberately NOT here: the datastore dies with the experience, so the last thing we know
 * about a player has to outlive it.
 */
const datastoreOnlySlots = new ReadonlySet<number>([SlotsMeta.lastRunSlotIndex]);

// `characters` of the JSON, which the datastore outbox holds, meet the slot cap; `stored`, the bytes of the Zstd
// the backend stores, meet the player cap. Both are recorded on the slot's meta
const encode = (blocks: LatestSerializedBlocks) => {
	const json = BlocksSerializer.objectToJson(blocks);
	const text = JSON.serialize(json);
	const blob = ZstdSave.compress(text);

	return { json, blob, characters: text.size(), stored: buffer.len(blob) };
};
type Encoded = ReturnType<typeof encode>;
type Measured = { readonly characters: number; readonly stored: number };

// rewrites online players' JSON slots as Zstd in the background, one slot per server at a time like the outbox drain
const Compressor = {
	startDelay: 60, // seconds after joining
	interval: 15, // seconds between slots
} as const;

/** Older versions listed only when the write finished, so up to a slow write later than the save's own time */
const saveTimeSlack = 15_000; // milliseconds

const mb = (size: number) => string.format("%.1f", size / 1_048_576);

/**
 * Which copy of a slot is the slot: the external db's (the source of truth) or the datastore's (outbox and legacy
 * fallback); undefined for neither
 */
const newerCopy = (
	external: LatestSerializedBlocks | undefined,
	stored: LatestSerializedBlocks,
): LatestSerializedBlocks | undefined => {
	// An empty blob WITH a `savedAt` is a real value — a tombstone, or an untouched new slot. Judging by block count
	// alone would let a tombstone lose to the build it exists to erase.
	const hasStored = stored.blocks.size() > 0 || stored.savedAt !== undefined;
	if (external === undefined) return hasStored ? stored : undefined;
	if (!hasStored) return external;

	// Legacy blobs have no `savedAt` and count as oldest. Ties go to the datastore: it was the de-facto write target
	// all along.
	return (stored.savedAt ?? 0) >= (external.savedAt ?? 0) ? stored : external;
};

@injectable
export class SlotDatabase {
	private readonly onlinePlayers = new Set<number>();
	private readonly blocksdb;
	/** Queued saves. In memory only: the payload is durable in the datastore either way, and the next server
	 *  backfills it on first read. This only saves the player from having to reopen the slot. */
	private readonly pendingSync = new Set<string>();
	/** Players with slots the compressor has yet to try, taken in turn */
	private readonly compressQueue: number[] = [];
	/** Per player, the slots tried this session, so one it could not rewrite is not read again every pass */
	private readonly compressTried = new Map<number, Set<number>>();
	// Every read-compare-write of a slot, in the backend or in the outbox, holds that slot's lock: each yields on HTTP,
	// and two interleaved could push an older copy over a newer one, or clear an outbox copy newer than the one pushed
	private readonly slotLocks = new KeyedLock<string>();
	// Per slot, the hashes of its rows in the backends as this server last read or wrote them, sent as every write's
	// ifUnchanged: a backend refuses the write if anything (another server, the bot) wrote its row since
	private readonly upstreamHashes = new Map<string, RowHashes>();
	// Held per player from the storage check until the save lands, so saves of two slots cannot both pass the cap
	private readonly storageLocks = new KeyedLock<number>();

	constructor(
		private readonly datastore: DatabaseBackend<
			BlocksSerializer.JsonSerializedBlocks,
			[ownerId: number, slotId: number]
		>,
		@inject private readonly players: PlayerDatabase,
	) {
		this.blocksdb = new Db<
			LatestSerializedBlocks,
			BlocksSerializer.JsonSerializedBlocks,
			[ownerId: number, slotId: number]
		>(
			this.datastore,
			() => ({ version: BlocksSerializer.latestVersion, blocks: [] }),
			(slot) => BlocksSerializer.jsonToObject(slot),
			(slot) => BlocksSerializer.objectToJson(slot),
		);

		Players.PlayerAdded.Connect((plr) => {
			this.onlinePlayers.add(plr.UserId);
			if (plr.UserId <= 0) return;

			task.delay(Compressor.startDelay, () => {
				if (this.onlinePlayers.has(plr.UserId) && !this.compressQueue.includes(plr.UserId)) {
					this.compressQueue.push(plr.UserId);
				}
			});
		});
		Players.PlayerRemoving.Connect((plr) => {
			this.onlinePlayers.delete(plr.UserId);

			// Roblox Stuido Local Server
			if (plr.UserId <= 0) return;

			// startsWith, not find: `find` matches anywhere, so leaving player 123 also matched key "5123_2".
			const prefix = tostring(plr.UserId) + "_";

			// a write after they leave (the quit save) reads its slot first instead
			for (const [key] of this.upstreamHashes) {
				if (key.startsWith(prefix)) this.upstreamHashes.delete(key);
			}

			for (const [key, { keys }] of this.blocksdb.loadedUnsavedEntries()) {
				if (!key.startsWith(prefix)) continue;

				$log("Saving " + key);
				// only drop it from the cache if the backend actually took it
				if (this.blocksdb.save(keys, key)) {
					this.blocksdb.free(keys, key);
				}
			}
		});

		// Outbox drain, one slot per tick so a backlog cannot storm the ~500 req/min quota. pcall'd because
		// blocksdb.get() throws on a refused read, and that would kill the thread for the server's lifetime.
		task.spawn(() => {
			while (true as boolean) {
				task.wait(15);

				const [ok, err] = pcall(() => this.drainOne());
				if (!ok) $warn(`Outbox drain failed: ${err}`);
			}
		});

		task.spawn(() => {
			while (true as boolean) {
				task.wait(Compressor.interval);

				const [ok, err] = pcall(() => this.compressNext());
				if (!ok) $warn(`Compressing a slot failed: ${err}`);
			}
		});

		AdminCommands.register("migrate", (invoker, arg): Response<MigrationResponse> => {
			const result = ExternalDatabase.MigratePlayer(arg.from, arg.to);
			if (result.metadata !== "SUCCESS" || result.saves !== "SUCCESS") {
				return {
					success: false,
					message: `Migration failed: metadata ${result.metadata}, saves ${result.saves}`,
				};
			}

			// /migrate rewrites rows UPSTAIRS only, and copies blobs verbatim — so they keep the source's
			// `savedAt`, or none at all for a legacy import. The destination's local copies would win the
			// comparison, hide the migration, and then get flushed back over it. Throw them away.
			this.adoptExternal(arg.to);
			return { success: true, ...result };
		});
		AdminCommands.register("updateMeta", (invoker, arg): Response => {
			this.setMeta(arg.plrID, this.getMeta(arg.plrID) ?? []);
			if (!this.players.isDataLoaded(arg.plrID)) {
				return { success: false, message: `Could not load ${arg.plrID}'s data; writes are refused` };
			}

			return { success: true };
		});
		// Cuts a player off from their saves — a punishment, not a deletion. The blocks stay in both stores on
		// purpose, so access can be given back. Do not "fix" this into a real wipe.
		AdminCommands.register("wipeData", (invoker, plrID): Response => {
			this.setMeta(plrID, []);
			if (!this.players.isDataLoaded(plrID)) {
				return { success: false, message: `Could not load ${plrID}'s data; writes are refused` };
			}

			return { success: true };
		});
		AdminCommands.register("unlockSlot", (invoker, { plrID, index }): Response => {
			const meta = this.getMeta(plrID);
			if (!meta.any((s) => s.index === index))
				return { success: false, message: `${plrID} has no slot ${index}` };

			this.setMeta(plrID, SlotsMeta.withSlot(meta, index, { locked: false }));
			if (!this.players.isDataLoaded(plrID)) {
				return { success: false, message: `Could not load ${plrID}'s data; writes are refused` };
			}

			return { success: true };
		});
	}

	private exclusive<T>(userId: number, index: number, func: () => T): T {
		return this.slotLocks.execute(`${userId}_${index}`, func);
	}

	/**
	 * Every read of a slot in the backend. One that was down missed the saves made meanwhile, so when only it answers,
	 * its copy counts only if the slot list knows of no newer save
	 */
	private readUpstream(userId: number, index: number): ExternalSaveRead {
		const read = ExternalDatabase.GetSave([userId, index]);
		if (!read.ok || !read.partial) return read;

		const slot = this.getMeta(userId).find((s) => s.index === index);
		if (!slot) return read;

		const listed = math.max(slot.savedAt ?? 0, (slot.saveTime ?? 0) - saveTimeSlack);
		const queued = this.blocksdb.get([userId, index]);
		const newest = math.max(read.value?.blocks.savedAt ?? 0, queued.savedAt ?? 0);
		const missing = read.value === undefined && slot.blocks > 0 && queued.blocks.isEmpty();
		if (newest >= listed && !missing) return read;

		return { ok: false, error: "The newest copy of this slot is in a database that does not answer" };
	}
	/** Records the rows as just read from the backend, for the next write's ifUnchanged */
	private sawUpstream(userId: number, index: number, hashes: RowHashes) {
		this.upstreamHashes.set(`${userId}_${index}`, hashes);
	}
	private wroteUpstream(userId: number, index: number, written: ExternalWrite) {
		const key = `${userId}_${index}`;
		// unknown after a refusal, a failure that may have landed anyway, or a backend that returns no hash
		if (written.ok && written.hashes !== undefined) this.upstreamHashes.set(key, written.hashes);
		else this.upstreamHashes.delete(key);
	}
	/** ifUnchanged for a write to the slot, reading the row first if this server never saw it */
	private expectedUpstream(userId: number, index: number): RowHashes | "unread" | undefined {
		if (!ExternalDatabase.checksWrites()) return;

		const key = `${userId}_${index}`;
		if (!this.upstreamHashes.has(key)) {
			const read = ExternalDatabase.GetSave([userId, index]);
			// Unread is not unchanged: a read can fail without the backend being down (pages served from two saves
			// either side of a write), and no condition would let this write over whatever is there. This one
			// matches no row, so the write is refused and settled by a re-read
			if (!read.ok) return "unread";
			this.sawUpstream(userId, index, read.hashes);
		}

		return this.upstreamHashes.get(key);
	}

	private ensureValidSlotIndex(userId: number, index: number) {
		if (SlotsMeta.getSpecial(index)) return;

		const player = Players.GetPlayerByUserId(userId);
		if (!player) return;

		if (index >= 0 && index < GameDefinitions.getMaxSlots(player)) {
			return;
		}

		if (SlotsMeta.isTestSlot(index)) {
			return;
		}

		throw "Invalid slot index " + index;
	}

	private notEmpty = (arr: readonly SlotMeta[] | undefined): arr is readonly SlotMeta[] =>
		arr !== undefined && arr.size() > 0;

	private getMeta(userId: number) {
		// PlayerDatabase.get already falls back to the external db, so a second fetch here would only yield
		// again and hand back a staler row.
		const slots = this.players.get(userId)?.slots;
		return this.notEmpty(slots) ? slots : [];
	}

	private setMeta(userId: number, slots: readonly SlotMeta[]) {
		this.players.set(userId, { ...this.players.get(userId), slots });

		if (!this.onlinePlayers.has(userId)) {
			for (const slot of slots) {
				if (this.blocksdb.save([userId, slot.index])) {
					this.blocksdb.free([userId, slot.index]);
				}
			}

			$log(`Saving data of the OFFLINE player ${userId}`);
		}
	}

	getBlocks(userId: number, index: number): LatestSerializedBlocks {
		this.ensureValidSlotIndex(userId, index);
		return this.blocksdb.get([userId, index]);
	}

	/**
	 * Newest of the external db (source of truth) and the datastore (outbox + legacy fallback).
	 *
	 * `ok: false` means UNREACHABLE, and callers must NOT quietly serve the datastore copy: a stale read
	 * followed by a save stamps the OLD build as newest, and the flusher then promotes it over the real one.
	 */
	resolveBlocks(userId: number, index: number): ExternalRead<LatestSerializedBlocks> {
		this.ensureValidSlotIndex(userId, index);

		// lastRun never leaves the datastore; no point asking the external db about it.
		if (datastoreOnlySlots.has(index)) {
			const scratch = this.blocksdb.get([userId, index]);
			return { ok: true, value: scratch.blocks.size() > 0 ? scratch : undefined };
		}

		return this.exclusive(userId, index, () => this.resolveExternal(userId, index));
	}
	/**
	 * The copy {@link resolveBlocks} would pick, read without writing anything: nothing is pushed to the backend and no
	 * size is recorded. For showing a slot, never for saving over it. `ok: false` is unreachable, as there
	 */
	peekBlocks(userId: number, index: number): ExternalRead<LatestSerializedBlocks> {
		this.ensureValidSlotIndex(userId, index);

		const stored = this.blocksdb.get([userId, index]);
		if (datastoreOnlySlots.has(index)) return { ok: true, value: stored.blocks.size() > 0 ? stored : undefined };

		const external = this.readUpstream(userId, index);
		if (!external.ok) return { ok: false, error: external.error };

		return { ok: true, value: newerCopy(external.value?.blocks, stored) };
	}
	private resolveExternal(userId: number, index: number): ExternalRead<LatestSerializedBlocks> {
		const external = this.readUpstream(userId, index);
		if (!external.ok) return { ok: false, error: external.error };
		this.sawUpstream(userId, index, external.hashes);

		const stored = this.blocksdb.get([userId, index]);
		const newer = newerCopy(external.value?.blocks, stored);
		if (newer === undefined) return { ok: true, value: undefined };

		// The local copy won, so it belongs in the backend: push it and reclaim the room. With no slot there this is
		// the legacy path, which is what the backfill exists for, or legacy slots sit in the datastore forever.
		if (newer === stored) {
			const encoded = encode(stored);
			const synced = this.syncToExternal(userId, index, encoded);
			this.recordSize(userId, index, encoded, synced.ok ? synced.zstd : undefined);
			return { ok: true, value: stored };
		}

		// newerCopy returns the stored copy whenever nothing is in the backend
		const upstream = external.value!;
		this.recordSize(userId, index, upstream.measured ?? encode(upstream.blocks), upstream.measured !== undefined);
		return { ok: true, value: upstream.blocks };
	}

	// fills in sizes of pre-cap slots, so re-saving a grandfathered build is not growth
	private recordSize(
		userId: number,
		index: number,
		{ characters, stored }: Measured,
		compressed: boolean | undefined,
	) {
		const meta = this.getMeta(userId);
		const slot = meta.find((s) => s.index === index);
		// setMeta on an offline player saves and frees every slot
		if (!slot || (slot.size === characters && slot.stored === stored && slot.compressed === compressed)) return;

		this.setMeta(userId, SlotsMeta.withSlot(meta, index, { size: characters, stored, compressed }));
	}

	// no growth passes, each cap in its own unit: grandfathers pre-cap builds
	private checkStorage(userId: number, index: number, { characters, stored }: Measured): string | undefined {
		const meta = this.getMeta(userId);
		const previous = meta.find((s) => s.index === index);

		// `size` and `stored` are always recorded together. A slot with no `stored` was saved before sizes were
		// recorded: its `size` is left from the 2023-2025 field of that name and matches nothing, so there is no
		// measure to grow from, and the save goes through and records one. A slot not in the meta is new, not unknown
		if (previous !== undefined && previous.stored === undefined) return;

		if (characters > GameDefinitions.SLOT_SIZE_CAP && characters > (previous?.size ?? 0)) {
			return `This build is ${mb(characters)} MB; a slot holds at most ${mb(GameDefinitions.SLOT_SIZE_CAP)} MB`;
		}
		if (!SlotsMeta.countsTowardStorage(index) || stored <= (previous?.stored ?? 0)) return;

		let others = 0;
		for (const slot of meta) {
			if (slot.index === index || !SlotsMeta.countsTowardStorage(slot.index)) continue;
			others += slot.stored ?? 0;
		}

		const cap = GameDefinitions.PLAYER_STORAGE_CAP + (this.players.get(userId).storage ?? 0);
		if (others + stored <= cap) return;

		return `Your saves would use ${mb(others + stored)} of ${mb(cap)} MB. Delete or shrink a slot to make room`;
	}

	/**
	 * The slot exactly as the external db holds it, or why it can't be used yet.
	 * Necessary for the export save system as reference mode depends on the external db.
	 */
	exportableBlocks(userId: number, index: number, ignoreGlobalDB: boolean = false): ExportRead {
		this.ensureValidSlotIndex(userId, index);

		// Static mode: newest copy from either store, the db doesn't need to have it
		if (ignoreGlobalDB) {
			const resolved = this.resolveBlocks(userId, index);
			if (!resolved.ok) return { ok: false, error: "Unreachable" };
			if (resolved.value === undefined || resolved.value.blocks.size() === 0)
				return { ok: false, error: "Empty" };
			return { ok: true, value: resolved.value };
		}

		if (datastoreOnlySlots.has(index)) return { ok: false, error: "NotExportable" };

		return this.exclusive(userId, index, (): ExportRead => {
			if (this.pendingSync.has(`${userId}_${index}`)) return { ok: false, error: "StillSyncing" };

			const external = this.readUpstream(userId, index);
			if (!external.ok) return { ok: false, error: "Unreachable" };
			this.sawUpstream(userId, index, external.hashes);

			const stored = this.blocksdb.get([userId, index]);
			const hasStored = stored.blocks.size() > 0 || stored.savedAt !== undefined;

			// nothing in the backend, only a local copy
			if (external.value === undefined) {
				if (hasStored && stored.blocks.size() > 0) return { ok: false, error: "LocalOnly", value: stored };
				return { ok: false, error: "Empty" };
			}

			// both exist, local copy is newer
			if (hasStored && (stored.savedAt ?? 0) >= (external.value.blocks.savedAt ?? 0)) {
				if (stored.blocks.size() === 0) return { ok: false, error: "Empty" }; // local tombstone
				return { ok: false, error: "NotSynced" };
			}

			if (external.value.blocks.blocks.size() === 0) return { ok: false, error: "Empty" };
			if (external.value.blocks.version === undefined) return { ok: false, error: "NoVersion" };

			this.recordSize(
				userId,
				index,
				external.value.measured ?? encode(external.value.blocks),
				external.value.measured !== undefined,
			);
			return { ok: true, value: external.value.blocks };
		});
	}

	/**
	 * Takes the external db's word for everything, discarding every local copy. Only for an admin migration,
	 * which happens entirely upstairs — the one place where "the datastore might be newer" is a lie.
	 */
	private adoptExternal(userId: number): void {
		const row = ExternalDatabase.GetPlayer(userId);
		if (!row.ok) {
			$warn(`Could not adopt ${userId}'s migrated row: ${row.error}`);
			return;
		}

		// Both sides' indices: the pre-migration ones are stale, and a local blob at a migrated index would
		// win the savedAt tie.
		const indices = new Set<number>();
		for (const slot of this.getMeta(userId)) {
			indices.add(slot.index);
		}
		for (const slot of row.value?.slots ?? []) {
			indices.add(slot.index);
		}

		for (const index of indices) {
			this.pendingSync.delete(`${userId}_${index}`);
			this.upstreamHashes.delete(`${userId}_${index}`);
			this.blocksdb.delete([userId, index]);
		}

		this.players.adopt(userId, row.value ?? {});
		$log(`Adopted ${userId}'s migrated data and dropped ${indices.size()} local slot copies`);
	}

	/** One step of the compressor: the next slot of the next player in turn. */
	private compressNext() {
		const userId = this.compressQueue.shift();
		if (userId === undefined) return;

		if (!this.onlinePlayers.has(userId)) {
			this.compressTried.delete(userId);
			return;
		}
		if (!this.players.isDataLoaded(userId) || !ExternalDatabase.isAvailable() || !ExternalDatabase.canCompress()) {
			this.compressQueue.push(userId);
			return;
		}

		const tried = this.compressTried.get(userId) ?? new Set<number>();
		this.compressTried.set(userId, tried);

		const slot = this.getMeta(userId).find(
			(s) => s.compressed !== true && !datastoreOnlySlots.has(s.index) && !tried.has(s.index),
		);
		if (!slot) {
			this.compressTried.delete(userId);
			return;
		}

		tried.add(slot.index);
		this.exclusive(userId, slot.index, () => this.compressSlot(userId, slot.index));
		this.compressQueue.push(userId);
	}

	private compressSlot(userId: number, index: number) {
		// the queued save recorded its own sizes, and the row here is the one before it
		if (this.pendingSync.has(`${userId}_${index}`)) return;

		const read = this.readUpstream(userId, index);
		if (!read.ok) return;
		this.sawUpstream(userId, index, read.hashes);
		if (read.value === undefined) return;

		// Zstd already: a save since, or another server, wrote it
		if (read.value.measured !== undefined) {
			this.recordSize(userId, index, read.value.measured, true);
			return;
		}

		const copy = ExternalDatabase.zstdCopy(read.value);
		if (copy === undefined) return;
		const { blob, characters } = copy;
		const saveTime = SlotsMeta.get(this.getMeta(userId), index).saveTime;

		// conditional on the row as read: a save landing first refuses this write, and the save stands
		const json = BlocksSerializer.objectToJson(read.value.blocks);
		const written = ExternalDatabase.SaveSlot(userId, {
			index,
			blocks: json,
			blob,
			zstdOnly: true,
			ifUnchanged: read.hashes,
		});
		this.wroteUpstream(userId, index, written);
		if (!written.ok) return;

		// a save that finished meanwhile recorded its own sizes, and those stand
		if (!this.onlinePlayers.has(userId) || SlotsMeta.get(this.getMeta(userId), index).saveTime !== saveTime) return;
		this.recordSize(userId, index, { characters, stored: buffer.len(blob) }, true);

		// the client otherwise learns the new sizes at the next autosave
		const player = Players.GetPlayerByUserId(userId);
		if (player) CustomRemotes.updateSaves.send(player, this.getMeta(userId));

		$log(`Compressed ${userId}'s slot ${index} to ${buffer.len(blob)} bytes`);
	}

	/** One tick of the outbox drain. */
	private drainOne(): void {
		const pending = this.pendingSync.first();
		if (pending === undefined) return;

		const [rawUser, rawIndex] = pending.split("_");
		const userId = tonumber(rawUser);
		const index = tonumber(rawIndex);
		if (userId === undefined || index === undefined) {
			this.pendingSync.delete(pending);
			return;
		}

		this.exclusive(userId, index, () => this.drainSlot(pending, userId, index));
	}
	/** @returns what became of the queued copy: pushed to the backend, dropped as stale (or gone already), or queued */
	private drainSlot(pending: string, userId: number, index: number): "pushed" | "dropped" | "queued" {
		// The queued copy is not automatically the winner: a newer save may have landed upstairs since, from
		// this server or another. Blindly pushing would overwrite it — and a queued tombstone would erase a
		// slot the player has since rebuilt. Same rule as a read.
		const external = this.readUpstream(userId, index);
		if (!external.ok) return "queued"; // still down — leave it queued and retry on the next tick
		this.sawUpstream(userId, index, external.hashes);

		const stored = this.blocksdb.get([userId, index]);

		// Empty and no `savedAt` is just the cache default for an absent key: already reclaimed. Empty WITH
		// one is a real value (tombstone, or an untouched new slot) and still has to go up.
		if (stored.blocks.size() === 0 && stored.savedAt === undefined) {
			this.pendingSync.delete(pending);
			return "dropped";
		}

		if (external.value !== undefined && (external.value.blocks.savedAt ?? 0) > (stored.savedAt ?? 0)) {
			// Upstairs is newer. The queued copy is stale: drop it rather than push it.
			this.pendingSync.delete(pending);
			this.blocksdb.delete([userId, index]);
			return "dropped";
		}

		// Leaves the entry queued on failure, so it is retried on the next tick.
		return this.syncToExternal(userId, index, encode(stored)).ok ? "pushed" : "queued";
	}

	/**
	 * The whole flusher: draining the outbox, backfilling a legacy slot and freeing datastore room are all
	 * "the local copy is newer, so it belongs upstairs". Only dropped once the backend confirms.
	 */
	private syncToExternal(userId: number, index: number, { json, blob }: Encoded): ExternalWrite {
		const ifUnchanged = this.expectedUpstream(userId, index);
		const result = ExternalDatabase.SaveSlot(userId, { index, blocks: json, blob, ifUnchanged });
		this.wroteUpstream(userId, index, result);

		if (!result.ok) {
			$warn(`Could not sync ${userId}'s slot ${index} upstream: ${result.error}`);
			return result;
		}

		// Confirmed upstairs, so the datastore copy is dead weight — and that store is the one running out.
		this.blocksdb.delete([userId, index]);
		this.pendingSync.delete(`${userId}_${index}`);

		$log(`Synced ${userId}'s slot ${index} upstream and reclaimed the datastore copy`);
		return result;
	}
	private stampMeta(
		userId: number,
		index: number,
		blocks: LatestSerializedBlocks,
		measured?: Measured,
		compressed?: boolean,
	) {
		const meta = [...this.getMeta(userId)];
		const slot = SlotsMeta.get(meta, index);
		SlotsMeta.set(meta, {
			...slot,
			blocks: blocks.blocks.size(),
			saveTime: blocks.savedAt ?? DateTime.now().UnixTimestampMillis,
			savedAt: blocks.savedAt,
			size: measured?.characters ?? slot.size,
			stored: measured?.stored ?? slot.stored,
			compressed,
			index,
		});
		this.setMeta(userId, meta);
	}

	/**
	 * Everything but `lastRun` goes to the external db, quit and autosave included. SYNCHRONOUS, so the
	 * player is told the truth instead of an optimistic "saved"; a down backend falls back to the outbox.
	 * Routing comes from the index, not the caller, so no call site can forget it.
	 */
	setBlocks(userId: number, index: number, blocks: LatestSerializedBlocks | undefined): SlotWriteResult {
		this.ensureValidSlotIndex(userId, index);

		// We never learned what this player owns, so we cannot know what we would overwrite. lastRun is exempt:
		// ride -> build restores from it, so refusing that write would delete the build we are protecting.
		if (!datastoreOnlySlots.has(index) && !this.players.isDataLoaded(userId)) {
			return { ok: false, error: "Your saves could not be loaded, so nothing can be written yet" };
		}

		const creating = blocks === undefined;
		blocks ??= {
			version: BlocksSerializer.latestVersion,
			blocks: [],
			savedAt: DateTime.now().UnixTimestampMillis,
		};

		if (datastoreOnlySlots.has(index)) {
			// Fire-and-forget: Db retries a failed write instead of dropping it, and nobody awaits the answer.
			this.blocksdb.set([userId, index], blocks);
			this.stampMeta(userId, index, blocks);

			return { ok: true, durable: "datastore" };
		}

		return this.exclusive(userId, index, () => {
			// The caller judged the slot new before this lock. A save holding the lock meantime (the client lists a new
			// slot before its save finishes, so it can be renamed then) has since listed it, and must not be emptied
			if (creating && this.getMeta(userId).any((s) => s.index === index)) {
				return { ok: true, durable: this.pendingSync.has(`${userId}_${index}`) ? "datastore" : "external" };
			}

			return this.storageLocks.execute(userId, () => this.writeExternal(userId, index, blocks));
		});
	}
	private writeExternal(userId: number, index: number, blocks: LatestSerializedBlocks): SlotWriteResult {
		const encoded = encode(blocks);
		const refused = this.checkStorage(userId, index, encoded);
		if (refused !== undefined) {
			Kafka.publish("game.slot_op", {
				userId,
				slot: index,
				op: "refused",
				characters: encoded.characters,
				bytes: encoded.stored,
				error: refused,
			});
			return { ok: false, error: refused };
		}

		// each block id once per save: how many saved builds use it, whatever the number of copies
		const ids = new Set<string>();
		for (const block of blocks.blocks) ids.add(block.id);
		for (const id of ids) Kafka.tally("savedBuildsUsing", id);

		const ifUnchanged = this.expectedUpstream(userId, index);
		const external = ExternalDatabase.SaveSlot(userId, {
			index,
			blocks: encoded.json,
			blob: encoded.blob,
			ifUnchanged,
		});
		this.wroteUpstream(userId, index, external);

		if (external.ok) {
			// A local copy left behind is not just dead weight: queued, the drain would push it back over this
			// very save, and a queued tombstone would erase the build we just wrote.
			this.pendingSync.delete(`${userId}_${index}`);
			this.blocksdb.delete([userId, index]);

			this.stampMeta(userId, index, blocks, encoded, external.zstd);
			return { ok: true, durable: "external" };
		}

		// Outbox. Freshest `savedAt`, so both the flusher and resolveBlocks see it as the winner.
		const pending = `${userId}_${index}`;
		this.pendingSync.add(pending);

		if (!this.blocksdb.setAndSave([userId, index], blocks)) {
			// Neither store took it: an oversized build blows the 4MB key limit.
			return {
				ok: false,
				error: "The database is unavailable, and this build is too large to queue locally",
			};
		}

		// Refused because the row changed since this server last saw it: settle it now, by the drain's rule
		if (external.conflict) {
			const settled = this.drainSlot(pending, userId, index);
			if (settled === "dropped") {
				return {
					ok: false,
					error: "A newer save of this slot reached the database first; this one was not kept",
				};
			}
			if (settled === "pushed") {
				this.stampMeta(userId, index, blocks, encoded);
				return { ok: true, durable: "external" };
			}
		}

		this.stampMeta(userId, index, blocks, encoded);
		return { ok: true, durable: "datastore" };
	}
	/** quit/autosave <- lastRun, or quit <- the slot a half-built plot is loading. The target is a real slot,
	 *  so the write goes upstairs like any other. */
	setBlocksFromAnotherSlot(userId: number, index: number, indexfrom: number): SlotWriteResult {
		this.ensureValidSlotIndex(userId, index);
		this.ensureValidSlotIndex(userId, indexfrom);

		const source = this.resolveBlocks(userId, indexfrom);
		if (!source.ok) return { ok: false, error: source.error };
		if (source.value === undefined) return { ok: false, error: `Slot ${indexfrom} is empty` };

		// The copy needs its own `savedAt`, or it loses to whatever already sits in the target.
		const copy: LatestSerializedBlocks = { ...source.value, savedAt: DateTime.now().UnixTimestampMillis };

		const written = this.setBlocks(userId, index, copy);
		if (!written.ok) return written;

		const meta = [...this.getMeta(userId)];
		SlotsMeta.set(meta, {
			...SlotsMeta.get(meta, indexfrom),
			...(SlotsMeta.getSpecialNoTest(index) ?? {}),
			size: SlotsMeta.get(meta, index).size,
			stored: SlotsMeta.get(meta, index).stored,
			compressed: SlotsMeta.get(meta, index).compressed,
			savedAt: SlotsMeta.get(meta, index).savedAt,
			order: SlotsMeta.get(meta, index).order,
			index,
		});
		this.setMeta(userId, meta);

		return written;
	}

	updateMeta(userId: number, index: number, metaUpdate: (meta: readonly SlotMeta[]) => readonly SlotMeta[]): void {
		this.ensureValidSlotIndex(userId, index);
		this.setMeta(userId, metaUpdate(this.getMeta(userId)));
	}

	/**
	 * The backend has no DELETE, so the tombstone is an empty blob with a fresh `savedAt`. Dropping only the
	 * datastore copy would delete nothing: resolveBlocks would find the slot upstairs and hand it right back.
	 */
	delete(userId: number, index: number): SlotWriteResult {
		this.ensureValidSlotIndex(userId, index);

		if (!this.players.isDataLoaded(userId)) {
			return { ok: false, error: "Your saves could not be loaded, so nothing can be deleted yet" };
		}

		const forget = () => this.updateMeta(userId, index, (meta) => SlotsMeta.withRemovedSlot(meta, index));

		if (datastoreOnlySlots.has(index)) {
			this.blocksdb.delete([userId, index]);
			forget();

			return { ok: true, durable: "datastore" };
		}

		return this.exclusive(userId, index, () => this.deleteExternal(userId, index, forget));
	}
	private deleteExternal(userId: number, index: number, forget: () => void): SlotWriteResult {
		const tombstone: LatestSerializedBlocks = {
			version: BlocksSerializer.latestVersion,
			blocks: [],
			savedAt: DateTime.now().UnixTimestampMillis,
		};

		const { json, blob } = encode(tombstone);
		const ifUnchanged = this.expectedUpstream(userId, index);
		const external = ExternalDatabase.SaveSlot(userId, { index, blocks: json, blob, ifUnchanged });
		this.wroteUpstream(userId, index, external);

		if (external.ok) {
			this.blocksdb.delete([userId, index]);
			forget();

			return { ok: true, durable: "external" };
		}

		// The local copy now IS the deletion, so unlike the happy path it must not be dropped.
		if (!this.blocksdb.setAndSave([userId, index], tombstone)) {
			return { ok: false, error: `Could not delete the slot: ${external.error}` };
		}

		const pending = `${userId}_${index}`;
		this.pendingSync.add(pending);

		// Refused because the row changed since this server last saw it: settle it now, by the drain's rule
		if (external.conflict) {
			const settled = this.drainSlot(pending, userId, index);
			if (settled === "dropped") {
				return { ok: false, error: "The slot was saved elsewhere since it was read; it was not deleted" };
			}

			forget();
			return { ok: true, durable: settled === "pushed" ? "external" : "datastore" };
		}

		forget();
		return { ok: true, durable: "datastore" };
	}
}
