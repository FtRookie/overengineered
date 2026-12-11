import { ScaledScreenGui } from "client/gui/ScaledScreenGui";
import { Interface } from "engine/client/gui/Interface";
import { Keybinds } from "engine/client/Keybinds";
import { HostedService } from "engine/shared/di/HostedService";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

const uiScaleStep = 0.1;
const uiScaleKeybinds = {
	up: Keybinds.registerDefinition("interface_uiScaleUp", ["Interface", "UI Scale up"], []),
	down: Keybinds.registerDefinition("interface_uiScaleDown", ["Interface", "UI Scale down"], []),
} as const;

@injectable
export class GuiAutoScaleController extends HostedService {
	constructor(@inject playerData: PlayerDataStorage, @inject keybinds: Keybinds) {
		super();

		const scale = playerData.config.createBased((c) => c.interface.uiScale);
		ScaledScreenGui.initializeGlobalScale(scale);

		this.parent(new ScaledScreenGui(Interface.getInterface()));
		this.parent(new ScaledScreenGui(Interface.getPopupUI()));

		// the same range as the UI Scale slider, rounded so repeated steps do not drift off the slider's values
		const step = (by: number) => {
			const uiScale = math.round(math.clamp(scale.get() + by, 0.5, 2) * 100) / 100;
			playerData.sendPlayerConfig({ interface: { uiScale } });
		};
		for (const [key, by] of [
			[uiScaleKeybinds.up, uiScaleStep],
			[uiScaleKeybinds.down, -uiScaleStep],
		] as const) {
			this.event.subscribeRegistration(() =>
				keybinds.fromDefinition(key).onDown(() => {
					step(by);
					return "Sink";
				}),
			);
		}
	}
}
