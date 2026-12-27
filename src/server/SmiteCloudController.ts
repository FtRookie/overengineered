import { CollectionService, Players } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { Smite } from "server/Smite";
import { PerspectiveService } from "shared/PerspectiveService";

/** On the part of a cloud; the part named `Touch` beside it is the region under it, and touching either is struck */
const cloudTag = "SmiteCloud";

const Confirm = {
	/** A fast build's position reaches the server after its touch: 80 studs behind at 400 studs a second */
	seconds: 1,
	/** Studs around the touched part, for a limb that touches it while the root is still outside */
	margin: 5,
} as const;

/** For everyone together, as the whole area hears the thunder */
const Cooldown = {
	seconds: 10,
	perMinute: 3,
} as const;

const isInside = (area: BasePart, position: Vector3) => {
	const { X: x, Y: y, Z: z } = area.CFrame.PointToObjectSpace(position).Abs();
	const { X: sizeX, Y: sizeY, Z: sizeZ } = area.Size.div(2).add(Vector3.one.mul(Confirm.margin));
	return x <= sizeX && y <= sizeY && z <= sizeZ;
};

/** Smites whoever touches one of the map's smite clouds or the region under it */
@injectable
export class SmiteCloudController extends HostedService {
	constructor() {
		super();

		let strikes: readonly number[] = [];
		const isCoolingDown = () => {
			const now = os.clock();
			strikes = strikes.filter((at) => now - at < 60);
			return strikes.size() >= Cooldown.perMinute || strikes.any((at) => now - at < Cooldown.seconds);
		};

		const confirming = new Set<Player>();
		/** A client can report touches that never happened, so the server's own position of the player decides */
		const strikeOnceInside = (player: Player, cloud: BasePart, touched: BasePart) => {
			const giveUpAt = os.clock() + Confirm.seconds;
			while (os.clock() < giveUpAt) {
				const humanoid = player.Character?.FindFirstChildOfClass("Humanoid");
				const root = PerspectiveService.rootOf(player);
				if (!root || !humanoid || humanoid.Health <= 0 || isCoolingDown()) return;

				if (isInside(touched, root.Position)) {
					if (Smite.smite(player, cloud.Position)) strikes = [...strikes, os.clock()];
					return;
				}
				task.wait();
			}
		};

		for (const cloud of CollectionService.GetTagged(cloudTag)) {
			if (!cloud.IsA("BasePart")) continue;

			for (const touched of [cloud, cloud.Parent?.FindFirstChild("Touch")]) {
				if (!touched?.IsA("BasePart")) continue;

				this.event.subscribe(touched.Touched, (part) => {
					const player = part.Parent && Players.GetPlayerFromCharacter(part.Parent);
					if (!player || confirming.has(player) || isCoolingDown()) return;

					confirming.add(player);
					try {
						strikeOnceInside(player, cloud, touched);
					} finally {
						confirming.delete(player);
					}
				});
			}
		}
	}
}
