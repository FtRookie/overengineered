import { Players } from "@rbxts/services";
import { Component } from "engine/shared/component/Component";
import { Objects } from "engine/shared/fixes/Objects";
import { t } from "engine/shared/t";
import { PublicEffects } from "shared/blocks/PublicEffects";
import { Config } from "shared/config/Config";
import { PlayerConfigDefinition } from "shared/config/PlayerConfig";
import { CustomRemotes } from "shared/Remotes";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { PlayerDatabaseData } from "server/database/PlayerDatabase";
import type { PlayerDataStorageRemotesPlayer } from "shared/remotes/PlayerDataRemotes";

/** The only keys a client writes; whatever passes is persisted in the player's row as-is */
const clientDataTypes: { readonly [k in string]?: t.Type<unknown> } = {
	lastJoin: t.number,
	lastSeenLog: t.string,
	survey: t.string,
};
/** lastSeenLog and survey hold an update log header, far shorter than this */
const MAX_DATA_STRING_LENGTH = 200;

@injectable
export class PlayerDataController extends Component {
	constructor(
		private readonly playerId: number,
		playerRemotes: PlayerDataStorageRemotesPlayer,
		@inject private readonly players: PlayerDatabase,
	) {
		super();

		this.event.subscribe(playerRemotes.updateSettings.invoked, (p, arg) => this.updateSetting(arg));
		this.event.subscribe(playerRemotes.updateData.invoked, (p, arg) => this.updateData(arg));
		playerRemotes.fetchData.subscribe(() => this.fetchSettings());
	}

	// TODO: unbounded. stripMisplacedScalars passes unknown keys through and each request merges onto the stored row,
	// so a client can grow its settings until saves fail. Decided: cap the merged row (string <= 1000 chars, <= 500
	// entries per table, depth <= 8, <= 5000 values in total) and drop undeclared keys outside the open-ended maps
	// (volumes, keybind overrides, window/touch positions, destructibles, mapUnload).
	private updateSetting(config: PlayerUpdateSettingsRequest): Response {
		// ignore if the client sent something other than a settings table
		if (!typeIs(config, "table")) return { success: false, message: "Invalid settings" };

		const playerData = this.players.get(this.playerId);

		const newPlayerData: PlayerDatabaseData = {
			...playerData,
			settings: Objects.deepCombine(
				playerData.settings ?? {},
				Config.stripMisplacedScalars(config, PlayerConfigDefinition),
			),
		};

		this.players.set(this.playerId, newPlayerData);

		const before = playerData.settings?.replication;
		const after = newPlayerData.settings?.replication;
		const disabled = PublicEffects.keys.filter((k) => !!before?.[k] && !after?.[k]);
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
