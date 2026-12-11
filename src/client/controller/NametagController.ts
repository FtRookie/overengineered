import { CollectionService } from "@rbxts/services";
import { Keybinds } from "engine/client/Keybinds";
import { HostedService } from "engine/shared/di/HostedService";
import { PlayerTitles } from "shared/PlayerTitles";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

const toggleKeybind = Keybinds.registerDefinition("nametags_toggle", ["Player nametags"], []);

/** Shows or hides the name billboards above other players, which the server tagged */
@injectable
export class NametagController extends HostedService {
	constructor(@inject playerData: PlayerDataStorage, @inject keybinds: Keybinds) {
		super();

		const shown = playerData.config.createBased((c) => c.interface.nametags);
		const apply = (gui: Instance) => {
			if (!gui.IsA("BillboardGui")) return;
			gui.Enabled = shown.get();
		};

		this.event.subscribeRegistration(() =>
			CollectionService.GetInstanceAddedSignal(PlayerTitles.nametagTag).Connect(apply),
		);
		this.event.subscribeObservable(
			shown,
			() => {
				for (const gui of CollectionService.GetTagged(PlayerTitles.nametagTag)) apply(gui);
			},
			true,
		);

		this.event.subscribeRegistration(() =>
			keybinds.fromDefinition(toggleKeybind).onDown(() => {
				playerData.sendPlayerConfig({ interface: { nametags: !shown.get() } });
				return "Sink";
			}),
		);
	}
}
