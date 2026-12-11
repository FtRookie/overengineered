import { Players } from "@rbxts/services";
import { Keybinds } from "engine/client/Keybinds";
import { HostedService } from "engine/shared/di/HostedService";
import { PartUtils } from "shared/utils/PartUtils";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { SharedPlots } from "shared/building/SharedPlots";

const localShadowsKeybind = Keybinds.registerDefinition(
	"graphics_localShadows",
	["Graphics", "Toggle Local shadows"],
	[],
);

@injectable
export class GraphicsSettingsController extends HostedService {
	constructor(@inject plots: SharedPlots, @inject playerData: PlayerDataStorage, @inject keybinds: Keybinds) {
		super();

		this.event.subscribeRegistration(() =>
			keybinds.fromDefinition(localShadowsKeybind).onDown(() => {
				playerData.sendPlayerConfig({
					graphics: { localShadows: !playerData.config.get().graphics.localShadows },
				});
				return "Sink";
			}),
		);

		const graphics = playerData.config.createBased((x) => x.graphics);
		this.event.subscribeObservable(graphics, ({ localShadows, othersShadows }) => {
			for (const plot of plots.plots) {
				const selfowned = plot.ownerId.get() === Players.LocalPlayer.UserId;

				if (selfowned) {
					PartUtils.applyToAllDescendantsOfType(
						"BasePart",
						plot.instance,
						(child) => (child.CastShadow = localShadows),
					);
				} else {
					PartUtils.applyToAllDescendantsOfType(
						"BasePart",
						plot.instance,
						(child) => (child.CastShadow = othersShadows),
					);
				}
			}
		});

		for (const plot of plots.plots) {
			const selfowned = plot.ownerId.get() === Players.LocalPlayer.UserId;

			this.event.subscribe(plot.instance.DescendantAdded, (child) => {
				if (!child.IsA("BasePart")) return;

				const { localShadows, othersShadows } = graphics.get();
				if (!localShadows && !othersShadows) {
					return;
				}

				if (selfowned) {
					if (localShadows) {
						child.CastShadow = true;
					}
				} else {
					if (othersShadows) {
						child.CastShadow = true;
					}
				}
			});
		}
	}
}
