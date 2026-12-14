import { Workspace } from "@rbxts/services";
import { initLavaKillPlane } from "client/controller/KillPlane";
import { Element } from "engine/shared/Element";
import { BB } from "engine/shared/fixes/BB";
import { Instances } from "engine/shared/fixes/Instances";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { PolygonGeometry } from "shared/utils/PolygonGeometry";
import type { ChunkRenderer } from "client/terrain/ChunkLoader";
import type { Rectangle } from "shared/utils/PolygonGeometry";

const obstaclesFolder = Workspace.WaitForChild("Obstacles");
const base = Instances.waitForChild<Model>(Workspace, "Map", "Permanent", "Base");
const thickness = 2;

type config = {
	readonly snowOnly: boolean;
	readonly isLava: boolean;
	readonly override: TerrainConfiguration["override"];
	/** Draws see-through water of this color with its top at `level` studs above sea level, which nothing collides with */
	readonly water?: { readonly color: Color3; readonly level: number };
};
/**
 * `depth` is how far the surface sits below the top of the map's base, which it goes around rather than through.
 * 2048 is the largest part Roblox allows. The load radius is chunkSize-relative, so doubling this covers the same
 * distance with a quarter of the parts.
 */
export const FlatTerrainRenderer = (
	depth: number,
	chunkSize: number = 2048,
	config?: config,
): ChunkRenderer<Instance> => {
	const parent = Element.create("Folder", { Name: "Flaterra", Parent: obstaclesFolder });

	const baseBox = BB.fromModel(base).toAxisAligned();
	const water = config?.water;
	const y = water
		? GameDefinitions.HEIGHT_OFFSET + water.level - thickness / 2
		: baseBox.center.Y + baseBox.getRotatedSize().Y / 2 - depth - thickness / 2 - 0.01;
	const footprints: Rectangle[] = [];
	for (const part of base.GetDescendants()) {
		if (!part.IsA("BasePart")) continue;

		const box = BB.fromPart(part).toAxisAligned();
		const [center, half] = [box.center.Position, box.getRotatedSize().div(2)];
		footprints.push({
			min: new Vector2(center.X - half.X, center.Z - half.Z),
			max: new Vector2(center.X + half.X, center.Z + half.Z),
		});
	}

	const createPart = ({ min, max }: Rectangle) => {
		const part = new Instance("Part");
		part.Anchored = true;
		part.CastShadow = false;
		part.Position = new Vector3((min.X + max.X) / 2, y, (min.Y + max.Y) / 2);
		part.Size = new Vector3(max.X - min.X, thickness, max.Y - min.Y);

		if (water) {
			part.Material = Enum.Material.SmoothPlastic;
			part.Color = water.color;
			part.Transparency = 0.5;
			part.CanCollide = false;
			part.CanTouch = false;
			part.CanQuery = false;
		} else if (config?.override?.enabled) {
			part.Material = Enum.Material[config.override.material];
			part.Color = config.override.color.color;
		} else if (config?.isLava) {
			part.Material = Enum.Material.CrackedLava;
			part.Color = Color3.fromRGB(255, 42, 0);
		} else if (config?.snowOnly) {
			part.Material = Enum.Material.Snow;
			part.Color = math.random() > 0.9999 ? new Color3(0.8, 0.8, 0.4) : new Color3(0.8, 0.8, 0.8);
		} else {
			part.Material = Enum.Material.Sand;
			part.Color = Color3.fromRGB(246, 215, 176);
		}

		if (part.Material === Enum.Material.CrackedLava) {
			initLavaKillPlane(part);
		}

		return part;
	};

	return {
		chunkSize,
		loadDistanceMultiplier: 4,

		renderChunk(chunkX, chunkZ) {
			if (math.random() > 0.95) {
				task.wait();
			}

			const half = this.chunkSize / 2;
			const center = new Vector2(chunkX * this.chunkSize, chunkZ * this.chunkSize);
			const pieces = PolygonGeometry.subtractRectangles(
				{ min: center.sub(new Vector2(half, half)), max: center.add(new Vector2(half, half)) },
				footprints,
			);
			if (pieces.isEmpty()) return;

			if (pieces.size() === 1) {
				const part = createPart(pieces[0]);
				part.Parent = parent;
				return part;
			}

			const chunk = Element.create("Folder", { Name: `${chunkX},${chunkZ}` });
			for (const piece of pieces) createPart(piece).Parent = chunk;
			chunk.Parent = parent;
			return chunk;
		},
		destroyChunk(chunkX, chunkZ, chunk) {
			chunk.Destroy();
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
