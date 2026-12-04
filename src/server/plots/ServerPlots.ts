import { HostedService } from "engine/shared/di/HostedService";
import { t } from "engine/shared/t";
import { PlotsFloatingImageController } from "server/plots/PlotsFloatingImageController";
import { CustomRemotes } from "shared/Remotes";
import type { SharedPlot } from "shared/building/SharedPlot";
import type { SharedPlots } from "shared/building/SharedPlots";

const MAX_BLACKLISTED = 200;

@injectable
export class ServerPlots extends HostedService {
	constructor(@inject readonly plots: SharedPlots) {
		super();

		this.parent(new PlotsFloatingImageController(plots));

		const initializeSpawnLocation = (plot: SharedPlot) => {
			const spawnLocation = new Instance("SpawnLocation");
			spawnLocation.Name = "SpawnLocation";
			spawnLocation.Anchored = true;
			spawnLocation.Transparency = 1;
			spawnLocation.CanCollide = false;
			spawnLocation.CanQuery = false;
			spawnLocation.CanTouch = false;
			spawnLocation.Enabled = false;
			spawnLocation.PivotTo(plot.getSpawnCFrame());

			spawnLocation.Parent = plot.instance;
		};
		this.onEnable(() => {
			for (const plot of plots.plots) {
				initializeSpawnLocation(plot);
			}
		});

		// every other player's effects are checked against this list, so a malformed one would break them all
		this.event.subscribe(CustomRemotes.gui.settings.permissions.updateBlacklist.invoked, (player, newBlacklist) => {
			if (!t.typeCheck(newBlacklist, t.array(t.number))) return;
			if (newBlacklist.size() > MAX_BLACKLISTED) return;
			if (!newBlacklist.all((id) => id >= 1 && id % 1 === 0)) return;

			plots.getPlotComponentByOwnerID(player.UserId)?.blacklistedPlayers.set(newBlacklist);
		});

		this.event.subscribe(CustomRemotes.gui.settings.permissions.isolationMode.invoked, (player, state) => {
			if (!t.typeCheck(state, t.boolean)) return;
			plots.getPlotComponentByOwnerID(player.UserId)?.isolationMode.set(state);
		});
	}
}
