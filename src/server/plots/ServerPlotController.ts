import { RunService, Workspace } from "@rbxts/services";
import { Component } from "engine/shared/component/Component";
import { Element } from "engine/shared/Element";
import { PlayerRank } from "engine/shared/PlayerRank";
import { DevShapeMeshes } from "server/blocks/DevShapeMeshes";
import { SpurGearController } from "server/blocks/SpurGearController";
import { ServerPartUtils } from "server/plots/ServerPartUtils";
import { BuildingPlot } from "shared/building/BuildingPlot";
import { AutoPlotWelder } from "shared/building/PlotWelder";
import type { SharedPlot } from "shared/building/SharedPlot";

/** Holds the builds of players who left until they are deleted, so their plots are free at once */
const leavingBuilds = Element.create("Folder", { Name: "LeavingBuilds", Parent: Workspace });

@injectable
export class ServerPlotController extends Component {
	readonly blocks;

	constructor(
		@inject readonly player: Player,
		@inject readonly plot: SharedPlot,
		@inject di: DIContainer,
	) {
		super();

		plot.ownerId.set(player.UserId);
		plot.blacklistedPlayers.set(undefined);
		plot.isolationMode.set(undefined);
		const spawn = plot.instance.WaitForChild("SpawnLocation") as SpawnLocation;
		player.RespawnLocation = spawn;

		// a disabled spawn is ignored as RespawnLocation, and an enabled one also takes plotless players' spawns
		const openOnDeath = (character: Model) =>
			character.FindFirstChildOfClass("Humanoid")?.Died.Once(() => (spawn.Enabled = true));
		// measured in Studio: parented at the default 0,18,22.5, moved to the spawn by the next Heartbeat
		const closeOnceSpawned = (character: Model) => {
			const close = () =>
				RunService.Heartbeat.Once(() => {
					// died again within the frame; that death reopened it
					if ((character.FindFirstChildOfClass("Humanoid")?.Health ?? 0) <= 0) return;
					spawn.Enabled = false;
				});
			if (character.IsDescendantOf(Workspace)) {
				close();
				return;
			}

			const connection = character.AncestryChanged.Connect(() => {
				if (!character.IsDescendantOf(Workspace)) return;

				connection.Disconnect();
				close();
			});
		};

		if (player.Character) openOnDeath(player.Character);
		this.event.subscribe(player.CharacterAdded, (character) => {
			openOnDeath(character);
			closeOnceSpawned(character);
		});

		const initializeBlocksFolder = (plot: SharedPlot): PlotBlocks => {
			plot.instance.FindFirstChild("Blocks")?.Destroy();

			const blocks = Element.create("Folder", { Name: "Blocks" }) as PlotBlocks;
			blocks.Parent = plot.instance;

			return blocks;
		};

		this.blocks = di.resolveForeignClass(BuildingPlot, [
			initializeBlocksFolder(plot),
			plot.getCenter(),
			plot.bounds,
		]);
		this.blocks.editPastEdge = PlayerRank.isAdminById(player.UserId);
		this.blocks.initializeTimeBasedDelay();

		if (
			// !game.GetService("RunService").IsStudio() && // uncomment to enable private server behaviour in studio
			game.PrivateServerOwnerId === 0
		) {
			this.blocks.initializeDelay(10, 64, 64);
		} else {
			this.blocks.initializeDelay(50, 100, 100);
		}

		this.parent(di.resolveForeignClass(AutoPlotWelder, [this.blocks]));
		this.parent(new DevShapeMeshes(this.blocks));
		this.parent(new SpurGearController(this.blocks));

		this.onDestroy(() => {
			spawn.Enabled = false;
			plot.ownerId.set(undefined);
			plot.blacklistedPlayers.set(undefined);
			plot.isolationMode.set(undefined);

			plot.instance.FindFirstChild(ServerPartUtils.mechanismRopesName)?.Destroy();
			// a build left in ride mode would fall and drive on without its owner
			ServerPartUtils.switchDescendantsAnchor(this.blocks.instance, true);
			this.blocks.release(leavingBuilds);
			task.delay(1, () => this.blocks.destroy());
		});
	}
}
