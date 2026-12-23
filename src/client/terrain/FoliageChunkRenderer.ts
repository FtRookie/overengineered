import { Workspace } from "@rbxts/services";
import { FoliageGrove } from "client/terrain/FoliageGrove";
import { Element } from "engine/shared/Element";
import type { ChunkRenderer } from "client/terrain/ChunkLoader";
import type { GroveTree } from "client/terrain/FoliageGrove";

/** Built trees kept in all; past this, chunks neither shown nor in the preload ring are dropped, oldest first */
const maxCachedTrees = 8000;
/** Unused tree models kept per species for reuse, from chunks dropped out of the cache */
const maxPooledPerSpecies = 400;

/**
 * Places the trees stored on the foliage regions round the camera, a chunk at a time, and boxes in their place
 * farther out. A chunk's boxes hide once its trees have all been placed and show again when the trees unload.
 * Tree chunks are built ahead of time by the `preload` renderer and kept unparented once out of range, so coming
 * into range only parents them; when the cache is full the least recently used chunk's models go to a pool per
 * species, and new trees reuse those before cloning
 */
export const FoliageChunkRenderer = (
	regions: Instance,
): {
	readonly trees: ChunkRenderer<Folder>;
	readonly preload: ChunkRenderer<string>;
	readonly standIns: ChunkRenderer<Folder>;
	/** Every chunk that has trees, by its chunk coordinates */
	readonly chunks: readonly (readonly [x: number, z: number])[];
} => {
	const chunkSize = 512;
	/** Seconds of tree placement per frame; one tree takes about 0.3 ms on a desktop */
	const frameBudget = 0.002;
	/** Building ahead of the camera shares the frame, so it takes less of it */
	const preloadBudget = 0.001;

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
	let destroyed = false;

	/** Chunks whose trees are all placed and shown */
	const treeChunks = new Set<string>();
	/** Built stand-in folders, kept when their chunk leaves the stand-in range */
	const standInChunks = new Map<string, Folder>();
	const standInsBuilt = new Set<string>();
	const standInsActive = new Set<string>();
	const showStandIns = (key: string, show: boolean) => {
		const folder = standInChunks.get(key);
		if (folder) folder.Parent = show && standInsActive.has(key) ? standInRoot : undefined;
	};

	/** Calls `each` for every stored tree in the chunk within the frame budget; false if `alive` turned false while it waited */
	const forEachTree = (
		key: string,
		alive: () => boolean,
		each: (trees: readonly GroveTree[]) => void,
		budget = frameBudget,
	) => {
		const list = byChunk.get(key);
		if (!list) return true;

		let deadline = os.clock() + budget;
		for (let i = 0; i < list.ats.size(); i++) {
			const tree = FoliageGrove.storedAt(list.datas[i], list.ats[i], species);
			if (!tree) continue;

			if (os.clock() > deadline) {
				task.wait();
				if (!alive()) return false;
				deadline = os.clock() + budget;
			}
			each([tree]);
		}
		return true;
	};

	// ---- built tree chunks, shared by the trees in range and those built ahead. A chunk's trees wait in a detached
	// store folder; showing one moves them into its view folder a few at a time, as parenting a whole chunk at once
	// stalls the frame
	type Built = {
		readonly key: string;
		readonly store: Folder;
		readonly view: Folder;
		readonly count: number;
		visible: boolean;
	};
	const built = new Map<string, Built>();
	const building = new Map<string, Folder>();
	const lastUsed = new Map<string, number>();
	const shown = new Set<string>();
	const wanted = new Set<string>();
	let cachedTrees = 0;
	const pool = new Map<string, Model[]>();
	const reuse = (model: string) => pool.get(model)?.pop();

	/** Chunks whose trees are still moving towards their store or their view */
	const moving = new Set<Built>();
	let mover: thread | undefined;
	const startMover = () => {
		if (mover) return;
		mover = task.spawn(() => {
			while (moving.size() > 0 && !destroyed) {
				const deadline = os.clock() + frameBudget;
				for (const entry of moving) {
					const from = entry.visible ? entry.store : entry.view;
					const to = entry.visible ? entry.view : entry.store;
					const models = from.GetChildren();
					let i = 0;
					for (; i < models.size() && os.clock() < deadline; i++) models[i].Parent = to;
					if (i < models.size()) break;

					moving.delete(entry);
					if (entry.visible) {
						// the boxes give way only once every tree of the chunk is in
						treeChunks.add(entry.key);
						showStandIns(entry.key, false);
					} else {
						entry.view.Parent = undefined;
					}
				}
				task.wait();
			}
			mover = undefined;
		});
	};
	const setVisible = (entry: Built, visible: boolean) => {
		entry.visible = visible;
		if (visible) entry.view.Parent = treeRoot;
		moving.add(entry);
		startMover();
	};

	const evict = () => {
		while (cachedTrees > maxCachedTrees) {
			let oldest: Built | undefined;
			let oldestAt = math.huge;
			for (const [key, at] of lastUsed) {
				const entry = built.get(key);
				if (!entry || shown.has(key) || wanted.has(key) || moving.has(entry)) continue;
				if (at < oldestAt) {
					oldest = entry;
					oldestAt = at;
				}
			}
			if (!oldest) return;

			built.delete(oldest.key);
			lastUsed.delete(oldest.key);
			cachedTrees -= oldest.count;
			for (const model of oldest.store.GetChildren()) {
				if (!model.IsA("Model")) continue;

				const list = pool.get(model.Name) ?? [];
				if (list.size() < maxPooledPerSpecies) {
					model.Parent = undefined;
					list.push(model);
					pool.set(model.Name, list);
				}
			}
			oldest.store.Destroy();
			oldest.view.Destroy();
		}
	};

	/** The chunk's built trees, waiting in their store, building them first or waiting for a build already under way */
	const build = (key: string, budget: number) => {
		const existing = built.get(key);
		if (existing) return existing;

		const pending = building.get(key);
		if (pending) {
			while (building.get(key) === pending && !destroyed) task.wait();
			return built.get(key);
		}

		const store = Element.create("Folder", { Name: key });
		building.set(key, store);
		let count = 0;
		const done = forEachTree(
			key,
			() => !destroyed,
			(tree) => {
				FoliageGrove.place(tree, store, reuse);
				count++;
			},
			budget,
		);
		building.delete(key);
		if (!done || destroyed) {
			store.Destroy();
			return;
		}

		const entry: Built = { key, store, view: Element.create("Folder", { Name: key }), count, visible: false };
		built.set(key, entry);
		lastUsed.set(key, os.clock());
		cachedTrees += count;
		evict();
		return entry;
	};

	const trees: ChunkRenderer<Folder> = {
		chunkSize,

		renderChunk(chunkX: number, chunkZ: number): Folder | undefined {
			const key = `${chunkX},${chunkZ}`;
			if (!byChunk.has(key)) return;

			const entry = build(key, frameBudget);
			if (!entry) return;

			shown.add(key);
			lastUsed.set(key, os.clock());
			setVisible(entry, true);
			return entry.view;
		},
		destroyChunk(chunkX: number, chunkZ: number): void {
			const key = `${chunkX},${chunkZ}`;
			shown.delete(key);
			lastUsed.set(key, os.clock());
			treeChunks.delete(key);
			showStandIns(key, true);
			const entry = built.get(key);
			if (entry) setVisible(entry, false);
			evict();
		},
		unloadAll() {
			for (const key of shown) {
				const entry = built.get(key);
				if (entry) setVisible(entry, false);
				showStandIns(key, true);
			}
			shown.clear();
			treeChunks.clear();
			evict();
		},
		destroy() {
			destroyed = true;
			for (const [, entry] of built) {
				entry.store.Destroy();
				entry.view.Destroy();
			}
			for (const [, list] of pool) for (const model of list) model.Destroy();
			built.clear();
			moving.clear();
			pool.clear();
			treeChunks.clear();
			treeRoot.Destroy();
		},
	};

	const preload: ChunkRenderer<string> = {
		chunkSize,

		renderChunk(chunkX: number, chunkZ: number): string | undefined {
			const key = `${chunkX},${chunkZ}`;
			if (!byChunk.has(key)) return;

			wanted.add(key);
			build(key, preloadBudget);
			return key;
		},
		destroyChunk(chunkX: number, chunkZ: number): void {
			wanted.delete(`${chunkX},${chunkZ}`);
			evict();
		},
		unloadAll() {
			wanted.clear();
			evict();
		},
		destroy() {
			wanted.clear();
		},
	};

	const standIns: ChunkRenderer<Folder> = {
		chunkSize,

		renderChunk(chunkX: number, chunkZ: number): Folder | undefined {
			const key = `${chunkX},${chunkZ}`;
			if (!byChunk.has(key)) return;

			standInsActive.add(key);
			const kept = standInChunks.get(key);
			if (kept && standInsBuilt.has(key)) {
				if (!treeChunks.has(key)) kept.Parent = standInRoot;
				return kept;
			}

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
			if (!alive()) return folder;

			standInsBuilt.add(key);
			if (standInsActive.has(key) && !treeChunks.has(key)) folder.Parent = standInRoot;
			return folder;
		},
		destroyChunk(chunkX: number, chunkZ: number, folder: Folder): void {
			standInsActive.delete(`${chunkX},${chunkZ}`);
			folder.Parent = undefined;
		},
		unloadAll() {
			standInsActive.clear();
			for (const [, folder] of standInChunks) folder.Parent = undefined;
		},
		destroy() {
			for (const [, folder] of standInChunks) folder.Destroy();
			standInChunks.clear();
			standInsBuilt.clear();
			standInsActive.clear();
			standInRoot.Destroy();
		},
	};

	const chunks: (readonly [x: number, z: number])[] = [];
	for (const [key] of byChunk) {
		const [x, z] = key.match("^(%-?%d+),(%-?%d+)$");
		chunks.push([tonumber(x)!, tonumber(z)!]);
	}

	return { trees, preload, standIns, chunks };
};
