import { Players, Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { Element } from "engine/shared/Element";
import { CustomRemotes } from "shared/Remotes";

const Limits = {
	/** Points one cutscene may stream round, each the full streaming radius */
	points: 64,
	/** Studs from the origin a point may be; the island lies well inside */
	reach: 40000,
	/** Seconds after the points arrive that they are dropped, if the client has not dropped them already */
	lifetime: 180,
} as const;

/**
 * Streams what the update cutscene looks at to the player watching it, round extra replication foci that must be parts
 * under the Workspace. A player gets them once a session
 */
export class CutsceneStreamingController extends HostedService {
	constructor() {
		super();

		const folder = Element.create("Folder", { Name: "CutsceneFoci", Parent: Workspace });
		const foci = new Map<Player, BasePart[]>();
		const used = new Set<Player>();

		const clear = (player: Player) => {
			for (const part of foci.get(player) ?? []) {
				player.RemoveReplicationFocus(part);
				part.Destroy();
			}
			foci.delete(player);
		};

		const isPoint = (value: unknown): value is Vector3 =>
			typeIs(value, "Vector3") &&
			math.abs(value.X) <= Limits.reach &&
			math.abs(value.Y) <= Limits.reach &&
			math.abs(value.Z) <= Limits.reach;

		this.event.subscribe(CustomRemotes.cutsceneFocus.invoked, (player, sent) => {
			if (!Workspace.StreamingEnabled || !typeIs(sent, "table")) return;

			const points: Vector3[] = [];
			for (const value of sent as readonly unknown[] as readonly defined[]) {
				if (!isPoint(value)) return;
				points.push(value);
			}
			if (points.isEmpty()) return clear(player);
			if (points.size() > Limits.points) return;

			const held = foci.get(player);
			if (held) {
				// a later list only drops points
				const left: BasePart[] = [];
				for (const part of held) {
					if (points.any((point) => point.sub(part.Position).Magnitude < 1)) {
						left.push(part);
						continue;
					}

					player.RemoveReplicationFocus(part);
					part.Destroy();
				}
				foci.set(player, left);
				return;
			}
			if (used.has(player)) return;

			used.add(player);
			const parts = points.map((point) => {
				const part = Element.create("Part", {
					Name: player.Name,
					Anchored: true,
					CanCollide: false,
					CanQuery: false,
					CanTouch: false,
					Transparency: 1,
					Size: Vector3.one,
					Position: point,
					Parent: folder,
				});
				player.AddReplicationFocus(part);
				return part;
			});
			foci.set(player, parts);
			task.delay(Limits.lifetime, () => clear(player));
		});

		this.event.subscribe(Players.PlayerRemoving, (player) => {
			clear(player);
			used.delete(player);
		});
	}
}
