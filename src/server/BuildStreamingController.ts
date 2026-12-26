import { Players, Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { ServerPlayersController } from "server/ServerPlayersController";

const Foci = {
	/** Seconds between updates */
	interval: 1,
	/** Studs; a piece this close to the character or to another focus is streamed round already (target radius 2048) */
	reach: 1000,
	/** Foci one build may hold; each costs the server about as much as another player */
	max: 8,
} as const;

/**
 * A client simulates physics only in areas streamed to it, Persistent models included, so a build its owner steers from
 * afar stops. In ride mode the build's pieces far from the character are streamed round as well, one focus per area
 */
@injectable
export class BuildStreamingController extends HostedService {
	constructor(@inject playModes: PlayModeController, @inject players: ServerPlayersController) {
		super();
		if (!Workspace.StreamingEnabled) return;

		const foci = new Map<Player, BasePart[]>();
		let loop: SignalConnection | undefined;

		const clear = (player: Player) => {
			for (const part of foci.get(player) ?? []) {
				player.RemoveReplicationFocus(part);
			}
			foci.delete(player);
		};

		const update = (player: Player) => {
			const blocks = players.controllers.get(player.UserId)?.plotController.blocks?.getBlocks();
			const character = player.Character?.PrimaryPart?.Position;
			const isFar = (at: Vector3) => !character || character.sub(at).Magnitude >= Foci.reach;

			// the current foci come first, so a focus stays on its piece while that piece is still far away
			const pieces: BasePart[] = [];
			const seen = new Set<BasePart>();
			for (const part of foci.get(player) ?? []) {
				if (!part.Parent || part.AssemblyRootPart !== part) continue;
				seen.add(part);
				pieces.push(part);
			}
			for (const block of blocks ?? []) {
				const root = block.PrimaryPart?.AssemblyRootPart;
				if (!root || seen.has(root)) continue;
				seen.add(root);
				pieces.push(root);
			}

			const wanted: BasePart[] = [];
			for (const piece of pieces) {
				if (wanted.size() >= Foci.max) break;

				const at = piece.Position;
				if (!isFar(at)) continue;
				if (wanted.any((focus) => focus.Position.sub(at).Magnitude < Foci.reach)) continue;

				wanted.push(piece);
			}

			const current = foci.get(player) ?? [];
			for (const part of current) {
				if (!wanted.includes(part)) player.RemoveReplicationFocus(part);
			}
			for (const part of wanted) {
				if (!current.includes(part)) player.AddReplicationFocus(part);
			}

			if (wanted.isEmpty()) foci.delete(player);
			else foci.set(player, wanted);
		};

		const riders = new Set<Player>();
		this.event.subscribe(playModes.playerModeChanged, (player, mode) => {
			if (mode === "ride") riders.add(player);
			else {
				riders.delete(player);
				clear(player);
			}

			if (riders.isEmpty()) {
				loop?.Disconnect();
				loop = undefined;
			} else {
				loop ??= this.event.loop(Foci.interval, () => {
					for (const rider of riders) update(rider);
				});
			}
		});

		this.event.subscribe(Players.PlayerRemoving, (player) => {
			riders.delete(player);
			clear(player);
			if (!riders.isEmpty()) return;

			loop?.Disconnect();
			loop = undefined;
		});
	}
}
