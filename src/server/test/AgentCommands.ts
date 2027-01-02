import { Players, ReplicatedStorage, ServerStorage, Stats, Workspace } from "@rbxts/services";
import { GameMaterials } from "engine/shared/data/Materials";
import { HostedService } from "engine/shared/di/HostedService";
import { RemoteTraffic } from "engine/shared/event/PERemoteEvent";
import { JSON } from "engine/shared/fixes/Json";
import { collectBuilds, collectSaved } from "server/CommandController";
import { ExternalDatabase } from "server/database/ExternalDatabase";
import { BlockConfigStore } from "shared/building/BlockConfigStore";
import { BlockManager } from "shared/building/BlockManager";
import { BlocksSerializer } from "shared/building/BlocksSerializer";
import { AgentCalls } from "shared/debug/AgentCalls";
import { AgentRecording } from "shared/debug/AgentMode";
import { applyModifiers } from "shared/weaponProjectiles/BaseProjectileLogic";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { SlotDatabase } from "server/database/SlotDatabase";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { ServerBlockDamageController } from "server/ServerBlockDamageController";
import type { ServerPlayersController } from "server/ServerPlayersController";
import type { ServerWeapons } from "server/ServerWeapons";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { SharedPlots } from "shared/building/SharedPlots";

/**
 * The agent's server half, in Studio only (`AgentMode`): what the server is authoritative for (play modes, block configs, slot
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
		@inject damage: ServerBlockDamageController,
		@inject weapons: ServerWeapons,
		@inject slots: SlotDatabase,
		@inject blockList: BlockList,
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

		// what clients send and how the server keeps up, to choose thresholds before any of it is reported
		const window = new Map<Player, Map<string, number>>();
		const peakCalls = new Map<string, number>();
		const peakLists = new Map<string, { readonly size: number; readonly sameId: number }>();
		const ranges = new Map<string, { min: number; max: number; sum: number; samples: number }>();
		const sample = (name: string, value: number) => {
			const range = ranges.get(name);
			if (!range) {
				ranges.set(name, { min: value, max: value, sum: value, samples: 1 });
				return;
			}

			range.min = math.min(range.min, value);
			range.max = math.max(range.max, value);
			range.sum += value;
			range.samples++;
		};
		if (AgentRecording) {
			this.event.subscribe(RemoteTraffic.received, (player, remote, arg) => {
				let calls = window.get(player);
				if (!calls) window.set(player, (calls = new Map()));
				const count = (calls.get(remote) ?? 0) + 1;
				calls.set(remote, count);
				peakCalls.set(remote, math.max(count, peakCalls.get(remote) ?? 0));

				if (!typeIs(arg, "table")) return;
				for (const [field, value] of pairs(arg)) {
					if (!typeIs(value, "table")) continue;

					const list = value as readonly unknown[];
					const size = list.size();
					if (size === 0) continue;

					const ids = new Map<string, number>();
					let sameId = 0;
					for (const item of list) {
						const id = typeIs(item, "table") ? (item as { readonly id?: unknown }).id : undefined;
						if (!typeIs(id, "string")) continue;

						const n = (ids.get(id) ?? 0) + 1;
						ids.set(id, n);
						sameId = math.max(sameId, n);
					}

					const key = `${remote}.${tostring(field)}`;
					const peak = peakLists.get(key);
					peakLists.set(key, {
						size: math.max(size, peak?.size ?? 0),
						sameId: math.max(sameId, peak?.sameId ?? 0),
					});
				}
			});
			this.event.loop(10, () => window.clear());
			this.event.loop(1, () => {
				sample("physicsFps", Workspace.GetRealPhysicsFPS());
				sample("heartbeatMs", Stats.HeartbeatTime * 1000);
				sample("physicsStepMs", Stats.PhysicsStepTime * 1000);
				sample("movingPrimitives", Stats.MovingPrimitivesCount);
				sample("contacts", Stats.ContactsCount);
				sample("primitives", Stats.PrimitivesCount);
				sample("instances", Stats.InstanceCount);
				sample("receiveKbps", Stats.DataReceiveKbps);
				sample("sendKbps", Stats.DataSendKbps);
				sample("memoryMb", Stats.GetTotalMemoryUsageMb());
				for (const player of Players.GetPlayers()) sample("pingMs", player.GetNetworkPing() * 1000);
			});
		}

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
			// read only: the slot list of any player, online or not, for `loadOtherSlot`. Not through
			// `PlayerDatabase.get`, which writes the row it reads
			otherSlots: (userId: number) => {
				const row = ExternalDatabase.GetPlayer(userId);
				if (!row.ok) throw row.error;

				return row.value?.slots ?? [];
			},
			// what the server has each firing block of a ride firing from, in the shape of the client's `weapons`
			weapons: (name?: string) =>
				weapons.coresOf(playerNamed(name)).map((core) => ({
					uuid: core.uuid,
					id: core.block.id,
					fires: core.outputs.map(({ module, outputs, modifiers }) => ({
						from: module.block.id,
						uuid: module.uuid,
						markers: outputs.size(),
						speed: applyModifiers(1, modifiers, "speedModifier"),
						impact: applyModifiers(0, modifiers, "impactDamage"),
						heat: applyModifiers(0, modifiers, "heatDamage"),
						recoil: applyModifiers(1, modifiers, "recoilModifier"),
						range: applyModifiers(1, modifiers, "rangeModifier"),
					})),
				})),
			// every block in ride mode: its material, health and chance to catch fire. Health is computed on a block's first
			// hit, so an untouched block gets it here, through the same private method
			blockStats: () => {
				const initHealth = (block: Instance) =>
					(damage as unknown as { initHealth(block: Instance): number | undefined }).initHealth(block);
				const stats: { readonly [k in string]: unknown }[] = [];
				for (const block of Workspace.GetDescendants()) {
					if (!block.IsA("Model") || BlockManager.manager.uuid.get(block as BlockModel) === undefined)
						continue;

					const health = damage.getHealth(block) ?? initHealth(block);
					if (health === undefined) continue;

					const material = BlockManager.manager.material.get(block as BlockModel);
					stats.push({
						uuid: BlockManager.manager.uuid.get(block as BlockModel),
						id: BlockManager.manager.id.get(block as BlockModel),
						material,
						name: GameMaterials.get(material).displayName,
						health,
						ignitionChance: damage.getIgnitionChanceOf(block),
					});
				}
				return stats;
			},
			// places as a slot load does, without the place remote's checks: a stand-in for a grandfathered save over
			// today's limits; `at` is in studs from the plot's origin, `rotation` in degrees as the client's `place` takes it
			placeUnchecked: (arg: {
				readonly id: string;
				readonly at: readonly (readonly [number, number, number])[];
				readonly rotation?: readonly [number, number, number];
				readonly scale?: readonly [number, number, number];
				readonly config?: PlacedBlockConfig;
				readonly customData?: { readonly [k in string]: unknown };
				readonly player?: string;
			}) => {
				const userId = playerNamed(arg.player).UserId;
				const plot = controllers.controllers.get(userId)?.plotController.blocks;
				if (!plot) throw `no plot controller for ${userId}`;

				const response = plot.multiPlaceOperation.execute(
					arg.at.map(([x, y, z]) => ({
						id: arg.id as BlockId,
						location: plot.origin
							.mul(new CFrame(x, y, z))
							.mul(
								CFrame.Angles(
									math.rad(arg.rotation?.[0] ?? 0),
									math.rad(arg.rotation?.[1] ?? 0),
									math.rad(arg.rotation?.[2] ?? 0),
								),
							),
						color: { color: Color3.fromRGB(255, 255, 255), alpha: 1 },
						material: GameMaterials.plastic,
						config: arg.config,
						customData: arg.customData,
						uuid: undefined,
						scale: arg.scale && new Vector3(...arg.scale),
					})),
				);
				if (!response.success) throw response.message;

				return plot.getBlocks().size();
			},
			// through the load remote's own handler, as the client's Load button does
			loadSlot: (arg: { readonly index: number; readonly player?: string }) => {
				const player = playerNamed(arg.player);
				const controller = controllers.controllers.get(player.UserId);
				if (!controller) throw `no controller for ${player.UserId}`;

				const response = controller.slotRequests.slotRemotes.load.execute(player, { index: arg.index });
				if (!response.success) throw response.message;

				return plots.getPlotComponentByOwnerID(player.UserId).getBlocks().size();
			},
			// another player's slot onto this player's plot, read straight from the external database as `slotInfo`
			// reads it. Not through the Load button's `forceLoadSlot`: its `PlayerDatabase.get` and `resolveBlocks`
			// write back the rows they read, which for another player means writing their data. The configs come back
			// for the client half (`seedConfigs`), as the load reply seeds them
			loadOtherSlot: (arg: { readonly userId: number; readonly index: number; readonly player?: string }) => {
				const userId = playerNamed(arg.player).UserId;
				const plot = controllers.controllers.get(userId)?.plotController.blocks;
				if (!plot) throw `no plot controller for ${userId}`;

				const save = ExternalDatabase.GetSave([arg.userId, arg.index]);
				if (!save.ok) throw save.error;
				if (!save.value) throw "no such slot";
				if (save.value.blocks.version > BlocksSerializer.latestVersion) throw "saved by a newer version";

				plot.deleteOperation.execute("all");
				const count = BlocksSerializer.deserializeFromObject(save.value.blocks, plot, blockList);
				return { blocks: count, configs: BlockConfigStore.snapshot(plot.instance) };
			},
			// the plot's build saved, labelled as save version `version`, and loaded back the way a slot load does, so
			// every upgrader after that version runs on it; the configs go as JSON into ReplicatedStorage's
			// `AgentSeedConfigs` for the client half (`seedConfigs`), as the load reply seeds them, since a big build's
			// configs are too long for one command line
			reloadAsVersion: (arg: { readonly version: number; readonly player?: string }) => {
				const userId = playerNamed(arg.player).UserId;
				const plot = controllers.controllers.get(userId)?.plotController.blocks;
				if (!plot) throw `no plot controller for ${userId}`;

				const saved = { ...BlocksSerializer.serializeToObject(plot), version: arg.version };
				plot.deleteOperation.execute("all");
				const count = BlocksSerializer.deserializeFromObject(saved, plot, blockList);

				// in parts, since a StringValue holds under 200000 characters
				ReplicatedStorage.FindFirstChild("AgentSeedConfigs")?.Destroy();
				const seed = new Instance("Folder");
				seed.Name = "AgentSeedConfigs";
				const json = JSON.serialize(BlockConfigStore.snapshot(plot.instance));
				const partLength = 150_000;
				const parts = math.ceil(json.size() / partLength);
				for (let i = 0; i < parts; i++) {
					const part = new Instance("StringValue");
					part.Name = tostring(i);
					part.Value = json.sub(i * partLength + 1, (i + 1) * partLength);
					part.Parent = seed;
				}
				seed.SetAttribute("Parts", parts);
				seed.Parent = ReplicatedStorage;
				return count;
			},
			// any player's slot list straight from the external database, read only: index, name and block count
			playerSlots: (arg: { readonly userId: number }) => {
				const row = ExternalDatabase.GetPlayer(arg.userId);
				if (!row.ok) throw row.error;
				if (!row.value) return "no such player";

				return (row.value.slots ?? []).map((s) => `${s.index} | ${s.name} | ${s.blocks}`);
			},
			// any player's slot straight from the external database, read only and placed nowhere: its version, a count
			// of each block id, and the saved data of the blocks with `id` (paged by `offset`/`limit`)
			slotInfo: (arg: {
				readonly userId: number;
				readonly index: number;
				readonly id?: string;
				readonly offset?: number;
				readonly limit?: number;
			}) => {
				const save = ExternalDatabase.GetSave([arg.userId, arg.index]);
				if (!save.ok) throw save.error;
				if (!save.value) return "no such slot";

				const counts: { [id in string]: number } = {};
				for (const block of save.value.blocks.blocks) counts[block.id] = (counts[block.id] ?? 0) + 1;

				const matching = save.value.blocks.blocks.filter((b) => b.id === arg.id);
				const offset = arg.offset ?? 0;
				const limit = arg.limit ?? 20;
				return {
					version: save.value.blocks.version,
					total: save.value.blocks.blocks.size(),
					counts,
					matching: matching.size(),
					blocks: matching.filter((_, i) => i >= offset && i < offset + limit),
				};
			},
			// every weld PlotWelder made between two blocks, `uuid/part|uuid/part|enabled` with the lower uuid first, and
			// each block's id and scale, to compare weld regions across versions
			// paged, since a reply over ~100KB arrives cut short: `part` "blocks" lists `uuid id scale`, "welds" the pairs
			welds: (arg: {
				readonly part: "blocks" | "welds";
				readonly offset: number;
				readonly limit: number;
				readonly player?: string;
			}) => {
				const plot = plots.getPlotComponentByOwnerID(playerNamed(arg.player).UserId);
				const owner = new Map<Instance, BlockModel>();
				const blocks: string[] = [];
				for (const block of plot.getBlocks()) {
					const uuid = BlockManager.manager.uuid.get(block);
					const scale = BlockManager.manager.scale.get(block) ?? Vector3.one;
					blocks.push(`${uuid} ${BlockManager.manager.id.get(block)} ${scale.X},${scale.Y},${scale.Z}`);
					for (const part of block.GetDescendants()) owner.set(part, block);
				}

				const welds: string[] = [];
				for (const block of plot.getBlocks()) {
					for (const weld of block.GetDescendants()) {
						if (!weld.IsA("WeldConstraint") || weld.Name !== "AutoWeld" || !weld.Part0 || !weld.Part1)
							continue;

						const a = owner.get(weld.Part0);
						const b = owner.get(weld.Part1);
						if (!a || !b || a === b) continue;

						const ends = [
							`${BlockManager.manager.uuid.get(a)}/${weld.Part0.Name}`,
							`${BlockManager.manager.uuid.get(b)}/${weld.Part1.Name}`,
						].sort();
						welds.push(`${ends[0]}|${ends[1]}|${weld.Enabled ? 1 : 0}`);
					}
				}

				const list = arg.part === "blocks" ? blocks : welds;
				return {
					total: list.size(),
					items: list.filter((_, i) => i >= arg.offset && i < arg.offset + arg.limit),
				};
			},
			// what /builds uploads for this player's plot, through the game's own collectBuilds; paged by block, since a
			// reply over ~100KB arrives cut short
			buildScene: (arg: { readonly offset: number; readonly limit: number; readonly player?: string }) => {
				const upload = collectBuilds(
					[plots.getPlotComponentByOwnerID(playerNamed(arg.player).UserId)],
					blockList,
				);
				const plot = upload.plots[0]!;
				return {
					ownerId: plot.ownerId,
					origin: plot.origin,
					truncated: upload.truncated,
					lag: plot.lag,
					total: plot.blocks.size(),
					blocks: plot.blocks.filter((_, i) => i >= arg.offset && i < arg.offset + arg.limit),
				};
			},
			// what /builds uploads for a player on no server, through `CommandController`'s own `collectSaved`: per slot,
			// its error or its block count and the first `limit` blocks
			savedScene: (arg: { readonly userId: number; readonly limit?: number }) => {
				const upload = collectSaved(arg.userId, slots, blockList);
				return upload.plots.map((plot) => ({
					slot: plot.slot,
					error: plot.error,
					total: plot.blocks.size(),
					blocks: plot.blocks.filter((_, i) => i < (arg.limit ?? 3)),
				}));
			},
			mode: (arg: { readonly mode: PlayModes; readonly player?: string }) =>
				playModes.changeModeForPlayer(playerNamed(arg.player), { mode: arg.mode }),
			// since the server started or the last `reset`: per remote, the most calls one player made in 10 seconds;
			// per `remote.field`, the longest list one call carried and the most entries in it sharing one `id`; and
			// the range of each server metric, sampled every second (ping over every player)
			traffic: (reset?: boolean) => {
				if (!AgentRecording) throw "not recorded: start the playtest with `scripts/studio-mcp.js play`";

				const metrics: {
					[name in string]: { readonly min: number; readonly max: number; readonly mean: number };
				} = {};
				for (const [name, r] of ranges) metrics[name] = { min: r.min, max: r.max, mean: r.sum / r.samples };
				const calls: { [remote in string]: number } = {};
				for (const [remote, n] of peakCalls) calls[remote] = n;
				const lists: { [field in string]: { readonly size: number; readonly sameId: number } } = {};
				for (const [field, peak] of peakLists) lists[field] = peak;

				const result = { peakCalls: calls, peakLists: lists, metrics };
				if (reset) {
					peakCalls.clear();
					peakLists.clear();
					ranges.clear();
				}
				return result;
			},
			log: (filter?: string) => log(filter),
		});
		container.Parent = ServerStorage;
	}
}
