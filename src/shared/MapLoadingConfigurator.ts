import { Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { Instances } from "engine/shared/fixes/Instances";
import { Objects } from "engine/shared/fixes/Objects";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

let cache: Instance[] | undefined = undefined;

const path = Instances.waitForChild(Workspace, "Map", "Unloadables");

// with streaming on, the unloadables are persistent models that arrive after the game has loaded
const count = path.GetAttribute("count");
if (typeIs(count, "number") && path.GetChildren().size() < count) {
	$warn(`[unloadables] Waiting for ${count} unloadables, ${path.GetChildren().size()} loaded`);
	while (path.GetChildren().size() < count) {
		task.wait();
	}
}

export const GetUnloadables = (): Instance[] => {
	const get = cache ?? path.GetChildren();
	table.sort(get, (a: Instance, b: Instance) => a.Name.lower() < b.Name.lower());
	return get;
};

export function GetDescription(unloadable: Instance): string {
	return unloadable.GetAttribute("description")! as string;
}

cache = GetUnloadables();

@injectable
export class MapLoadingConfigurator extends HostedService {
	constructor(@inject playerData: PlayerDataStorage) {
		super();

		const unloadables = GetUnloadables();
		const update = (mapUnload: MapUnloadConfiguration) => {
			unloadables.forEach((i) => {
				i.Parent = mapUnload[i.Name] ? path : undefined;
			});
		};

		const obv = this.event.addObservable(playerData.config.fReadonlyCreateBased((c) => c.environment.mapUnload));
		this.event.subscribeRegistration(() => obv.subscribeWithCustomEquality(update, Objects.deepEquals, true));
	}
}
