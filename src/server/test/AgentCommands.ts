import { Players, ServerStorage } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { BlockConfigStore } from "shared/building/BlockConfigStore";
import { AgentCalls } from "shared/debug/AgentCalls";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { ServerPlayersController } from "server/ServerPlayersController";
import type { SharedPlots } from "shared/building/SharedPlots";

/**
 * The agent's server half, in `AgentMode` only: what the server is authoritative for (play modes, block configs, slot
 * metadata) behind `ServerStorage.AgentCommands.Call`. The client half is `AgentClientCommands`. See
 * docs/claude/STUDIO_MCP.md
 */
@injectable
export class AgentCommands extends HostedService {
	constructor(
		@inject plots: SharedPlots,
		@inject playModes: PlayModeController,
		@inject players: PlayerDatabase,
		@inject controllers: ServerPlayersController,
	) {
		super();

		const log = AgentCalls.recordLog(this);
		// a player by name, or the only one in a solo playtest
		const playerNamed = (name?: string) => {
			const all = Players.GetPlayers();
			const player = name === undefined && all.size() === 1 ? all[0] : all.find((p) => p.Name === name);
			if (!player) throw `no player '${tostring(name)}': ${all.map((p) => p.Name).join(", ")}`;

			return player;
		};

		const container = AgentCalls.create(this, "AgentCommands", {
			state: () =>
				Players.GetPlayers().map((player) => ({
					name: player.Name,
					userId: player.UserId,
					mode: playModes.getPlayerMode(player) ?? "none",
					blocks: plots.getPlotComponentByOwnerID(player.UserId).getBlocks().size(),
				})),
			// the server's copy, which a save serializes; the owner's cache is the client's `config`
			config: (arg: { readonly uuid: string; readonly player?: string }) => {
				const plot = plots.getPlotComponentByOwnerID(playerNamed(arg.player).UserId);
				const block = plot.tryGetBlock(arg.uuid as BlockUuid);
				if (!block) throw `no block '${arg.uuid}' on that player's plot`;

				return BlockConfigStore.get(block) ?? "none";
			},
			slots: (name?: string) => players.get(playerNamed(name).UserId).slots ?? [],
			// places as a slot load does, without the place remote's checks: a stand-in for a grandfathered save over
			// today's limits; `at` is in studs from the plot's origin
			placeUnchecked: (arg: {
				readonly id: string;
				readonly at: readonly (readonly [number, number, number])[];
				readonly player?: string;
			}) => {
				const userId = playerNamed(arg.player).UserId;
				const plot = controllers.controllers.get(userId)?.plotController.blocks;
				if (!plot) throw `no plot controller for ${userId}`;

				const response = plot.multiPlaceOperation.execute(
					arg.at.map(([x, y, z]) => ({
						id: arg.id as BlockId,
						location: plot.origin.mul(new CFrame(x, y, z)),
						color: { color: Color3.fromRGB(255, 255, 255), alpha: 1 },
						material: Enum.Material.Plastic,
						config: undefined,
						uuid: undefined,
						scale: undefined,
					})),
				);
				if (!response.success) throw response.message;

				return plot.getBlocks().size();
			},
			mode: (arg: { readonly mode: PlayModes; readonly player?: string }) =>
				playModes.changeModeForPlayer(playerNamed(arg.player), { mode: arg.mode }),
			log: (filter?: string) => log(filter),
		});
		container.Parent = ServerStorage;
	}
}
