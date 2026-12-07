import { Players } from "@rbxts/services";
import { Db } from "engine/server/Database";
import { Objects } from "engine/shared/fixes/Objects";
import { isNotAdmin_AutoBanned } from "server/BanAdminExploiter";
import { useExternalDatabaseOnly } from "server/database/DatabaseConfig";
import { ExternalDatabase } from "server/database/ExternalDatabase";
import { BlocksSerializer } from "shared/building/BlocksSerializer";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { CustomRemotes } from "shared/Remotes";
import { SlotsMeta } from "shared/SlotsMeta";
import type { DatabaseBackend } from "engine/server/backend/DatabaseBackend";
import type { ExternalError } from "server/database/ExternalDatabase";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { LatestSerializedBlocks } from "shared/building/BlocksSerializer";

export type ExportError = "NotExportable" | "StillSyncing" | "Unreachable" | "Empty" | "NoVersion" | "NotSynced";
export type ExportRead =
	| { ok: true; value: LatestSerializedBlocks }
	| { ok: false; error: "LocalOnly"; value: LatestSerializedBlocks }
	| { ok: false; error: ExportError };

@injectable
export class SlotDatabase {
	private readonly onlinePlayers = new Set<number>();
	private readonly blocksdb;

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

		Players.PlayerAdded.Connect((plr) => this.onlinePlayers.add(plr.UserId));
		Players.PlayerRemoving.Connect((plr) => {
			this.onlinePlayers.delete(plr.UserId);

			// Roblox Stuido Local Server
			if (plr.UserId <= 0) return;

			const id = tostring(plr.UserId);

			for (const [key, { keys }] of this.blocksdb.loadedUnsavedEntries()) {
				if (key.find(id + "_")[0] === undefined) {
					continue;
				}

				$log("Saving " + key);
				this.blocksdb.save(keys, key);
				this.blocksdb.free(keys, key);
			}
		});

		CustomRemotes.admin.adminUpdateMeta.invoked.Connect((invoker, arg) => {
			if (isNotAdmin_AutoBanned(invoker, "adm_update_meta")) return;
			this.setMeta(arg.plrID, this.getMeta(arg.plrID) ?? []);
		});
		CustomRemotes.admin.adminWipeData.invoked.Connect((invoker, plrID) => {
			if (isNotAdmin_AutoBanned(invoker, "adm_wipe_data")) return;
			this.setMeta(plrID, []);
		});
	}

	private ensureValidSlotIndex(userId: number, index: number, adminOverride = false) {
		if (adminOverride) return;
		if (SlotsMeta.getSpecial(index)) return;

		const pdata = this.players.get(userId);
		const player = Players.GetPlayerByUserId(userId);
		if (!player) return;

		const maxSlots = GameDefinitions.getMaxSlots(player, pdata.purchasedSlots ?? 0);

		if (index >= 0 && index < maxSlots) {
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
		const playerData = this.players.get(userId);
		const get = playerData?.slots;
		if (this.notEmpty(get)) return get;
		const external = ExternalDatabase.GetPlayer(userId, playerData?.settings?.useSpaceCee)?.slots;
		if (this.notEmpty(external)) return external;
		return [];
	}

	private setMeta(
		userId: number,
		slots: readonly SlotMeta[],
		external?: boolean,
		useSpaceCee = false,
		debug = false,
	) {
		const shouldUseExternal = external || useExternalDatabaseOnly;
		const externalError = this.players.set(
			userId,
			{ ...this.players.get(userId), slots },
			shouldUseExternal,
			useSpaceCee,
			debug,
		);

		if (!this.onlinePlayers.has(userId)) {
			for (const slot of slots) {
				this.blocksdb.save([userId, slot.index]);
				this.blocksdb.free([userId, slot.index]);
			}

			$log(`Saving data of the OFFLINE player ${userId}`);
		}
		return externalError;
	}

	getBlocks(userId: number, index: number): LatestSerializedBlocks {
		this.ensureValidSlotIndex(userId, index);
		return this.blocksdb.get([userId, index]);
	}
	setBlocks(userId: number, index: number, blocks: LatestSerializedBlocks | undefined, adminOverride = false) {
		this.ensureValidSlotIndex(userId, index, adminOverride);

		blocks ??= { version: BlocksSerializer.latestVersion, blocks: [] };
		this.blocksdb.set([userId, index], blocks);

		const meta = [...this.getMeta(userId)];
		SlotsMeta.set(meta, {
			...SlotsMeta.get(meta, index),
			blocks: blocks.blocks.size(),
			saveTime: DateTime.now().UnixTimestampMillis,
			index,
		});
		this.setMeta(userId, meta);
	}
	setBlocksFromAnotherSlot(userId: number, index: number, indexfrom: number) {
		this.ensureValidSlotIndex(userId, index);
		this.ensureValidSlotIndex(userId, indexfrom);
		this.blocksdb.set([userId, index], this.getBlocks(userId, indexfrom));

		const meta = [...this.getMeta(userId)];
		SlotsMeta.set(meta, { ...SlotsMeta.get(meta, indexfrom), ...(SlotsMeta.getSpecialNoTest(index) ?? {}), index });
		this.setMeta(userId, meta);
	}

	updateMeta(
		userId: number,
		index: number,
		metaUpdate: (meta: readonly SlotMeta[]) => readonly SlotMeta[],
		external?: boolean,
		useSpaceCee = false,
		adminOverride = false,
		debug = false,
	): ExternalError | undefined {
		this.ensureValidSlotIndex(userId, index, adminOverride);

		const meta = metaUpdate(this.getMeta(userId));
		return this.setMeta(userId, meta, external, useSpaceCee, debug);
	}
	/**
	 * The slot as the export system may use it, or why it can't be used.
	 * Static mode takes the slot as it loads; reference mode needs the copy on this game's external db
	 * (`useSpaceCee`, the url importers read) to match the stored slot.
	 */
	exportableBlocks(userId: number, index: number, ignoreGlobalDB: boolean = false): ExportRead {
		this.ensureValidSlotIndex(userId, index);
		const stored = this.getBlocks(userId, index);

		if (ignoreGlobalDB) {
			if (stored.blocks.size() > 0) return { ok: true, value: stored };

			const useSpaceCee = this.players.get(userId)?.settings?.useSpaceCee;
			const [ok, external] = pcall(() => ExternalDatabase.GetSave([userId, index], useSpaceCee));
			if (!ok) return { ok: false, error: "Unreachable" };
			if (external === undefined || external.blocks.size() === 0) return { ok: false, error: "Empty" };
			return { ok: true, value: external };
		}

		const [ok, external] = pcall(() => ExternalDatabase.GetSave([userId, index], true));
		if (!ok) return { ok: false, error: "Unreachable" };

		if (external === undefined || external.blocks.size() === 0) {
			if (stored.blocks.size() > 0) return { ok: false, error: "LocalOnly", value: stored };
			return { ok: false, error: "Empty" };
		}
		if (external.version === undefined) return { ok: false, error: "NoVersion" };

		const same = Objects.deepEquals(BlocksSerializer.objectToJson(stored), BlocksSerializer.objectToJson(external));
		if (stored.blocks.size() > 0 && !same) return { ok: false, error: "NotSynced" };

		return { ok: true, value: external };
	}

	delete(userId: number, index: number): void {
		this.ensureValidSlotIndex(userId, index);

		this.blocksdb.delete([userId, index]);
		this.updateMeta(userId, index, (meta) => SlotsMeta.withRemovedSlot(meta, index));
	}
}
