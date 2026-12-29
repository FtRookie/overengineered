import { HttpService, Players } from "@rbxts/services";
import { LoadingController } from "client/controller/LoadingController";
import { LogControl } from "client/gui/static/LogControl";
import { Observables } from "engine/shared/event/Observables";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { ArgsSignal } from "engine/shared/event/Signal";
import { JSON } from "engine/shared/fixes/Json";
import { Objects } from "engine/shared/fixes/Objects";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { BlockConfigStore } from "shared/building/BlockConfigStore";
import { SharedPlots } from "shared/building/SharedPlots";
import { Colors } from "shared/Colors";
import { Config } from "shared/config/Config";
import { PlayerConfigDefinition } from "shared/config/PlayerConfig";
import { CustomRemotes, sendAdminCommand } from "shared/Remotes";
import { PlayerDataRemotes } from "shared/remotes/PlayerDataRemotes";
import { SlotsMeta } from "shared/SlotsMeta";
import type { PlayerDataStorageRemotesPlayer, PlayerDataStorageRemotesSlots } from "shared/remotes/PlayerDataRemotes";

type NonNullableFields<T> = {
	[P in keyof T]-?: NonNullable<T[P]>;
};

type PD = NonNullableFields<PlayerDataResponse> & {
	readonly settings: NonNullableFields<PlayerDataResponse["settings"]>;
};

@injectable
export class PlayerDataStorage {
	// Used for opening slots as another player in admin UI
	static forPlayer(playerId: number) {
		const result = sendAdminCommand("dataFor", playerId);
		if (!result.success) {
			LogControl.instance.addLine(result.message, Colors.red);
			return;
		}

		const playerRemotes = PlayerDataRemotes.createPlayer(result.remotes);
		const slotRemotes = PlayerDataRemotes.createSlots(result.remotes);
		const pds = new PlayerDataStorage(PlayerDataStorage.convertData(result.data), playerRemotes, slotRemotes);
		pds.foreignPlayerId = playerId;
		return pds;
	}

	static convertData(data: PlayerDataResponse): PD {
		return {
			settings: Config.addDefaults(data.settings ?? {}, PlayerConfigDefinition),
			slots: data.slots ?? Objects.empty,
			data: data.data ?? {},
			blocks: data.blocks ?? {},
			achievements: data.achievements ?? {},
			storage: data.storage ?? 0,
		};
	}

	private readonly _slotLoading = new ArgsSignal();
	readonly slotLoading = this._slotLoading.asReadonly();

	private readonly _slotLoaded = new ArgsSignal();
	readonly slotLoaded = this._slotLoaded.asReadonly();

	private readonly _data;
	readonly data;

	readonly config;
	readonly slots: ObservableValue<{ readonly [k in number]: SlotMeta }>;
	readonly achievements;

	readonly loadedSlot = new ObservableValue<number | undefined>(undefined);

	// set when an admin opened someone else's slots
	foreignPlayerId?: number;

	constructor(
		data: PD,
		@inject private readonly playerRemotes: PlayerDataStorageRemotesPlayer,
		@inject private readonly slotRemotes: PlayerDataStorageRemotesSlots,
	) {
		this._data = new ObservableValue(data);
		this.data = this._data.asReadonly();

		this.config = Observables.createObservableFromObjectPropertyTyped(this._data, ["settings"]);
		this.achievements = Observables.createObservableFromObjectPropertyTyped(this._data, ["achievements"]);
		this.slots = Observables.createObservableFromObjectPropertyTyped(this._data, ["slots"]) //
			.fCreateBased(
				(c) => SlotsMeta.toTable(c),
				(c) => Objects.values(c).sort((l, r) => l.index < r.index),
				Objects.deepEquals,
			);

		CustomRemotes.updateSaves.invoked.Connect((slots) => {
			// a lock toggled here reaches the server only on the next flush, so this push still carries the old one
			let merged = slots;
			for (const [index, { locked }] of this.pendingLocks) {
				if (!merged.any((s) => s.index === index)) continue;
				merged = SlotsMeta.withSlot(merged, index, { locked });
			}

			this._data.set({ ...this._data.get(), slots: merged });
		});
		CustomRemotes.customSpawnNamed.invoked.Connect((name) =>
			this._data.set({
				...this._data.get(),
				settings: Objects.deepCombine(this._data.get().settings, { interface: { customSpawn: { name } } }),
			}),
		);
		CustomRemotes.updateBlockLimits.invoked.Connect((blocks) => this._data.set({ ...this._data.get(), blocks }));
		CustomRemotes.achievements.update.invoked.Connect((data) => {
			this._data.set({ ...this._data.get(), achievements: { ...this._data.get().achievements, ...data } });
		});
	}

	/** Replaces everything with a row that failed to load at join and has since come back */
	applyRecovered(data: PlayerDataResponse) {
		this._data.set(PlayerDataStorage.convertData(data));
	}

	async sendPlayerConfig(config: PartialThrough<PlayerConfig>) {
		$log(`Updating player config: ${Strings.pretty(config)}`);
		this.playerRemotes.updateSettings.send(config);

		this._data.set({
			...this.data.get(),
			settings: Objects.deepCombine(this.data.get().settings, config),
		});
	}
	async sendPlayerDataValue<TKey extends keyof OePlayerData>(key: TKey, value: OePlayerData[TKey] & defined) {
		$log(`Setting player data value ${key} to ${JSON.serialize(value)}`);
		this.playerRemotes.updateData.send({ key, value });

		this._data.set({
			...this.data.get(),
			settings: {
				...this.data.get().settings,
				[key]: value,
			},
		});
	}

	private readonly pendingLocks = new Map<number, { readonly locked: boolean; readonly before: boolean }>();
	private lockFlush?: thread;
	private setLocalLock(index: number, locked: boolean) {
		const d = this.data.get();
		if (d) {
			this._data.set({ ...d, slots: SlotsMeta.withSlot(d.slots, index, { locked }) });
		}
	}
	setSlotLocked(index: number, locked: boolean) {
		const before =
			this.pendingLocks.get(index)?.before ?? SlotsMeta.get(this.data.get()?.slots ?? [], index).locked === true;
		this.setLocalLock(index, locked);

		this.pendingLocks.set(index, { locked, before });
		if (this.lockFlush) task.cancel(this.lockFlush);
		this.lockFlush = task.delay(5, () => this.flushLocks());
	}
	flushLocks() {
		if (this.lockFlush && coroutine.running() !== this.lockFlush) task.cancel(this.lockFlush);
		this.lockFlush = undefined;
		if (this.pendingLocks.isEmpty()) return;

		const pending = [...this.pendingLocks];
		this.pendingLocks.clear();
		for (const [index, { locked, before }] of pending) {
			if (locked === before) continue;

			const response = this.slotRemotes.save.send({ index, save: false, locked });
			if (response.success) {
				// a slots push that arrived during the request replaced the local value with the old one
				if (!this.pendingLocks.has(index)) this.setLocalLock(index, locked);
				continue;
			}

			$err(response.message);
			const newer = this.pendingLocks.get(index);
			if (newer) {
				this.pendingLocks.set(index, { locked: newer.locked, before });
			} else {
				this.setLocalLock(index, before);
			}
		}
	}

	sendPlayerSlot(req: PlayerSaveSlotRequest) {
		this.flushLocks();
		$log("Setting slot " + req.index + " to " + HttpService.JSONEncode(req));
		this.loadedSlot.set(req.index);

		let d = this.data.get();
		if (d) {
			this._data.set({
				...d,
				slots: SlotsMeta.withSlot(d.slots, req.index, { ...req, saveTime: DateTime.now().UnixTimestampMillis }),
			});
		}

		const response = this.slotRemotes.save.send(req);
		if (!response.success) {
			$err(response.message);
			return response;
		}

		d = this.data.get();
		if (d) {
			this._data.set({
				...this.data.get()!,
				slots: SlotsMeta.withSlot(d.slots, req.index, {
					blocks: response.blocks ?? SlotsMeta.get(d.slots, req.index).blocks,
					stored: response.stored ?? SlotsMeta.get(d.slots, req.index).stored,
				}),
			});
		}

		return response;
	}
	deletePlayerSlot(req: PlayerDeleteSlotRequest) {
		this.flushLocks();
		$log("Deleting slot " + req.index);

		const copy = { ...this.slots.get() };
		delete copy[req.index];
		this.slots.set(copy);

		const response = this.slotRemotes.delete.send(req);
		if (!response.success) {
			$err(response.message);
		}

		return response;
	}
	exportPlayerSlot(req: PlayerExportSlotRequest) {
		$log("Exporting slot " + req.slotIndex);

		const response = this.slotRemotes.exportSlot.send(req);
		if (!response.success) {
			LogControl.instance.addLine(`Error while exporting: ${response.message}`, Colors.red);
		}

		return response;
	}

	loadPlayerSlot(index: number, message?: string) {
		$log(`Loading slot ${index}`);
		this._slotLoading.Fire();

		return LoadingController.run(message ?? `Loading slot ${index}`, () => {
			const response = this.slotRemotes.load.send({ index });
			if (response.success) {
				// config does not replicate on the block models — seed the owner's cache from the load reply
				const plot = SharedPlots.instance.tryGetPlotByOwnerID(Players.LocalPlayer.UserId);
				if (plot) BlockConfigStore.load(plot.instance.WaitForChild("Blocks"), response.configs ?? {});

				const removed = response.removed ?? 0;
				if (removed > 0) {
					const what =
						removed === 1
							? "1 block no longer exists and was"
							: `${removed} blocks no longer exist and were`;
					LogControl.instance.addLine(`${what} left out of this build`, Colors.yellow);
				}
			}
			if (response.success && !response.isEmpty) {
				this.loadedSlot.set(index);
				this._slotLoaded.Fire();
			} else if (!response.success) {
				LogControl.instance.addLine(`Error while loading a slot: ${response.message}`, Colors.red);
			}

			return response;
		});
	}

	/**
	 * `available` — can we read the slot the player is about to overwrite? A failed check counts as no: the
	 * extra warning is free, the other error costs someone their build.
	 * `dataLoaded` — did their saves load at all? False means every write is refused, so tell them up front.
	 */
	getDatabaseStatus(): { readonly available: boolean; readonly dataLoaded: boolean } {
		const response = this.slotRemotes.databaseStatus.send(undefined);
		if (!response.success) return { available: false, dataLoaded: false };

		return { available: response.available, dataLoaded: response.dataLoaded };
	}

	/** Runs a validated import, which replaces the plot like a slot load; history is kept when it fails */
	importPlayerSlot(req: PlayerImportSlotExecuteRequest) {
		$log("Importing a build");

		return LoadingController.run("Importing build", () => {
			const response = this.slotRemotes.importSlotExecute.send(req);
			if (!response.success) return response;

			this._slotLoading.Fire();
			const plot = SharedPlots.instance.tryGetPlotByOwnerID(Players.LocalPlayer.UserId);
			if (plot) BlockConfigStore.load(plot.instance.WaitForChild("Blocks"), response.configs ?? {});
			// the server forgets the slot the plot came from too
			this.loadedSlot.set(undefined);

			return response;
		});
	}

	loadPlayerSlotHistory(index: number) {
		return this.slotRemotes.loadHistory.send({ index });
	}
	loadPlayerSlotFromHistory(databaseSlotId: string, historyId: string, message?: string) {
		$log(`Loading slot D${databaseSlotId} H${historyId}`);
		this._slotLoading.Fire();

		return LoadingController.run(message ?? `Loading slot D${databaseSlotId} H${historyId}`, () => {
			const response = this.slotRemotes.loadFromHistory.send({ databaseId: databaseSlotId, historyId });
			if (response.success && response.configs) {
				const plot = SharedPlots.instance.tryGetPlotByOwnerID(Players.LocalPlayer.UserId);
				if (plot) BlockConfigStore.load(plot.instance.WaitForChild("Blocks"), response.configs);
			}
			if (response.success && !response.isEmpty) {
				this.loadedSlot.set(undefined);
				this._slotLoaded.Fire();
			} else if (!response.success) {
				LogControl.instance.addLine(`Error while loading a slot: ${response.message}`, Colors.red);
			}

			return response;
		});
	}
}
