import { Players, Workspace } from "@rbxts/services";
import { ClientTelemetry } from "client/ClientTelemetry";
import { LoadingController } from "client/controller/LoadingController";
import { MirrorVisualizer } from "client/controller/MirrorVisualizer";
import { plotRaycastParams } from "client/CursorService";
import { Freecam } from "client/Freecam";
import { MirrorEditorControl } from "client/gui/buildmode/MirrorEditorControl";
import { SavePopup } from "client/gui/popup/SavePopup";
import { SpawnMapPopup } from "client/gui/popup/SpawnMapPopup";
import { Scene } from "client/gui/Scene";
import { LogControl } from "client/gui/static/LogControl";
import { UpdateLogsPopup } from "client/gui/UpdateLogGui";
import { ActionController } from "client/modes/build/ActionController";
import { BlockGroupsController } from "client/modes/build/BlockGroupsController";
import { CenterOfMassController } from "client/modes/build/CenterOfMassController";
import { ClientBuilding } from "client/modes/build/ClientBuilding";
import { ClientBuildingValidationController } from "client/modes/build/ClientBuildingValidationController";
import { GridController } from "client/modes/build/GridController";
import { WeldVisualizerController } from "client/modes/build/WeldVisualizer";
import { PlayMode } from "client/modes/PlayMode";
import { requestMode } from "client/modes/PlayModeRequest";
import { RideMode } from "client/modes/ride/RideMode";
import { BuildTool } from "client/tools/BuildTool";
import { ConfigTool } from "client/tools/ConfigTool";
import { DeleteTool } from "client/tools/DeleteTool";
import { EditTool } from "client/tools/EditTool";
import { GroupTool } from "client/tools/GroupTool";
import { PaintTool } from "client/tools/PaintTool";
import { ShapeTool } from "client/tools/ShapeTool";
import { WeldTool } from "client/tools/WeldTool";
import { WireTool } from "client/tools/WireTool";
import { Action } from "engine/client/Action";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { Keybinds } from "engine/client/Keybinds";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { Element } from "engine/shared/Element";
import { EventHandler } from "engine/shared/event/EventHandler";
import { NumberObservableValue } from "engine/shared/event/NumberObservableValue";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { Objects } from "engine/shared/fixes/Objects";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockConfigStore } from "shared/building/BlockConfigStore";
import { BlockManager } from "shared/building/BlockManager";
import { SharedPlot } from "shared/building/SharedPlot";
import { SharedPlots } from "shared/building/SharedPlots";
import { Colors } from "shared/Colors";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { PerspectiveService } from "shared/PerspectiveService";
import { SharedRagdoll } from "shared/SharedRagdoll";
import { CUSTOM_SPAWN, getSpawnPosition, spawnRefusal } from "shared/SpawnPositions";
import { TerrainDataInfo } from "shared/TerrainDataInfo";
import type { MirrorEditorControlDefinition } from "client/gui/buildmode/MirrorEditorControl";
import type { MainScreenLayout } from "client/gui/MainScreenLayout";
import type { CustomSpawn } from "client/gui/popup/SpawnMapPopup";
import type { PopupController } from "client/gui/PopupController";
import type { WindowPositionController } from "client/gui/WindowPositions";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { Theme } from "client/Theme";
import type { ToolBase } from "client/tools/ToolBase";
import type { defaultToolOrder, ToolController } from "client/tools/ToolController";
import type { KeybindDefinition } from "engine/client/Keybinds";
import type { BB } from "engine/shared/fixes/BB";
import type { SpawnPosition, SpawnPositionDefinition, SpawnSpot } from "shared/SpawnPositions";

declare global {
	type MirrorMode = {
		readonly x?: number;
		readonly y?: number;
		readonly z?: number;
	};
}

const buildModeKeybinds = {
	save: Keybinds.registerDefinition("buildMode_save", ["Build mode", "Save"], []),
	run: Keybinds.registerDefinition("buildMode_run", ["Build mode", "Run"], []),
	runWithoutLogic: Keybinds.registerDefinition("buildMode_runWithoutLogic", ["Build mode", "Run without logic"], []),
	spawn: Keybinds.registerDefinition("buildMode_spawn", ["Build mode", "Choose spawn"], []),
	mirror: Keybinds.registerDefinition("buildMode_mirror", ["Build mode", "Mirror settings"], []),
	mirrorX: Keybinds.registerDefinition("buildMode_mirrorX", ["Build mode", "Toggle Mirror X"], []),
	mirrorY: Keybinds.registerDefinition("buildMode_mirrorY", ["Build mode", "Toggle Mirror Y"], []),
	mirrorZ: Keybinds.registerDefinition("buildMode_mirrorZ", ["Build mode", "Toggle Mirror Z"], []),
	teleportToPlot: Keybinds.registerDefinition("buildMode_teleportToPlot", ["Build mode", "Teleport to plot"], []),
} as const;

// height to place the HumanoidRootPart above a target so the character doesn't clip into it
const hrpHeightOffset = 3;

const Respawning = {
	/** Seconds to wait at most for the rebuilt blocks to reach this client */
	timeout: 5,
	/** Studs above the player from which the ground around them is looked for */
	headroom: 30,
	/** The longest ray the engine casts, in studs */
	rayLength: 15000,
	/** Above every mountain: where the ground under a place picked on the map is looked for from */
	overMap: GameDefinitions.HEIGHT_OFFSET + 10000,
	/** Rays along each side of the build's footprint, from the centre outwards */
	raysPerHalf: 2,
} as const;

/** Studs a spawn picked on the map keeps from every plot */
const customSpawnPlotMargin = 512;

const yawOf = (look: Vector3) => math.atan2(-look.X, -look.Z);

/** The height at which something `size` large, turned by `rotation`, stands on the highest ground or water under it */
const groundUnder = (at: Vector3, rotation: CFrame, size: Vector3, ignored: Instance[]): number => {
	const params = new RaycastParams();
	params.ExcludeInstances = ignored;
	params.RespectCanCollide = true;

	// under a bridge or in a tunnel, the ground is below the ceiling
	const ceiling = Workspace.Raycast(at, new Vector3(0, Respawning.headroom, 0), params);
	const from = ceiling ? ceiling.Position.Y - 0.1 : at.Y + Respawning.headroom;
	const down = new Vector3(0, -Respawning.rayLength, 0);
	const rays = Respawning.raysPerHalf;

	let ground: number | undefined;
	for (let x = -rays; x <= rays; x++) {
		for (let z = -rays; z <= rays; z++) {
			const offset = rotation.mul(new Vector3((x / rays / 2) * size.X, 0, (z / rays / 2) * size.Z));
			const hit = Workspace.Raycast(new Vector3(at.X + offset.X, from, at.Z + offset.Z), down, params);
			if (hit) ground = math.max(ground ?? -math.huge, hit.Position.Y);
		}
	}

	const water = TerrainDataInfo.waterLevel;
	if (at.Y > water && at.Y < water + Respawning.rayLength) ground = math.max(ground ?? water, water);
	return ground ?? at.Y;
};

// studs between the inner edges of the two rails, and across one
const railGauge = 5.75;
const railWidth = 1;

// Grid keybinds registered as rebindable definitions so a future keybinding UI can enumerate and remap them.
// Rotation's Alt combos bind above the bare-bracket size binds, so the combo wins the key and sinks before them.
const gridKeybindPriority = Enum.ContextActionPriority.Medium.Value;
const gridKeybinds = {
	sizeDown: Keybinds.registerDefinition(
		"build_grid_size_down",
		["Grid", "Decrease size"],
		[["LeftBracket"]],
		gridKeybindPriority,
	),
	sizeUp: Keybinds.registerDefinition(
		"build_grid_size_up",
		["Grid", "Increase size"],
		[["RightBracket"]],
		gridKeybindPriority,
	),
	rotationDown: Keybinds.registerDefinition(
		"build_grid_rotation_down",
		["Grid", "Decrease rotation"],
		[["LeftAlt", "LeftBracket"]],
		gridKeybindPriority + 100,
	),
	rotationUp: Keybinds.registerDefinition(
		"build_grid_rotation_up",
		["Grid", "Increase rotation"],
		[["LeftAlt", "RightBracket"]],
		gridKeybindPriority + 100,
	),
	toggleEditMode: Keybinds.registerDefinition(
		"build_grid_edit_mode",
		["Grid", "Toggle local/global"],
		[["LeftControl", "L"]],
		gridKeybindPriority + 100,
	),
	hold: Keybinds.registerDefinition("build_grid_hold_off", ["Grid", "Hold to turn off"], [["LeftControl"]]),
} as const;

@injectable
export class BuildingModeScene extends Scene {
	constructor(
		@inject readonly mode: BuildingMode,
		@inject mainScreen: MainScreenLayout,
		@inject theme: Theme,
		@inject windowPositions: WindowPositionController,
		@inject keybinds: Keybinds,
		@inject popupController: PopupController,
	) {
		super();

		const runWithoutLogic = this.parent(new Action(() => mode.runAction.execute(false)));
		runWithoutLogic.initKeybind(keybinds.fromDefinition(buildModeKeybinds.runWithoutLogic));

		this.parent(mainScreen.top.main.addButton("Save", { iconId: 15266766613 }))
			.themeButton(theme, "buttonNormal")
			.subscribeToAction(mode.openSavePopupAction)
			.subscribeVisibilityFrom({ main_enabled: this.enabledState });

		const runbtn = this.parent(
			mainScreen.top.main.addButton("Run", { text: "►", background: "accent", width: 200 }),
		)
			.themeButton(theme, "accent")
			.subscribeToAction(mode.runAction)
			.subscribeVisibilityFrom({ main_enabled: this.enabledState });

		{
			const ghost = {
				Anchored: true,
				CanCollide: false,
				CanQuery: false,
				CanTouch: false,
				CastShadow: false,
			} as const;
			// fixme: should be a Studio asset, the rails too
			const outline = Element.create(
				"Part",
				{ ...ghost, Transparency: 1 },
				{ Box: Element.create("SelectionBox", { Color3: Colors.red, LineThickness: 0.15 }) },
			);
			outline.Name = "SpawnOutline";
			outline.Box.Adornee = outline;

			const rails = [-1, 1].map((side) => ({
				side,
				part: Element.create("Part", {
					...ghost,
					Name: "Rail",
					Color: Colors.accent,
					Material: Enum.Material.SmoothPlastic,
				}),
			}));

			const updateOutline = () => {
				const position = getSpawnPosition(mode.spawnPosition.get());
				const size = position?.size;
				if (size) {
					const { origin, instance } = mode.targetPlot.get();
					const plotSize = instance.BuildingArea.Size;
					outline.Size = new Vector3(size.X, plotSize.Y, size.Z);
					// the area's top is level with the plot's floor
					outline.CFrame = origin.mul(new CFrame(0, plotSize.Y, 0));
					outline.Box.Visible = size.X < plotSize.X || size.Z < plotSize.Z;

					for (const { side, part } of rails) {
						part.Size = new Vector3(size.X, 0.1, railWidth);
						part.CFrame = outline.CFrame.mul(
							new CFrame(0, (part.Size.Y - plotSize.Y) / 2, (side * (railGauge + railWidth)) / 2),
						);
						part.Parent = position.onRails ? outline : undefined;
					}
				}
				outline.Parent = size && Workspace;
			};
			this.event.subscribeObservable(mode.spawnPosition, updateOutline, true);
			this.event.subscribeObservable(mode.targetPlot, updateOutline);
			this.onDisable(() => (outline.Parent = undefined));
			this.onDestroy(() => {
				outline.Destroy();
				for (const { part } of rails) part.Destroy();
			});

			let map: SpawnMapPopup | undefined;
			const close = () => {
				if (map && !map.isDestroying()) map.hideThenDestroy();
				map = undefined;
			};
			this.onDisable(close);

			const toggle = this.parent(
				new Action(() => {
					if (map && !map.isDestroying() && map.isEnabled()) return close();

					map = new SpawnMapPopup(
						mode.spawnPosition,
						mode.targetPlot.get().origin.Position,
						mode.runAction,
						mode.customSpawn,
						mode.spawnRefusalOf,
					);
					popupController.showPopup(map);
				}),
			);
			toggle.initKeybind(keybinds.fromDefinition(buildModeKeybinds.spawn));
			this.parent(mainScreen.top.main.addButton("Teleport", { iconId: 134399639839028, tooltip: "Choose spawn" }))
				.subscribeToAction(toggle)
				.subscribeVisibilityFrom({ main_enabled: this.enabledState });
		}

		{
			const eh = new EventHandler();
			this.onDisable(() => eh.unsubscribeAll());
			this.event.subscribe(runbtn.instance.MouseButton1Down, () => {
				let holding = true;

				eh.subscribe(runbtn.instance.MouseLeave, () => {
					holding = false;
					eh.unsubscribeAll();
				});
				eh.subscribe(runbtn.instance.MouseButton1Up, () => {
					holding = false;
					eh.unsubscribeAll();
				});

				task.delay(1, () => {
					if (!holding) return;
					mode.runAction.execute(false);
				});
			});
		}

		{
			const template = Interface.getInterface<{
				readonly Floating: GuiObject & {
					readonly Mirror: GuiObject & {
						readonly TextLabel: TextLabel;
						readonly Content: MirrorEditorControlDefinition;
					};
				};
			}>().Floating.Mirror;
			const gui = template.Clone();
			gui.Parent = template.Parent;
			gui.Visible = false;

			const contol = this.parent(new Control(gui));
			windowPositions.attach(contol.event, gui.TextLabel, gui, "Mirror");
			const editor = contol.parent(new MirrorEditorControl(gui.Content, mode.targetPlot.get()));
			this.event.subscribeObservable(mode.mirrorMode, (val) => editor.value.set(val), true);
			this.event.subscribe(editor.submitted, (val) => mode.mirrorMode.set(val));

			this.onDisable(() => contol.hide());
			this.event.subscribeObservable(contol.enabledState, (open) => mode.mirrorEditorOpen.set(open), true);

			const toggle = this.parent(new Action(() => contol.setVisibleAndEnabled(!contol.isInstanceVisible())));
			toggle.initKeybind(keybinds.fromDefinition(buildModeKeybinds.mirror));
			for (const [axis, definition] of [
				["x", buildModeKeybinds.mirrorX],
				["y", buildModeKeybinds.mirrorY],
				["z", buildModeKeybinds.mirrorZ],
			] as const) {
				const toggleAxis = this.parent(new Action(() => editor.toggleAxis(axis)));
				toggleAxis.initKeybind(keybinds.fromDefinition(definition));
			}
			this.parent(mainScreen.addTopRightButton("mirror", 16686412951))
				.subscribeToAction(toggle)
				.subscribeVisibilityFrom({ main_enabled: this.enabledState });
		}

		this.parent(mainScreen.top.main.addButton("TeleportToPlot", { iconId: 18886409314 }))
			.themeButton(theme, "buttonNormal")
			.subscribeToAction(mode.teleportToPlotAction)
			.subscribeVisibilityFrom({ main_enabled: this.enabledState });

		this.parent(mainScreen.top.main.addButton("Update Logs", { iconId: 87846110657364 })) //
			.subscribeToAction(mode.openUpdateLogsAction)
			.subscribeVisibilityFrom({ main_enabled: this.enabledState });
	}
}

export type EditMode = "global" | "local";
/** What the edit tool rotates a selection around: its bounding box's centre, the average of its blocks' positions, or a picked point */
export type RotatePivot = "rect" | "sphere" | "custom";

@injectable
export class BuildingMode extends PlayMode {
	readonly openSavePopupAction = this.parent(new Action());
	readonly openUpdateLogsAction = this.parent(new Action());

	readonly runAction = this.parent(
		new Action<[runLogic?: boolean]>((runLogic = true) => {
			this.startRide(runLogic, this.spawnPosition.get());
		}),
	);
	readonly canRespawn = new ObservableValue(true);
	private ranLogic = true;
	/** Set while a respawn passes through build mode, which then leaves the character where it is */
	private respawning = false;
	readonly teleportToPlotAction = this.parent(
		new Action(() => this.teleportToPlot(this.playerData.config.get().plot.autoPlotTeleportCenter)),
	);
	readonly spawnPosition = new ObservableValue<SpawnPosition>("plot");
	/** The place picked on the map as a spawn; its height is not used */
	readonly customSpawn: CustomSpawn = {
		get: () => {
			const { x, z, name, removed } = this.playerData.config.get().interface.customSpawn;
			if (x === undefined || z === undefined || removed) return;
			return { position: new Vector3(x, 0, z), name: name ?? "" };
		},
		trySet: (at) => {
			const plot = this.targetPlot.get();
			const bounds = plot.localBuildBounds();
			const spot = bounds && this.spotOnMap(plot, bounds, at);
			if (bounds && spot && !this.plotsAt(plot, spot, bounds, customSpawnPlotMargin).isEmpty()) return false;

			this.playerData.sendPlayerConfig({ interface: { customSpawn: { x: at.X, z: at.Z, removed: false } } });
			return true;
		},
		rename: (name) => this.playerData.sendPlayerConfig({ interface: { customSpawn: { name } } }),
		remove: () => this.playerData.sendPlayerConfig({ interface: { customSpawn: { name: "", removed: true } } }),
	};

	readonly spawnRefusalOf = (position: SpawnPositionDefinition | undefined) =>
		spawnRefusal(position, (id) => this.playerData.achievements.get()[id]?.completed === true);

	readonly mirrorMode = new ObservableValue<MirrorMode>({});
	readonly mirrorEditorOpen = new ObservableValue(false);
	readonly targetPlot;
	readonly mirrorVisualizer;
	readonly gridEnabled = new ObservableValue(true);
	readonly moveGrid = new NumberObservableValue<number>(1, 0, 256);
	readonly rotateGrid = new NumberObservableValue<number>(90, 0, 360);
	readonly shapeThickness = new NumberObservableValue<number>(0.5, 1e-3, 256);
	readonly editMode = new ObservableValue<EditMode>("global");
	readonly rotatePivot = new ObservableValue<RotatePivot>("rect");
	readonly customPivot = new ObservableValue<Vector3 | undefined>(undefined);
	readonly tools;
	readonly grid;

	private readonly actionController;
	readonly building;

	constructor(
		@inject plot: SharedPlot,
		@inject private readonly toolController: ToolController,
		@inject popupController: PopupController,
		@inject private readonly playerData: PlayerDataStorage,
		@inject private readonly blockList: BlockList,
		@inject keybinds: Keybinds,
		@inject di: DIContainer,
	) {
		super();

		this.openSavePopupAction.subscribe(() => popupController.showPopup(new SavePopup()));
		this.openUpdateLogsAction.subscribe(() => {
			ClientTelemetry.featureUsed("update_log");
			popupController.showPopup(new UpdateLogsPopup());
		});
		this.openSavePopupAction.initKeybind(keybinds.fromDefinition(buildModeKeybinds.save));
		this.runAction.initKeybind(keybinds.fromDefinition(buildModeKeybinds.run));
		this.teleportToPlotAction.initKeybind(keybinds.fromDefinition(buildModeKeybinds.teleportToPlot));
		this.openUpdateLogsAction.initKeybind(keybinds.fromDefinition(PlayMode.updateLogsKeybind));

		di = di.beginScope((di) => {
			di.registerSingletonValue(this);
			di.registerSingletonClass(ActionController);
			di.registerSingletonClass(CenterOfMassController);
			di.registerSingletonClass(WeldVisualizerController);
			di.registerSingletonClass(ClientBuilding);
			di.registerSingletonClass(ClientBuildingValidationController);
			di.registerSingletonClass(GridController).withArgs([
				this.moveGrid,
				this.rotateGrid,
				this.shapeThickness,
				this.editMode,
				this.rotatePivot,
				this.customPivot,
			]);

			di.registerSingletonClass(BuildTool);
			di.registerSingletonClass(EditTool);
			di.registerSingletonClass(DeleteTool);
			di.registerSingletonClass(ConfigTool);
			di.registerSingletonClass(PaintTool);
			di.registerSingletonClass(WireTool);
			di.registerSingletonClass(WeldTool);
			di.registerSingletonClass(ShapeTool);
			di.registerSingletonClass(GroupTool);
		});

		this.building = di.resolve<ClientBuilding>();
		this.parent(di.resolve<ClientBuildingValidationController>());

		const showMirrorPlanes = () =>
			this.mirrorVisualizer.setEnabled(
				this.mirrorEditorOpen.get() || (toolController.selectedTool.get()?.supportsMirror() ?? false),
			);
		this.event.subscribeObservable(toolController.selectedTool, showMirrorPlanes, true);
		this.event.subscribeObservable(this.mirrorEditorOpen, showMirrorPlanes);

		let mg = this.moveGrid.get();
		let rg = this.moveGrid.get();
		this.event.subscribeRegistration(() => {
			const hold = keybinds.fromDefinition(gridKeybinds.hold);
			return [
				hold.onDown(() => {
					this.gridEnabled.set(false);

					mg = this.moveGrid.get();
					this.moveGrid.set(0);

					rg = this.rotateGrid.get();
					this.rotateGrid.set(0);
					return "Pass";
				}),
				hold.onUp(() => {
					this.gridEnabled.set(true);
					this.moveGrid.set(mg);
					this.rotateGrid.set(rg);
					return "Pass";
				}),
			];
		});

		// [ / ] halve / double the grid size (same as the grid panel's -/+ buttons); Alt+[ / Alt+] step rotation.
		const bindGridStep = (def: KeybindDefinition, grid: ObservableValue<number>, factor: number) => {
			this.event.subscribeRegistration(() =>
				keybinds.fromDefinition(def).onDown(() => {
					grid.set(grid.get() * factor);
					return "Sink";
				}),
			);
		};
		bindGridStep(gridKeybinds.sizeDown, this.moveGrid, 0.5);
		bindGridStep(gridKeybinds.sizeUp, this.moveGrid, 2);
		bindGridStep(gridKeybinds.rotationDown, this.rotateGrid, 0.5);
		bindGridStep(gridKeybinds.rotationUp, this.rotateGrid, 2);

		this.event.subscribeRegistration(() =>
			keybinds.fromDefinition(gridKeybinds.toggleEditMode).onDown(() => {
				this.editMode.set(this.editMode.get() === "global" ? "local" : "global");
				return "Sink";
			}),
		);

		this.runAction.subCanExecuteFrom({
			notLoading: LoadingController.isNotLoading,
		});
		this.openSavePopupAction.subCanExecuteFrom({
			notLoading: LoadingController.isNotLoading,
		});

		this.targetPlot = new ObservableValue<SharedPlot>(plot);
		// replaced, not edited: the array read back from IncludeInstances is frozen
		this.targetPlot.subscribe((plot) => {
			plotRaycastParams.IncludeInstances = [plot.instance];
		}, true);
		this.mirrorVisualizer = this.parent(new MirrorVisualizer(this.targetPlot, this.mirrorMode));

		this.parent(di.resolveForeignClass(BuildingModeScene));

		this.actionController = this.parent(di.resolve<ActionController>());
		const sl = playerData.slotLoading.Connect(() => this.actionController.clearHistory());
		this.onDestroy(() => sl.Disconnect());

		this.event.subscribe(this.actionController.onUndo, () => {
			for (const block of plot.getBlocks()) {
				BlockCreation.runImmediateFrom(block, blockList);
			}
		});
		this.event.subscribe(this.actionController.onRedo, () => {
			for (const block of plot.getBlocks()) {
				BlockCreation.runImmediateFrom(block, blockList);
			}
		});

		const blocksFolder = plot.instance.WaitForChild("Blocks");
		const sl2 = blocksFolder.ChildAdded.Connect((child) => {
			if (!this.isEnabled()) return;
			if (!BlockManager.isBlockModel(child)) return;
			BlockCreation.runImmediateFrom(child, blockList);
		});
		// a block's config does not replicate with its model: it reaches this client later (the place or load reply, a
		// config edit), after the model already ran immediate without it
		this.event.subscribe(BlockConfigStore.changed, (folder, uuid) => {
			if (folder !== blocksFolder) return;

			if (uuid !== undefined) {
				const block = plot.tryGetBlock(uuid);
				if (block) BlockCreation.runImmediateFrom(block, blockList);
				return;
			}

			for (const block of plot.getBlocks()) {
				BlockCreation.runImmediateFrom(block, blockList);
			}
		});
		this.onDestroy(() => sl2.Disconnect());

		this.grid = this.parent(di.resolve<GridController>());
		this.parent(di.resolve<CenterOfMassController>());
		this.parent(di.resolve<WeldVisualizerController>());

		const tools = [
			["buildTool", di.resolve<BuildTool>()],
			["editTool", di.resolve<EditTool>()],
			["deleteTool", di.resolve<DeleteTool>()],
			["configTool", di.resolve<ConfigTool>()],
			["paintTool", di.resolve<PaintTool>()],
			["wireTool", di.resolve<WireTool>()],
			["weldTool", di.resolve<WeldTool>()],
			["polygonTool", di.resolve<ShapeTool>()],
			["groupTool", di.resolve<GroupTool>()],
		] as const satisfies readonly (readonly [(typeof defaultToolOrder)[number], ToolBase])[];
		for (const [, tool] of tools) {
			this.parentDestroyOnly(tool);
		}
		this.parent(di.resolveForeignClass(BlockGroupsController));

		const toolsArr: readonly ToolBase[] = tools.map((t) => t[1]);

		this.tools = Objects.fromEntries(tools);

		const keyOf = new Map<ToolBase, string>(tools.map(([key, tool]) => [tool, key]));
		/** The tools in a saved hotbar order; one the save doesn't name keeps its place after the named ones */
		const ordered = (saved = playerData.config.get().interface.toolOrder): ToolBase[] => {
			const rank = (tool: ToolBase) => {
				const at = saved.indexOf(keyOf.get(tool)!);
				return at === -1 ? saved.size() + toolsArr.indexOf(tool) : at;
			};
			return [...toolsArr].sort((a, b) => rank(a) < rank(b));
		};
		const isFull = (current: readonly ToolBase[]) =>
			current.size() === toolsArr.size() && current.all((tool) => keyOf.has(tool));

		this.onEnable(() => toolController.tools.add(...ordered()));
		this.onDisable(() => toolController.tools.remove(...toolsArr));

		// the hotbar reorders the tools; that order is saved, and a changed setting (a reset) reorders them back
		let applyingSaved = false;
		this.event.subscribeObservable(toolController.tools, (current) => {
			if (applyingSaved || !isFull(current) || current.sequenceEquals(ordered())) return;
			playerData.sendPlayerConfig({ interface: { toolOrder: current.map((tool) => keyOf.get(tool)!) } });
		});
		this.event.subscribeObservable(
			playerData.config.fReadonlyCreateBased((c) => c.interface.toolOrder),
			// the new order is the argument: during this notification, config.get() still returns the old one
			(saved) => {
				const current = toolController.tools.get();
				if (!isFull(current)) return;

				const order = ordered(saved);
				if (current.sequenceEquals(order)) return;

				applyingSaved = true;
				toolController.setOrder(order);
				applyingSaved = false;
			},
		);

		// this.onEnable(() => {
		// 	di.resolveForeignClass(TestTutorial2).enable();
		// });
	}

	getName(): PlayModes {
		return "build";
	}

	private startRide(runLogic: boolean, spawnPosition: SpawnPosition, spot?: SpawnSpot): boolean {
		if (Freecam.isFreecaming.get()) Freecam.toggle.execute();
		RideMode.runWithoutLogicThisTime = !runLogic;
		this.ranLogic = runLogic;

		const plot = this.targetPlot.get();
		const bounds = plot.localBuildBounds();
		const blocks = plot.getBlocks();
		const seat = blocks
			.find((b) => BlockManager.manager.id.get(b) === "vehicleseat")
			?.FindFirstChild("VehicleSeat") as VehicleSeat | undefined;
		plot.resting = bounds && {
			bounds,
			blocks: blocks.size(),
			seat: seat && {
				yaw: yawOf(seat.CFrame.LookVector),
				offset: plot.origin.PointToObjectSpace(seat.Position).sub(bounds.center.Position),
			},
		};

		if (!spot && bounds && spawnPosition === CUSTOM_SPAWN) {
			const at = this.customSpawn.get()?.position;
			spot = at && this.spotOnMap(plot, bounds, at);
			if (spot && !this.isClearOfPlots(plot, spot, bounds, customSpawnPlotMargin)) return false;
		}

		const direction = spot
			? CFrame.Angles(0, spot.turn, 0).mul(plot.plotDirection)
			: (getSpawnPosition(spawnPosition)?.pos ?? plot.plotDirection);
		plot.spawnTurn = direction.Rotation.mul(plot.plotDirection.Inverse());
		this.setCameraDirection(direction);
		return requestMode("ride", spawnPosition, spot);
	}

	private spotOnMap(plot: SharedPlot, bounds: BB, at: Vector3): SpawnSpot {
		const from = new Vector3(at.X, Respawning.overMap, at.Z);
		const ground = groundUnder(from, plot.plotDirection, bounds.originalSize, [plot.instance]);
		return { position: new Vector3(at.X, ground, at.Z), turn: 0 };
	}
	private plotsAt(plot: SharedPlot, spot: SpawnSpot, bounds: BB, margin?: number): SharedPlot[] {
		const origin = plot.originAt(spot, bounds);
		return SharedPlots.instance.overlapping(
			bounds.withCenter((center) => origin.mul(center)),
			margin,
		);
	}
	private isClearOfPlots(plot: SharedPlot, spot: SpawnSpot, bounds: BB, margin?: number): boolean {
		if (this.plotsAt(plot, spot, bounds, margin).isEmpty()) return true;

		LogControl.instance.addLine("Too close to a plot to spawn there", Colors.red);
		return false;
	}

	/** Puts the driver's seat, or the build's centre without one, at the player and facing the way they do */
	private spotHere(plot: SharedPlot, { bounds, seat }: NonNullable<SharedPlot["resting"]>): SpawnSpot | undefined {
		const root = LocalPlayer.rootPart.get();
		if (!root) return;

		const turn = seat ? yawOf(root.CFrame.LookVector) - seat.yaw : yawOf(plot.spawnTurn.LookVector);
		const rotation = CFrame.Angles(0, turn, 0).mul(plot.plotDirection);
		const characters = Players.GetPlayers().mapFiltered((p) => p.Character);
		const offset = seat ? rotation.mul(seat.offset) : Vector3.zero;
		const [x, z] = [root.Position.X - offset.X, root.Position.Z - offset.Z];
		const ground = groundUnder(new Vector3(x, root.Position.Y, z), rotation, bounds.originalSize, [
			plot.instance,
			...characters,
		]);
		return { position: new Vector3(x, ground, z), turn };
	}

	/**
	 * Restores the build in ride mode and starts it again, at the player or at the chosen spawn position. At the
	 * player's own plot, "here" is the plot; every other plot is refused
	 */
	respawn(here: boolean) {
		const plot = this.targetPlot.get();
		const resting = plot.resting;
		if (this.respawning || !resting) return;

		let spawnPosition = this.spawnPosition.get();
		let spot = here ? this.spotHere(plot, resting) : undefined;
		if (here) {
			if (!spot) return;

			const near = this.plotsAt(plot, spot, resting.bounds);
			if (near.any((p) => p.instance !== plot.instance)) {
				LogControl.instance.addLine("Too close to another plot to respawn here", Colors.red);
				return;
			}
			if (!near.isEmpty()) {
				spot = undefined;
				spawnPosition = "plot";
			}
		}

		this.respawning = true;
		try {
			if (!requestMode("build")) return;

			LoadingController.run("Respawning", () => this.waitForBlocks(plot, resting.blocks));
			if (!this.isEnabled()) return;

			if (!spot && spawnPosition === "plot") this.teleportToPlot(false);
			if (this.isEnabled() && !this.startRide(this.ranLogic, spawnPosition, spot)) this.returnToPlot(plot);
		} finally {
			this.respawning = false;
		}
	}
	private waitForBlocks(plot: SharedPlot, count: number) {
		const giveUpAt = os.clock() + Respawning.timeout;
		while (os.clock() < giveUpAt) {
			const blocks = plot.getBlocks();
			if (blocks.size() >= count && blocks.all((b) => b.PrimaryPart !== undefined)) return;
			task.wait();
		}
	}

	private setCameraDirection(direction: CFrame) {
		const [, yaw] = direction.ToOrientation();
		// read by the PlayerModule's VehicleCamera: the Improved camera's starting angle is a world one
		Workspace.SetAttribute("camera_direction", yaw);
	}

	/** @param offset From the center, when centered: x to the right and z backwards of the way the player faces */
	teleportToPlot(centered: boolean, offset = Vector3.zero) {
		const rootPart = LocalPlayer.rootPart.get();
		if (!rootPart) return;

		const humanoid = LocalPlayer.humanoid.get();
		if (!humanoid) return;

		if (SharedRagdoll.isPlayerRagdolling(humanoid)) SharedRagdoll.event.send(false);

		if (!PerspectiveService.detachLocalCharacter(humanoid, rootPart)) return;
		// ride mode can start while that waits
		if (!this.isEnabled()) return;

		const tplot = this.targetPlot.get();
		if (centered) {
			const params = new RaycastParams();
			params.IncludeInstances = [tplot.instance];

			const height = SharedPlot.heightLimit;
			const center = tplot
				.getCenter()
				.mul(CFrame.Angles(0, math.pi / 2, 0)) // 90 deg offset because plots are rotated
				.mul(new CFrame(offset));
			const hit = Workspace.Raycast(
				center.mul(new CFrame(0, height, 0)).Position,
				new Vector3(0, -height, 0),
				params,
			);
			const pos = new CFrame(hit?.Position ?? center.Position)
				.add(new Vector3(0, hrpHeightOffset, 0))
				.mul(center.Rotation);
			PerspectiveService.moveCharacter(rootPart, pos);
		} else {
			PerspectiveService.moveCharacter(rootPart, tplot.getSpawnCFrame());
		}
		PerspectiveService.stopCharacter(rootPart);
	}

	switchTutorialMode(tutorialMode: boolean): void {
		this.actionController.undoAction.canExecute.and("build_tutorialMode", !tutorialMode);
		this.actionController.redoAction.canExecute.and("build_tutorialMode", !tutorialMode);

		if (tutorialMode) {
			this.toolController.enabledTools.disableAll();
		} else {
			this.toolController.enabledTools.enableAll();
		}

		this.openSavePopupAction.canExecute.and("this_tutorialMode", !tutorialMode);
		this.runAction.canExecute.and("this_tutorialMode", !tutorialMode);
		this.canRespawn.set(!tutorialMode);
	}

	onSwitchToNext(mode: PlayModes | undefined) {}
	onSwitchFromPrev(prev: PlayModes | undefined) {
		const plot = this.targetPlot.get();
		this.setCameraDirection(plot.plotDirection);

		for (const block of plot.getBlocks()) {
			BlockCreation.runImmediateFrom(block, this.blockList);
		}

		if (prev === "ride") {
			RideMode.buildModeScheduler.execute(this.building, plot);
		}

		if (!prev) {
			// the first character can finish loading after build mode starts
			LocalPlayer.rootPart.waitOnceFor(
				(rootPart) => rootPart !== undefined,
				() =>
					task.delay(0.1, () => {
						// ignore if the player is already in ride mode
						if (!this.isEnabled()) return;
						this.teleportToPlot(this.playerData.config.get().plot.autoPlotTeleportCenter);
					}),
			);
		} else if (!this.respawning) {
			task.delay(0.1, () => this.returnToPlot(plot));
		}
	}
	private returnToPlot(plot: SharedPlot) {
		const rootPart = LocalPlayer.rootPart.get();
		if (!rootPart) return;

		const pos = plot.getSpawnPosition();
		if (
			!this.playerData.config.get().plot.autoPlotTeleport ||
			rootPart.Position.sub(pos).Magnitude < plot.instance.BuildingArea.ExtentsSize.X
		) {
			PerspectiveService.stopCharacter(rootPart);
			return;
		}

		this.teleportToPlot(this.playerData.config.get().plot.autoPlotTeleportCenter);
	}
}
