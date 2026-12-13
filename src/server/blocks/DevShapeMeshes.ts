import { AssetService } from "@rbxts/services";
import { Component } from "engine/shared/component/Component";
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

const bake = (params: DevShapeParams): MeshPart => {
	const geometry = DevShape.geometry(params);
	const mesh = AssetService.CreateEditableMesh();
	try {
		const ids = geometry.vertices.map((position) => mesh.AddVertex(position));
		for (const [a, b, c] of geometry.triangles) mesh.AddTriangle(ids[a], ids[b], ids[c]);

		const [result, content] = AssetService.CreateDataModelContentAsync(Content.fromObject(mesh)) as LuaTuple<
			[Enum.CreateContentResult, Content]
		>;
		if (result !== Enum.CreateContentResult.Success) throw `CreateDataModelContentAsync: ${result}`;

		return AssetService.CreateMeshPartAsync(content, {
			CollisionFidelity: DevShape.concave(params)
				? Enum.CollisionFidelity.PreciseConvexDecomposition
				: Enum.CollisionFidelity.Hull,
		});
	} finally {
		mesh.Destroy();
	}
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
	const [ok, part] = pcall(bake, params);
	if (ok) {
		baked.set(key, part);
		$log(`Baked shape ${key}, ${baked.size()} baked`);
	} else warn(`Shape ${key} could not be baked:`, part);

	const result = ok ? part : undefined;
	for (const thread of waiting.get(key)!) task.spawn(thread, result);
	waiting.delete(key);

	return result;
};

const refresh = (block: ShapeBlockModel) => {
	const params = DevShape.params(BlockManager.manager.config.get(block));
	const key = DevShape.key(params);
	wanted.set(block, key);

	// placing runs its blockPlaced handlers inline and must not wait on a bake
	task.spawn(() => {
		const source = get(params);
		if (wanted.get(block) !== key) return;

		wanted.delete(block);
		if (!source || !block.Parent) return;

		block.Shape.ApplyMesh(source);
	});
};

const isShape = (block: Instance | undefined): block is ShapeBlockModel =>
	block !== undefined && BlockManager.manager.id.get(block as BlockModel) === DevShapeBlock.id;

/** Gives every Shape Block on the plot the mesh its settings describe, when placed and whenever they change */
export class DevShapeMeshes extends Component {
	constructor(plot: BuildingPlot) {
		super();

		this.event.subscribe(plot.blockPlaced, (block) => {
			if (isShape(block)) refresh(block);
		});
		this.event.subscribe(BlockConfigStore.changed, (folder, uuid) => {
			if (folder !== plot.instance || uuid === undefined) return;

			const block = plot.tryGetBlock(uuid);
			if (isShape(block)) refresh(block);
		});
	}
}
