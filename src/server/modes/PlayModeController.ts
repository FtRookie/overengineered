import { Players } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { ArgsSignal } from "engine/shared/event/Signal";
import { PlayerWatcher } from "engine/shared/PlayerWatcher";
import { Throttler } from "engine/shared/Throttler";
import { PlayerUtils } from "engine/shared/utils/PlayerUtils";
import { BuildMode } from "server/modes/BuildMode";
import { RideMode } from "server/modes/RideMode";
import { CustomRemotes } from "shared/Remotes";
import type { GameHostBuilder } from "engine/shared/GameHostBuilder";
import type { PlayModeBase } from "server/modes/PlayModeBase";
import type { MortalityController } from "server/MortalityController";
import type { SpawnPosition, SpawnSpot } from "shared/SpawnPositions";

type ModeRequest = { readonly mode: PlayModes; readonly pos?: SpawnPosition; readonly spot?: SpawnSpot };

@injectable
export class PlayModeController extends HostedService {
	static initialize(host: GameHostBuilder) {
		host.services.registerSingletonClass(RideMode);
		host.services.registerSingletonClass(BuildMode);
		host.services.registerService(this);
	}

	readonly playerModeChanged = new ArgsSignal<[player: Player, mode: PlayModes | undefined]>();

	private readonly playerModes: Record<number, PlayModes | undefined> = {};
	private readonly remoteRequests = new Map<number, { windowStart: number; count: number }>();
	// Mode changes running per player; counted, as a death during a ride start changes the mode inside it
	private readonly switching = new Map<number, number>();
	private readonly modes;

	constructor(@inject ride: RideMode, @inject build: BuildMode, @inject mortality: MortalityController) {
		super();

		this.modes = {
			ride,
			build,
		} as const satisfies Record<PlayModes, PlayModeBase>;

		CustomRemotes.modes.set.subscribe((player, m) => {
			if (!this.allowRemoteRequest(player)) return { success: false, message: "Too many requests" };
			if (this.isSwitching(player.UserId)) return { success: false, message: "Still switching modes" };
			// an unknown mode would skip both transitions and still be recorded as the player's mode
			if (m !== undefined && !(typeIs(m, "table") && typeIs(m.mode, "string") && m.mode in this.modes)) {
				return { success: false, message: "Invalid mode" };
			}
			return this.changeModeForPlayer(player, m);
		});
		Players.PlayerRemoving.Connect((plr) => {
			delete this.playerModes[plr.UserId];
			this.remoteRequests.delete(plr.UserId);
			this.switching.delete(plr.UserId);
		});

		const initCharacterDeath = async (plr: Player, character: Model) => {
			(character.WaitForChild("Humanoid") as Humanoid).Died.Once(async () => {
				const prev = this.getPlayerMode(plr);
				if (prev === "ride") {
					// while leaving ride mode, the plot's blocks are the restored build
					if (!this.isSwitching(plr.UserId)) mortality.breakBuild(plr);
					return;
				}
				if (prev !== "build" && prev !== undefined) return;

				this.changeModeForPlayer(plr, undefined);
			});
		};
		PlayerWatcher.onJoin((plr) => {
			const char = plr.Character;
			if (char) initCharacterDeath(plr, char);

			plr.CharacterAdded.Connect((char) => {
				initCharacterDeath(plr, char);
				// respawned without leaving ride mode; leaving it disarms again
				if (this.getPlayerMode(plr) === "ride") mortality.arm(plr);
			});
		});
	}

	/** The client's own limiter (30 per 60 s, in Remotes.ts) never reaches this server-side one: a client window
	 * resets only after more than 60 s, so no 60 s server window can hold more than three windows' worth of
	 * its requests. OnServerInvoke skips WaiterMiddlewares, so without this the client limit is the only one. */
	private allowRemoteRequest(player: Player): boolean {
		const now = os.time();
		let entry = this.remoteRequests.get(player.UserId);
		if (!entry || now - entry.windowStart > 60) {
			entry = { windowStart: now, count: 0 };
			this.remoteRequests.set(player.UserId, entry);
		}
		if (entry.count >= 90) return false;

		entry.count++;
		return true;
	}

	getPlayerMode(player: Player) {
		return this.playerModes[player.UserId];
	}
	getPlayerModeById(playerId: number) {
		return this.playerModes[playerId];
	}

	/**
	 * Whether a mode change is running for the player. The mode is recorded only once the transition finishes, and
	 * ride start yields after moving the build to the spawn point, so meanwhile the recorded mode is stale
	 */
	isSwitching(playerId: number): boolean {
		return (this.switching.get(playerId) ?? 0) > 0;
	}

	changeModeForPlayer(player: Player, m: ModeRequest | undefined): Response {
		const id = player.UserId;
		this.switching.set(id, (this.switching.get(id) ?? 0) + 1);
		try {
			return this.switchMode(player, m);
		} finally {
			const left = (this.switching.get(id) ?? 1) - 1;
			if (left > 0) this.switching.set(id, left);
			else this.switching.delete(id);
		}
	}
	private switchMode(player: Player, m: ModeRequest | undefined): Response {
		if (m !== undefined && !PlayerUtils.isAlive(player)) {
			return { success: false, message: "Player is not alive" };
		}

		const prevmode = this.playerModes[player.UserId];
		if (prevmode) {
			const transition = this.modes[prevmode];
			if (transition) {
				const result = transition.onTransitionTo(player, m?.mode);
				if (!result || !result.success)
					return (
						result ?? { success: false, message: `Invalid play mode transition ${prevmode} => ${m?.mode}` }
					);
			}
		}
		if (m) {
			const transition = this.modes[m.mode];
			if (transition) {
				const result = transition.onTransitionFrom(player, prevmode, m.pos, m.spot);
				if (!result || !result.success)
					return (
						result ?? { success: false, message: `Invalid play mode transition ${prevmode} => ${m?.mode}` }
					);
			}
		}

		// a transition yields, and PlayerRemoving has already cleared what is recorded here
		if (!Players.GetPlayers().includes(player)) {
			return { success: true };
		}

		$log(`${player.Name}'s mode: '${this.playerModes[player.UserId]}' => '${m?.mode}'`);
		this.playerModes[player.UserId] = m?.mode;
		this.playerModeChanged.Fire(player, m?.mode);

		// for (let i = 0; i < 3; i++) {
		// 	try {
		// 		if (!Players.GetPlayers().includes(player)) {
		// 			return { success: true };
		// 		}

		// 		const result = CustomRemotes.modes.setOnClient.send(player, mode);
		// 		if (!result.success) throw result.message;
		// 		break;
		// 	} catch (err) {
		// 		//
		// 	}
		// }

		const req = Throttler.retryOnFail(3, 1, () => {
			const result = CustomRemotes.modes.setOnClient.send(player, m?.mode);
			if (!result.success) throw result.message;
		});

		if (!req.success) {
			$warn(req.error_message);
		}

		return { success: true };
	}
}
