import { Workspace } from "@rbxts/services";
import { Beacon, ManualBeacon } from "client/gui/Beacon";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { Component } from "engine/shared/component/Component";
import { ComponentKeyedChildren } from "engine/shared/component/ComponentKeyedChildren";
import { HostedService } from "engine/shared/di/HostedService";
import { PlayerWatcher } from "engine/shared/PlayerWatcher";
import { PerspectiveService } from "shared/PerspectiveService";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { ReadonlyPlot } from "shared/building/ReadonlyPlot";

@injectable
export class BeaconController extends HostedService {
	constructor(@inject plot: ReadonlyPlot, @inject playerData: PlayerDataStorage) {
		super();

		const plotBeacon = this.initializePlotBeacon(plot);
		const playerBeacons = this.initializePlayerBeacons();

		this.event.subscribeObservable(
			playerData.config.createBased((c) => c.interface.beacons),
			(beacons) => plotBeacon.setEnabled(beacons.plot),
			true,
		);

		this.event.subscribeObservable(
			playerData.config.createBased((c) => c.interface.beacons),
			(beacons) => playerBeacons.setEnabled(beacons.players),
			true,
		);

		this.event.subscribeObservable(
			playerData.config.createBased((c) => c.interface.beacons.fromCamera),
			(fromCamera) => (ManualBeacon.measureFromCamera = fromCamera),
			true,
		);
	}

	private initializePlotBeacon(plot: ReadonlyPlot): Beacon {
		const part = new Instance("Part");
		part.Name = "LocalPlotBeacon";
		part.Anchored = true;
		part.Transparency = 1;
		part.CanQuery = part.CanTouch = part.CanCollide = false;
		part.PivotTo(plot.origin);
		part.Parent = Workspace;

		return this.parent(new Beacon(part, "Plot"));
	}

	private initializePlayerBeacons(): Component {
		const component = new Component();
		const playerBeacons = component.parent(new ComponentKeyedChildren<Player, ManualBeacon>());

		// one per player for the whole stay: characters respawn and stream out, and the marker hides without one
		const initPlayer = (player: Player) => {
			if (player === LocalPlayer.player) return;

			const beacon = new ManualBeacon(player.DisplayName);
			beacon.source = () => PerspectiveService.rootOf(player)?.Position;
			playerBeacons.add(player, beacon);
		};
		this.event.subscribeCollectionAdded(PlayerWatcher.players, initPlayer, true);
		this.event.subscribe(PlayerWatcher.players.collectionChanged, (change) => {
			if (change.kind !== "remove") return;
			for (const player of change.removed) playerBeacons.remove(player);
		});

		return component;
	}
}
