import { Workspace } from "@rbxts/services";
import { ChunkLoader } from "client/terrain/ChunkLoader";
import { FoliageChunkRenderer } from "client/terrain/FoliageChunkRenderer";
import { HostedService } from "engine/shared/di/HostedService";
import { GetUnloadables } from "shared/MapLoadingConfigurator";

const defaultRadius = 1500; // studs
const defaultStandInRadius = 8000; // studs

/**
 * Loads trees round the camera from the regions in the map's unloadable that carries a `WorldSeed`, within its
 * `LoadRadius`, and boxes of their size beyond it out to its `StandInRadius`. With no regions in the world, unloaded
 * by the player or absent, there is no loader and no trees
 */
export class FoliageController extends HostedService {
	constructor() {
		super();

		// the unloadables list is read before the player's settings take any of them out of the world
		const regions = GetUnloadables().find((u) => u.GetAttribute("WorldSeed") !== undefined);
		if (!regions) return;

		let loaders: readonly ChunkLoader[] | undefined;
		const update = () => {
			const live = regions.IsDescendantOf(Workspace) && regions.GetChildren().some((c) => c.IsA("BasePart"));
			if (live === (loaders !== undefined)) return;

			if (!live) {
				for (const loader of loaders!) loader.destroy();
				loaders = undefined;
				return;
			}

			const radius = regions.GetAttribute("LoadRadius");
			const standInRadius = regions.GetAttribute("StandInRadius");
			const renderers = FoliageChunkRenderer(regions);
			// ChunkLoader loads distance / chunkSize * 64 rings, so radius / 64 gives radius / chunkSize rings
			loaders = [
				new ChunkLoader(renderers.trees, (typeIs(radius, "number") ? radius : defaultRadius) / 64),
				new ChunkLoader(
					renderers.standIns,
					(typeIs(standInRadius, "number") ? standInRadius : defaultStandInRadius) / 64,
				),
			];
			for (const loader of loaders) {
				this.parent(loader);
				loader.setForwardLoading(false);
			}
		};

		this.event.subscribe(regions.AncestryChanged, update);
		this.event.subscribe(regions.ChildAdded, update);
		this.event.subscribe(regions.ChildRemoved, update);
		update();
	}
}
