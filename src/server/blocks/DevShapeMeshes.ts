import { Component } from "engine/shared/component/Component";
import { Lock } from "engine/shared/fixes/Lock";
import { DevShape, DevShapeBlock } from "shared/blocks/blocks/DevShapeBlock";
import { BlockConfigStore } from "shared/building/BlockConfigStore";
import { BlockManager } from "shared/building/BlockManager";
import type { DevShapeParams } from "shared/blocks/blocks/DevShapeBlock";
import type { BuildingPlot } from "shared/building/BuildingPlot";

type ShapeBlockModel = BlockModel & { readonly Shape: MeshPart };

/** Source parts by {@link DevShape.key}, never parented; ApplyMesh copies a mesh from them onto each block */
const baked = new Map<string, MeshPart>();
/** Threads waiting on a key another thread is baking */
const waiting = new Map<string, thread[]>();
/** The key each block is waiting for; a newer setting replaces it, and the older bake then leaves the block alone */
const wanted = new Map<BlockModel, string>();
/** The blocks showing or waiting for each key; a key nobody uses is dropped, which frees its server content budget */
const users = new Map<string, Set<BlockModel>>();
/** The settings each block's size was last fitted to */
const fitted = new Map<BlockModel, DevShapeParams>();
/** Whether each block collided before it waited for a mesh, while it waits */
const collided = new Map<BlockModel, boolean>();
/** One bake at a time, so one EditableMesh exists at a time */
const baking = new Lock();
/** How long a mesh nobody uses stays cached: the plot is rebuilt whenever a ride ends, which would bake everything again */
const releaseDelay = 30;

/** The latest release of each key nobody uses; a release timer for an older one leaves the key alone */
const released = new Map<string, object>();

const isUsed = (key: string) => (users.get(key)?.size() ?? 0) > 0;

const use = (block: BlockModel, key: string | undefined) => {
	for (const [k, set] of users) {
		if (k === key || !set.has(block)) continue;

		set.delete(block);
		if (set.size() !== 0) continue;

		users.delete(k);
		const release = {};
		released.set(k, release);
		task.delay(releaseDelay, () => {
			if (isUsed(k) || released.get(k) !== release) return;

			released.delete(k);
			baked.get(k)?.Destroy();
			baked.delete(k);
		});
	}

	if (key !== undefined) users.getOrSet(key, () => new Set()).add(block);
};

/** The baked part for the params, baking it once however many blocks ask at the same time. Yields */
const get = (params: DevShapeParams): MeshPart | undefined => {
	const key = DevShape.key(params);
	const done = baked.get(key);
	if (done) return done;

	const queue = waiting.get(key);
	if (queue) {
		queue.push(coroutine.running());
		const [part] = coroutine.yield() as LuaTuple<[MeshPart | undefined]>;
		return part;
	}

	waiting.set(key, []);
	// a setting replaced while it waited for its turn is not baked at all
	const part = baking.execute(() => {
		if (!isUsed(key)) return;

		const [ok, mesh] = pcall(DevShape.bake, params);
		if (ok) return mesh;

		warn(`Shape ${key} could not be baked:`, mesh);
	});

	const result = part && isUsed(key) ? part : undefined;
	if (result) {
		baked.set(key, result);
		$log(`Baked shape ${key}, ${baked.size()} baked`);
	} else part?.Destroy();

	for (const thread of waiting.get(key)!) task.spawn(thread, result);
	waiting.delete(key);

	return result;
};

/** The box {@link DevShape.geometry} fills, which the block's size is fitted to */
const boxOf = (params: DevShapeParams) => {
	const { min, max } = DevShape.bounds(DevShape.geometry(params));
	return { center: min.add(max).div(2), size: max.sub(min).Max(Vector3.one.mul(0.05)) };
};

/**
 * Resizes the block to new settings, keeping its stretch and keeping End A where it was: the size a block is placed
 * with is fitted to its settings once, and the mesh is stretched over the block's box
 */
const refit = (plot: BuildingPlot, block: ShapeBlockModel, from: DevShapeParams, to: DevShapeParams) => {
	const [before, after] = [boxOf(from), boxOf(to)];
	const ratio = block.PrimaryPart!.Size.div(before.size);
	const scale = BlockManager.manager.scale.get(block) ?? Vector3.one;
	const template = block.PrimaryPart!.Size.div(scale);

	const endA = block.GetPivot().mul(new CFrame(before.center.mul(ratio).mul(-1)));
	plot.editOperation.execute([
		{
			instance: block,
			position: endA.mul(new CFrame(after.center.mul(ratio))),
			scale: after.size.mul(ratio).div(template),
		},
	]);
};

const refresh = (plot: BuildingPlot, block: ShapeBlockModel) => {
	const params = DevShape.params(BlockManager.manager.config.get(block));
	const key = DevShape.key(params);

	const previous = fitted.get(block);
	fitted.set(block, params);
	// a plot destroyed whole fires no blockDestroyed for its blocks
	if (!previous) block.Destroying.Once(() => forget(block));
	if (previous && DevShape.key(previous) !== key) refit(plot, block, previous, params);
	// refit can wait a frame, in which newer settings or a deletion may have replaced these
	if (fitted.get(block) !== params) return;

	if (wanted.get(block) === key) return;
	wanted.set(block, key);
	use(block, key);

	// does not collide as the box it is until its mesh arrives
	if (!baked.has(key) && !collided.has(block)) {
		collided.set(block, block.Shape.CanCollide);
		block.Shape.CanCollide = false;
	}

	// placing runs its blockPlaced handlers inline and must not wait on a bake
	task.spawn(() => {
		const source = get(params);
		if (wanted.get(block) !== key) return;

		wanted.delete(block);
		const collides = collided.get(block);
		collided.delete(block);
		if (!block.Parent) return;

		if (source) block.Shape.ApplyMesh(source);
		if (collides !== undefined) block.Shape.CanCollide = collides;
	});
};

const forget = (block: BlockModel) => {
	wanted.delete(block);
	fitted.delete(block);
	collided.delete(block);
	use(block, undefined);
};

const isShape = (block: Instance | undefined): block is ShapeBlockModel =>
	block !== undefined && BlockManager.manager.id.get(block as BlockModel) === DevShapeBlock.id;

/** Gives every Shape Block on the plot the mesh and size its settings describe, when placed and whenever they change */
export class DevShapeMeshes extends Component {
	constructor(plot: BuildingPlot) {
		super();

		this.event.subscribe(plot.blockPlaced, (block) => {
			if (isShape(block)) refresh(plot, block);
		});
		this.event.subscribe(plot.blockDestroyed, (block) => {
			if (isShape(block)) forget(block);
		});
		this.event.subscribe(BlockConfigStore.changed, (folder, uuid) => {
			if (folder !== plot.instance || uuid === undefined) return;

			const block = plot.tryGetBlock(uuid);
			if (!isShape(block)) return;

			// deleting a block clears its settings just before destroying it, and resetting them clears them too
			task.defer(() => {
				if (block.Parent) refresh(plot, block);
			});
		});
	}
}
