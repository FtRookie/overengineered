import { ReplicatedStorage } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { PlayerWatcher } from "engine/shared/PlayerWatcher";
import { PlayerTitles } from "shared/PlayerTitles";

export class UsernameGuiController extends HostedService {
	constructor() {
		super();

		this.event.subscribeRegistration(() =>
			PlayerWatcher.onCharacterAdded((character, player) => {
				task.spawn(() => {
					task.wait(0.1);

					const head = character.WaitForChild("Head") as BasePart;

					const gui = ReplicatedStorage.Assets.Guis.UsernameGui.Clone();

					gui.DisplaynameLabel.Text = player.DisplayName;
					gui.UsernameLabel.Text = `@${player.Name}`;
					gui.Adornee = head;
					gui.Parent = head;
					gui.PlayerToHideFrom = player;
					gui.AddTag(PlayerTitles.nametagTag);

					const customRank = PlayerTitles.getRankLabelFor(player);
					if (customRank) {
						gui.RankLabel.Text = customRank;
						if (!PlayerTitles.doesPlotCycle(player)) return;
						gui.RankLabel.AddTag(PlayerTitles.cyclingLabelTag);
					}
				});
			}),
		);
	}
}
