import { Workspace } from "@rbxts/services";
import { FoliageGrove } from "client/terrain/FoliageGrove";
import { Element } from "engine/shared/Element";
import type { ChunkRenderer } from "client/terrain/ChunkLoader";
import type { GroveTree } from "client/terrain/FoliageGrove";

/**
 * Built trees kept in all, unless more are in range at once: past this none are built ahead, and chunks not shown are
 * dropped, those outside the preload ring first, then oldest first
 */
const maxTreesCached = { desktop: 8000, phone: 3000 } as const;
/** Unused tree models kept per species for reuse, from chunks dropped out of the cache */
const maxTreesPooled = { desktop: 400, phone: 100 } as const;

/** One way of drawing a chunk's trees more cheaply than their models */
type FarLevel = {
	readonly root: Folder;
	/** Chunks its loader has in range */
	readonly active: Set<string>;
	readonly folders: Map<string, Folder>;
	/** Chunks whose folder holds every tree */
	readonly built: Set<string>;
};

/**
 * Places the trees stored on the foliage regions round the camera, a chunk at a time, and cheaper ones in their place
 * farther out: two crossed pictures per tree, then one picture facing the camera, then boxes. Of the levels a chunk
 * has ready it shows only the finest.
 * Tree chunks are built ahead of time by the `preload` renderer and kept unparented once out of range, so coming
 * into range only parents them; when the cache is full the least recently used chunk's models go to a pool per
 * species, and new trees reuse those before cloning
 */
export const FoliageChunkRenderer = (
	regions: Instance,
	device: "desktop" | "phone",
): {
	readonly trees: ChunkRenderer<Folder>;
	readonly preload: ChunkRenderer<string>;
	/** Absent when no species has a picture */
	readonly crossed?: ChunkRenderer<Folder>;
	readonly facing?: ChunkRenderer<Folder>;
	readonly standIns: ChunkRenderer<Folder>;
	/** Shows a chunk's trees wherever the camera is, until {@link release} is called as many times; does not wait for them */
	readonly hold: (chunkX: number, chunkZ: number) => void;
	readonly release: (chunkX: number, chunkZ: number) => void;
	/** Whether every tree of the chunk is shown; true for one without trees */
	readonly isShown: (chunkX: number, chunkZ: number) => boolean;
	/** The trees shown as full models, and still standing, with their trunk within `radius` of `center` seen from above */
	readonly standingNear: (center: Vector3, radius: number) => readonly GroveTree[];
	/**
	 * Takes a tree of {@link standingNear} out of the world and puts `fallen` there in its place, until its chunk is next
	 * hidden or {@link standUp} is called; false if it is not there to be taken
	 */
	readonly fell: (tree: GroveTree, fallen: Instance) => boolean;
	readonly standUp: () => void;
	/** Every chunk that has trees, by its chunk coordinates */
	readonly chunks: readonly (readonly [x: number, z: number])[];
} => {
	const chunkSize = 512;
	const maxCachedTrees = maxTreesCached[device];
	const maxPooledPerSpecies = maxTreesPooled[device];
	/** Seconds of tree placement per frame; one tree takes about 0.3 ms on a desktop */
	const frameBudget = 0.002;
	/** One loader's share of the frame, kept from chunk to chunk so that several small chunks cannot each take a whole one */
	type Lane = { readonly budget: number; deadline: number };
	const newLane = (budget: number): Lane => ({ budget, deadline: 0 });
	const treeLane = newLane(frameBudget);
	/** Building ahead of the camera shares the frame, so it takes less of it */
	const preloadLane = newLane(0.001);
	/** Chunks held by name are wanted soon */
	const heldLane = newLane(0.006);

	FoliageGrove.prepare(regions);
	const species = FoliageGrove.speciesList(regions);

	const keyAt = (x: number, z: number) => `${math.floor(x / chunkSize)},${math.floor(z / chunkSize)}`;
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
			const key = keyAt(x, z);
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
	let destroyed = false;

	/** Chunks whose trees are all placed and shown */
	const treeChunks = new Set<string>();
	/** Finest first */
	const farLevels: FarLevel[] = [];
	const refreshFar = (key: string) => {
		let covered = treeChunks.has(key);
		for (const { root, active, folders, built } of farLevels) {
			const folder = folders.get(key);
			if (!folder) continue;

			const show = !covered && built.has(key) && active.has(key);
			folder.Parent = show ? root : undefined;
			covered ||= show;
		}
	};

	/** Calls `each` for every stored tree in the chunk within the frame budget; false if `alive` turned false while it waited */
	const forEachTree = (
		key: string,
		alive: () => boolean,
		each: (trees: readonly GroveTree[]) => void,
		lane: Lane,
	) => {
		const list = byChunk.get(key);
		if (!list) return true;

		for (let i = 0; i < list.ats.size(); i++) {
			const tree = FoliageGrove.storedAt(list.datas[i], list.ats[i], species);
			if (!tree) continue;

			if (os.clock() > lane.deadline) {
				task.wait();
				if (!alive()) return false;
				lane.deadline = os.clock() + lane.budget;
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
	/** Chunks the tree loader has in range, and how many times each chunk is held */
	const inRange = new Set<string>();
	const held = new Map<string, number>();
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
						// the cheaper ones give way only once every tree of the chunk is in
						treeChunks.add(entry.key);
						refreshFar(entry.key);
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

	// ---- fallen trees. A fallen tree's model waits in its chunk's store, so hiding the chunk keeps it with the others and
	// showing it again stands it back up
	const fallen = new Map<string, Folder>();
	const standing = new Map<string, GroveTree[]>();
	const forgetFallen = (key: string) => {
		fallen.get(key)?.Destroy();
		fallen.delete(key);
		standing.delete(key);
	};
	const standingIn = (key: string) => {
		const known = standing.get(key);
		if (known) return known;

		const trees: GroveTree[] = [];
		const list = byChunk.get(key);
		for (let i = 0; i < (list?.ats.size() ?? 0); i++) {
			const tree = FoliageGrove.storedAt(list!.datas[i], list!.ats[i], species);
			if (tree && FoliageGrove.trunkOf(tree)) trees.push(tree);
		}
		standing.set(key, trees);
		return trees;
	};
	const standingNear = (center: Vector3, radius: number) => {
		const near: GroveTree[] = [];
		for (let x = math.floor((center.X - radius) / chunkSize); x * chunkSize <= center.X + radius; x++) {
			for (let z = math.floor((center.Z - radius) / chunkSize); z * chunkSize <= center.Z + radius; z++) {
				const key = `${x},${z}`;
				if (!treeChunks.has(key)) continue;

				for (const tree of standingIn(key)) {
					const [dx, dz] = [tree.position.X - center.X, tree.position.Z - center.Z];
					if (dx * dx + dz * dz <= radius * radius) near.push(tree);
				}
			}
		}
		return near;
	};
	const fell = (tree: GroveTree, instance: Instance) => {
		const key = keyAt(tree.position.X, tree.position.Z);
		const entry = built.get(key);
		if (!entry || !treeChunks.has(key) || moving.has(entry)) return false;

		const model = entry.view.GetChildren().find((m) => FoliageGrove.isModelOf(m, tree));
		if (!model) return false;

		model.Parent = entry.store;
		const trees = standingIn(key);
		trees.remove(trees.indexOf(tree));
		instance.Parent = fallen.getOrSet(key, () => Element.create("Folder", { Name: "Fallen", Parent: treeRoot }));
		return true;
	};
	const standUp = () => {
		for (const key of [...fallen].map(([key]) => key)) {
			forgetFallen(key);
			const entry = built.get(key);
			if (entry && shown.has(key)) setVisible(entry, true);
		}
		standing.clear();
	};

	/** With `pooled`, its models are kept for reuse as far as the pool has room */
	const drop = (entry: Built, pooled: boolean) => {
		built.delete(entry.key);
		lastUsed.delete(entry.key);
		cachedTrees -= entry.count;
		if (pooled) {
			for (const model of entry.store.GetChildren()) {
				if (!model.IsA("Model")) continue;

				const list = pool.get(model.Name) ?? [];
				if (list.size() < maxPooledPerSpecies) {
					model.Parent = undefined;
					list.push(model);
					pool.set(model.Name, list);
				}
			}
		}
		entry.store.Destroy();
		entry.view.Destroy();
	};

	const evict = () => {
		while (cachedTrees > maxCachedTrees) {
			let oldest: Built | undefined;
			let oldestAt = math.huge;
			let oldestWanted = true;
			for (const [key, at] of lastUsed) {
				const entry = built.get(key);
				// one in range is evicted from under its own build otherwise, as it is shown only after it
				if (!entry || shown.has(key) || inRange.has(key) || held.has(key) || moving.has(entry)) continue;

				const isWanted = wanted.has(key);
				if (isWanted === oldestWanted ? at < oldestAt : !isWanted) {
					oldest = entry;
					oldestAt = at;
					oldestWanted = isWanted;
				}
			}
			if (!oldest) return;

			drop(oldest, true);
		}
	};

	/** The chunk's built trees, waiting in their store, building them first or waiting for a build already under way */
	const build = (key: string, lane: Lane) => {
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
			lane,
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

	const show = (key: string, lane: Lane) => {
		const entry = build(key, lane);
		if (!entry || (!inRange.has(key) && !held.has(key))) return;

		shown.add(key);
		lastUsed.set(key, os.clock());
		setVisible(entry, true);
		return entry.view;
	};
	const hide = (key: string) => {
		if (!shown.has(key)) return;

		shown.delete(key);
		lastUsed.set(key, os.clock());
		treeChunks.delete(key);
		forgetFallen(key);
		refreshFar(key);
		const entry = built.get(key);
		if (entry) setVisible(entry, false);
	};

	/** Seconds after the last hold ends before its chunks are dropped, so the loaders have moved to the camera by then */
	const trimDelay = 5;
	let trimming = false;
	const trim = () => {
		if (trimming) return;

		trimming = true;
		task.delay(trimDelay, () => {
			while (moving.size() > 0 && !destroyed) task.wait();
			trimming = false;

			const keys: string[] = [];
			for (const [key] of built) keys.push(key);
			let deadline = os.clock() + frameBudget;
			for (const key of keys) {
				if (destroyed || held.size() > 0) return;

				const entry = built.get(key);
				if (!entry || shown.has(key) || wanted.has(key) || inRange.has(key) || moving.has(entry)) continue;

				drop(entry, false);
				if (os.clock() < deadline) continue;
				task.wait();
				deadline = os.clock() + frameBudget;
			}
		});
	};

	/** Held chunks still to show, one at a time so that they share one frame budget */
	const holdQueue: string[] = [];
	let holder: thread | undefined;
	const hold = (chunkX: number, chunkZ: number) => {
		const key = `${chunkX},${chunkZ}`;
		if (!byChunk.has(key)) return;

		const count = held.get(key) ?? 0;
		held.set(key, count + 1);
		if (count > 0 || shown.has(key)) return;

		holdQueue.push(key);
		holder ??= task.spawn(() => {
			// lets a caller holding many chunks queue them all first
			task.wait();
			while (!destroyed) {
				const nextKey = holdQueue.shift();
				if (nextKey === undefined) break;
				if (held.has(nextKey)) show(nextKey, heldLane);
			}
			holder = undefined;
		});
	};
	const release = (chunkX: number, chunkZ: number) => {
		const key = `${chunkX},${chunkZ}`;
		const count = held.get(key);
		if (count === undefined) return;
		if (count > 1) {
			held.set(key, count - 1);
			return;
		}

		held.delete(key);
		if (held.size() === 0) trim();
		if (inRange.has(key)) return;
		hide(key);
		evict();
	};
	const isShown = (chunkX: number, chunkZ: number) => {
		const key = `${chunkX},${chunkZ}`;
		return !byChunk.has(key) || treeChunks.has(key);
	};

	const trees: ChunkRenderer<Folder> = {
		chunkSize,

		renderChunk(chunkX: number, chunkZ: number): Folder | undefined {
			const key = `${chunkX},${chunkZ}`;
			if (!byChunk.has(key)) return;

			inRange.add(key);
			return show(key, treeLane);
		},
		destroyChunk(chunkX: number, chunkZ: number): void {
			const key = `${chunkX},${chunkZ}`;
			inRange.delete(key);
			if (held.has(key)) return;
			hide(key);
			evict();
		},
		unloadAll() {
			inRange.clear();
			for (const key of [...shown]) {
				if (!held.has(key)) hide(key);
			}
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
			if (cachedTrees + byChunk.get(key)!.ats.size() <= maxCachedTrees) build(key, preloadLane);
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

	/** Levels are made finest first. With `keep`, chunks out of range stay built */
	const newFarLevel = (name: string, draw: () => FoliageGrove.FarTrees, keep: boolean): ChunkRenderer<Folder> => {
		const level: FarLevel = {
			root: Element.create("Folder", { Name: name, Parent: Workspace }),
			active: new Set(),
			folders: new Map(),
			built: new Set(),
		};
		farLevels.push(level);
		const lane = newLane(frameBudget);
		const { root, active, folders, built } = level;

		const leave = (key: string) => {
			active.delete(key);
			if (!keep) {
				folders.get(key)?.Destroy();
				folders.delete(key);
				built.delete(key);
			}
			refreshFar(key);
		};

		return {
			chunkSize,

			renderChunk(chunkX: number, chunkZ: number): Folder | undefined {
				const key = `${chunkX},${chunkZ}`;
				if (!byChunk.has(key)) return;

				active.add(key);
				const kept = folders.get(key);
				if (kept && built.has(key)) {
					refreshFar(key);
					return kept;
				}

				// built unparented, so its parent is no sign of whether the chunk was destroyed meanwhile
				const folder = Element.create("Folder", { Name: key });
				folders.set(key, folder);
				const alive = () => folders.get(key) === folder;
				const drawn = draw();
				if (!forEachTree(key, alive, (tree) => drawn.add(tree), lane)) {
					drawn.discard();
					return folder;
				}

				drawn.finish(folder, alive);
				if (!alive()) return folder;

				built.add(key);
				refreshFar(key);
				return folder;
			},
			destroyChunk(chunkX: number, chunkZ: number): void {
				leave(`${chunkX},${chunkZ}`);
			},
			unloadAll() {
				for (const key of [...active]) leave(key);
			},
			destroy() {
				for (const [, folder] of folders) folder.Destroy();
				folders.clear();
				built.clear();
				active.clear();
				root.Destroy();
			},
		};
	};

	const sprites = FoliageGrove.hasSprites(species);
	const crossed = sprites ? newFarLevel("FoliageCrossed", FoliageGrove.crossed, false) : undefined;
	const facing = sprites ? newFarLevel("FoliageFacing", FoliageGrove.facing, false) : undefined;
	const standIns = newFarLevel("FoliageStandIns", FoliageGrove.standIns, true);

	const chunks: (readonly [x: number, z: number])[] = [];
	for (const [key] of byChunk) {
		const [x, z] = key.match("^(%-?%d+),(%-?%d+)$");
		chunks.push([tonumber(x)!, tonumber(z)!]);
	}

	return { trees, preload, crossed, facing, standIns, hold, release, isShown, standingNear, fell, standUp, chunks };
};
