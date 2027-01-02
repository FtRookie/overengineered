import { HttpService, Players } from "@rbxts/services";
import { Component } from "engine/shared/component/Component";
import { BB } from "engine/shared/fixes/BB";
import { PlayerRank } from "engine/shared/PlayerRank";
import { t } from "engine/shared/t";
import { PlacementValidation } from "server/building/PlacementValidation";
import { BuildNumbers } from "server/database/BuildNumbers";
import { ExternalDatabase } from "server/database/ExternalDatabase";
import { DatabaseLoader } from "server/database/ExternalDatabaseLoader";
import { Kafka } from "server/kafka/Kafka";
import { SaveShareEvents } from "server/kafka/SaveShareEvents";
import { BlockLimits } from "shared/blocks/BlockLimits";
import { BlockConfigStore } from "shared/building/BlockConfigStore";
import { BlockGroups } from "shared/building/BlockGroups";
import { BlocksSerializer } from "shared/building/BlocksSerializer";
import { SharedBuilding } from "shared/building/SharedBuilding";
import { SharedPlots } from "shared/building/SharedPlots";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { SlotsMeta } from "shared/SlotsMeta";
import type { AchievementController } from "server/AchievementController";
import type { ExternalRead } from "server/database/ExternalDatabase";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { SlotDatabase } from "server/database/SlotDatabase";
import type { ImportedCode } from "server/kafka/SaveShareEvents";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { PlayerId } from "server/PlayerId";
import type { LatestSerializedBlocks } from "shared/building/BlocksSerializer";
import type { LatestSerializedBlock } from "shared/building/BlocksSerializer";
import type { BuildingPlot } from "shared/building/BuildingPlot";
import type { PlayerDataStorageRemotesSlots } from "shared/remotes/PlayerDataRemotes";

// Active request per-player
interface ImportRequest {
	reqId: string;
	blocks: LatestSerializedBlock[];
	readonly groupOrder: readonly string[] | undefined;
	issues: {
		invalidBlocks: Record<string, number>;
		lockedBlocks: Record<string, string>;
		wouldOverwrite: boolean;
	};
	expiresAt: number;
	code: ImportedCode;
}

const adminOverwrites = (player: Player, index: number) =>
	SlotsMeta.isAdminOverwritable(index) && (PlayerRank.isDev(player) || PlayerRank.isMod(player));

const exportSlotRequest = t.interface({
	mode: t.union(t.const("number"), t.const("reference"), t.const("static")),
	creatorId: t.string,
	slotIndex: t.union(t.number, t.const("current")),
	whitelist: t.array(t.string),
	blacklist: t.array(t.string),
	isPublic: t.boolean,
	expiration: t.union(t.const("5m"), t.const("1h"), t.const("1d"), t.const("7d"), t.const("30d"), t.const("forever")),
});
const importSlotValidateRequest = t.interface({
	payloadString: t.string,
});
const importSlotExecuteRequest = t.interface({
	reqId: t.string,
	options: t.interface({
		skipInvalidBlocks: t.boolean,
	}),
});

export interface SlotHistoryLoader {
	readonly loadSlotHistory: (
		selv: ServerSlotRequestController,
		{ index }: PlayerLoadSlotRequest,
	) => LoadSlotHistoryResponse;
	readonly loadSlotFromHistory: (
		selv: ServerSlotRequestController,
		{ databaseId, historyId }: PlayerLoadSlotFromHistoryRequest,
	) => LoadSlotResponse;
}

// Store a list of active requests, mapped to and 1 per player
const pendingImportRequests = new Map<Player, ImportRequest>();
// numbered when a validation starts: it yields, and only the newest may store its request
const importValidations = new Map<Player, number>();
Players.PlayerRemoving.Connect((plr) => {
	pendingImportRequests.delete(plr);
	importValidations.delete(plr);
});

@injectable
export class ServerSlotRequestController extends Component {
	/** The slot the plot's build came from, set by a load or a save like the client's `loadedSlot` */
	private loadedIndex?: number;
	// Set while a load, an import or a ride stop replaces the plot's blocks. Placing and deleting yield between
	// blocks, so a serialize meanwhile captures part of a build. `from` is the slot it is being rebuilt from
	private rebuilding?: { readonly from: number | undefined; replacing: boolean };

	// From ride start's snapshot until the plot is rebuilt: lastRun holds the build, and the plot is the ride
	private riding = false;

	// Set while a build request changes the plot, which yields between blocks
	private building = false;

	// Slots that would not load this session. Autosaves leave them alone, as they may hold the only copy of a build
	private readonly unloadable = new Set<number>();

	// Set when an admin opened this player's slots: the controller of the admin, whose plot they are loaded onto
	plotOwner?: ServerSlotRequestController;

	private readonly rateLimits = new Map<string, { count: number; windowStart: number }>();

	constructor(
		@inject readonly playerId: PlayerId,
		@inject readonly slotRemotes: PlayerDataStorageRemotesSlots,
		@inject readonly blocks: BuildingPlot,

		@inject readonly blockList: BlockList,
		@inject readonly players: PlayerDatabase,
		@inject readonly slots: SlotDatabase,
		@inject readonly databaseLoader: DatabaseLoader,
		@inject private readonly buildNumbers: BuildNumbers,
		@inject readonly playModeController: PlayModeController,
		@inject readonly achievements: AchievementController,
	) {
		super();

		this.onInject(() => {
			const loader: SlotHistoryLoader = this.getDI().tryResolve<SlotHistoryLoader>() ?? {
				loadSlotHistory: () => ({ success: false, message: "Unavailable" }),
				loadSlotFromHistory: () => ({ success: false, message: "Unavailable" }),
			};

			slotRemotes.loadHistory.subscribe((p, arg) => loader.loadSlotHistory(this, arg));
			slotRemotes.loadFromHistory.subscribe((p, arg) => {
				// the loader is not in this repo, so the plot counts as half-built for the whole call
				const response = this.rebuild(undefined, () => {
					this.startReplacing();
					return loader.loadSlotFromHistory(this, arg);
				});
				if (response.success && !response.isEmpty) this.loadedIndex = undefined;

				return response;
			});
		});

		slotRemotes.load.subscribe((p, arg) => {
			if (!this.isRequestableIndex(p, arg.index)) return { success: false, message: "Invalid slot" };
			if (this.isRateLimited("load", 30, 60)) return { success: false, message: "Rate limited" };

			const response = this.rebuild(arg.index, () => this.loadSlot(arg));
			if (response.success && !response.isEmpty) {
				this.loadedIndex = arg.index;
				Kafka.countInSession(this.playerId, "slotsLoaded");
			}

			return response;
		});
		slotRemotes.save.subscribe((p, arg) => {
			if (!this.isRequestableIndex(p, arg.index)) return { success: false, message: "Invalid slot" };
			if (this.isRateLimited("save", 60, 60)) return { success: false, message: "Rate limited" };

			return this.saveSlot(p, arg);
		});
		slotRemotes.delete.subscribe((p, arg) => {
			if (!this.isRequestableIndex(p, arg.index)) return { success: false, message: "Invalid slot" };
			if (this.isRateLimited("delete", 30, 60)) return { success: false, message: "Rate limited" };

			return this.deleteSlot(p, arg);
		});
		slotRemotes.databaseStatus.subscribe(() => ({
			success: true,
			available: ExternalDatabase.isAvailable(),
			dataLoaded: this.players.isDataLoaded(this.playerId),
		}));

		slotRemotes.exportSlot.subscribe((p, args) => {
			if (this.isRateLimited("exportSlot", 10, 60)) return { success: false, message: "Rate limited" };

			const result = t.newResult();
			if (!t.typeCheck(args, exportSlotRequest, result)) {
				return { success: false, message: result.toString() };
			}
			return this.exportSlot(p, args);
		});
		slotRemotes.importSlotValidate.subscribe((p, args) => {
			if (this.isRateLimited("importSlotValidate", 10, 60)) return { success: false, message: "Rate limited" };

			const result = t.newResult();
			if (!t.typeCheck(args, importSlotValidateRequest, result)) {
				return { success: false, message: result.toString() };
			}
			return this.importSlotValidate(p, args);
		});
		slotRemotes.importSlotExecute.subscribe((p, args) => {
			if (this.isRateLimited("importSlotExecute", 10, 60)) return { success: false, message: "Rate limited" };

			const result = t.newResult();
			if (!t.typeCheck(args, importSlotExecuteRequest, result)) {
				return { success: false, message: result.toString() };
			}
			return this.rebuild(undefined, () => this.importSlotExecute(p, args));
		});
	}

	/** Runs `func`, which reads `from` and then replaces the plot's blocks; refused while another one runs */
	rebuild<T extends Response>(from: number | undefined, func: () => T): T | ErrorResponse {
		// `from` is a slot of this player's, and the plot's owner would read it as one of their own
		if (this.plotOwner) return this.plotOwner.rebuild(undefined, func);
		if (this.rebuilding) return { success: false, message: "Still loading the previous build" };
		if (this.building) return { success: false, message: "Still placing blocks, try again once they are placed" };

		const rebuilding = { from, replacing: false };
		this.rebuilding = rebuilding;
		try {
			const result = func();
			if (result.success && rebuilding.replacing) this.riding = false;
			return result;
		} finally {
			if (this.rebuilding === rebuilding) this.rebuilding = undefined;
		}
	}
	/** Called by {@link rebuild}'s function right before its first change to the plot */
	startReplacing() {
		if (this.plotOwner) {
			this.plotOwner.loadedIndex = undefined;
			this.plotOwner.startReplacing();
			return;
		}
		if (this.rebuilding) this.rebuilding.replacing = true;
	}
	/**
	 * While the plot is half-built: `{ from }`, the slot it is being rebuilt from (undefined for an import), for
	 * a save that has to happen anyway to copy instead. Undefined when the plot can be serialized
	 */
	halfBuilt(): { readonly from: number | undefined } | undefined {
		return this.rebuilding?.replacing ? this.rebuilding : undefined;
	}
	/** Runs a request that changes the plot's blocks; nothing else may replace or snapshot them meanwhile */
	build<T extends Response>(func: () => T): T {
		this.building = true;
		try {
			return func();
		} finally {
			this.building = false;
		}
	}
	isBuilding(): boolean {
		return this.building;
	}
	startRide() {
		this.riding = true;
	}
	isRiding(): boolean {
		return this.riding;
	}
	isRebuilding(): boolean {
		return (this.plotOwner ?? this).rebuilding !== undefined;
	}
	isUnloadable(index: number): boolean {
		return this.unloadable.has(index);
	}
	/**
	 * For a player whose slots arrived after they joined: nothing was loaded for them, so the newer of Last exit and
	 * Autosave may hold a build they have not seen. The other one still takes this session's
	 */
	protectUnseenBuild() {
		const slots = this.players.get(this.playerId).slots ?? [];
		const savedAt = (slot: SlotMeta) => slot.savedAt ?? slot.saveTime ?? 0;

		let newest: SlotMeta | undefined;
		for (const slot of slots) {
			if (slot.index !== SlotsMeta.quitSlotIndex && slot.index !== SlotsMeta.autosaveSlotIndex) continue;
			if (slot.blocks === 0) continue;
			if (!newest || savedAt(slot) > savedAt(newest)) newest = slot;
		}
		if (newest) this.unloadable.add(newest.index);
	}

	/**
	 * A whole index a player may name: a special slot, one under their slot cap, or a test slot they already have.
	 * Every other index reaches the backend and the datastore as a slot of its own
	 */
	private isRequestableIndex(player: Player, index: unknown): index is number {
		if (!typeIs(index, "number") || index % 1 !== 0) return false; // NaN and inf leave a NaN remainder
		if (SlotsMeta.getSpecialNoTest(index) !== undefined) return true;
		if (index >= 0 && index < GameDefinitions.getMaxSlots(player)) return true;

		return (this.players.get(this.playerId).slots ?? []).any((slot) => slot.index === index);
	}

	private isRateLimited(key: string, limit: number, window: number) {
		const now = os.clock();
		const entry = this.rateLimits.get(key);
		if (!entry || now - entry.windowStart > window) {
			this.rateLimits.set(key, { count: 1, windowStart: now });
			return false;
		}

		entry.count++;
		if (entry.count <= limit) return false;

		Kafka.reportSuspicion(this.playerId, "rate_limited", `${key}: ${entry.count} in ${window}s, limit ${limit}`);
		return true;
	}

	private saveSlot(player: Player, request: PlayerSaveSlotRequest): SaveSlotResponse {
		if (request.locked !== undefined && !t.typeCheck(request.locked, t.boolean)) {
			return { success: false, message: "Invalid lock state" };
		}
		if (SlotsMeta.isReadonly(request.index) && !adminOverwrites(player, request.index)) {
			throw `Slot is readonly while saving ${this.playerId} ${request.index}`;
		}

		$log(`Saving ${this.playerId}'s slot ${request.index}`);

		let output: ResponseResult<SaveSlotResponse> | undefined;
		let externalError: string | undefined;
		const currentMeta = this.players.get(this.playerId).slots ?? [];
		if (request.save && SlotsMeta.get(currentMeta, request.index).locked) {
			return { success: false, message: "This slot is locked" };
		}

		// AWAITED, so a failure is reported instead of papered over with an optimistic `{ success: true }`.
		if (!request.save && !currentMeta.any((c) => c.index === request.index)) {
			// new slot creation
			const created = this.slots.setBlocks(this.playerId, request.index, undefined);
			if (!created.ok) return { success: false, message: created.error };

			// 0 for a real create; a create skipped for a save that listed the slot meanwhile reports that save's
			output = { blocks: SlotsMeta.get(this.players.get(this.playerId).slots ?? [], request.index).blocks };
		} else if (request.save) {
			if (this.isRebuilding()) {
				return { success: false, message: "Still loading a build, save once it finishes" };
			}
			if (this.building) return { success: false, message: "Still placing blocks, save once they are placed" };

			const blocks = BlocksSerializer.serializeForSave(this.blocks, this.blockList);

			// before the write yields, as a load meanwhile changes it
			const previousIndex = this.loadedIndex;
			this.loadedIndex = request.index;

			const written = this.slots.setBlocks(this.playerId, request.index, blocks);
			if (!written.ok) {
				if (this.loadedIndex === request.index) this.loadedIndex = previousIndex;
				return { success: false, message: written.error };
			}

			// Durable and it will sync, but the player deserves to know it is not on the server yet.
			if (written.durable === "datastore") {
				externalError = "The database is unavailable — this save is queued locally and will sync.";
			}

			output = { blocks: blocks.blocks.size() };
			this.unloadable.delete(request.index);
		}

		this.slots.updateMeta(this.playerId, request.index, (meta) => {
			// the write above put the slot in, so its absence is a delete that landed during the write's yield
			if (!meta.any((s) => s.index === request.index)) return meta;

			const get = SlotsMeta.get(meta, request.index);
			return SlotsMeta.withSlot(meta, request.index, {
				name: request.name ?? get.name,
				color: request.color ?? get.color,
				touchControls: request.touchControls ?? get.touchControls,
				order: request.order ?? get.order,
				locked: request.locked ?? get.locked,
			});
		});

		return {
			success: true,
			blocks: output?.blocks,
			stored: SlotsMeta.get(this.players.get(this.playerId).slots ?? [], request.index).stored,
			externalError,
		};
	}
	/** The slot the plot's build came from; read before a save yields, as a load meanwhile changes it */
	getLoadedIndex(): number | undefined {
		return this.loadedIndex;
	}
	/** Gives `index`, a slot the plot's build was just copied into, the touch button layout of the slot it came from */
	copyLayoutTo(index: number, from = this.loadedIndex) {
		if (from === undefined || from === index) return;

		this.slots.updateMeta(this.playerId, index, (meta) =>
			SlotsMeta.withSlot(meta, index, { touchControls: SlotsMeta.get(meta, from).touchControls }),
		);
	}

	private deleteSlot(player: Player, request: PlayerDeleteSlotRequest): Response {
		const deletable = SlotsMeta.isTestSlot(request.index) || adminOverwrites(player, request.index);
		if (SlotsMeta.isReadonly(request.index) && !deletable) {
			throw `Slot is readonly while deleting ${this.playerId} ${request.index}`;
		}

		$log(`Deleting ${this.playerId}'s slot ${request.index}`);

		const deleted = this.slots.delete(this.playerId, request.index);
		if (!deleted.ok) return { success: false, message: deleted.error };

		return { success: true };
	}

	private loadSlot({ index }: PlayerLoadSlotRequest): LoadSlotResponse {
		const [ok, response] = pcall(() => this.forceLoadSlot(this.playerId, index));
		if (!ok) {
			$warn(`Loading ${this.playerId}'s slot ${index} failed: ${response}`);
			this.unloadable.add(index);
			return { success: false, message: `Could not load the slot: ${response}` };
		}

		if (response.success) this.unloadable.delete(index);
		else this.unloadable.add(index);

		return response;
	}
	private forceLoadSlot(userid: number, index: number): LoadSlotResponse {
		const start = os.clock();

		// Validate BEFORE touching the plot: wiping first would let an unreadable slot destroy the live build, with
		// no undo. pcall'd because the datastore read can throw, and a throw out of a remote handler reaches the
		// player as nothing at all.
		const [ok, result] = pcall(() => this.slots.resolveBlocks(userid, index));
		if (!ok) {
			return { success: false, message: `Could not read the slot: ${result}` };
		}

		const resolved = result as ExternalRead<LatestSerializedBlocks>;
		if (!resolved.ok) {
			return { success: false, message: `Could not read the slot: ${resolved.error}` };
		}

		let blocks = resolved.value;
		if (blocks === undefined || blocks.blocks.size() === 0) {
			this.startReplacing();
			this.blocks.deleteOperation.execute("all");
			BlockGroups.setOrder(this.blocks.instance, undefined);
			return { success: true, isEmpty: true, configs: {} };
		}

		if (blocks.version === undefined) {
			return { success: false, message: "Corrupted slot data" };
		}
		if (blocks.version > BlocksSerializer.latestVersion) {
			return { success: false, message: "This slot was saved by a newer version of the game" };
		}

		blocks = BlocksSerializer.upgradeSave(blocks, this.blockList) as LatestSerializedBlocks;
		// a block since removed from the game would end the load at itself, without the blocks after it
		const known = blocks.blocks.filter((b) => this.blockList.blocks[b.id] !== undefined);
		const removed = blocks.blocks.size() - known.size();
		if (removed > 0) {
			$warn(`Left out ${removed} unknown blocks of ${userid}'s slot ${index}`);
			blocks = { ...blocks, blocks: known };
		}

		$log(`Loading ${userid}'s slot ${index}`);

		this.startReplacing();
		this.blocks.deleteOperation.execute("all");
		BlockGroups.setOrder(this.blocks.instance, blocks.groupOrder);
		const dblocks = BlocksSerializer.deserializeFromObject(blocks, this.blocks, this.blockList);
		$log(`Loaded ${userid} slot ${index} in ${os.clock() - start}`);

		const configs = BlockConfigStore.snapshot(this.blocks.instance);
		return { success: true, isEmpty: dblocks === 0, configs, removed };
	}

	private exportSlot(player: Player, args: PlayerExportSlotRequest): ExportSlotResponse {
		// Make sure the player sending the request is the owner
		if (args.creatorId !== tostring(player.UserId)) {
			return { success: false, message: "Player invalid" };
		}
		if (args.slotIndex === "current" && (this.isRebuilding() || this.building)) {
			return { success: false, message: "Still loading a build, export once it finishes" };
		}
		$log(`Encoding packet for ${player.UserId}'s slot ${args.slotIndex}`);
		try {
			const byNumber = args.mode === "number";
			const encodeResult = this.databaseLoader.encodePacket(
				this.blocks,
				player,
				byNumber ? { ...args, mode: "static" } : args,
			);
			if (!encodeResult.success) return { success: false, message: encodeResult.error };

			let data = encodeResult.packetString;
			if (byNumber) {
				const [ok, number] = pcall(() => this.buildNumbers.add(data));
				if (!ok || number === undefined) {
					$warn("Could not store a build under a number:", number);
					return { success: false, message: "NumberUnavailable" };
				}
				data = BuildNumbers.format(number);
			}

			SaveShareEvents.exported(player, args, encodeResult, this.loadedIndex);
			return { success: true, data };
		} catch (err) {
			$warn(`Error while encoding packet: ${err}`);
			return { success: false, message: tostring(err) };
		}
	}

	/** The blocks the player could not place themselves whatever their number, by id: how many, and why for a locked one */
	private unplaceable(blocks: readonly { readonly id: string }[]) {
		const limits = this.players.get(this.playerId).blocks;
		const player: BlockLimits.Player = {
			isDev: PlayerRank.isDevById(this.playerId),
			isAdmin: PlayerRank.isAdminById(this.playerId),
			achieved: (id) => this.achievements.completed(this.playerId, id),
		};

		const counts = new Map<string, number>();
		for (const { id } of blocks) counts.set(id, (counts.get(id) ?? 0) + 1);

		const invalidBlocks: Record<string, number> = {};
		const lockedBlocks: Record<string, string> = {};
		for (const [id, count] of counts) {
			const block = this.blockList.blocks[id];
			if (!block || !BlockLimits.isVisible(block, player, limits)) {
				invalidBlocks[id] = count;
				continue;
			}

			const reason = BlockLimits.refusalOf(block, player, limits);
			if (reason === undefined) continue;
			invalidBlocks[id] = count;
			lockedBlocks[id] = reason;
		}

		return { invalidBlocks, lockedBlocks };
	}

	private importSlotValidate(
		player: Player,
		args: PlayerImportSlotValidateRequest,
	): PlayerImportSlotValidateResponse {
		const validation = (importValidations.get(player) ?? 0) + 1;
		importValidations.set(player, validation);

		const { pasted } = DatabaseLoader.cleanCode(args.payloadString);
		// the code's own fields only once its signature checks out: before that they are whatever the sender wrote
		let code: ImportedCode = pasted;
		const refuse = (message: string) => {
			SaveShareEvents.imported(player, { stage: "validate", outcome: "refused", reason: message, ...code });
			return { success: false as const, message };
		};

		try {
			$log("Server validating import slot..");
			const number = BuildNumbers.parse(args.payloadString);
			let text = args.payloadString;
			if (number !== undefined) {
				const [ok, stored] = pcall(() => this.buildNumbers.find(number));
				if (!ok) {
					$warn("Could not look up a build number:", stored);
					return refuse("Couldn't look that number up right now. Try again in a minute.");
				}
				if (stored === undefined) {
					return refuse(
						`No build has the number ${BuildNumbers.format(number)}. Check it, or it may have expired.`,
					);
				}
				text = stored;
			}

			const decodeResult = DatabaseLoader.string2packet(text);
			if (!decodeResult.success) {
				$warn("String is not valid packet");
				if (!pasted.codeLike) return refuse("That isn't a build code. Copy one from the Export window.");
				return refuse(
					"That code isn't complete. If it was sent as a text file, download the file and copy from there: a preview shows only its start. Otherwise copy the whole code again.",
				);
			}

			if (number !== undefined && DatabaseLoader.isExpired(decodeResult.data)) {
				task.spawn(() => pcall(() => this.buildNumbers.remove(number)));
			}

			const checkResult = DatabaseLoader.checkPacket(decodeResult.data);
			if (!checkResult.success) {
				$warn("Packet check error:", checkResult.error);
				return refuse(checkResult.error);
			}
			const payload = checkResult.payload;
			code = {
				...pasted,
				...SaveShareEvents.readCode(payload.creatorId, payload.body.mode, payload.body.contentHash),
			};

			const accessResult = DatabaseLoader.packetCheckAccess(player, payload);
			if (!accessResult.success) {
				$warn("Packet access error:", accessResult.reason);
				return refuse(accessResult.reason);
			}

			const playerPlot = SharedPlots.instance.tryGetPlotByOwnerID(player.UserId)!;

			$log("Loading " + payload.body.mode + " for player " + player.DisplayName);
			const ownerId = tonumber(payload.creatorId);
			if (!ownerId || ownerId < 1) return refuse("Invalid creatorId");

			const blockResult = this.databaseLoader.getBlocksForPacket(payload);
			if (!blockResult.success) return refuse(blockResult.error);
			if (importValidations.get(player) !== validation) {
				return { success: false, message: "Superseded by a newer import" };
			}

			// Compute issues
			const wouldOverwrite = playerPlot.getBlocks().size() > 0;
			const { invalidBlocks, lockedBlocks } = this.unplaceable(blockResult.blocks);

			// Generate reqId and store request
			// the server only stores the most recent ID, so an outdated one is detected
			const reqId = HttpService.GenerateGUID(false);
			const importRequest: ImportRequest = {
				reqId,
				blocks: blockResult.blocks as LatestSerializedBlock[],
				groupOrder: blockResult.groupOrder,
				issues: {
					invalidBlocks,
					lockedBlocks,
					wouldOverwrite,
				},
				expiresAt: os.clock() + 120, // 120 second TTL
				code,
			};

			// this also overwrites/removes any existing ones
			pendingImportRequests.set(player, importRequest);

			return {
				success: true,
				reqId,
				issues: {
					invalidBlocks,
					lockedBlocks,
					wouldOverwrite,
				},
			};
		} catch (err) {
			$warn("Error while validating import slot:", err);
			return refuse(tostring(err));
		}
	}

	private importSlotExecute(player: Player, args: PlayerImportSlotExecuteRequest): PlayerImportSlotExecuteResponse {
		let code: ImportedCode | undefined;
		const fail = (message: string) => {
			SaveShareEvents.imported(player, { stage: "execute", outcome: "failed", reason: message, ...code });
			return { success: false as const, message };
		};

		try {
			const req = pendingImportRequests.get(player);
			if (!req || req.reqId !== args.reqId) return fail("Invalid or expired import request");
			code = req.code;
			// reject/delete if expired
			if (req.expiresAt < os.clock()) {
				pendingImportRequests.delete(player);
				return fail("Import request expired");
			}

			const playerPlot = SharedPlots.instance.tryGetPlotByOwnerID(player.UserId)!;

			// Filter blocks per options
			let blocks = req.blocks;
			if (args.options.skipInvalidBlocks) {
				const { invalidBlocks } = this.unplaceable(blocks);
				blocks = blocks.filter((b) => invalidBlocks[b.id] === undefined);
			}

			// Only the blocks past what can be placed are refused, not the build with them
			const leftOut: Record<string, number> = {};
			blocks = blocks.filter((b) => {
				const block = this.blockList.blocks[b.id];
				if (!block) return true;

				const request = BlocksSerializer.serializedBlockToPlaceRequest(b, playerPlot.origin);
				const reason = PlacementValidation.validatePlace(request, block);
				if (reason === undefined) return true;

				leftOut[reason] = (leftOut[reason] ?? 0) + 1;
				return false;
			});
			if (blocks.size() === 0 && next(leftOut)[0] !== undefined) {
				return fail(`None of this build's blocks can be placed: ${next(leftOut)[0]}`);
			}

			// Disconnect wires to missing blocks
			const keptIds = new Set(blocks.map((b) => b.uuid));
			blocks = blocks.map((b) => {
				if (!b.config) return b;
				let config = b.config;
				for (const [name, cfg] of pairs(b.config)) {
					if (cfg.type === "wire" && !keptIds.has(cfg.config.blockUuid)) {
						config = SharedBuilding.withLogicDisconnected(config, name as BlockConnectionName);
					}
				}
				return { ...b, config };
			});
			if (blocks.size() === 0) return fail("Blocks is empty");

			// Calculate bounds and shift if needed
			const bbs = blocks.mapFiltered((b) => {
				const model = this.blockList.blocks[b.id]?.model;
				if (!model) return; // unknown block id

				return BB.fromModel(model) //
					.withCenter(playerPlot.origin.ToWorldSpace(b.location))
					.withSize((s) => s.mul(b.scale ?? Vector3.one));
			});
			if (!bbs || bbs.size() === 0) return fail("Failed to calculate bounding box");
			const blocksBB = BB.fromBBs(bbs, playerPlot.bounds.center);

			const getInBoundsShift = (build: BB, plot: BB, plotOrigin: CFrame): Vector3 | undefined => {
				// If it already fits fine
				if (plot.isBBInside(build)) return Vector3.zero;

				const fitAxis = (c: number, bh: number, ph: number): number => {
					const lo = -ph - (c - bh); // smallest shift that clears the min edge
					const hi = ph - (c + bh); // largest shift that clears the max edge

					if (lo <= 0 && hi >= 0) return 0; // this axis is already inside
					if (lo > 0 && math.ceil(lo) <= hi) return math.ceil(lo);
					if (hi < 0 && math.floor(hi) >= lo) return math.floor(hi);

					return -c; // no whole-stud move fits, center this axis
				};

				const bh = build.originalSize.div(2);
				const ph = plot.originalSize.div(2);
				if (bh.X > ph.X || bh.Y > ph.Y || bh.Z > ph.Z) return; // can't fit at all

				// build was made aligned to plot.center, so work in plot-local space
				const c = plot.center.ToObjectSpace(build.center).Position;
				const localPos = new Vector3(
					fitAxis(c.X, bh.X, ph.X),
					fitAxis(c.Y, bh.Y, ph.Y),
					fitAxis(c.Z, bh.Z, ph.Z),
				);

				return plotOrigin.VectorToObjectSpace(plot.center.VectorToWorldSpace(localPos));
			};

			let wasShifted = false;
			const shift =
				getInBoundsShift(blocksBB, playerPlot.bounds, playerPlot.origin) ??
				(PlayerRank.isAdminById(this.playerId) ? Vector3.zero : undefined);
			if (!shift) {
				return fail("Build does not fit in plot");
			}

			if (shift.Magnitude > 0) {
				blocks = blocks.map((b) => ({ ...b, location: new CFrame(shift).mul(b.location) }));
				wasShifted = true;
			}

			const deserializedData = blocks.map((b) =>
				BlocksSerializer.serializedBlockToPlaceRequest(b, playerPlot.origin),
			);

			if (this.playModeController.getPlayerMode(player) !== "build") {
				return fail("Player is not in build mode");
			}

			// The code's blocks came from someone else's plot: the importer gets only what they could place
			// themselves, judged before the wipe so a refused import keeps their build
			const refused = PlacementValidation.validatePlaceBatch(deserializedData, {
				blockList: this.blockList,
				playerId: this.playerId,
				limits: this.players.get(this.playerId).blocks,
				achieved: (id) => this.achievements.completed(this.playerId, id),
				plot: playerPlot,
				joining: undefined,
			});
			if (refused !== undefined) return fail(`This build can't be imported: ${refused}`);

			// before the first yield: deleting and placing wait between blocks
			pendingImportRequests.delete(player);

			this.startReplacing();
			this.blocks.deleteOperation.execute("all");
			this.loadedIndex = undefined;
			BlockGroups.setOrder(
				this.blocks.instance,
				BlockGroups.isValidOrder(req.groupOrder) ? req.groupOrder : undefined,
			);
			const placeResponse = this.blocks.multiPlaceOperation.execute(deserializedData);
			if (!placeResponse.success) {
				error(`Could not place blocks: ${placeResponse.message}`);
			}

			const configs = BlockConfigStore.snapshot(this.blocks.instance);

			let invalidBlocks = 0;
			for (const [, count] of pairs(req.issues.invalidBlocks)) invalidBlocks += count;
			SaveShareEvents.imported(player, {
				stage: "execute",
				outcome: "imported",
				...code,
				blockCount: blocks.size(),
				invalidBlocks,
				skippedInvalid: args.options.skipInvalidBlocks,
				overwrote: req.issues.wouldOverwrite,
				shifted: wasShifted,
			});
			return { success: true, configs, wasShifted, leftOut };
		} catch (err) {
			$warn("Error while executing import slot:", err);
			return fail(tostring(err));
		}
	}
}
