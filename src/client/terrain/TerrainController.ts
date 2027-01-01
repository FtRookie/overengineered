import { Workspace } from "@rbxts/services";
import { Cutscene } from "client/scene/Cutscene";
import { ChunkLoader } from "client/terrain/ChunkLoader";
import { DefaultChunkGenerator } from "client/terrain/DefaultChunkGenerator";
import { FlatTerrainRenderer } from "client/terrain/FlatTerrainRenderer";
import { IceChunkRenderer } from "client/terrain/IceChunkRenderer";
import { RealisticChunkGenerator } from "client/terrain/RealisticChunkGenerator";
import { TerrainChunkRenderer } from "client/terrain/TerrainChunkRenderer";
import { TriangleChunkRenderer } from "client/terrain/TriangleChunkRenderer";
import { WaterTerrainChunkRenderer } from "client/terrain/WaterTerrainChunkRenderer";
import { Keybinds } from "engine/client/Keybinds";
import { ComponentChildren } from "engine/shared/component/ComponentChildren";
import { HostedService } from "engine/shared/di/HostedService";
import { Objects } from "engine/shared/fixes/Objects";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { CustomRemotes } from "shared/Remotes";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

/** Above this, the Load distance slider asks first: very high distances can crash weaker devices */
export const LOAD_DISTANCE_WARN = 96;
const loadDistanceStep = 8;
const loadDistanceKeybinds = {
	up: Keybinds.registerDefinition("environment_loadDistanceUp", ["Environment", "Load distance up"], []),
	down: Keybinds.registerDefinition("environment_loadDistanceDown", ["Environment", "Load distance down"], []),
} as const;

@injectable
export class TerrainController extends HostedService {
	constructor(@inject playerData: PlayerDataStorage, @inject keybinds: Keybinds) {
		super();

		// the keys stop at the distance the slider would ask about, and only lower a distance already past it
		const stepLoadDistance = (by: number) => {
			const current = playerData.config.get().environment.terrain.loadDistance;
			const distance = math.clamp(current + by, 1, math.max(current, LOAD_DISTANCE_WARN));
			if (distance === current) return;
			playerData.sendPlayerConfig({ environment: { terrain: { loadDistance: distance } } });
		};
		for (const [key, by] of [
			[loadDistanceKeybinds.up, loadDistanceStep],
			[loadDistanceKeybinds.down, -loadDistanceStep],
		] as const) {
			this.event.subscribeRegistration(() =>
				keybinds.fromDefinition(key).onDown(() => {
					stepLoadDistance(by);
					return "Sink";
				}),
			);
		}

		const loaders = this.parent(new ComponentChildren<ChunkLoader>(true));

		// a generated chunk marks the fixed-size world cells it covers (chunk sizes vary per renderer)
		const EXPLORED_CELL = 256;
		const seenCells = new Set<string>();
		let pendingChunks = 0;
		const recordChunk = (chunkX: number, chunkZ: number, chunkSize: number) => {
			// what a cutscene flies over is not explored
			if (Cutscene.isPlaying) return;

			const minX = math.floor((chunkX * chunkSize) / EXPLORED_CELL);
			const maxX = math.ceil(((chunkX + 1) * chunkSize) / EXPLORED_CELL) - 1;
			const minZ = math.floor((chunkZ * chunkSize) / EXPLORED_CELL);
			const maxZ = math.ceil(((chunkZ + 1) * chunkSize) / EXPLORED_CELL) - 1;

			for (let x = minX; x <= maxX; x++) {
				for (let z = minZ; z <= maxZ; z++) {
					const key = `${x},${z}`;
					if (seenCells.has(key)) continue;
					seenCells.add(key);
					pendingChunks++;
				}
			}
		};
		this.event.loop(5, () => {
			if (pendingChunks === 0) return;
			// ≤100 per report (server clamp)
			const slice = math.min(pendingChunks, 100);
			pendingChunks -= slice;
			CustomRemotes.achievements.reportChunks.send(slice);
		});

		const applyWater = (water: TerrainConfiguration["water"]) => {
			Workspace.Terrain.WaterColor = water.color.color;
			Workspace.Terrain.WaterTransparency = 1 - water.color.alpha;
			Workspace.Terrain.WaterReflectance = water.reflectance;
			Workspace.Terrain.WaterWaveSize = water.waveSize;
			Workspace.Terrain.WaterWaveSpeed = water.waveSpeed;
		};

		// track each loader with its load-distance factor (triangle water renders at 2x) to push load-distance changes live
		let activeLoaders: { readonly loader: ChunkLoader; readonly factor: number }[] = [];
		let triangleLoader: ChunkLoader | undefined;
		let voxelLoader: ChunkLoader | undefined;
		const addLoader = (loader: ChunkLoader, factor: number) => {
			loaders.add(loader);
			activeLoaders.push({ loader, factor });
		};

		const update = (terrain: TerrainConfiguration) => {
			loaders.clear();
			activeLoaders = [];
			triangleLoader = undefined;
			voxelLoader = undefined;

			const config = {
				snowOnly: terrain.snowOnly,
				addSandBelowSeaLevel: terrain.triangleAddSandBelowSeaLevel,
				isLava: terrain.kind === "Lava",
				override: terrain.override,
				generator: terrain.generator,
			};
			const generator = terrain.generator === "Realistic" ? RealisticChunkGenerator : DefaultChunkGenerator;
			const simple = terrain.water.simple;
			const addSimpleWater = (level: number, onChunk?: typeof recordChunk) =>
				addLoader(
					new ChunkLoader(
						FlatTerrainRenderer(0, 2048, { ...config, water: { color: terrain.water.color.color, level } }),
						terrain.loadDistance,
						onChunk,
					),
					1,
				);

			switch (terrain.kind) {
				case "Triangle":
					triangleLoader = new ChunkLoader(
						TriangleChunkRenderer(generator, terrain.resolution, config),
						terrain.loadDistance,
						recordChunk,
					);
					addLoader(triangleLoader, 1);

					if (terrain.water.enabled && simple) {
						addSimpleWater(0);
					} else if (terrain.water.enabled) {
						voxelLoader = new ChunkLoader(WaterTerrainChunkRenderer(), terrain.loadDistance * 2);
						addLoader(voxelLoader, 2);
					}

					break;
				case "Classic":
					voxelLoader = new ChunkLoader(
						TerrainChunkRenderer(generator, terrain.foliage, { ...config, noWater: simple }),
						terrain.loadDistance,
						recordChunk,
					);
					addLoader(voxelLoader, 1);
					// measured in Studio: Classic's water surface sits 6 studs below sea level
					if (simple) addSimpleWater(-6);
					break;
				case "Flat":
				case "Lava":
					addLoader(
						new ChunkLoader(
							FlatTerrainRenderer(terrain.kind === "Lava" ? 1.5 : 0, 2048, config),
							terrain.loadDistance,
							recordChunk,
						),
						1,
					);
					break;
				case "Water":
					if (simple) {
						addSimpleWater(0, recordChunk);
						break;
					}

					voxelLoader = new ChunkLoader(WaterTerrainChunkRenderer(), terrain.loadDistance, recordChunk);
					addLoader(voxelLoader, 1);
					break;
				case "Void":
					break;
			}

			// Frozen-lake ice: a Realistic biome feature, only where water exists (Classic water inherent, Triangle optional)
			if (
				terrain.generator === "Realistic" &&
				(terrain.kind === "Classic" || (terrain.kind === "Triangle" && terrain.water.enabled))
			) {
				// Triangle's simple water is a sheet at sea level, which the ice has to cover
				const top = terrain.kind === "Triangle" && simple ? GameDefinitions.HEIGHT_OFFSET + 0.1 : undefined;
				addLoader(new ChunkLoader(IceChunkRenderer(generator, top), terrain.loadDistance), 1);
			}

			for (const { loader } of activeLoaders) {
				loader.setForwardLoading(terrain.forwardLoading);
			}
			// Voxels unload by writing air, which costs about what the load did, so they stay unless the player asks.
			triangleLoader?.setCulling(terrain.culling);
			voxelLoader?.setCulling(terrain.cullVoxels);
		};

		const terrain = this.event.addObservable(playerData.config.fReadonlyCreateBased((c) => c.environment.terrain));
		// only water.enabled and simple change which renderers load, and simple water's parts take the color when built;
		// otherwise color/waves, cloud, and loadDistance apply live without a rebuild
		const regenShape = (t: TerrainConfiguration) => ({
			...t,
			water: [t.water.enabled, t.water.simple && t.water.color.color],
			cloud: undefined,
			loadDistance: undefined,
			forwardLoading: undefined,
			culling: undefined,
			cullVoxels: undefined,
		});
		this.event.subscribeRegistration(() =>
			terrain.subscribeWithCustomEquality(
				update,
				(a, b) => Objects.deepEquals(regenShape(a), regenShape(b)),
				true,
			),
		);

		const loadDistanceObs = this.event.addObservable(
			playerData.config.fReadonlyCreateBased((c) => c.environment.terrain.loadDistance),
		);
		this.event.subscribeRegistration(() =>
			loadDistanceObs.subscribe((d) => {
				for (const { loader, factor } of activeLoaders) {
					loader.setLoadDistance(d * factor);
				}
			}),
		);

		const forwardLoadingObs = this.event.addObservable(
			playerData.config.fReadonlyCreateBased((c) => c.environment.terrain.forwardLoading),
		);
		this.event.subscribeRegistration(() =>
			forwardLoadingObs.subscribe((v) => {
				for (const { loader } of activeLoaders) {
					loader.setForwardLoading(v);
				}
			}),
		);

		const cullingObs = this.event.addObservable(
			playerData.config.fReadonlyCreateBased((c) => c.environment.terrain.culling),
		);
		this.event.subscribeRegistration(() => cullingObs.subscribe((v) => triangleLoader?.setCulling(v)));

		const cullVoxelsObs = this.event.addObservable(
			playerData.config.fReadonlyCreateBased((c) => c.environment.terrain.cullVoxels),
		);
		this.event.subscribeRegistration(() => cullVoxelsObs.subscribe((v) => voxelLoader?.setCulling(v)));

		const water = this.event.addObservable(
			playerData.config.fReadonlyCreateBased((c) => c.environment.terrain.water),
		);
		this.event.subscribeRegistration(() => water.subscribeWithCustomEquality(applyWater, Objects.deepEquals, true));
	}
}
