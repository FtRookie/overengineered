import { Players, ReplicatedStorage, Workspace } from "@rbxts/services";
import { Instances } from "engine/shared/fixes/Instances";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { TerrainDataInfo } from "shared/TerrainDataInfo";
import type { ChunkGenerator } from "client/terrain/ChunkLoader";

// Only the copies TerrainChunkRenderer clones into Actors run the worker (each in its own VM, which makes
// task.synchronize()/WriteVoxels valid and the compute parallel); the StarterPlayerScripts template copy has
// no Actor ancestor, so this guard keeps it inert.
const actor = script.GetActor();
if (actor) {
	const terrainData = TerrainDataInfo.data;

	const materialEnums: Record<number, Enum.Material> = {};
	for (const item of Enum.Material.GetEnumItems()) {
		materialEnums[item.Value] = item;
	}

	// Foliage biome buckets, precomputed so the per-voxel loop doesn't string-match. Sand-only flora — desert
	// (Desert*/Cactus*) and beach palms (Palm*, kept near water by their low height range). Hot-wet flora — jungle
	// trees (Jungle*) and chestnut (*Chestnut*), kept to the jungle.
	const sandModels = new Set<string>();
	const hotWetModels = new Set<string>();
	const snowyModels = new Set<string>();
	for (const modelData of terrainData.models) {
		const name = modelData[1] as string;
		const [desertAt] = string.find(name, "Desert", 1, true);
		const [cactusAt] = string.find(name, "Cactus", 1, true);
		const [palmAt] = string.find(name, "Palm", 1, true);
		const [jungleAt] = string.find(name, "Jungle", 1, true);
		const [chestnutAt] = string.find(name, "Chestnut", 1, true);
		const [snowyAt] = string.find(name, "Snowy", 1, true);
		if (snowyAt !== undefined) snowyModels.add(name);

		if (desertAt !== undefined || cactusAt !== undefined || palmAt !== undefined) sandModels.add(name);
		else if (jungleAt !== undefined || chestnutAt !== undefined) hotWetModels.add(name);
	}

	const terrain = Workspace.Terrain;
	const foliageFolder = terrain.WaitForChild("Foliage");
	const terrainModels = ReplicatedStorage.WaitForChild("TerrainModels");

	// Each Actor VM builds its own generator from shared data; no closure crosses the VM boundary, so the
	// generator choice arrives as a string on the message rather than as the generator itself.
	const terrainScripts = Instances.waitForChild(Players.LocalPlayer, "PlayerScripts", "TS", "terrain");

	// Resolved here while serial: WaitForChild and require are illegal once the handler runs in parallel.
	const loadGenerator = (moduleName: string): ChunkGenerator =>
		(require(terrainScripts.WaitForChild(moduleName) as ModuleScript) as { [k in string]: ChunkGenerator })[
			moduleName
		];

	const generators: { [k in string]: ChunkGenerator } = {
		Default: loadGenerator("DefaultChunkGenerator"),
		Realistic: loadGenerator("RealisticChunkGenerator"),
	};

	// Required from the real terrain folder while serial: cloned into an Actor, a normal import would resolve
	// relative to that Actor and yield forever.
	const TerrainBiome = (
		require(terrainScripts.WaitForChild("TerrainBiome") as ModuleScript) as {
			// A property arrow type, not a method shorthand: a `:` method call passes self as the first argument
			// and shifts every argument along.
			readonly TerrainBiome: {
				readonly surface: (
					x: number,
					z: number,
					elevation: number,
					slope: number,
				) => LuaTuple<[Color3, Enum.Material]>;
				readonly temperature: (x: number, z: number) => number;
			};
		}
	).TerrainBiome;

	// must match TerrainChunkRenderer's chunkSize
	const chunkSize = 16;

	const loaded = actor.WaitForChild("Loaded") as BindableEvent;
	const ready = actor.WaitForChild("Ready") as BindableEvent;

	// eslint-disable-next-line prettier/prettier
	actor.BindToMessageParallel("load", (chunkX: number, chunkZ: number, loadFoliage: boolean, snowOnly: boolean, generatorName: string, noWater: boolean) => {
			const generator = generators[generatorName] ?? generators.Default;
			const startX = chunkX * chunkSize;
			const startZ = chunkZ * chunkSize;
			const endX = startX + chunkSize - 1;
			const endZ = startZ + chunkSize - 1;
			const heights: number[][] = [];
			const models: { readonly 1: Model; readonly 2: CFrame; readonly 3: Vector3 }[] = [];
			let minimumHeight = math.huge;
			let maximumHeight = -math.huge;

			try {
				debug.profilebegin("InfiniteTerrainActor - Generate chunk");
				debug.profilebegin("InfiniteTerrainActor - Generate heights");
				for (let x = startX - 1 - 1; x < endX + 1; x++) {
					heights[x] = [];

					for (let z = startZ - 1 - 1; z < endZ + 1; z++) {
						const height = generator.getHeight(x, z);
						minimumHeight = math.min(height, minimumHeight);
						maximumHeight = math.max(height, maximumHeight);
						heights[x][z] = height;
					}
				}
				debug.profileend();

				debug.profilebegin("InfiniteTerrainActor - Compute region");
				minimumHeight -= terrainData.thickness;
				maximumHeight = math.max(maximumHeight, terrainData.waterHeight);
				minimumHeight = math.floor(minimumHeight / 4) * 4;
				maximumHeight = math.ceil(maximumHeight / 4) * 4;
				const region = new Region3(
					new Vector3(startX * 4, minimumHeight + GameDefinitions.HEIGHT_OFFSET, startZ * 4),
					new Vector3(endX * 4 + 4, maximumHeight + GameDefinitions.HEIGHT_OFFSET, endZ * 4 + 4),
				);
				debug.profileend();
				debug.profilebegin("InfiniteTerrainActor - Read voxels");
				const [materials, occupancys] = terrain.ReadVoxels(region, 4);
				debug.profileend();

				debug.profilebegin("InfiniteTerrainActor - Build voxel grid");
				const minimumHeightd4 = minimumHeight / 4;
				for (let x = 0; x < materials.Size.X; x++) {
					for (let z = 0; z < materials.Size.Z; z++) {
						const voxelX = startX + x - 1 + 1;
						const voxelZ = startZ + z - 1 + 1;
						const height = heights[voxelX][voxelZ];
						const heightd4 = height / 4;
						let [nMinimumHeight, nMaximumHeight] = [math.huge, -math.huge];

						for (let nx = voxelX - 1 - 1; nx < voxelX + 1; nx++) {
							for (let nz = voxelZ - 1 - 1; nz < voxelZ + 1; nz++) {
								const height = heights[nx][nz];
								nMinimumHeight = math.min(height, nMinimumHeight);
								nMaximumHeight = math.max(height, nMaximumHeight);
							}
						}

						const slope = nMaximumHeight - nMinimumHeight;
						let material: Enum.Material = undefined!;

						if (generatorName === "Realistic") {
							// Voxel colours are global, so only the material carries the biome here (the triangle renderer
							// paints per-wedge colour and shows the full biome).
							// slope is a diff over a 2-voxel (8-stud) span; /8 gives a gradient so ROCK_SLOPE means the
							// same steepness as in the triangle renderer.
							const [, mat] = TerrainBiome.surface(voxelX, voxelZ, height, slope / 8);
							material = mat;
						} else {
							for (const materialData of terrainData.materials) {
								if (height < materialData[2] || height >= materialData[3]) {
									continue;
								}
								if (slope < materialData[4] || slope >= materialData[5]) {
									continue;
								}

								material = materialEnums[materialData[1]];
								break;
							}
						}
						if (snowOnly) {
							material = Enum.Material.Snow;
						}

						if (loadFoliage) {
							debug.profilebegin("InfiniteTerrainActor - Sample Foliage");
							for (const modelData of terrainData.models) {
								if (math.fmod(voxelX, modelData[2]) !== 0 || math.fmod(voxelZ, modelData[2]) !== 0) {
									continue;
								}
								if (height < modelData[3] || height >= modelData[4]) {
									continue;
								}
								if (slope < modelData[5] || slope >= modelData[6]) {
									continue;
								}

								if (generatorName === "Realistic") {
									// Match foliage to the painted biome: sand flora (desert/palm) only on sand; jungle/chestnut
									// only in the hot-wet corner; others avoid sand/rock/limestone, snow trees only on snow.
									const name = modelData[1] as string;
									if (sandModels.has(name)) {
										if (material !== Enum.Material.Sand) {
											continue;
										}
									} else if (hotWetModels.has(name)) {
										// Jungle: wet ground (leafy/mud) that is genuinely hot — TerrainBiome's jungle threshold.
										if (material !== Enum.Material.LeafyGrass && material !== Enum.Material.Mud) {
											continue;
										}
										if (TerrainBiome.temperature(voxelX, voxelZ) < 0.6) {
											continue;
										}
									} else {
										if (
											material === Enum.Material.Sand ||
											material === Enum.Material.Rock ||
											material === Enum.Material.Limestone
										) {
											continue;
										}
										if (snowyModels.has(name) !== (material === Enum.Material.Snow)) {
											continue;
										}
									}
								}

								let load = true;
								let offset = Vector3.zero;
								let scale = new Vector3(1, 1, 1);
								let rotation = Vector3.zero;
								for (const data of modelData[7]) {
									if (data[1] === 1) {
										const noise = math.noise(voxelX * data[3], data[2], voxelZ * data[3]);
										if (noise < data[4] || noise >= data[5]) {
											load = false;
											break;
										}
									} else if (data[1] === 2) {
										offset = offset.add(
											new Vector3(
												data[4] +
													math.noise(voxelX * data[3], data[2], voxelZ * data[3]) * data[5],
												0,
												0,
											),
										);
									} else if (data[1] === 3) {
										offset = offset.add(
											new Vector3(
												0,
												data[4] +
													math.noise(voxelX * data[3], data[2], voxelZ * data[3]) * data[5],
												0,
											),
										);
									} else if (data[1] === 4) {
										offset = offset.add(
											new Vector3(
												0,
												0,
												data[4] +
													math.noise(voxelX * data[3], data[2], voxelZ * data[3]) * data[5],
											),
										);
									} else if (data[1] === 5) {
										scale = scale.mul(
											data[4] + math.noise(voxelX * data[3], data[2], voxelZ * data[3]) * data[5],
										);
									} else if (data[1] === 6) {
										scale = scale.mul(
											new Vector3(
												data[4] +
													math.noise(voxelX * data[3], data[2], voxelZ * data[3]) * data[5],
												1,
												1,
											),
										);
									} else if (data[1] === 7) {
										scale = scale.mul(
											new Vector3(
												1,
												data[4] +
													math.noise(voxelX * data[3], data[2], voxelZ * data[3]) * data[5],
												1,
											),
										);
									} else if (data[1] === 8) {
										scale = scale.mul(
											new Vector3(
												1,
												1,
												data[4] +
													math.noise(voxelX * data[3], data[2], voxelZ * data[3]) * data[5],
											),
										);
									} else if (data[1] === 9) {
										rotation = rotation.add(
											new Vector3(
												data[4] +
													math.noise(voxelX * data[3], data[2], voxelZ * data[3]) * data[5],
												0,
												0,
											),
										);
									} else if (data[1] === 10) {
										rotation = rotation.add(
											new Vector3(
												0,
												data[4] +
													math.noise(voxelX * data[3], data[2], voxelZ * data[3]) * data[5],
												0,
											),
										);
									} else if (data[1] === 11) {
										rotation = rotation.add(
											new Vector3(
												0,
												0,
												data[4] +
													math.noise(voxelX * data[3], data[2], voxelZ * data[3]) * data[5],
											),
										);
									}
								}
								if (!load) {
									continue;
								}
								if (scale.X <= 0 || scale.Y <= 0 || scale.Z <= 0) {
									continue;
								}

								const data = {
									1: terrainModels.FindFirstChild(modelData[1]) as Model,
									2: new CFrame(new Vector3(voxelX * 4, height, voxelZ * 4).add(offset))
										.mul(
											CFrame.fromOrientation(
												math.rad(rotation.X),
												math.rad(rotation.Y),
												math.rad(rotation.Z),
											),
										)
										.add(new Vector3(0, GameDefinitions.HEIGHT_OFFSET, 0)),
									3: scale,
								} as const;
								models.push(data);

								break;
							}
							debug.profileend();
						}

						for (let y = 0; y < materials.Size.Y; y++) {
							const yHeight = minimumHeightd4 + (y + 1);
							const occupancy = heightd4 - yHeight;

							if (occupancy > 0) {
								materials[x][y][z] = material;
								occupancys[x][y][z] = occupancy;
							} else {
								if (noWater) continue;
								const occupancy = terrainData.waterHeight / 4 - yHeight;
								if (occupancy <= 0) {
									continue;
								}

								materials[x][y][z] = Enum.Material.Water;
								occupancys[x][y][z] = occupancy;
							}
						}
					}
				}
				debug.profileend();
				debug.profileend();
				task.synchronize();

				debug.profilebegin("InfiniteTerrainActor - Write voxels");
				terrain.WriteVoxels(region, 4, materials, occupancys);
				debug.profileend();
			} catch (err) {
				// TerrainChunkRenderer's semaphore slot is only ever released by Loaded
				loaded.Fire(chunkX, chunkZ);
				throw err;
			}
			loaded.Fire(chunkX, chunkZ);

			if (models.size() === 0) return;

			debug.profilebegin("InfiniteTerrainActor - Place foliage");
			const folder = new Instance("Folder");
			folder.Name = chunkX + "," + chunkZ;
			folder.Parent = foliageFolder;

			for (const data of models) {
				const clone = data[1].Clone();
				clone.PivotTo(data[2]);

				for (const descendant of clone.GetDescendants()) {
					if (!descendant.IsA("BasePart")) {
						continue;
					}

					descendant.PivotOffset = descendant.PivotOffset.add(
						descendant.PivotOffset.Position.mul(data[3]).sub(descendant.PivotOffset.Position),
					);
					descendant.Position = data[2].Position.add(descendant.Position.sub(data[2].Position).mul(data[3]));
					descendant.Size = descendant.Size.mul(data[3]);
				}
				clone.Parent = folder;
			}
			debug.profileend();
		},
	);

	actor.BindToMessage("unload", (chunkX: number, chunkZ: number) => {
		const startX = chunkX * chunkSize;
		const startZ = chunkZ * chunkSize;
		const endX = startX + chunkSize - 1;
		const endZ = startZ + chunkSize - 1;

		const region = new Region3(
			new Vector3(startX * 4, -1000 + GameDefinitions.HEIGHT_OFFSET, startZ * 4),
			new Vector3(endX * 4 + 4, 2000 + GameDefinitions.HEIGHT_OFFSET, endZ * 4 + 4),
		);

		// written as > so a NaN size, which math.min can drop and which fails every comparison, is refused too
		const size = region.Size;
		if (!(size.X > 0 && size.Y > 0 && size.Z > 0)) return;

		debug.profilebegin("InfiniteTerrainActor - Unload");
		terrain.FillBlock(region.CFrame, region.Size, Enum.Material.Air);
		foliageFolder.FindFirstChild(chunkX + "," + chunkZ)?.Destroy();
		debug.profileend();
	});

	// signal the renderer this VM is live and bound, so it never SendMessages to an unbound actor
	ready.Fire();
}
