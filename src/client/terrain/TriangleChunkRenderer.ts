import { Workspace } from "@rbxts/services";
import { TerrainBiome } from "client/terrain/TerrainBiome";
import { Element } from "engine/shared/Element";
import { GameDefinitions } from "shared/data/GameDefinitions";
import type { ChunkGenerator, ChunkRenderer } from "client/terrain/ChunkLoader";

type config = {
	readonly addSandBelowSeaLevel: boolean;
	readonly snowOnly: boolean;
	readonly override: TerrainConfiguration["override"];
	readonly generator: TerrainConfiguration["generator"];
};
const obstaclesFolder = Workspace.WaitForChild("Obstacles");

const newWedge = (size: Vector3, cframe: CFrame) => {
	const wedge = new Instance("WedgePart");
	wedge.Size = size;
	wedge.CFrame = cframe;
	wedge.Anchored = true;
	wedge.CastShadow = false;
	wedge.Locked = true;

	return wedge;
};

/** Two wedges `thickness` thick whose top faces together are the triangle */
export const createTriangle = (a: Vector3, b: Vector3, c: Vector3, thickness: number) => {
	let [ab, ac, bc] = [b.sub(a), c.sub(a), c.sub(b)];
	const [abd, acd, bcd] = [ab.Dot(ab), ac.Dot(ac), bc.Dot(bc)];

	// Put the longest edge on bc, so the split runs down the altitude from a.
	if (abd > acd && abd > bcd) {
		[c, a] = [a, c];
	} else if (acd > bcd && acd > abd) {
		[a, b] = [b, a];
	}

	[ab, ac, bc] = [b.sub(a), c.sub(a), c.sub(b)];

	const right = ac.Cross(ab).Unit;
	const up = bc.Cross(right).Unit;
	const back = bc.Unit;

	// These wedges are thick, unlike the flat ones the classic two-wedge trick assumes, so each
	// has to be pushed half its thickness along the normal to sit UNDER the surface rather than centred
	// on it. Which way that is depends on where `right` ended up pointing, and that flips with the
	// vertex order — reordering above chose it, and the caller's winding chose it again. Read from the normal,
	// not the CFrame's Euler angles, which are degenerate at 90 degrees of yaw.
	const sink = right.Y > 0 ? -thickness / 2 : thickness / 2;

	const height = math.abs(ab.Dot(up));

	const w1CFrame = CFrame.fromMatrix(a.add(b).div(2), right, up, back);
	const w1 = newWedge(new Vector3(thickness, height, math.abs(ab.Dot(back))), w1CFrame.add(right.mul(sink)));

	const w2CFrame = CFrame.fromMatrix(a.add(c).div(2), right.mul(-1), up, back.mul(-1));
	const w2 = newWedge(new Vector3(thickness, height, math.abs(ac.Dot(back))), w2CFrame.add(right.mul(sink)));

	return $tuple(w1, w2);
};

export const TriangleChunkRenderer = (
	generator: ChunkGenerator,
	chunkResolution: number = 8,
	config?: config,
): ChunkRenderer<Instance> => {
	const parent = Element.create("Folder", { Name: "Triterra", Parent: obstaclesFolder });
	const chunkSize = 128 * 4;
	const squareSize = chunkSize / chunkResolution;
	const squareHalfSize = squareSize / 2;
	const thickness = 10;
	const generateSquare = (x: number, z: number, xpzp: number, xpzn: number, xnzp: number, xnzn: number) => {
		const vpp = new Vector3(x + squareHalfSize, xpzp, z + squareHalfSize);
		const vpn = new Vector3(x + squareHalfSize, xpzn, z - squareHalfSize);
		const vnp = new Vector3(x - squareHalfSize, xnzp, z + squareHalfSize);
		const vnn = new Vector3(x - squareHalfSize, xnzn, z - squareHalfSize);

		// Both halves must be wound the same way round. They were not: the second ran the opposite
		// direction, so its normal pointed the other way and its wedges built inside out.
		const [w11, w12] = createTriangle(vpp, vpn, vnp, thickness);
		const [w21, w22] = createTriangle(vnp, vpn, vnn, thickness);

		const minHeight = math.min(xpzp, xpzn, xnzp, xnzn) - GameDefinitions.HEIGHT_OFFSET;
		const maxHeight = math.max(xpzp, xpzn, xnzp, xnzn) - GameDefinitions.HEIGHT_OFFSET;
		const heightDiff = maxHeight - minHeight;

		if (config?.override?.enabled) {
			for (const wedge of [w11, w12, w21, w22]) {
				wedge.Material = Enum.Material[config.override.material];
				wedge.Color = config.override.color.color;
			}
		} else if (config?.snowOnly) {
			for (const wedge of [w11, w12, w21, w22]) {
				wedge.Material = Enum.Material.Snow;
				wedge.Color = math.random() > 0.9999 ? new Color3(0.8, 0.8, 0.4) : new Color3(0.8, 0.8, 0.8);
			}
		} else if (config?.generator === "Realistic") {
			// Biome-driven surface (Realistic world only). x,z arrive in studs, the biome field is in voxels;
			// the average corner height is the elevation above the waterline (getHeight authors 0 as sea level)
			// and heightDiff stands in for slope. surface() folds in the beach, snow-line and rock overrides.
			const [color, material] = TerrainBiome.surface(
				x / 4,
				z / 4,
				(minHeight + maxHeight) / 2,
				heightDiff / squareSize,
			);
			for (const wedge of [w11, w12, w21, w22]) {
				wedge.Material = material;
				wedge.Color = color;
			}
		} else {
			// Classic height-band colouring for the Default generator.
			if (heightDiff > 80 / math.sqrt(chunkResolution / 8)) {
				for (const wedge of [w11, w12, w21, w22]) {
					wedge.Material = Enum.Material.Basalt;
					wedge.Color = new Color3(0.2, 0.2, 0.2);
				}
			} else if (maxHeight > 250) {
				for (const wedge of [w11, w12, w21, w22]) {
					wedge.Material = Enum.Material.Ice;
					wedge.Color = new Color3(1, 1, 1);
				}
			} else if (
				config?.addSandBelowSeaLevel &&
				(w11.Position.Y < GameDefinitions.HEIGHT_OFFSET ||
					w12.Position.Y < GameDefinitions.HEIGHT_OFFSET ||
					w21.Position.Y < GameDefinitions.HEIGHT_OFFSET ||
					w22.Position.Y < GameDefinitions.HEIGHT_OFFSET)
			) {
				for (const wedge of [w11, w12, w21, w22]) {
					wedge.Material = Enum.Material.Sand;
					wedge.Color = Color3.fromRGB(246, 215, 176);
				}
			} else {
				for (const wedge of [w11, w12, w21, w22]) {
					wedge.Material = Enum.Material.Grass;
					wedge.Color = Color3.fromRGB(102, 130, 84);
				}
			}
		}

		return $tuple(w11, w12, w21, w22);
	};

	return {
		chunkSize,
		loadDistanceMultiplier: 2,

		renderChunk(chunkx: number, chunkz: number): Instance {
			const chunk = new Instance("Folder");
			chunk.Parent = parent;

			for (let iterx = 0; iterx < chunkResolution; iterx++) {
				if (chunkResolution > 1 && math.random() > 0.8) {
					task.wait();
				}

				// built detached and parented whole: measured 25 ms for a resolution 16 chunk against 56 ms with each wedge
				// parented into Workspace, and a row stays small enough to sit between the yields
				const row = new Instance("Folder");
				for (let iterz = 0; iterz < chunkResolution; iterz++) {
					const relx = iterx * squareSize;
					const relz = iterz * squareSize;

					const absx = chunkx * chunkSize + relx;
					const absz = chunkz * chunkSize + relz;

					debug.profilebegin("Generating height");
					const xpzp =
						generator.getHeight((absx + squareHalfSize) / 4, (absz + squareHalfSize) / 4) +
						GameDefinitions.HEIGHT_OFFSET;
					const xpzn =
						generator.getHeight((absx + squareHalfSize) / 4, (absz - squareHalfSize) / 4) +
						GameDefinitions.HEIGHT_OFFSET;
					const xnzp =
						generator.getHeight((absx - squareHalfSize) / 4, (absz + squareHalfSize) / 4) +
						GameDefinitions.HEIGHT_OFFSET;
					const xnzn =
						generator.getHeight((absx - squareHalfSize) / 4, (absz - squareHalfSize) / 4) +
						GameDefinitions.HEIGHT_OFFSET;
					debug.profileend();

					debug.profilebegin("Generating triangles");
					const [w11, w12, w21, w22] = generateSquare(absx, absz, xpzp, xpzn, xnzp, xnzn);
					w11.Parent = row;
					w12.Parent = row;
					w21.Parent = row;
					w22.Parent = row;
					debug.profileend();
				}
				row.Parent = chunk;
			}

			return chunk;
		},
		destroyChunk(chunkX: number, chunkZ: number, chunk: Instance): void {
			// destroying a chunk is 4 * resolution^2 parts; unmarked, it read as unattributed script time
			debug.profilebegin("Destroying triangles");
			chunk.Destroy();
			debug.profileend();
		},
		unloadAll(chunks) {
			for (const chunk of chunks) {
				chunk.Destroy();
			}
		},
		destroy() {
			parent.Destroy();
		},
	};
};
