import { CollectionService } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { MapCrusher } from "shared/MapCrusher";

/** Opens and closes the doors of the map's crushers as their levers are pulled */
@injectable
export class MapCrusherController extends HostedService {
	constructor() {
		super();

		for (const crusher of CollectionService.GetTagged(MapCrusher.tag)) {
			const prompt = crusher.FindFirstChild(MapCrusher.handle)?.FindFirstChildOfClass("ProximityPrompt");
			if (!prompt) continue;

			let pulledAt = -math.huge;
			this.event.subscribe(prompt.Triggered, () => {
				if (os.clock() - pulledAt < MapCrusher.duration) return;
				pulledAt = os.clock();

				const open = crusher.GetAttribute(MapCrusher.open) !== true;
				crusher.SetAttribute(MapCrusher.open, open);
				prompt.ActionText = open ? "Close" : "Open";
			});
		}
	}
}
