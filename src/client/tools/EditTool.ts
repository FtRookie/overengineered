import { HttpService, RunService, Workspace } from "@rbxts/services";
import { isOutOfReach } from "client/CursorService";
import { MaterialColorEditControl } from "client/gui/buildmode/MaterialColorEditControl";
import { LogControl } from "client/gui/static/LogControl";
import { BlockEditor } from "client/tools/additional/BlockEditor";
import { BlockGhoster } from "client/tools/additional/BlockGhoster";
import { BlockMirrorer } from "client/tools/additional/BlockMirrorer";
import { MultiBlockHighlightedSelector } from "client/tools/highlighters/MultiBlockHighlightedSelector";
import { SelectedBlocksHighlighter } from "client/tools/highlighters/SelectedBlocksHighlighter";
import { ToolBase } from "client/tools/ToolBase";
import { Action } from "engine/client/Action";
import { Keybinds } from "engine/client/Keybinds";
import { Component } from "engine/shared/component/Component";
import { ComponentChild } from "engine/shared/component/ComponentChild";
import { ComponentDisabler } from "engine/shared/component/ComponentDisabler";
import { GameMaterials } from "engine/shared/data/Materials";
import { Element } from "engine/shared/Element";
import { EventHandler } from "engine/shared/event/EventHandler";
import { ObservableCollectionSet } from "engine/shared/event/ObservableCollection";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { BB } from "engine/shared/fixes/BB";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import { BuildingManager } from "shared/building/BuildingManager";
import { SharedBuilding } from "shared/building/SharedBuilding";
import { Colors } from "shared/Colors";
import { PartUtils } from "shared/utils/PartUtils";
import { VectorUtils } from "shared/utils/VectorUtils";
import type { MainScreenLayout } from "client/gui/MainScreenLayout";
import type { ActionController } from "client/modes/build/ActionController";
import type { BuildingMode } from "client/modes/build/BuildingMode";
import type { ClientBuilding, ClientBuildingTypes } from "client/modes/build/ClientBuilding";
import type { Theme } from "client/Theme";
import type { KeybindDefinition } from "engine/client/Keybinds";
import type { GameMaterialId } from "engine/shared/data/Materials";
import type { SharedPlot } from "shared/building/SharedPlot";

const placeToBlockRequest = (block: BlockModel): PlaceBlockRequestWithUuid => {
	const data = BlockManager.getBlockDataByBlockModel(block);

	return {
		...data,
		location: data.instance.GetPivot(),
		["instance" as never]: undefined,
	};
};
const placeToBlocksRequests = (blocks: readonly BlockModel[]): readonly PlaceBlockRequestWithUuid[] => {
	return blocks.map(placeToBlockRequest);
};

type PlaceBlockRequestWithUuid = PlaceBlockRequest & { readonly uuid: BlockUuid };
const reGenerateUuids = (
	plot: SharedPlot,
	_blocks: readonly PlaceBlockRequestWithUuid[],
): readonly PlaceBlockRequestWithUuid[] => {
	const existingBlocks = new Map<BlockUuid, PlaceBlockRequestWithUuid>();
	for (const block of _blocks) {
		existingBlocks.set(block.uuid, block);
	}

	// <old, new>
	const uuidmap = new Map<BlockUuid, Writable<PlaceBlockRequestWithUuid>>();

	const newblocks = existingBlocks.map((_, data): Writable<PlaceBlockRequestWithUuid> => {
		const request = { ...data, uuid: HttpService.GenerateGUID(false) as BlockUuid };
		uuidmap.set(data.uuid, request);

		return request;
	});

	const plotBlocks = plot.getBlocks().mapToSet(BlockManager.manager.uuid.get);

	for (const [olduuid, newblock] of uuidmap) {
		const uc = () => {
			const config = existingBlocks.get(olduuid)?.config;
			if (!config) return;

			const keysToDelete: string[] = [];
			for (const [key, cfg] of [...asMap(config)]) {
				if (cfg.type !== "wire") continue;
				const connection = cfg.config;

				if (!plotBlocks.has(connection.blockUuid) && !uuidmap.has(connection.blockUuid)) {
					$log(
						`Deleting a nonexistent connection ${olduuid} ${key} -> ${connection.blockUuid} ${connection.connectionName}`,
					);

					keysToDelete.push(key);
				}
			}

			const keysToChange = new Map<string, BlockUuid>();
			for (const [key, cfg] of pairs(config)) {
				if (cfg.type !== "wire") continue;
				if (keysToDelete.includes(key)) continue;
				const connection = cfg.config;

				const neww = uuidmap.get(connection.blockUuid);
				if (!neww) continue;

				$log(
					`Rerouting a connection ${olduuid} ${key} -> ${connection.blockUuid} ${connection.connectionName}`,
				);
				keysToChange.set(key, neww.uuid);
			}

			const copy: Writable<typeof config> = {};
			for (const [key, cfg] of pairs(config)) {
				if (cfg.type !== "wire") {
					copy[key] = cfg;
					continue;
				}

				if (keysToDelete.includes(key)) {
					continue;
				}

				const keyToChange = keysToChange.get(key);
				if (keyToChange) {
					copy[key] = { ...cfg, config: { ...cfg.config, blockUuid: keyToChange } };
					continue;
				}

				copy[key] = cfg;
			}

			newblock.config = copy;
		};
		uc();

		const uw = () => {
			const welds = existingBlocks.get(olduuid)?.welds;
			if (!welds) return;

			const newWelds: BlockWeld[] = [];
			for (const weld of welds) {
				const neww = uuidmap.get(weld.otherUuid);
				if (!neww) {
					newWelds.push(weld);
					continue;
				}

				$log(`Rerouting a weld at [${olduuid}] ${weld.otherUuid} -> ${neww.uuid}`);
				newWelds.push({ ...weld, otherUuid: neww.uuid });
			}

			newblock.welds = newWelds;
		};
		uw();
	}

	return newblocks;
};

namespace Controllers {
	@injectable
	export class Edit extends Component {
		private submitted = false;
		private readonly editor: BlockEditor;
		private readonly mirrorMode: MirrorMode;
		// found before anything moves: the preview moves them, so they are no longer where a reflection lands
		private readonly twins: readonly {
			readonly block: BlockModel;
			readonly source: BlockModel;
			readonly combination: number;
			readonly origPosition: CFrame;
			readonly origScale: Vector3;
		}[];
		private readonly twinPreviews: readonly SharedBuilding.BlockPreview[];

		constructor(
			private readonly tool: EditTool,
			private readonly plot: SharedPlot,
			selected: readonly BlockModel[],
			startMode: "move" | "drag" | "rotate" | "scale",
			@inject private readonly clientBuilding: ClientBuilding,
			@inject private readonly blockList: BlockList,
			@inject di: DIContainer,
		) {
			super();
			this.mirrorMode = tool.mirrorMode.get();
			const sources = selected.map((b) => ({
				instance: b,
				pivot: b.GetPivot(),
				scale: BlockManager.manager.scale.get(b),
			}));
			this.twins = BuildingManager.getMirrorTwins(
				plot,
				sources,
				this.mirrorMode,
				blockList,
				(b) => !isOutOfReach(b),
			).map((twin) => ({
				...twin,
				origPosition: twin.block.GetPivot(),
				origScale: BlockManager.manager.scale.get(twin.block) ?? Vector3.one,
			}));
			this.twinPreviews = this.twins.map((twin) =>
				SharedBuilding.preview(twin.block, blockList.blocks[BlockManager.manager.id.get(twin.block)]!.model),
			);

			this.editor = this.parent(
				di.resolveForeignClass(BlockEditor, [[...selected], startMode, plot.boundingBox, tool.mode.editMode]),
			);
			this.editor.initializeGrids({
				moveGrid: tool.mode.moveGrid,
				rotateGrid: tool.mode.rotateGrid,
				scaleGrid: tool.mode.moveGrid,
			});

			this.event.subscribe(this.editor.completed, () => this.destroy());
			this.onDestroy(() => this.submit(true));

			if (this.twins.isEmpty()) return;

			// the twins follow the edit as it happens, as the edited blocks do; only a frame where the editor moved or
			// resized its blocks repositions them
			let revision = this.editor.getRevision();
			this.event.subscribe(RunService.PreRender, () => {
				if (revision === this.editor.getRevision()) return;
				revision = this.editor.getRevision();

				const updates = this.twinUpdates(this.editor.getUpdate());
				SharedBuilding.movePreviews(
					this.twinPreviews,
					updates.map((twin) => twin.newPosition ?? twin.origPosition),
					updates.map((twin, i) => twin.newScale ?? this.twins[i].origScale),
				);
			});
		}

		private submit(skipIfSame = true) {
			if (this.submitted) return;
			this.submitted = true;

			if (this.editor.errors.size() > 0) {
				for (const err of this.editor.errors.get()) {
					LogControl.instance.addLine(err, Colors.red);
				}

				this.cancel();
				return;
			}

			const update = this.editor.getUpdate();

			if (skipIfSame) {
				for (const block of update) {
					if (block.newPosition && block.newPosition !== block.origPosition) continue;
					if (block.origScale && block.newScale && block.newScale !== block.origScale) continue;

					return;
				}
			}

			const blocks = [...update, ...this.twinUpdates(update)];
			const response = this.clientBuilding.editOperation.execute({ plot: this.plot, blocks });
			if (!response.success) {
				LogControl.instance.addLine(response.message, Colors.red);
				this.cancel();
			}

			for (const block of blocks) {
				BlockCreation.runImmediateFrom(block.instance, this.blockList);
			}

			return response.success;
		}

		/** Moves each block's mirror twins to the same reflections of where the block went */
		private twinUpdates(update: readonly ClientBuildingTypes.EditBlockInfo[]): ClientBuildingTypes.EditBlockInfo[] {
			const mode = this.mirrorMode;
			const center = this.plot.instance.BuildingArea.GetPivot();
			const bySource = new Map(update.map((u) => [u.instance, u] as const));

			const result: ClientBuildingTypes.EditBlockInfo[] = [];
			for (const twin of this.twins) {
				const source = bySource.get(twin.source);
				if (!source) {
					result.push({
						instance: twin.block,
						origPosition: twin.origPosition,
						newPosition: twin.origPosition,
					});
					continue;
				}

				const reflection = BuildingManager.getMirroredBlockCombinations(
					center,
					{
						id: BlockManager.manager.id.get(source.instance),
						pos: source.newPosition ?? source.origPosition,
						scale:
							source.newScale ??
							source.origScale ??
							BlockManager.manager.scale.get(source.instance) ??
							Vector3.one,
					},
					mode,
					this.blockList,
				)[twin.combination];

				result.push({
					instance: twin.block,
					origPosition: twin.origPosition,
					newPosition: reflection.pos,
					origScale: source.newScale && twin.origScale,
					newScale: source.newScale && reflection.scale,
				});
			}

			return result;
		}

		deselected() {
			this.submit(false);
		}
		cancel() {
			this.submitted = true;
			this.editor.cancel();
			SharedBuilding.movePreviews(
				this.twinPreviews,
				this.twins.map((twin) => twin.origPosition),
				this.twins.map((twin) => twin.origScale),
			);
		}
	}

	@injectable
	export class Paste extends Component {
		private readonly blocksRequests;
		private readonly blocks;
		private readonly editor;
		private submitted = false;

		constructor(
			private readonly tool: EditTool,
			private readonly plot: SharedPlot,
			selected: readonly BlockModel[],
			@inject private readonly blockList: BlockList,
			@inject keybinds: Keybinds,
			@inject private readonly clientBuilding: ClientBuilding,
			@inject di: DIContainer,
		) {
			super();

			const ghostParent = Element.create(
				"Model",
				{ Parent: Workspace },
				{ highlight: BlockGhoster.createHighlight({ FillColor: Colors.blue }) },
			);
			this.onDestroy(() => task.delay(0.1, () => ghostParent.Destroy()));

			const blocks = reGenerateUuids(plot, tool.copied.get());
			this.blocksRequests = blocks;
			this.blocks = blocks.map((block) => {
				const b = blockList.blocks[block.id]!.model.Clone();
				BlockManager.manager.id.set(b, block.id);
				BlockManager.manager.uuid.set(b, block.uuid);
				BlockManager.manager.scale.set(b, block.scale);
				b.PivotTo(block.location);
				SharedBuilding.scale(b, blockList.blocks[block.id]!.model, block.scale);

				PartUtils.ghostModel(b, Colors.blue);
				b.Parent = ghostParent;

				return b;
			});

			const commitAction = this.parent(
				new Action(() => {
					this.submit();
					this.destroy();
				}),
			);
			commitAction.initKeybind(keybinds.fromDefinition(editKeybinds.paste));

			this.editor = this.parent(
				di.resolveForeignClass(BlockEditor, [this.blocks, "move", plot.boundingBox, tool.mode.editMode]),
			);
			this.editor.initializeGrids({
				moveGrid: tool.mode.moveGrid,
				rotateGrid: tool.mode.rotateGrid,
				scaleGrid: tool.mode.moveGrid,
			});

			const mirrorer = this.parent(di.resolveForeignClass(BlockMirrorer));
			let revision: number | undefined;
			let mirrorMode: MirrorMode | undefined;
			this.event.subscribe(RunService.PreRender, () => {
				if (revision === this.editor.getRevision() && mirrorMode === tool.mirrorMode.get()) return;
				revision = this.editor.getRevision();
				mirrorMode = tool.mirrorMode.get();

				mirrorer.blocks.set(
					this.editor.getUpdate().map(({ instance, newScale }) => ({
						id: BlockManager.manager.id.get(instance),
						model: instance,
						scale: newScale,
					})),
				);
				mirrorer.updatePositions(plot.instance, mirrorMode);
			});

			this.event.subscribe(this.editor.completed, (state) => {
				if (state === "cancelled") {
					this.cancel();
					this.destroy();
					return;
				}

				this.submit();
				this.destroy();
			});
			this.onDestroy(() => this.submit());
		}

		private submit() {
			if (this.submitted) return;
			this.submitted = true;

			if (this.editor.errors.size() > 0) {
				for (const err of this.editor.errors.get()) {
					LogControl.instance.addLine(err, Colors.red);
				}

				this.cancel();
				return;
			}

			const update = this.editor.getUpdate();

			const updateMap = update.mapToMap((u) => $tuple(BlockManager.manager.uuid.get(u.instance), u));

			const pasted = this.blocksRequests.map((b) => ({
				...b,
				location: updateMap.get(b.uuid)?.newPosition ?? b.location,
				scale: updateMap.get(b.uuid)?.newScale ?? b.scale,
			}));
			const response = this.clientBuilding.placeOperation.execute({
				plot: this.plot,
				blocks: [...pasted, ...this.mirrorCopies(pasted)],
			});
			if (!response.success) {
				LogControl.instance.addLine(response.message, Colors.red);
				this.cancel();
			} else {
				if (this.tool.isEnabled()) {
					const pastedUuids = new Set(pasted.map((b) => b.uuid));
					this.tool.selected.setRange(
						response.models.filter((m) => pastedUuids.has(BlockManager.manager.uuid.get(m))),
					);
				}
			}

			return response.success;
		}

		/**
		 * The pasted blocks reflected across each combination of the enabled planes, each reflection with its own uuids
		 * and wired among itself; a reflection landing on a block already being placed there is left out
		 */
		private mirrorCopies(pasted: readonly PlaceBlockRequestWithUuid[]): PlaceBlockRequestWithUuid[] {
			const mode = this.tool.mirrorMode.get();
			if (mode.x === undefined && mode.y === undefined && mode.z === undefined) return [];

			const center = this.plot.instance.BuildingArea.GetPivot();
			const key = (b: PlaceBlockRequest) => `${b.id} ${VectorUtils.roundVector3To(b.location.Position, 0.001)}`;
			const taken = new Set(pasted.map(key));
			const reflections = pasted.map((b) =>
				BuildingManager.getMirroredBlockCombinations(
					center,
					{ id: b.id, pos: b.location, scale: b.scale ?? Vector3.one, customData: b.customData },
					mode,
					this.blockList,
				),
			);

			const result: PlaceBlockRequestWithUuid[] = [];
			const combinations = reflections[0]?.size() ?? 0;
			for (let combination = 0; combination < combinations; combination++) {
				const copies = pasted
					.map((b, i) => {
						const reflection = reflections[i][combination];
						return {
							...b,
							id: reflection.id,
							location: reflection.pos,
							scale: reflection.scale,
							customData: reflection.customData,
						};
					})
					.filter((b) => !taken.has(key(b)));

				for (const copy of reGenerateUuids(this.plot, copies)) {
					taken.add(key(copy));
					result.push(copy);
				}
			}

			return result;
		}

		deselected() {
			this.submit();
		}
		cancel() {
			this.submitted = true;
			this.editor.cancel();
			for (const block of this.blocks) {
				block.Destroy();
			}
		}
	}

	@injectable
	export class Paint extends Component {
		private static readonly material = new ObservableValue<GameMaterialId>(GameMaterials.plastic);
		private static readonly color = new ObservableValue<Color4>({ color: new Color3(1, 1, 1), alpha: 1 });
		private readonly origData: ReadonlyMap<BlockModel, ClientBuildingTypes.BlockPaint>;
		private canceled = false;

		constructor(
			tool: EditTool,
			plot: SharedPlot,
			blocks: readonly BlockModel[],
			@inject mainScreen: MainScreenLayout,
			@inject private readonly clientBuilding: ClientBuilding,
			@inject private readonly blockList: BlockList,
			@inject keybinds: Keybinds,
		) {
			super();

			this.origData = new ReadonlyMap(
				blocks.map(
					(b) =>
						[
							b,
							{
								material: BlockManager.manager.material.get(b),
								color: BlockManager.manager.color.get(b),
								unpainted: BlockManager.manager.unpainted.get(b),
							},
						] as const,
				),
			);

			const confirm = this.parent(new Action(() => this.destroy()));
			const cancel = this.parent(
				new Action(() => {
					this.cancel();
					this.destroy();
				}),
			);
			confirm.initKeybind(keybinds.fromDefinition(editKeybinds.finish));
			cancel.initKeybind(keybinds.fromDefinition(editKeybinds.cancel));

			const confirmLayer = this.parentGui(mainScreen.bottom.push());
			confirmLayer.addButton("Confirm", undefined, "buttonPositive").subscribeToAction(confirm);
			confirmLayer.addButton("Cancel", undefined, "buttonNegative").subscribeToAction(cancel);

			const layer = this.parentGui(mainScreen.bottom.push());
			const materialColorEditor = layer.parent(MaterialColorEditControl.autoCreate(true));
			materialColorEditor.autoSubscribe(Paint.material, Paint.color);

			this.event.subscribeObservable(
				Paint.material,
				(material) => {
					for (const block of blocks) {
						SharedBuilding.paint([block], undefined, material);
					}
				},
				true,
			);
			this.event.subscribeObservable(
				Paint.color,
				(color) => {
					for (const block of blocks) {
						SharedBuilding.paint([block], color, undefined);
					}
				},
				true,
			);

			this.onDestroy(() => {
				if (this.canceled) return;

				const response = this.clientBuilding.paintOperation.execute({
					plot,
					blocks,
					material: Paint.material.get(),
					color: Paint.color.get(),
					original: this.origData,
				});
				if (!response.success) {
					LogControl.instance.addLine(response.message, Colors.red);
					this.cancel();
				}

				return response.success;
			});
		}

		cancel() {
			this.canceled = true;

			for (const [block, { material, color, unpainted }] of this.origData) {
				const info = unpainted ? this.blockList.blocks[BlockManager.manager.id.get(block)] : undefined;
				if (info) SharedBuilding.unpaint(block, info.model);
				else SharedBuilding.paint([block], color, material);
			}
		}
	}

	@injectable
	export class Collide extends Component {
		private readonly origData: ReadonlyMap<BlockModel, boolean>;
		private canceled = false;

		constructor(
			tool: EditTool,
			plot: SharedPlot,
			blocks: readonly BlockModel[],
			@inject mainScreen: MainScreenLayout,
			@inject private readonly clientBuilding: ClientBuilding,
			@inject theme: Theme,
			@inject keybinds: Keybinds,
		) {
			super();

			this.origData = blocks.mapToMap((b) => $tuple(b, BlockManager.manager.collidable.get(b) ?? true));

			const confirm = this.parent(new Action(() => this.destroy()));
			const cancel = this.parent(
				new Action(() => {
					this.cancel();
					this.destroy();
				}),
			);
			confirm.initKeybind(keybinds.fromDefinition(editKeybinds.finish));
			cancel.initKeybind(keybinds.fromDefinition(editKeybinds.cancel));

			const confirmLayer = this.parentGui(mainScreen.bottom.push());
			confirmLayer.addButton("Confirm", undefined, "buttonPositive").subscribeToAction(confirm);
			confirmLayer.addButton("Cancel", undefined, "buttonNegative").subscribeToAction(cancel);

			const collidable = new ObservableValue(true);

			const layer = this.parentGui(mainScreen.bottom.push());
			const btn = layer
				.addButton("Collision", undefined, "buttonPositive") //
				.addButtonAction(() => collidable.toggle());
			collidable.subscribe((e) => btn.themeButton(theme, e ? "buttonPositive" : "buttonNegative"));

			this.event.subscribeObservable(
				collidable,
				(collidable) => {
					for (const block of blocks) {
						SharedBuilding.recollide(block, collidable);
					}
				},
				true,
			);

			this.onDestroy(() => {
				if (this.canceled) return;

				const response = this.clientBuilding.recollideOperation.execute({
					plot,
					datas: blocks.map((b): ClientBuildingTypes.RecollideArgs["datas"][number] => ({
						uuid: BlockManager.manager.uuid.get(b),
						enabled: collidable.get(),
					})),
				});
				if (!response.success) {
					LogControl.instance.addLine(response.message, Colors.red);
					this.cancel();
				}

				return response.success;
			});
		}

		cancel() {
			this.canceled = true;

			for (const [block, collidable] of this.origData) {
				SharedBuilding.recollide(block, collidable);
			}
		}
	}
}

export type EditToolMode = "Move" | "Drag" | "Paste" | "Scale" | "Rotate" | "Paint";
export type EditToolButtons = EditToolMode | "Copy" | "Delete" | "MirrorX" | "MirrorY" | "MirrorZ";

const editKeybinds = {
	...BlockEditor.keybinds,
	delete: Keybinds.registerDefinition("edit_delete", ["Edit tool", "Delete"], [["T"]]),
	paint: Keybinds.registerDefinition("edit_paint", ["Edit tool", "Paint"], [["G"]]),
	copy: Keybinds.registerDefinition("edit_copy", ["Edit tool", "Copy"], [["C"]]),
	paste: Keybinds.registerDefinition("edit_paste", ["Edit tool", "Paste"], [["V"]]),
	// I is the core camera zoom-in key; bind above it so mirror-X wins while the edit tool is active.
	// The sink is released when the tool disables (e.g. entering ride mode), so I falls back to camera zoom.
	mirrorX: Keybinds.registerDefinition(
		"edit_mirrorX",
		["Edit tool", "Mirror X"],
		[["I"]],
		Enum.ContextActionPriority.High.Value,
	),
	mirrorY: Keybinds.registerDefinition("edit_mirrorY", ["Edit tool", "Mirror Y"], [["K"]]),
	mirrorZ: Keybinds.registerDefinition("edit_mirrorZ", ["Edit tool", "Mirror Z"], [["M"]]),
	recollide: Keybinds.registerDefinition("edit_recollide", ["Edit tool", "Collision"], []),
	selectAll: Keybinds.registerDefinition("edit_selectAll", ["Edit tool", "Select all"], []),
	deselectAll: Keybinds.registerDefinition("edit_deselectAll", ["Edit tool", "Deselect all"], []),
	select: Keybinds.registerDefinition("edit_select", ["Edit tool", "Equip"], []),
} as const;

@injectable
export class EditTool extends ToolBase {
	readonly enabledModes = new ComponentDisabler<EditToolButtons>();

	readonly selected = new ObservableCollectionSet<BlockModel>();
	readonly copied = new ObservableValue<readonly PlaceBlockRequestWithUuid[]>([]);
	private readonly controller = this.parent(
		new ComponentChild<Component & { cancel(): void } & ({} | { deselected(): void })>(true),
	);

	constructor(
		@inject readonly mode: BuildingMode,
		@inject private readonly blockList: BlockList,
		@inject keybinds: Keybinds,
		@inject private readonly actionController: ActionController,
		@inject mainScreen: MainScreenLayout,
		@inject private readonly clientBuilding: ClientBuilding,
		@inject private readonly di: DIContainer,
	) {
		super(mode);

		this.parent(di.resolveForeignClass(SelectedBlocksHighlighter, [this.selected]));
		const selector = this.parent(
			new MultiBlockHighlightedSelector(this.targetPlot, this.selected, undefined, keybinds),
		);
		this.controller.childSet.Connect((child) => selector.setEnabled(!child));
		this.onDisable(() => this.selected.clear());
		// undo and redo delete selected blocks without going through this tool
		const removals = new EventHandler();
		this.onDestroy(() => removals.unsubscribeAll());
		this.event.subscribeObservable(
			this.targetPlot,
			(plot) => {
				removals.unsubscribeAll();
				removals.subscribe(plot.instance.WaitForChild("Blocks").ChildRemoved, (child) =>
					this.selected.remove(child as BlockModel),
				);
			},
			true,
		);

		const startEdit = (mode: "move" | "drag" | "rotate" | "scale") => {
			this.controller.set(
				di.resolveForeignClass(Controllers.Edit, [this, this.targetPlot.get(), [...this.selected.get()], mode]),
			);
		};

		const actions = {
			move: this.parent(new Action(() => startEdit("move"))),
			drag: this.parent(new Action(() => startEdit("drag"))),
			rotate: this.parent(new Action(() => startEdit("rotate"))),
			scale: this.parent(new Action(() => startEdit("scale"))),

			copy: this.parent(new Action(() => this.copySelectedBlocks())),
			paste: this.parent(new Action(() => this.paste())),
			paint: this.parent(new Action(() => this.paint())),
			delete: this.parent(new Action(() => this.deleteSelectedBlocks())),
			recollide: this.parent(new Action(() => this.recollide())),

			mirrorX: this.parent(new Action(() => this.mirrorSelectedBlocks("x"))),
			mirrorY: this.parent(new Action(() => this.mirrorSelectedBlocks("y"))),
			mirrorZ: this.parent(new Action(() => this.mirrorSelectedBlocks("z"))),
		} as const;

		for (const [k, action] of pairs(actions)) {
			if (k in editKeybinds) {
				action.initKeybind(keybinds.fromDefinition(editKeybinds[k as never]));
			}
		}

		const someBlocksSelected = this.selected.createBased((blocks) => blocks.size() !== 0);
		const hasCopiedBlocks = this.copied.createBased((blocks) => blocks.size() !== 0);
		const noControler = new ObservableValue(true);
		this.controller.childSet.Connect((child) => noControler.set(!child));

		actions.move.subCanExecuteFrom({ noControler, someBlocksSelected });
		actions.drag.subCanExecuteFrom({ noControler, someBlocksSelected });
		actions.rotate.subCanExecuteFrom({ noControler, someBlocksSelected });
		actions.scale.subCanExecuteFrom({ noControler, someBlocksSelected });

		actions.copy.subCanExecuteFrom({ noControler, someBlocksSelected });
		actions.paste.subCanExecuteFrom({ noControler, hasCopiedBlocks });
		actions.paint.subCanExecuteFrom({ noControler, someBlocksSelected });
		actions.delete.subCanExecuteFrom({ noControler, someBlocksSelected });
		actions.recollide.subCanExecuteFrom({ noControler, someBlocksSelected });

		actions.mirrorX.subCanExecuteFrom({ noControler, someBlocksSelected });
		actions.mirrorY.subCanExecuteFrom({ noControler, someBlocksSelected });
		actions.mirrorZ.subCanExecuteFrom({ noControler, someBlocksSelected });

		{
			const selectAll = this.parent(
				new Action(() =>
					this.selected.setRange(
						this.targetPlot
							.get()
							.getBlocks()
							.filter((block) => !isOutOfReach(block)),
					),
				),
			);
			const deselectAll = this.parent(new Action(() => this.selected.clear()));
			selectAll.initKeybind(keybinds.fromDefinition(editKeybinds.selectAll));
			deselectAll.initKeybind(keybinds.fromDefinition(editKeybinds.deselectAll));

			this.parentGui(mainScreen.right.push("SELECT ALL")).subscribeToAction(selectAll);
			this.parentGui(mainScreen.right.push("DESELECT ALL")).subscribeToAction(deselectAll);
		}

		{
			const layer = this.parentGui(mainScreen.bottom.push());
			noControler.subscribe((nc) => layer.setVisibleAndEnabled(nc));

			layer.addButton("paint", "15895846447").subscribeToAction(actions.paint);
			layer.addButton("copy", "18369509575").subscribeToAction(actions.copy);
			layer.addButton("paste", "18369509575").subscribeToAction(actions.paste);
			layer.addButton("delete", "12539349041", "buttonNegative").subscribeToAction(actions.delete);
			layer.addButton("collider", "131288038500406").subscribeToAction(actions.recollide);
		}

		{
			const layer = this.parentGui(mainScreen.bottom.push());
			noControler.subscribe((nc) => layer.setVisibleAndEnabled(nc));

			layer
				.addButton("move", "18369400240")
				.initializeSimpleTransform("BackgroundColor3")
				.subscribeToAction(actions.move);
			layer
				.addButton("drag", "18369400240")
				.initializeSimpleTransform("BackgroundColor3")
				.subscribeToAction(actions.drag);
			layer
				.addButton("rotate", "18369417777")
				.initializeSimpleTransform("BackgroundColor3")
				.subscribeToAction(actions.rotate);
			layer
				.addButton("scale", "89349384867990")
				.initializeSimpleTransform("BackgroundColor3")
				.subscribeToAction(actions.scale);
		}

		{
			const layer = this.parentGui(mainScreen.top.push());
			noControler.subscribe((nc) => layer.setVisibleAndEnabled(nc));

			layer
				.addButton("mirror X", { kind: "bottom", text: "MIRROR X", iconId: 16686412951 })
				.subscribeToAction(actions.mirrorX);
			layer
				.addButton("mirror Y", { kind: "bottom", text: "MIRROR Y", iconId: 16686412951 })
				.subscribeToAction(actions.mirrorY);
			layer
				.addButton("mirror Z", { kind: "bottom", text: "MIRROR Z", iconId: 16686412951 })
				.subscribeToAction(actions.mirrorZ);
		}

		this.controller.childSet.Connect((child) => {
			actionController.undoAction.canExecute.and("editTool_modeSelected", !child);
			actionController.redoAction.canExecute.and("editTool_modeSelected", !child);
		});
	}

	private paste() {
		this.controller.set(
			this.di.resolveForeignClass(Controllers.Paste, [this, this.targetPlot.get(), [...this.selected.get()]]),
		);
	}
	private paint() {
		this.controller.set(
			this.di.resolveForeignClass(Controllers.Paint, [this, this.targetPlot.get(), [...this.selected.get()]]),
		);
	}
	private recollide() {
		this.controller.set(
			this.di.resolveForeignClass(Controllers.Collide, [this, this.targetPlot.get(), [...this.selected.get()]]),
		);
	}
	private copySelectedBlocks() {
		this.copied.set(placeToBlocksRequests([...this.selected.get()]));
	}
	private deleteSelectedBlocks() {
		const selected = [...this.selected.get()];
		this.selected.setRange([]);

		const plot = this.targetPlot.get();
		const blocks = BuildingManager.withMirrorTwins(
			plot,
			selected,
			this.mirrorMode.get(),
			this.blockList,
			(b) => !isOutOfReach(b),
		);
		this.clientBuilding.deleteOperation.execute({ plot, blocks });
	}
	mirrorSelectedBlocks(axis: "x" | "y" | "z") {
		const selected = [...this.selected.get()];
		this.selected.setRange([]);

		const center = BB.fromModels(
			selected,
			this.mode.editMode.get() === "local" ? undefined : this.targetPlot.get().plotDirection,
		).center;
		const mirrored = selected.map((s): PlaceBlockRequest => {
			const mirrored = BuildingManager.getMirroredBlocks(
				center,
				{
					id: BlockManager.manager.id.get(s),
					pos: s.GetPivot(),
					scale: BlockManager.manager.scale.get(s) ?? Vector3.one,
					customData: BlockManager.manager.customData.get(s),
				},
				{
					x: axis === "x" ? 0 : undefined,
					y: axis === "y" ? 0 : undefined,
					z: axis === "z" ? 0 : undefined,
				},
				this.blockList,
				false,
			);

			return {
				...placeToBlockRequest(s),
				location: mirrored[0].pos,
				id: mirrored[0].id,
				scale: mirrored[0].scale,
				customData: mirrored[0].customData,
			};
		});

		// The flipped blocks come back with the same uuids and configs, which keeps the wires into them. Wires out of
		// them into the rest of the build live on the other blocks, which the delete un-wires, so they are redone.
		const plot = this.targetPlot.get();
		const selectedUuids = new Set(selected.map((b) => BlockManager.manager.uuid.get(b)));
		const outgoing: {
			readonly inputBlock: BlockUuid;
			readonly inputConnection: BlockConnectionName;
			readonly outputBlock: BlockUuid;
			readonly outputConnection: BlockConnectionName;
		}[] = [];
		for (const [uuid, wires] of SharedBuilding.getBlocksConnectedByLogicToMulti(
			plot.getBlockDatas(),
			selectedUuids,
		)) {
			for (const [other, inputConnection, wire] of wires) {
				if (selectedUuids.has(other.uuid)) continue;
				outgoing.push({
					inputBlock: other.uuid,
					inputConnection,
					outputBlock: uuid,
					outputConnection: wire.connectionName,
				});
			}
		}

		this.actionController.combine("Mirroring blocks", () => {
			const deleted = this.clientBuilding.deleteOperation.execute({ plot, blocks: selected });
			if (!deleted.success) return;

			task.wait();
			const placed = this.clientBuilding.placeOperation.execute({ plot, blocks: mirrored });
			if (!placed.success) return;

			for (const wire of outgoing) {
				// either end can be gone by now: these requests yield, and an undo can run meanwhile
				const inputBlock = plot.tryGetBlock(wire.inputBlock);
				const outputBlock = plot.tryGetBlock(wire.outputBlock);
				if (!inputBlock || !outputBlock) continue;

				this.clientBuilding.logicConnectOperation.execute({
					plot,
					inputBlock,
					inputConnection: wire.inputConnection,
					outputBlock,
					outputConnection: wire.outputConnection,
				});
			}
		});
	}

	supportsMirror() {
		return true;
	}

	getDisplayName(): string {
		return "Editing";
	}
	getSelectKeybind(): KeybindDefinition {
		return editKeybinds.select;
	}

	getImageID(): string {
		return "rbxassetid://12539306575";
	}
}
