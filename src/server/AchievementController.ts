import { Players } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { Achievement } from "server/Achievement";
import { allAchievements } from "server/AchievementList";
import { mergeAchievements } from "server/AchievementMerge";
import { AdminCommands, isNotAdmin_AutoBanned } from "server/BanAdminExploiter";
import { CustomRemotes, playerLoadedOnce } from "shared/Remotes";
import type { AchievementClass } from "server/Achievement";
import type { Achievements } from "server/AchievementMerge";
import type { ServerPlayersController } from "server/ServerPlayersController";
import type { AchievementData } from "shared/AchievementData";

const SAMPLE_INTERVAL = 0.2; // seconds

const init = (list: AchievementList, player: Player, data: { readonly [x: string]: AchievementData } | undefined) => {
	$log(`[ach] init start for ${player.Name}`);
	const instanced = allAchievements
		.filter(([, ach]) => (ach as AchievementClass).available?.() !== false)
		.map(([id, ach]) => {
			const instance = list.add<Achievement>(ach as AchievementClass);
			if (instance.info.id !== id) $err(`Achievement ${instance.info.id} is registered as ${id}`);
			instance.setData(data?.[instance.info.id]);

			return instance;
		});
	$log(`[ach] instanced ${instanced.size()}/${allAchievements.size()} for ${player.Name}`);
	const adata = asObject(list.list.mapToMap((k, v) => $tuple(k, v.info)));
	CustomRemotes.achievements.loaded.send(player, {
		order: instanced.map((c) => c.info.id),
		data: adata,
	});
	$log(`[ach] sent loaded to ${player.Name}`);
	return adata;
};

type Session = {
	readonly current: () => Achievements;
	readonly rebuild: (data: Achievements) => void;
	readonly get: (id: string) => Achievement | undefined;
	readonly start: () => void;
};

@injectable
class AchievementList extends HostedService {
	readonly list = new Map<string, Achievement>();

	constructor(private readonly player: Player) {
		super();
	}

	add<T extends Achievement>(achievement: ConstructorOf<T>) {
		const di = this.getDI().beginScope((builder) => builder.registerSingletonValue(this.player));

		const instance = di.resolveForeignClass(achievement);
		this.list.set(instance.info.id, instance);

		return instance;
	}

	private started = false;
	/** Until this is called the achievements hold their saved data and register nothing */
	start(): void {
		if (this.started) return;
		this.started = true;
		for (const [, achievement] of this.list) this.parent(achievement);
	}

	disable(): void {}
}

@injectable
export class AchievementController extends HostedService {
	private readonly sessions = new Map<number, Session>();
	/** Players in the update cutscene, which flies their character round the map */
	private readonly inCutscene = new Set<Player>();

	/** From the live session, as the database is written once a minute; the build of a joining player loads before it */
	completed(userId: number, achievementId: string): boolean {
		const session = this.sessions.get(userId);
		if (!session) {
			return this.serverPlayersController.players.get(userId).achievements?.[achievementId]?.completed === true;
		}

		return session.get(achievementId)?.getData()?.completed === true;
	}

	constructor(@inject private readonly serverPlayersController: ServerPlayersController) {
		super();

		serverPlayersController.players.addRecoveryRebuilder((userId, row) => {
			const session = this.sessions.get(userId);
			// ignore if they are not built yet: they will read the recovered row when they are
			if (!session) return {};

			const achievements = mergeAchievements(row.achievements, session.current());
			session.rebuild(achievements);

			return { achievements };
		});

		this.event.loop(SAMPLE_INTERVAL, (delta) => Achievement.sampled.Fire(delta));

		this.event.subscribeRegistration(() =>
			AdminCommands.register("grantAchievement", (invoker, { plrID, achievementId }) => {
				const result = this.complete(plrID, achievementId);
				if (result === "absent") return { success: false, message: `${plrID} is not on this server` };
				if (result === "unknown") return { success: false, message: `Unknown achievement ${achievementId}` };
				return { success: true };
			}),
		);

		this.event.subscribe(CustomRemotes.achievements.update.sent, (player, data) => {
			for (const [id, v] of pairs(data)) {
				if (!v.completed) continue;
				CustomRemotes.achievements.ahievementUnlock.send("everyone", { player, id });
			}
		});

		this.event.subscribe(CustomRemotes.cutscenePlaying.invoked, (player, playing) => {
			if (playing === true) {
				this.inCutscene.add(player);
				return;
			}

			this.inCutscene.delete(player);
			this.sessions.get(player.UserId)?.start();
		});
		this.event.subscribe(Players.PlayerRemoving, (player) => this.inCutscene.delete(player));

		this.event.subscribe(playerLoadedOnce, (player) => {
			$log(`[ach] playerLoaded fired for ${player.Name} (${player.UserId})`);
			const controller = serverPlayersController.controllers.get(player.UserId);
			if (!controller) {
				$warn("Could not initialize achievement controller for " + player.Name);
				return;
			}
			$log(`[ach] controller found for ${player.Name}, deferring init`);

			let list = controller.parent(new AchievementList(controller.player));
			task.defer(() => {
				const database = serverPlayersController.players;
				const achdata = database.get(player.UserId).achievements;
				init(list, controller.player, achdata);
				if (!this.inCutscene.has(player)) list.start();

				const session: Session = {
					current: () => {
						const data: { [id in string]: AchievementData } = {};
						for (const [id, achievement] of list.list) {
							const d = achievement.getData();
							if (d) data[id] = d;
						}

						return data;
					},
					// the stats are read once on enable, so only fresh instances pick up the merged values
					rebuild: (data) => {
						list.destroy();
						list = controller.parent(new AchievementList(controller.player));
						init(list, controller.player, data);
						if (!this.inCutscene.has(player)) list.start();
					},
					get: (id) => list.list.get(id),
					start: () => list.start(),
				};
				this.sessions.set(player.UserId, session);
				controller.onDestroy(() => {
					if (this.sessions.get(player.UserId) === session) this.sessions.delete(player.UserId);
				});

				// player update sending loop
				controller.event.loop(1, () => {
					const datas: { [k in string]: AchievementData } = {};
					for (const [id, achievement] of list.list) {
						const d = achievement.getChangesForRemote();
						if (!d) continue;

						datas[id] = d;
					}

					if (asMap(datas).isEmpty()) return;

					// $log(`Sending to ${player.Name} achievement datas: ${Strings.pretty(asMap(datas).keys())}`);
					CustomRemotes.achievements.update.send(player, datas);
				});

				const flushDatabase = () => {
					const datas: { [k in string]: AchievementData } = {};
					for (const [id, achievement] of list.list) {
						const d = achievement.getChangesForDatabase();
						if (!d) continue;

						datas[id] = d;
					}

					if (asMap(datas).isEmpty()) return;

					// $log(`Flushing of ${player.Name} achievement datas: ${Strings.pretty(asMap(datas).keys())}`);
					const pdata = database.get(player.UserId);
					database.set(player.UserId, {
						...pdata,
						achievements: { ...(pdata.achievements ?? {}), ...datas },
					});
				};

				// database flushing loop
				controller.event.loop(60, flushDatabase);
				controller.onDestroy(flushDatabase);

				const p = player;
				controller.event.subscribe(CustomRemotes.achievements.admin_reset.invoked, (player, a_list) => {
					if (player !== p) return;
					if (isNotAdmin_AutoBanned(player, "achievement_set")) {
						return;
					}

					for (const id of a_list) list.list.get(id)?.forceSet({});
				});

				controller.event.subscribe(CustomRemotes.achievements.admin_set.invoked, (player, data) => {
					if (player !== p) return;
					if (isNotAdmin_AutoBanned(player, "achievement_set")) {
						return;
					}

					for (const [k, d] of pairs(data)) {
						list.list.get(k)?.forceSet(d);
					}
				});
			});
		});
	}

	/** Completes achievement `id` for a player in this server: "absent" when they are not here or not loaded yet */
	complete(userId: number, id: string): "done" | "absent" | "unknown" {
		const session = this.sessions.get(userId);
		if (!session) return "absent";

		const achievement = session.get(id);
		if (!achievement) return "unknown";

		achievement.set({ completed: true });
		return "done";
	}
}
