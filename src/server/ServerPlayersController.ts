import { Debris, MessagingService, Players, RunService, ServerStorage } from "@rbxts/services";
import { ComponentKeyedChildren } from "engine/shared/component/ComponentKeyedChildren";
import { HostedService } from "engine/shared/di/HostedService";
import { KeyedLock, Lock } from "engine/shared/fixes/Lock";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { PlayerRank } from "engine/shared/PlayerRank";
import { PlayerWatcher } from "engine/shared/PlayerWatcher";
import { t } from "engine/shared/t";
import { AdminCommands } from "server/BanAdminExploiter";
import { ServerSlotRequestController } from "server/building/ServerSlotRequestController";
import { ExternalDatabase, PlayerBan, PlayerBanned } from "server/database/ExternalDatabase";
import { ServerError } from "server/database/PlayerDatabase";
import { Kafka } from "server/kafka/Kafka";
import { asPlayerId } from "server/PlayerId";
import { ServerPlayerController } from "server/ServerPlayerController";
import { ServerPlayerDataRemotesController } from "server/ServerPlayerDataRemotesController";
import { Smite } from "server/Smite";
import { PerspectiveService } from "shared/PerspectiveService";
import { CustomRemotes } from "shared/Remotes";
import { TagUtils } from "shared/utils/TagUtils";
import type { AchievementController } from "server/AchievementController";
import type { AnnouncementController } from "server/AnnouncementController";
import type { DatabaseLoader } from "server/database/ExternalDatabaseLoader";
import type { PlayerDatabase, PlayerDatabaseData } from "server/database/PlayerDatabase";
import type { SlotDatabase } from "server/database/SlotDatabase";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { SharedPlots } from "shared/building/SharedPlots";
import type { PlayerInitResponse } from "shared/Remotes";

const PENDING_TOPIC = "PENDING"; // Another server wrote this player id's row upstream; whoever holds them pulls it

/** Studs per second; the admin panel's own limit, enforced here since the request comes from a client */
const maxFlingSpeed = 1000;
/** Radians per second of tumble a fling adds */
const flingSpin = 15;
/** How long the server sees a banned player charred before the ban removes them */
const smiteBeforeBanSeconds = 2;
/** One ban at a time per target: a ban yields between the smite and BanAsync */
const banLocks = new KeyedLock<number>();
// "Gravity Coil" by MoltricDev, free on the Creator Store
const boingSoundId = "rbxassetid://138993406050782";

/**
 * Throws a player at `speed` along a random heading, between 30° and 75° above the horizontal so it never points
 * down, with a random spin, and plays a boing from them. Their client sets the velocity: Creator Docs say a server
 * script may impulse a part its player owns automatically, but in a Studio test three server impulses on an
 * automatically owned character moved it nowhere.
 */
const fling = (player: Player, root: BasePart, speed: number) => {
	const heading = math.random() * math.pi * 2;
	const elevation = math.rad(30 + math.random() * 45);
	const direction = new Vector3(
		math.cos(heading) * math.cos(elevation),
		math.sin(elevation),
		math.sin(heading) * math.cos(elevation),
	);
	const spinAxis = new Vector3(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5).Unit;

	CustomRemotes.chat.flung.send(player, { velocity: direction.mul(speed), spin: spinAxis.mul(flingSpin) });

	const boing = new Instance("Sound");
	boing.SoundId = boingSoundId;
	boing.Parent = root;
	boing.Play();
	Debris.AddItem(boing, 5);
};

const secondsToText = (msuntil: number): string => {
	const intervals = [
		{ label: "year", seconds: 31536000 },
		{ label: "month", seconds: 2592000 },
		{ label: "day", seconds: 86400 },
		{ label: "hour", seconds: 3600 },
		{ label: "minute", seconds: 60 },
		{ label: "second", seconds: 1 },
	];

	const seconds = (msuntil - DateTime.now().UnixTimestampMillis) / 1000;
	for (const interval of intervals) {
		const count = math.floor(seconds / interval.seconds);
		if (count >= 1) {
			return `${count} ${interval.label}${count !== 1 ? "s" : ""} left`;
		}
	}

	return "ඞ";
};

const banKickMessage = (ban: Omit<PlayerBan, "soft"> & { readonly soft?: boolean }): string => {
	const left = ban.until !== undefined ? `\n${secondsToText(ban.until)}` : "";
	const permanently = ban.until !== undefined ? "" : "permanently ";
	if (!ban.soft) return `You are ${permanently}banned!\n${ban.reason}${left}`;
	return `You are ${permanently}banned from public servers. You can still play on private servers.\n${ban.reason}${left}`;
};

/** For a ban handed over with pending changes: the backend's read of the row decides this on join */
const banApplies = (ban: PlayerBan): boolean => {
	if (ban.until !== undefined && ban.until <= DateTime.now().UnixTimestampMillis) return false;
	// a private server has an id, and so does a reserved one; only a public server has none
	return !ban.soft || game.PrivateServerId === "";
};

const toDataResponse = (row: PlayerDatabaseData): PlayerDataResponse => ({
	settings: row.settings,
	slots: row.slots,
	data: row.data,
	blocks: row.blocks,
	achievements: row.achievements,
	storage: row.storage,
});

@injectable
export class ServerPlayersController extends HostedService {
	readonly controllers;

	constructor(
		@inject readonly players: PlayerDatabase,
		@inject blockList: BlockList,
		@inject sharedPlots: SharedPlots,
		@inject di: DIContainer,
		@inject announcements: AnnouncementController,
	) {
		super();

		const controllers = this.parent(new ComponentKeyedChildren<number, ServerPlayerController>(true));
		this.controllers = controllers.children;
		this.controllers.changed.Connect(() => (this.playersCache = undefined));

		this.event.subscribe(players.recovered, (userId, row) => {
			const player = Players.GetPlayerByUserId(userId);
			if (!player) return;

			CustomRemotes.playerDataRecovered.send(player, toDataResponse(row));
		});
		this.event.subscribe(CustomRemotes.playerDataRecoveredAck.invoked, (player) =>
			players.confirmRecovered(player.UserId),
		);

		if (!RunService.IsStudio()) task.spawn(() => this.subscribePending());

		const initPlayerLock = new Lock();
		this.event.subscribeRegistration(() =>
			CustomRemotes.initPlayer.subscribe((player): Response<PlayerInitResponse> => {
				const shadowBan = () => {
					ServerStorage.FindFirstChild("ShadowBan")!.Clone().Parent = (
						player as unknown as { PlayerGui: PlayerGui }
					).PlayerGui;
				};

				const refuse = (err: unknown): Response<PlayerInitResponse> => {
					if (t.typeCheck(err, PlayerBanned)) {
						const data = err;
						if (!data.reason.contains("bye bye")) {
							Kafka.reportSystemKick(player.UserId, `banned in their player row: ${data.reason}`);
							player.Kick(banKickMessage(data));
							return { success: false, message: "ban haha" };
						}

						shadowBan();
						return { success: false, message: "no" };
					}

					let msg: string;
					if (t.typeCheck(err, ServerError)) {
						msg =
							err.message ??
							`The server is currently unavailable, try again later. Error code ${err.errorCode}`;
					} else {
						msg = "The server is currently unavailable, try again later.";
					}

					Kafka.reportSystemKick(player.UserId, `could not load their data: ${msg}`);
					player.Kick(msg);
					return { success: false, message: msg };
				};

				// a banned player's row is a ban instead, so this goes before the plot and the player's controller
				try {
					players.get(player.UserId);
				} catch (err) {
					return refuse(err);
				}
				// the load yields
				if (player.Parent !== Players) return { success: false, message: "left" };

				const cresult = initPlayerLock.execute((): Response<{ controller: ServerPlayerController }> => {
					if (controllers.getAll().has(player.UserId)) {
						Kafka.reportSystemKick(
							player.UserId,
							"joined while already having a controller on this server",
						);
						task.spawn(() => player.Kick("hi  i like your hair"));
						controllers.remove(player.UserId);

						return { success: false, message: "no" };
					}

					let plot = sharedPlots.plots.find((p) => p.ownerId.get() === undefined);
					if (!plot) {
						// clean all plots
						for (const plot of sharedPlots.plots) {
							const ownerId = plot.ownerId.get();
							if (!ownerId) {
								// WHAT
								break;
							}

							if (!Players.GetPlayerByUserId(ownerId)) {
								plot.ownerId.set(undefined);
							}
						}

						// kick duplicates
						const duplicates = sharedPlots.plots
							.groupBy((c) => c.ownerId.get() ?? -1)
							.filter((k, c) => k !== -1 && c.size() > 1);
						for (const [id] of duplicates) {
							Kafka.reportSystemKick(id, "owned more than one plot");
							Players.GetPlayerByUserId(id)?.Kick();
						}

						plot = sharedPlots.plots.find((p) => p.ownerId.get() === undefined);
						if (!plot) {
							Kafka.reportError(
								"script",
								"No free plot for a joining player: kicking everyone on the server",
							);
							task.spawn(() => {
								while (true as boolean) {
									task.wait();
									for (const player of Players.GetPlayers()) {
										player.Kick("Updating the game...");
									}
								}
							});

							return { success: false, message: "No free plot found, try again later." };
						}
					}

					const scope = di.beginScope((builder) => {
						builder.registerSingletonValue(player);
						builder.registerSingletonValue(plot);
						builder.registerSingletonClass(ServerPlayerController);
					});

					const controller = scope.resolveForeignClass(ServerPlayerController, [player, plot]);
					controllers.add(player.UserId, controller);
					player.AddTag(TagUtils.allTags.PLAYER_LOADED);

					return { success: true, controller };
				});

				if (!cresult.success) return cresult;
				const controller = cresult.controller;

				let data;
				try {
					data = players.get(player.UserId) ?? {};
					// after the row loads, so this applies to it rather than racing it; reaches the client as an update
					task.spawn(() => this.pullPendingChanges(player.UserId));
					Kafka.publish("game.join_leave", { userId: player.UserId, joined: true });
					Kafka.startSession(player.UserId);

					return {
						success: true,
						remotes: controller.remotesFolder,
						data: toDataResponse(data),
					};
				} catch (err) {
					return refuse(err);
				}
			}),
		);
		this.event.subscribeRegistration(() =>
			AdminCommands.register("dataFor", (sender, playerId): Response<PlayerInitResponse> => {
				const controller = this.controllers.get(sender.UserId);
				if (!controller) {
					return { success: false, message: "you are LITERALLY offline" };
				}

				let row: PlayerDatabaseData;
				try {
					row = players.get(playerId);
				} catch (err) {
					if (!t.typeCheck(err, PlayerBanned)) return { success: false, message: tostring(err) };
					return {
						success: false,
						message: `${playerId} is banned (${err.reason}), and their saves can't be opened until they are unbanned`,
					};
				}

				const scope = di.beginScope((builder) => {
					builder.registerSingletonValue(asPlayerId(playerId));
				});

				const spdrc = ServerPlayerDataRemotesController.create(scope, playerId, sender);
				spdrc.enable();

				spdrc.parent(
					new ServerSlotRequestController(
						asPlayerId(playerId),
						spdrc.slotRemotes,
						controller.plotController.blocks,
						scope.resolve<BlockList>(),
						scope.resolve<PlayerDatabase>(),
						scope.resolve<SlotDatabase>(),
						scope.resolve<DatabaseLoader>(),
						scope.resolve<PlayModeController>(),
						scope.resolve<AchievementController>(),
					),
				);

				return {
					success: true,
					remotes: spdrc.remotesFolder,
					data: toDataResponse(row),
				};
			}),
		);

		this.event.subscribeRegistration(() =>
			PlayerWatcher.onQuit((player) => {
				// ignore a player turned away at init, whose join was never reported
				if (this.controllers.get(player.UserId) !== undefined) {
					Kafka.publish("game.join_leave", {
						userId: player.UserId,
						joined: false,
						session: Kafka.takeSession(player.UserId),
					});
				}
				controllers.remove(player.UserId);
			}),
		);

		this.event.subscribeRegistration(() =>
			AdminCommands.register("ban", (invoker, { plrID, displayReason, privateReason, duration }): Response => {
				if (PlayerRank.isDevById(plrID) || PlayerRank.isModById(plrID)) {
					return { success: false, message: "Refused: staff" };
				}
				// BanAsync: -1 is permanent, 0 and every other negative is invalid
				if (duration !== -1 && !(duration >= 1 && duration % 1 === 0)) {
					return { success: false, message: `Invalid duration ${duration}` };
				}

				return banLocks.execute(plrID, () => {
					const target = Players.GetPlayerByUserId(plrID);
					if (target && Smite.smite(target)) task.wait(smiteBeforeBanSeconds);

					const shown = duration === -1 ? "Permanent" : Strings.prettyTime(duration);
					const [ok, err] = pcall(() =>
						Players.BanAsync({
							UserIds: [plrID],
							DisplayReason: `Reason:${displayReason}\nDuration:${shown}`,
							PrivateReason: privateReason,
							Duration: duration,
						}),
					);
					if (!ok) return { success: false, message: `BanAsync failed: ${err}` };

					if (target) announcements.chat(`${target.Name} was banned.`);
					Kafka.publish("game.player_ban", {
						userId: plrID,
						source: "admin",
						by: invoker.UserId,
						displayReason: Kafka.truncate(displayReason, 1000),
						privateReason: Kafka.truncate(privateReason, 1000),
						until: duration === -1 ? undefined : DateTime.now().UnixTimestampMillis + duration * 1000,
					});
					return { success: true };
				});
			}),
		);
		this.event.subscribeRegistration(() =>
			AdminCommands.register("unban", (invoker, { plrID }): Response => {
				// UnbanAsync's behaviour is undefined for an id that is not a positive integer
				if (!(plrID >= 1 && plrID % 1 === 0)) {
					return { success: false, message: `Invalid player id ${plrID}` };
				}

				// only lifts a ban of the same scope; every BanAsync here leaves it at the universe default
				const [ok, err] = pcall(() => Players.UnbanAsync({ UserIds: [plrID], ApplyToUniverse: true }));
				if (!ok) return { success: false, message: `UnbanAsync failed: ${err}` };

				Kafka.publish("game.player_unban", { userId: plrID, source: "admin", by: invoker.UserId });
				return { success: true };
			}),
		);
		this.event.subscribeRegistration(() =>
			AdminCommands.register("grantBlock", (invoker, { plrID, blockId, limit }): Response => {
				if (!blockList.blocks[blockId as BlockId])
					return { success: false, message: `Unknown block id ${blockId}` };

				const result = ExternalDatabase.SetBlockLimit(plrID, blockId, limit);
				if (!result.ok) return { success: false, message: `Could not write the limit: ${result.error}` };

				this.notifyPendingChanges(plrID);
				return { success: true };
			}),
		);
		this.event.subscribeRegistration(() =>
			AdminCommands.register("kick", (invoker, { plrID, displayReason, privateReason }): Response => {
				if (PlayerRank.isDevById(plrID) || PlayerRank.isModById(plrID)) {
					return { success: false, message: "Refused: staff" };
				}

				const player = Players.GetPlayerByUserId(plrID);
				if (!player) return { success: false, message: `${plrID} is not on this server` };

				player.Kick(`Reason: ${displayReason}`);
				Kafka.publish("game.player_kick", {
					userId: plrID,
					source: "admin",
					by: invoker.UserId,
					displayReason: Kafka.truncate(displayReason, 1000),
					privateReason: Kafka.truncate(privateReason, 1000),
				});
				return { success: true };
			}),
		);

		this.event.subscribeRegistration(() =>
			AdminCommands.register("fling", (invoker, { plrID, speed }): Response => {
				if (speed !== speed) return { success: false, message: "Invalid fling" };

				const player = Players.GetPlayerByUserId(plrID);
				if (!player) return { success: false, message: `${plrID} is not on this server` };

				const root = PerspectiveService.rootOf(player);
				if (!root) return { success: false, message: `${player.Name} has no character` };

				fling(player, root, math.clamp(speed, 0, maxFlingSpeed));
				return { success: true };
			}),
		);
		this.event.subscribeRegistration(() =>
			AdminCommands.register("smite", (invoker, { plrID }): Response => {
				if (PlayerRank.isDevById(plrID) || PlayerRank.isModById(plrID)) {
					return { success: false, message: "Refused: staff" };
				}

				const player = Players.GetPlayerByUserId(plrID);
				if (!player) return { success: false, message: `${plrID} is not on this server` };
				if (!Smite.smite(player)) return { success: false, message: `${player.Name} has no character` };

				return { success: true };
			}),
		);

		game.BindToClose(() => {
			$log("Game quit, destroying controllers...");

			for (const [playerId, controller] of controllers.getAll()) {
				$log(`Destroying controller of ${playerId}`);
				controller.destroy();
			}
		});
	}

	private playersCache?: readonly Player[];
	getPlayers(): readonly Player[] {
		return (this.playersCache ??= this.controllers
			.getAll()
			.keys()
			.mapFiltered((id) => Players.GetPlayerByUserId(id)));
	}

	autosaveAll(): void {
		for (const [, controller] of this.controllers.getAll()) {
			controller.autosave();
		}
	}

	private subscribePending() {
		const [ok, err] = pcall(() =>
			MessagingService.SubscribeAsync(PENDING_TOPIC, (message) => {
				const userId = (message as { readonly Data: unknown }).Data;
				if (!typeIs(userId, "number")) return;

				this.pullPendingChanges(userId);
			}),
		);
		if (!ok)
			$warn(
				`[ServerPlayersController] ${PENDING_TOPIC} SubscribeAsync failed, upstream writes reach players here only on join: ${err}`,
			);
	}

	/** After a write upstream: apply it here if the player is here, otherwise have whichever server holds them pull it. */
	notifyPendingChanges(userId: number) {
		if (this.pullPendingChanges(userId)) return;
		pcall(() => MessagingService.PublishAsync(PENDING_TOPIC, userId));
	}

	/** Apply the backend's pending changes for a player on this server. False when they are not here. */
	pullPendingChanges(userId: number): boolean {
		const player = Players.GetPlayerByUserId(userId);
		if (!player || !this.controllers.has(userId)) return false;

		const applied = this.players.applyPendingChanges(userId);
		if (applied?.blocks !== undefined) CustomRemotes.updateBlockLimits.send(player, applied.blocks);
		if (t.typeCheck(applied?.ban, PlayerBan) && banApplies(applied.ban)) {
			Kafka.reportSystemKick(userId, `banned in their player row: ${applied.ban.reason}`);
			player.Kick(banKickMessage(applied.ban));
		}

		return true;
	}
}
