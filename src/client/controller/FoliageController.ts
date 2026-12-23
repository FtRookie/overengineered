import { Workspace } from "@rbxts/services";
import { ChunkLoader } from "client/terrain/ChunkLoader";
import { FoliageChunkRenderer } from "client/terrain/FoliageChunkRenderer";
import { HostedService } from "engine/shared/di/HostedService";
import { GetUnloadables } from "shared/MapLoadingConfigurator";
import { PerspectiveService } from "shared/PerspectiveService";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

const defaultRadius = 1500; // studs
const defaultStandInRadius = 8000; // studs
/** Trees are built ahead out to this multiple of their load radius, so coming into range only parents them */
const preloadReach = 2;
/** Below this graphics level nothing past about 1,600 studs is drawn, and the trees themselves load out to 1,500 */
const standInQuality = Enum.SavedQualitySetting.QualityLevel6.Value;
/** How far trees load as full models at each Tree quality, as a multiple of the map's load radius */
const qualityReach: { readonly [k in TerrainConfiguration["treeQuality"]]: number | "all" } = {
	Low: 0.5,
	Medium: 1,
	High: 2,
	Ultra: 4,
	giga: "all",
};

/**
 * Loads trees round the camera from the regions in the map's unloadable that carries a `WorldSeed`, within its
 * `LoadRadius` scaled by the Tree quality setting, and boxes of their size beyond it out to its `StandInRadius` at
 * graphics levels that draw that far. At "giga" all of them are built as full models, nearest first, and stay.
 * With no regions in the world, unloaded by the player or absent, there is no loader and no trees.
 *
 * The trees come from the last bake; after changing a region or the map, run this in Studio's command bar in Edit mode,
 * then save the place ({@link FoliageGrove.bake}):
 * ```lua
 * print(require(game.StarterPlayer.StarterPlayerScripts.TS.terrain.FoliageGrove:Clone()).FoliageGrove.bake())
 * ```
 */
@injectable
export class FoliageController extends HostedService {
	constructor(@inject playerData: PlayerDataStorage) {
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
		const quality = this.event.addObservable(
			playerData.config.fReadonlyCreateBased((c) => c.environment.terrain.treeQuality),
		);
		let teardown: (() => void) | undefined;
		let loadedStandIns = false;
		let loadedQuality: TerrainConfiguration["treeQuality"] | undefined;

		const loadEveryTree = (renderers: ReturnType<typeof FoliageChunkRenderer>) => {
			renderers.preload.destroy();
			renderers.standIns.destroy();

			let cancelled = false;
			task.spawn(() => {
				const at = PerspectiveService.cameraCFrame()?.Position ?? Vector3.zero;
				const size = renderers.trees.chunkSize;
				const distance = ([x, z]: readonly [number, number]) =>
					math.pow((x + 0.5) * size - at.X, 2) + math.pow((z + 0.5) * size - at.Z, 2);
				const nearestFirst = [...renderers.chunks].sort((a, b) => distance(a) < distance(b));
				for (const [x, z] of nearestFirst) {
					if (cancelled) return;
					renderers.trees.renderChunk(x, z);
				}
			});
			return () => {
				cancelled = true;
				renderers.trees.destroy();
			};
		};

		const loadAroundCamera = (renderers: ReturnType<typeof FoliageChunkRenderer>, reach: number) => {
			const radius = regions.GetAttribute("LoadRadius");
			const standInRadius = regions.GetAttribute("StandInRadius");
			const treeRadius = (typeIs(radius, "number") ? radius : defaultRadius) * reach;
			// ChunkLoader loads distance / chunkSize * 64 rings, so radius / 64 gives radius / chunkSize rings
			const trees = new ChunkLoader(renderers.trees, treeRadius / 64);
			const preload = new ChunkLoader(renderers.preload, (treeRadius * preloadReach) / 64);
			const loaders = [trees, preload];
			if (loadedStandIns) {
				const reachOut = typeIs(standInRadius, "number") ? standInRadius : defaultStandInRadius;
				loaders.push(new ChunkLoader(renderers.standIns, reachOut / 64));
			} else {
				renderers.standIns.destroy();
			}
			for (const loader of loaders) {
				this.parent(loader);
				loader.setForwardLoading(false);
			}
			return () => {
				for (const loader of loaders) loader.destroy();
			};
		};

		const update = () => {
			const live = regions.IsDescendantOf(Workspace) && regions.GetChildren().some((c) => c.IsA("BasePart"));
			const withStandIns = gameSettings.SavedQualityLevel.Value >= standInQuality;
			const chosen = quality.get();
			const unchanged = withStandIns === loadedStandIns && chosen === loadedQuality;
			if (live === (teardown !== undefined) && (!live || unchanged)) return;

			teardown?.();
			teardown = undefined;
			if (!live) return;

			loadedStandIns = withStandIns;
			loadedQuality = chosen;
			const renderers = FoliageChunkRenderer(regions);
			const reach = qualityReach[chosen] ?? qualityReach.Medium;
			teardown = reach === "all" ? loadEveryTree(renderers) : loadAroundCamera(renderers, reach);
		};

		this.event.subscribe(gameSettings.GetPropertyChangedSignal("SavedQualityLevel"), update);
		this.event.subscribeObservable(quality, update);
		this.event.subscribe(regions.AncestryChanged, update);
		this.event.subscribe(regions.ChildAdded, update);
		this.event.subscribe(regions.ChildRemoved, update);
		this.onDestroy(() => teardown?.());
		update();
	}
}
