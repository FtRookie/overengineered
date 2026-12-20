import { Workspace } from "@rbxts/services";
import { FoliageGrove } from "client/terrain/FoliageGrove";
import { Element } from "engine/shared/Element";
import type { ChunkRenderer } from "client/terrain/ChunkLoader";
import type { GroveTree } from "client/terrain/FoliageGrove";

/**
 * Places the trees stored on the foliage regions round the camera, a chunk at a time, and boxes in their place
 * farther out. A chunk's boxes hide once its trees have all been placed and show again when the trees unload
 */
export const FoliageChunkRenderer = (
	regions: Instance,
): { readonly trees: ChunkRenderer<Folder>; readonly standIns: ChunkRenderer<Folder> } => {
	const chunkSize = 512;
	/** Seconds of tree placement per frame; one tree takes about 0.3 ms on a desktop */
	const frameBudget = 0.002;

	FoliageGrove.prepare(regions);
	const species = FoliageGrove.speciesList(regions);

	// each tree goes to the chunk it stands in, whatever the size of its region
	const byChunk = new Map<string, { readonly datas: buffer[]; readonly ats: number[] }>();
	const bytes = FoliageGrove.storedTreeBytes;
	for (const region of regions.GetChildren()) {
		if (!region.IsA("BasePart")) continue;

		const data = FoliageGrove.storedData(region);
		if (!data) continue;

		for (let at = 0; at + bytes <= buffer.len(data); at += bytes) {
			const x = buffer.readf32(data, at);
			const z = buffer.readf32(data, at + 8);
			const key = `${math.floor(x / chunkSize)},${math.floor(z / chunkSize)}`;
			let list = byChunk.get(key);
			if (!list) {
				list = { datas: [], ats: [] };
				byChunk.set(key, list);
			}
			list.datas.push(data);
			list.ats.push(at);
		}
	}

	const treeRoot = Element.create("Folder", { Name: "FoliageTrees", Parent: Workspace });
	const standInRoot = Element.create("Folder", { Name: "FoliageStandIns", Parent: Workspace });

	/** Chunks whose trees are all placed */
	const treeChunks = new Set<string>();
	const standInChunks = new Map<string, Folder>();
	const showStandIns = (key: string, show: boolean) => {
		const folder = standInChunks.get(key);
		if (folder) folder.Parent = show ? standInRoot : undefined;
	};

	/** Calls `each` for every stored tree in the chunk within the frame budget; false if `alive` turned false while it waited */
	const forEachTree = (key: string, alive: () => boolean, each: (trees: readonly GroveTree[]) => void) => {
		const list = byChunk.get(key);
		if (!list) return true;

		let deadline = os.clock() + frameBudget;
		for (let i = 0; i < list.ats.size(); i++) {
			const tree = FoliageGrove.storedAt(list.datas[i], list.ats[i], species);
			if (!tree) continue;

			if (os.clock() > deadline) {
				task.wait();
				if (!alive()) return false;
				deadline = os.clock() + frameBudget;
			}
			each([tree]);
		}
		return true;
	};

	const trees: ChunkRenderer<Folder> = {
		chunkSize,

		renderChunk(chunkX: number, chunkZ: number): Folder | undefined {
			const key = `${chunkX},${chunkZ}`;
			if (!byChunk.has(key)) return;

			const folder = Element.create("Folder", { Name: key, Parent: treeRoot });
			const alive = () => folder.Parent !== undefined;
			if (!forEachTree(key, alive, (tree) => FoliageGrove.place(tree, folder))) return folder;

			treeChunks.add(key);
			showStandIns(key, false);
			return folder;
		},
		destroyChunk(chunkX: number, chunkZ: number, folder: Folder): void {
			const key = `${chunkX},${chunkZ}`;
			treeChunks.delete(key);
			showStandIns(key, true);
			folder.Destroy();
		},
		unloadAll() {
			for (const key of treeChunks) showStandIns(key, true);
			treeChunks.clear();
			treeRoot.ClearAllChildren();
		},
		destroy() {
			treeChunks.clear();
			treeRoot.Destroy();
		},
	};

	const standIns: ChunkRenderer<Folder> = {
		chunkSize,

		renderChunk(chunkX: number, chunkZ: number): Folder | undefined {
			const key = `${chunkX},${chunkZ}`;
			if (!byChunk.has(key)) return;

			// built unparented, so its parent is no sign of whether the chunk was destroyed meanwhile
			const folder = Element.create("Folder", { Name: key });
			standInChunks.set(key, folder);
			const alive = () => standInChunks.get(key) === folder;
			const boxes = FoliageGrove.standIns();
			if (!forEachTree(key, alive, (tree) => boxes.add(tree))) {
				boxes.discard();
				return folder;
			}

			boxes.finish(folder, alive);
			if (alive() && !treeChunks.has(key)) folder.Parent = standInRoot;
			return folder;
		},
		destroyChunk(chunkX: number, chunkZ: number, folder: Folder): void {
			const key = `${chunkX},${chunkZ}`;
			if (standInChunks.get(key) === folder) standInChunks.delete(key);
			folder.Destroy();
		},
		unloadAll() {
			// includes chunks still being built, which the loader has not been handed yet
			for (const [, folder] of standInChunks) folder.Destroy();
			standInChunks.clear();
		},
		destroy() {
			for (const [, folder] of standInChunks) folder.Destroy();
			standInChunks.clear();
			standInRoot.Destroy();
		},
	};

	return { trees, standIns };
};
