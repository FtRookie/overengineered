import { CollectionService, Players, Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { RailCrossing } from "shared/RailCrossing";

const Check = {
	interval: 0.5,
	/** Studs from the crossing a player on the rails closes it at */
	range: 2048,
	/** Studs from the crossing within which a car on the road is over the rails too */
	road: 45,
	/** The box under a player that rails are looked for in: the floor of a tall train is well above them */
	size: new Vector3(10, 30, 10),
} as const;

/** Closes each rail crossing while a player is on the rails near it */
export class RailCrossingController extends HostedService {
	constructor() {
		super();

		const rails = new OverlapParams();
		rails.MaxParts = 1;
		rails.IncludeInstances = CollectionService.GetTagged(RailCrossing.railsTag);

		const onRails = (position: Vector3) => {
			const box = new CFrame(position.sub(new Vector3(0, Check.size.Y / 2, 0)));
			return !Workspace.GetPartBoundsInBox(box, Check.size, rails).isEmpty();
		};

		const trains = new Map<Instance, Set<Player>>();
		this.event.loop(Check.interval, () => {
			for (const crossing of CollectionService.GetTagged(RailCrossing.tag)) {
				if (!crossing.IsA("Model")) continue;

				const centre = crossing.GetPivot().Position;
				const before = trains.get(crossing);
				const now = new Set<Player>();
				for (const player of Players.GetPlayers()) {
					const root = player.Character?.PrimaryPart;
					if (!root) continue;

					const distance = root.Position.sub(centre).Magnitude;
					if (distance > Check.range) continue;

					// on the crossing itself, only a player who came along the rails is a train
					const train = distance < Check.road ? before?.has(player) : onRails(root.Position);
					if (train) now.add(player);
				}

				trains.set(crossing, now);
				crossing.SetAttribute(RailCrossing.closed, !now.isEmpty());
			}
		});
	}
}
