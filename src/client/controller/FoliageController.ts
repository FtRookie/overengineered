import { Workspace } from "@rbxts/services";
import { ChunkLoader } from "client/terrain/ChunkLoader";
import { FoliageChunkRenderer } from "client/terrain/FoliageChunkRenderer";
import { HostedService } from "engine/shared/di/HostedService";
import { GetUnloadables } from "shared/MapLoadingConfigurator";

const defaultRadius = 1500; // studs
const defaultStandInRadius = 8000; // studs
/** Trees are built ahead out to this multiple of their load radius, so coming into range only parents them */
const preloadReach = 2;
/** Below this graphics level nothing past about 1,600 studs is drawn, and the trees themselves load out to 1,500 */
const standInQuality = Enum.SavedQualitySetting.QualityLevel6.Value;

/**
 * Loads trees round the camera from the regions in the map's unloadable that carries a `WorldSeed`, within its
 * `LoadRadius`, and boxes of their size beyond it out to its `StandInRadius` at graphics levels that draw that far.
 * With no regions in the world, unloaded by the player or absent, there is no loader and no trees
 */
export class FoliageController extends HostedService {
	constructor() {
		super();

		// the unloadables list is read before the player's settings take any of them out of the world
		const regions = GetUnloadables().find((u) => u.GetAttribute("WorldSeed") !== undefined);
		if (!regions) return;

		// the regions are drawn in the edit place so they can be seen while editing
		const hide = (region: Instance) => {
			if (region.IsA("BasePart")) region.Transparency = 1;
		};
		for (const region of regions.GetChildren()) hide(region);
		this.event.subscribe(regions.ChildAdded, hide);

		const gameSettings = UserSettings().GetService("UserGameSettings");
		let loaders: readonly ChunkLoader[] | undefined;
		let loadedStandIns = false;
		const update = () => {
			const live = regions.IsDescendantOf(Workspace) && regions.GetChildren().some((c) => c.IsA("BasePart"));
			const withStandIns = gameSettings.SavedQualityLevel.Value >= standInQuality;
			if (live === (loaders !== undefined) && (!live || withStandIns === loadedStandIns)) return;

			if (loaders) {
				for (const loader of loaders) loader.destroy();
				loaders = undefined;
			}
			if (!live) return;

			const radius = regions.GetAttribute("LoadRadius");
			const standInRadius = regions.GetAttribute("StandInRadius");
			const renderers = FoliageChunkRenderer(regions);
			const treeRadius = typeIs(radius, "number") ? radius : defaultRadius;
			// ChunkLoader loads distance / chunkSize * 64 rings, so radius / 64 gives radius / chunkSize rings
			const trees = new ChunkLoader(renderers.trees, treeRadius / 64);
			const preload = new ChunkLoader(renderers.preload, (treeRadius * preloadReach) / 64);
			loadedStandIns = withStandIns;
			if (withStandIns) {
				const standInLoader = new ChunkLoader(
					renderers.standIns,
					(typeIs(standInRadius, "number") ? standInRadius : defaultStandInRadius) / 64,
				);
				loaders = [trees, preload, standInLoader];
			} else {
				renderers.standIns.destroy();
				loaders = [trees, preload];
			}
			for (const loader of loaders) {
				this.parent(loader);
				loader.setForwardLoading(false);
			}
		};

		this.event.subscribe(gameSettings.GetPropertyChangedSignal("SavedQualityLevel"), update);
		this.event.subscribe(regions.AncestryChanged, update);
		this.event.subscribe(regions.ChildAdded, update);
		this.event.subscribe(regions.ChildRemoved, update);
		update();
	}
}
