import { Workspace } from "@rbxts/services";
import { TerrainBiome } from "client/terrain/TerrainBiome";
import { createTriangle } from "client/terrain/TriangleChunkRenderer";
import { GameMaterials, Materials } from "engine/shared/data/Materials";
import { Element } from "engine/shared/Element";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { TerrainDataInfo } from "shared/TerrainDataInfo";
import type { ChunkGenerator, ChunkRenderer } from "client/terrain/ChunkLoader";

/**
 * Walkable ice over frozen arctic lakes: a water body that closes within LAKE_CELL_CAP cells freezes,
 * anything larger is the sea and stays unfrozen. Ice thickness comes from temperature.
 */

const obstaclesFolder = Workspace.WaitForChild("Obstacles");

const VOXEL = 4; // studs per voxel (getHeight/temperature sample space)

const SUPER_TILE = 2048; // studs per tile (max Roblox part size; a lake fits in one)
const GRID = 32; // mask cells per axis
const CELL = SUPER_TILE / GRID; // 64 studs

const FREEZE_TEMP = 0.33; // biome temp below which lakes freeze (0..1), averaged over the whole lake
// Slack on the per-tile early-out: a qualifying lake can reach into a warmer tile, and skipping it would cut the sheet at the border.
const FREEZE_TILE_MARGIN = 0.1;
const CLIMATE_SPAN_C = 90; // a 0..1 temp step in °C

// Lake vs sea is a property of the water body, not the tile: deciding it per tile disagrees at seams and cuts sheets.
const LAKE_CELL_CAP = 3000; // cells; ~12M studs², a lake about 3.5k studs across
const VERDICT_CACHE_CAP = 200_000;
// Cell coordinates stay far inside this, so cx*KEY_SPAN + cz is a unique number for negatives too.
const KEY_SPAN = 8_388_608;

const MIN_ICE = 0.4; // studs (0.2..8)
const MAX_ICE = 4; // studs (0.2..8)
const STEFAN_K = 0.73; // Stefan √(k·ΔT) scale, studs per √°C (0.3..1.5)

const WATER_LEVEL = TerrainDataInfo.data.waterHeight;
const SURFACE_SINK = 3; // studs; drops the fixed top onto the real water surface
const ICE = {
	TRANSPARENCY: 0,
	COLOR: Color3.fromRGB(200, 225, 235),
	TOP_Y: GameDefinitions.HEIGHT_OFFSET + WATER_LEVEL - SURFACE_SINK,
} as const;

/** Corners of a cell in order around it, as column and row offsets */
const CORNERS: readonly (readonly [number, number])[] = [
	[0, 0],
	[1, 0],
	[1, 1],
	[0, 1],
];
/** Refinements of where the ground crosses the water level along a cell edge */
const SHORE_STEPS = 3;

// Ice conductivity relative to the default material, read once; retuning Ice in the table thickens every sheet.
const defaultThermal = Materials.Properties.Default.thermalProperties!;
const CONDUCTIVITY_FACTOR =
	(GameMaterials.get(GameMaterials.of(Enum.Material.Ice)).thermal?.conductivity ?? defaultThermal.conductivity!) /
	defaultThermal.conductivity!;

/** `topY` is where the sheets' top is: Classic's water surface when not given */
export const IceChunkRenderer = (generator: ChunkGenerator, topY: number = ICE.TOP_Y): ChunkRenderer<Folder> => {
	const parent = Element.create("Folder", { Name: "Iceterra", Parent: obstaclesFolder });

	const cellHeight = (cellX: number, cellZ: number) =>
		generator.getHeight((cellX * CELL) / VOXEL, (cellZ * CELL) / VOXEL);
	const isWaterCell = (cellX: number, cellZ: number) => cellHeight(cellX, cellZ) < WATER_LEVEL;

	/** How far along the edge from a vertex to the next one on X or Z the ground crosses the water level, 0 to 1 */
	const shoreAlong = (cellX: number, cellZ: number, alongX: boolean, from: number, to: number) => {
		let [low, high] = [0, 1];
		let at = 0.5;
		for (let i = 0; i <= SHORE_STEPS; i++) {
			at = low + (high - low) * math.clamp((WATER_LEVEL - from) / (to - from), 0.05, 0.95);
			if (i === SHORE_STEPS) break;

			const height = alongX ? cellHeight(cellX + at, cellZ) : cellHeight(cellX, cellZ + at);
			if (height < WATER_LEVEL === from < WATER_LEVEL) {
				low = at;
				from = height;
			} else {
				high = at;
				to = height;
			}
		}
		return at;
	};

	// Verdict per lattice cell, kept for the renderer's life: a body is flooded once, then every cell it covers is answered from here.
	const verdicts = new Map<number, boolean>();
	const cellKey = (cellX: number, cellZ: number) => cellX * KEY_SPAN + cellZ;

	/** Whether the water body containing this (water) cell is an enclosed lake AND cold enough to freeze. */
	const isIceableCell = (cellX: number, cellZ: number): boolean => {
		const cached = verdicts.get(cellKey(cellX, cellZ));
		if (cached !== undefined) return cached;

		// Parallel arrays rather than packed keys, so nothing has to be unpacked back into coordinates.
		const stackX: number[] = [cellX];
		const stackZ: number[] = [cellZ];
		const bodyX: number[] = [];
		const bodyZ: number[] = [];
		const seen = new Set<number>();
		seen.add(cellKey(cellX, cellZ));

		let iceable = true;
		while (stackX.size() > 0) {
			const x = stackX.pop()!;
			const z = stackZ.pop()!;
			bodyX.push(x);
			bodyZ.push(z);

			// Over the cap the body is the sea; cells walked so far still cache correctly as sea even though the walk stopped early.
			if (bodyX.size() > LAKE_CELL_CAP) {
				iceable = false;
				break;
			}

			for (let d = 0; d < 4; d++) {
				const nx = x + (d === 0 ? 1 : d === 1 ? -1 : 0);
				const nz = z + (d === 2 ? 1 : d === 3 ? -1 : 0);
				const nkey = cellKey(nx, nz);
				if (seen.has(nkey)) continue;

				seen.add(nkey);
				if (!isWaterCell(nx, nz)) continue;

				stackX.push(nx);
				stackZ.push(nz);
			}
		}

		// A lake freezes as one sheet or not at all, so the whole body votes with its mean temperature.
		if (iceable) {
			let sum = 0;
			for (let i = 0; i < bodyX.size(); i++) {
				sum += TerrainBiome.temperature((bodyX[i] * CELL) / VOXEL, (bodyZ[i] * CELL) / VOXEL);
			}
			iceable = sum / bodyX.size() < FREEZE_TEMP;
		}

		if (verdicts.size() > VERDICT_CACHE_CAP) verdicts.clear();
		for (let i = 0; i < bodyX.size(); i++) {
			verdicts.set(cellKey(bodyX[i], bodyZ[i]), iceable);
		}
		return iceable;
	};

	const iceThickness = (voxelX: number, voxelZ: number) => {
		const belowFreezing = (FREEZE_TEMP - TerrainBiome.temperature(voxelX, voxelZ)) * CLIMATE_SPAN_C;
		return math.clamp(STEFAN_K * math.sqrt(math.max(belowFreezing, 0) * CONDUCTIVITY_FACTOR), MIN_ICE, MAX_ICE);
	};

	return {
		chunkSize: SUPER_TILE,
		loadDistanceMultiplier: 4,

		renderChunk(chunkX: number, chunkZ: number): Folder | undefined {
			const originX = chunkX * SUPER_TILE;
			const originZ = chunkZ * SUPER_TILE;

			const centerVX = (originX + SUPER_TILE / 2) / VOXEL;
			const centerVZ = (originZ + SUPER_TILE / 2) / VOXEL;
			if (TerrainBiome.temperature(centerVX, centerVZ) >= FREEZE_TEMP + FREEZE_TILE_MARGIN) return undefined;

			// Sample water at the cell corners (a (GRID+1)² vertex grid) on the shared lattice, so the sheet reaches the shore and continues across seams.
			const V = GRID + 1; // vertices per axis (cells + 1)
			const baseCellX = originX / CELL;
			const baseCellZ = originZ / CELL;
			const lakeV: boolean[] = [];
			const heights: number[] = [];
			let anyLake = false;
			for (let vr = 0; vr < V; vr++) {
				for (let vc = 0; vc < V; vc++) {
					const cellX = baseCellX + vc;
					const cellZ = baseCellZ + vr;
					const height = cellHeight(cellX, cellZ);
					const lake = height < WATER_LEVEL && isIceableCell(cellX, cellZ);
					heights[vr * V + vc] = height;
					lakeV[vr * V + vc] = lake;
					if (lake) anyLake = true;
				}
			}
			if (!anyLake) return undefined;

			if (math.random() > 0.9) task.wait();

			const folder = new Instance("Folder");
			const makeBox = (sx: number, sz: number, cx: number, cz: number) => {
				const th = iceThickness(cx / VOXEL, cz / VOXEL);
				const part = new Instance("Part");
				part.Anchored = true;
				part.CanCollide = true;
				part.CastShadow = false;
				part.Locked = true;
				part.Material = Enum.Material.Ice;
				part.Color = ICE.COLOR;
				part.Transparency = ICE.TRANSPARENCY;
				part.Size = new Vector3(sx, th, sz);
				part.Position = new Vector3(cx, topY - th / 2, cz);
				part.Parent = folder;
			};
			const makeTriangle = (a: Vector3, b: Vector3, c: Vector3) => {
				const thickness = iceThickness((a.X + b.X + c.X) / 3 / VOXEL, (a.Z + b.Z + c.Z) / 3 / VOXEL);
				const [w1, w2] = createTriangle(a, b, c, thickness);
				for (const wedge of [w1, w2]) {
					wedge.Material = Enum.Material.Ice;
					wedge.Color = ICE.COLOR;
					wedge.Transparency = ICE.TRANSPARENCY;
					wedge.Parent = folder;
				}
			};
			const makePolygon = (points: readonly Vector3[]) => {
				for (let i = 2; i < points.size(); i++) makeTriangle(points[0], points[i - 1], points[i]);
			};

			const vertex = (c: number, r: number) => new Vector3(originX + c * CELL, topY, originZ + r * CELL);
			const shoreX: number[] = [];
			const shoreZ: number[] = [];
			/** Where the shore crosses the edge between two neighbouring vertices, found once for both cells beside it */
			const shorePoint = (c1: number, r1: number, c2: number, r2: number) => {
				const [c, r] = [math.min(c1, c2), math.min(r1, r2)];
				const alongX = r1 === r2;
				const at = ((alongX ? shoreX : shoreZ)[r * V + c] ??= shoreAlong(
					baseCellX + c,
					baseCellZ + r,
					alongX,
					heights[r * V + c],
					alongX ? heights[r * V + c + 1] : heights[(r + 1) * V + c],
				));
				return alongX ? vertex(c + at, r) : vertex(c, r + at);
			};

			// Cells frozen at all four corners merge into rectangles, the flat middle of the sheet
			const full: boolean[] = [];
			for (let r = 0; r < GRID; r++) {
				for (let c = 0; c < GRID; c++) {
					full[r * GRID + c] =
						lakeV[r * V + c] &&
						lakeV[r * V + c + 1] &&
						lakeV[(r + 1) * V + c] &&
						lakeV[(r + 1) * V + c + 1];
				}
			}

			const covered: boolean[] = [];
			for (let r = 0; r < GRID; r++) {
				for (let c = 0; c < GRID; c++) {
					if (!full[r * GRID + c] || covered[r * GRID + c]) continue;

					// w, h: rectangle size in cells — grow right (w), then down (h) while every cell stays full
					let w = 0;
					while (c + w < GRID && full[r * GRID + c + w] && !covered[r * GRID + c + w]) w++;

					let h = 0;
					while (r + h < GRID) {
						let rowOk = true;
						for (let cc = c; cc < c + w; cc++) {
							if (!full[(r + h) * GRID + cc] || covered[(r + h) * GRID + cc]) {
								rowOk = false;
								break;
							}
						}
						if (!rowOk) break;
						h++;
					}

					for (let rr = r; rr < r + h; rr++) {
						for (let cc = c; cc < c + w; cc++) covered[rr * GRID + cc] = true;
					}

					makeBox(w * CELL, h * CELL, originX + (c + w / 2) * CELL, originZ + (r + h / 2) * CELL);
				}
			}

			// Cells the shore runs through: the outline of their frozen part, cut into triangles
			for (let r = 0; r < GRID; r++) {
				for (let c = 0; c < GRID; c++) {
					if (full[r * GRID + c]) continue;

					const outline: Vector3[] = [];
					let frozen = 0;
					for (let i = 0; i < 4; i++) {
						const [dc, dr] = CORNERS[i];
						const [nextDc, nextDr] = CORNERS[(i + 1) % 4];
						const lake = lakeV[(r + dr) * V + c + dc];
						if (lake) {
							frozen++;
							outline.push(vertex(c + dc, r + dr));
						}
						if (lake !== lakeV[(r + nextDr) * V + c + nextDc]) {
							outline.push(shorePoint(c + dc, r + dr, c + nextDc, r + nextDr));
						}
					}
					if (frozen === 0) continue;

					// opposite corners: one sheet when the middle is water, otherwise a triangle in each corner
					if (outline.size() === 6 && !isWaterCell(baseCellX + c + 0.5, baseCellZ + r + 0.5)) {
						const first = lakeV[r * V + c] ? 0 : 1;
						makeTriangle(outline[first], outline[first + 1], outline[(first + 5) % 6]);
						makeTriangle(outline[first + 3], outline[first + 4], outline[first + 2]);
						continue;
					}

					makePolygon(outline);
				}
			}

			folder.Parent = parent;
			return folder;
		},
		destroyChunk(chunkX: number, chunkZ: number, chunk: Folder): void {
			chunk.Destroy();
		},
		unloadAll(chunks): void {
			for (const chunk of chunks) {
				chunk.Destroy();
			}
		},
		destroy(): void {
			parent.Destroy();
		},
	};
};
