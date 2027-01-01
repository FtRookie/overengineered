import { Players, TextService } from "@rbxts/services";
import { Component } from "engine/shared/component/Component";
import { Objects } from "engine/shared/fixes/Objects";
import { t } from "engine/shared/t";
import { PlayerConfigUpdater } from "server/PlayerConfigVersioning";
import { PublicEffects } from "shared/blocks/PublicEffects";
import { Config } from "shared/config/Config";
import { PlayerConfigDefinition } from "shared/config/PlayerConfig";
import { CustomRemotes } from "shared/Remotes";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { PlayerDatabaseData } from "server/database/PlayerDatabase";
import type { PlayerDataStorageRemotesPlayer } from "shared/remotes/PlayerDataRemotes";

const isFinite = (value: unknown) => typeIs(value, "number") && value === value && math.abs(value) < math.huge;

/** The only keys a client writes; whatever passes is persisted in the player's row as-is */
const clientDataTypes: { readonly [k in string]?: t.Type<unknown> } = {
	lastJoin: t.custom((value): value is number => isFinite(value)),
	lastSeenLog: t.string,
	lastSeenCutscene: t.string,
	rulesAccepted: t.boolean,
	survey: t.string,
};
/** lastSeenLog and survey hold an update log header and lastSeenCutscene a cutscene id, far shorter than this */
const MAX_DATA_STRING_LENGTH = 200;

/** Limits on a player's merged settings row, so a client cannot grow it until saves fail */
const SETTINGS_LIMITS = { stringLength: 1000, tableEntries: 500, depth: 8, values: 5000 } as const;

const spawnNameUpdate = t.interface({ interface: t.interface({ customSpawn: t.interface({ name: t.string }) }) });

/** Whether `settings` stays within {@link SETTINGS_LIMITS}, with every number finite so it still encodes as JSON */
const isWithinSettingsLimits = (settings: unknown): boolean => {
	let values = 0;
	const fits = (value: unknown, depth: number): boolean => {
		values++;
		if (values > SETTINGS_LIMITS.values) return false;

		if (typeIs(value, "number")) return isFinite(value);
		if (typeIs(value, "string")) return value.size() <= SETTINGS_LIMITS.stringLength;
		if (!typeIs(value, "table")) return true;
		if (depth > SETTINGS_LIMITS.depth) return false;

		let entries = 0;
		for (const [key, child] of pairs(value)) {
			entries++;
			if (entries > SETTINGS_LIMITS.tableEntries) return false;
			if (!fits(key, depth + 1) || !fits(child, depth + 1)) return false;
		}
		return true;
	};

	return fits(settings, 0);
};

@injectable
export class PlayerDataController extends Component {
	constructor(
		private readonly playerId: number,
		playerRemotes: PlayerDataStorageRemotesPlayer,
		@inject private readonly players: PlayerDatabase,
	) {
		super();

		this.event.subscribe(playerRemotes.updateSettings.invoked, (p, arg) => {
			this.updateSetting(this.withoutSpawnName(p, arg));
		});
		this.event.subscribe(playerRemotes.updateData.invoked, (p, arg) => this.updateData(arg));
		playerRemotes.fetchData.subscribe(() => this.fetchSettings());
	}

	private spawnNamings = 0;
	/** Holds back the custom spawn's name, which is saved once Roblox's text filter has answered */
	private withoutSpawnName(player: Player, config: PlayerUpdateSettingsRequest): PlayerUpdateSettingsRequest {
		if (!t.typeCheck(config, spawnNameUpdate)) return config;

		const { customSpawn } = config.interface;
		const naming = ++this.spawnNamings;
		if (customSpawn.name === "") return config;
		// the stored name has been through the filter, and is "" while a new one waits for it
		if (customSpawn.name === this.players.get(this.playerId).settings?.interface?.customSpawn?.name) return config;

		task.spawn(() => {
			const [ok, filtered] = pcall(() =>
				TextService.FilterStringAsync(
					customSpawn.name.sub(1, SETTINGS_LIMITS.stringLength),
					player.UserId,
				).GetNonChatStringForUserAsync(player.UserId),
			);
			if (!ok) $warn(`Could not filter a spawn name of ${player.UserId}: ${filtered}`);
			// a later name, or the spawn's removal, came in while the filter ran
			if (naming !== this.spawnNamings || this.isDestroyed()) return;

			const name = ok ? filtered : "";
			this.updateSetting({ interface: { customSpawn: { name } } });
			CustomRemotes.customSpawnNamed.send(player, name);
		});

		const held = { ...config.interface, customSpawn: { ...customSpawn, name: "" } };
		return { ...(config as PlayerUpdateSettingsRequest), interface: held };
	}

	// TODO: drop undeclared keys outside the open-ended maps (volumes, keybind overrides, window/touch positions,
	// mapUnload); the merged row's size is capped below.
	private updateSetting(config: PlayerUpdateSettingsRequest): Response {
		// ignore if the client sent something other than a settings table
		if (!typeIs(config, "table")) return { success: false, message: "Invalid settings" };

		const playerData = this.players.get(this.playerId);

		const newPlayerData: PlayerDatabaseData = {
			...playerData,
			settings: Objects.deepCombine(
				// without a version the next load would run old upgrades over it
				playerData.settings ?? ({ version: PlayerConfigUpdater.currentVersion } as Partial<PlayerConfig>),
				Config.stripMisplacedScalars(config, PlayerConfigDefinition),
			),
		};
		if (!isWithinSettingsLimits(newPlayerData.settings)) return { success: false, message: "Invalid settings" };

		this.players.set(this.playerId, newPlayerData);

		const before = playerData.settings?.replication;
		const after = newPlayerData.settings?.replication;
		const disabled = PublicEffects.keys.filter((k) => before?.[k] !== false && after?.[k] === false);
		if (!disabled.isEmpty()) {
			const others = Players.GetPlayers().filter((p) => p.UserId !== this.playerId);
			CustomRemotes.publicEffectsDisabled.send(others, { userId: this.playerId, keys: disabled });
		}

		return { success: true };
	}
	private updateData(request: PlayerUpdateDataRequest): Response {
		// ignore keys the client never sends and values of the wrong type or size
		if (!typeIs(request, "table")) return { success: false, message: "Invalid data" };
		const { key, value } = request;
		const valueType = typeIs(key, "string") ? clientDataTypes[key] : undefined;
		if (!valueType || !t.typeCheck(value, valueType)) return { success: false, message: "Invalid data" };
		if (typeIs(value, "string") && value.size() > MAX_DATA_STRING_LENGTH) {
			return { success: false, message: "Invalid data" };
		}

		const playerData = this.players.get(this.playerId);
		// a corrupt/legacy save can leave `data` as a non-table; spreading that crashes table.clone
		const existingData = typeIs(playerData.data, "table") ? playerData.data : {};

		const newPlayerData: PlayerDatabaseData = {
			...playerData,
			data: {
				...existingData,
				[key]: value,
			},
		};

		this.players.set(this.playerId, newPlayerData);
		return { success: true };
	}
	private fetchSettings(): Response<PlayerDataResponse> {
		const data = this.players.get(this.playerId) ?? {};

		return {
			success: true,
			settings: data.settings,
			slots: data.slots,
			data: data.data,
			blocks: data.blocks,
			achievements: data.achievements,
		};
	}
}
