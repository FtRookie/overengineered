import { Workspace } from "@rbxts/services";
import { MultiBlockConfigControl } from "client/gui/BlockConfigControls";
import { ToggleControl } from "client/gui/controls/ToggleControl";
import { LogControl } from "client/gui/static/LogControl";
import { MultiBlockHighlightedSelector } from "client/tools/highlighters/MultiBlockHighlightedSelector";
import { SelectedBlocksHighlighter } from "client/tools/highlighters/SelectedBlocksHighlighter";
import { ToolBase } from "client/tools/ToolBase";
import { Action } from "engine/client/Action";
import { Control } from "engine/client/gui/Control";
import { InputController } from "engine/client/InputController";
import { Keybinds } from "engine/client/Keybinds";
import { Component } from "engine/shared/component/Component";
import { ComponentChild } from "engine/shared/component/ComponentChild";
import { EventHandler } from "engine/shared/event/EventHandler";
import { ObservableCollectionSet } from "engine/shared/event/ObservableCollection";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { JSON } from "engine/shared/fixes/Json";
import { Objects } from "engine/shared/fixes/Objects";
import { BlockConfig } from "shared/blockLogic/BlockConfig";
import { BlockWireManager } from "shared/blockLogic/BlockWireManager";
import { gearTeeth } from "shared/blocks/blocks/SpurGearBlock";
import { holeSizeForGear, maxHoleSize, minHoleSize } from "shared/blocks/blocks/SpurGearMeshes";
import { BlockManager } from "shared/building/BlockManager";
import { Colors } from "shared/Colors";
import { CustomRemotes } from "shared/Remotes";
import { AssetUtils } from "shared/utils/AssetUtils";
import { VectorUtils } from "shared/utils/VectorUtils";
import type { ToggleControlDefinition } from "client/gui/controls/ToggleControl";
import type { MainScreenLayout } from "client/gui/MainScreenLayout";
import type { ActionController } from "client/modes/build/ActionController";
import type { BuildingMode } from "client/modes/build/BuildingMode";
import type { ClientBuildingTypes } from "client/modes/build/ClientBuilding";
import type { ClientBuilding } from "client/modes/build/ClientBuilding";
import type { KeybindDefinition } from "engine/client/Keybinds";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { BlockLogicBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { LogicPreview } from "shared/blocks/Block";
import type { SharedPlot } from "shared/building/SharedPlot";

const selectKeybind = Keybinds.registerDefinition("config_select", ["Config tool", "Equip"], []);

type EnteredImage = {
	readonly key: string;
	readonly value: string | number;
	readonly blocks: BlockModel[];
};

namespace Scene {
	const configKeybinds = {
		copy: Keybinds.registerDefinition("config_copy", ["Config tool", "Copy"], [["C"]]),
		paste: Keybinds.registerDefinition("config_paste", ["Config tool", "Paste"], [["V"]]),
		reset: Keybinds.registerDefinition("config_reset", ["Config tool", "Reset"], [["R"]]),
		preview: Keybinds.registerDefinition("config_preview", ["Config tool", "Preview"], []),
	} as const;

	@injectable
	export class ConfigToolScene extends Component {
		readonly configContainer;
		private readonly configParent: ComponentChild<MultiBlockConfigControl>;
		private readonly copiedConfig = new ObservableValue<[BlockId, PlacedBlockConfig] | undefined>(undefined);

		constructor(
			@inject keybinds: Keybinds,
			@inject private readonly tool: ConfigTool,
			@inject private readonly blockList: BlockList,
			@inject private readonly di: DIContainer,
			@inject private readonly mainScreen: MainScreenLayout,
			@inject private readonly clientBuilding: ClientBuilding,
			@inject actionController: ActionController,
		) {
			super();

			type cc = GuiObject & {
				Content: GuiObject & {
					ScrollingFrame: ScrollingFrame;
					PreviewButton: GuiButton & { Toggle: ToggleControlDefinition };
				};
				Header: GuiObject & { Copy: GuiButton; Paste: GuiButton; Reset: GuiButton; Quantity: TextLabel };
			};
			this.configContainer = this.parentGui(this.mainScreen.registerLeft<cc>("Config"));
			this.configParent = this.configContainer.parent(new ComponentChild<MultiBlockConfigControl>(true));

			const copyAction = () => {
				const blockmodel = selected.get().first();
				if (!blockmodel) return;

				const id = BlockManager.manager.id.get(blockmodel)!;
				const block = this.blockList.blocks[id];
				if (!block) return undefined!;

				const defs = block.logic?.definition.input;
				if (!defs) return undefined!;

				this.copiedConfig.set([
					BlockManager.manager.id.get(blockmodel),
					BlockConfig.addDefaults(BlockManager.manager.config.get(blockmodel) as PlacedBlockConfig, defs),
				]);
			};

			const pasteAction = () => {
				const selected = this.tool.selected.get();
				if (selected.any((c) => BlockManager.manager.id.get(c) !== this.copiedConfig.get()![0]))
					$log(`Sending (${selected.size()}) block config values ${JSON.serialize(this.copiedConfig.get())}`);

				const response = this.clientBuilding.updateConfigOperation.execute({
					plot: this.tool.targetPlot.get(),
					configs: selected.map(
						(b) =>
							({
								block: b,
								cfg: this.copiedConfig.get()![1]!,
							}) satisfies ClientBuildingTypes.UpdateConfigArgs["configs"][number],
					),
				});
				if (!response.success) {
					LogControl.instance.addLine(response.message, Colors.red);
					this.updateConfigs([...selected]);
				}

				this.updateConfigs(this.tool.selected.getArr());
			};

			const resetAction = () => {
				const response = clientBuilding.resetConfigOperation.execute({
					plot: tool.targetPlot.get(),
					blocks: selected.getArr(),
				});

				if (!response.success) {
					LogControl.instance.addLine(response.message, Colors.red);
				}

				this.updateConfigs(selected.getArr());
			};

			const actions = {
				copy: this.parent(new Action(copyAction)),
				paste: this.parent(new Action(pasteAction)),
				reset: this.parent(new Action(resetAction)),
			} as const;

			for (const [k, action] of pairs(actions)) {
				if (k in configKeybinds) {
					action.initKeybind(keybinds.fromDefinition(configKeybinds[k as never]));
				}
			}

			const updateValidToPaste = () => {
				const copied = this.copiedConfig.get();
				const selectedBlock = tool.selected.get()?.first();

				actions.paste.canExecute.and(
					"validPaste",
					(copied && selectedBlock && copied[0] === BlockManager.manager.id.get(selectedBlock)) ?? false,
				);
			};
			this.copiedConfig.subscribe(updateValidToPaste);
			tool.selected.subscribe(updateValidToPaste);
			this.onEnable(updateValidToPaste);

			this.parent(new Control(this.configContainer.instance.Header.Copy)) //
				.subscribeToAction(actions.copy);

			this.parent(new Control(this.configContainer.instance.Header.Paste)) //
				.subscribeToAction(actions.paste);

			this.parent(new Control(this.configContainer.instance.Header.Reset)) //
				.subscribeToAction(actions.reset);

			const selected = tool.selected;
			this.event.subscribeCollection(selected, () => {
				this.updateConfigs(selected.getArr());
			});
			this.event.subscribe(actionController.onRedo, () => {
				this.updateConfigs(selected.getArr());
			});
			this.event.subscribe(actionController.onUndo, () => {
				this.updateConfigs(selected.getArr());
			});

			let previews: ReturnType<LogicPreview>[] = [];
			const destroyPreviews = () => {
				for (const preview of previews) preview.destroy();
				previews = [];
			};
			const updatePreviews = () => {
				for (const preview of previews) preview.update();
			};
			this.onDisable(destroyPreviews);

			const previewToggle = this.parent(
				new ToggleControl(this.configContainer.instance.Content.PreviewButton.Toggle),
			);
			previewToggle.value.subscribe((enabled) => {
				destroyPreviews();
				if (!enabled) return;

				for (const block of selected.get()) {
					const preview = blockList.blocks[BlockManager.manager.id.get(block)]?.logic?.preview;
					if (!preview) continue;

					previews.push(preview(block, this.mainScreen.fullScreenScaled8));
				}
			});
			this.event.subscribe(clientBuilding.updateConfigOperation.executed, updatePreviews);
			this.event.subscribe(clientBuilding.resetConfigOperation.executed, updatePreviews);
			this.event.subscribe(actionController.onUndo, updatePreviews);
			this.event.subscribe(actionController.onRedo, updatePreviews);
			const togglePreview = this.parent(new Action(() => previewToggle.value.toggle()));
			togglePreview.initKeybind(keybinds.fromDefinition(configKeybinds.preview));
			this.parent(new Control(this.configContainer.instance.Content.PreviewButton)) //
				.subscribeToAction(togglePreview);
			this.event.subscribeObservable(
				selected,
				(c) => {
					const hasPreview =
						!c.isEmpty() &&
						blockList.blocks[BlockManager.manager.id.get(c.first()!)]?.logic?.preview !== undefined;
					this.configContainer.instance.Content.PreviewButton.Visible = hasPreview;
					togglePreview.canExecute.and("hasPreview", hasPreview);
				},
				true,
			);
			this.event.subscribeObservable(selected, () => previewToggle.value.set(false), true);

			this.onEnable(() => this.updateConfigs([]));
		}

		private updateConfigs(selected: readonly BlockModel[]) {
			this.configParent.clear();

			const count = selected.size();
			this.configContainer.instance.Visible = count !== 0;
			if (!this.configContainer.instance.Visible) return;

			const quantity = this.configContainer.instance.Header.Quantity;
			quantity.Text = `x${count}`;
			quantity.Visible = count > 1;

			const blockmodel = selected[0];
			const block = this.blockList.blocks[BlockManager.manager.id.get(blockmodel)!];
			if (!block) return;

			let onedef = block.logic?.definition.input;
			if (!onedef) return;

			const deforder = block.logic?.definition.inputOrder;

			this.configContainer.instance.Visible = Objects.size(onedef) !== 0;
			if (!this.configContainer.instance.Visible) return;

			// Hole diameters are stored at standard pitch. Convert each selected gear
			// to studs for display, including its manual scale and current tooth count.
			const spur = BlockManager.manager.id.get(blockmodel) === "spurgear";
			const holeScales = new Map<BlockModel, number>();
			let min = 0;
			let max = math.huge;
			const configs = selected.map((selected) => {
				const blockmodel = selected;
				const id = BlockManager.manager.id.get(blockmodel)!;
				const block = this.blockList.blocks[id];
				if (!block) return undefined!;

				const defs = block.logic?.definition.input;
				if (!defs) return undefined!;

				let config = BlockConfig.addDefaults(
					BlockManager.manager.config.get(blockmodel) as PlacedBlockConfig,
					defs,
				);
				if (spur && config.holeSize?.type === "number") {
					const teeth = gearTeeth(blockmodel);
					const current = (blockmodel.GetAttribute("GearTeeth") as number | undefined) ?? 12;
					const scale = BlockManager.manager.scale.get(blockmodel) ?? Vector3.one;
					const pitch = (math.min(scale.X, scale.Y) * 12) / current;
					holeScales.set(blockmodel, pitch);
					min = math.max(min, minHoleSize * pitch);
					max = math.min(max, maxHoleSize(teeth) * pitch);
					const diameter = holeSizeForGear(teeth, config.holeSize.config) * pitch;
					config = { ...config, holeSize: { type: "number", config: diameter } };
				}
				return {
					blockmodel,
					uuid: BlockManager.manager.uuid.get(blockmodel),
					config,
				} as const;
			});

			if (spur && onedef.holeSize?.types.number) {
				const input = onedef.holeSize;
				const number = input.types.number!;
				onedef = {
					...onedef,
					holeSize: {
						...input,
						types: {
							number: { ...number, clamp: { min: math.min(min, max), max, showAsSlider: min < max } },
						},
					},
				};
			}

			const markered = BlockWireManager.fromPlot(
				this.tool.targetPlot.get(),
				this.tool.blockList,
				selected.map(BlockManager.manager.uuid.get),
			);

			this.configContainer.instance.Content.ScrollingFrame.Visible = false;
			const gui = this.configContainer.instance.Content.ScrollingFrame.Clone();
			gui.Parent = this.configContainer.instance.Content;

			try {
				const configControl = this.configParent.set(
					this.di.resolveForeignClass(MultiBlockConfigControl, [
						gui,
						onedef,
						asObject(configs.mapToMap((c) => $tuple(c.uuid, c.config))),
						deforder,
						markered,
					]),
				);

				for (const [gear] of holeScales) {
					const refresh = () =>
						task.defer(() => {
							if (!configControl.isDestroying()) this.updateConfigs(this.tool.selected.getArr());
						});
					const changed = gear.GetAttributeChangedSignal("scale").Connect(refresh);
					configControl.onDestroy(() => changed.Disconnect());
				}

				configControl.travelledTo.Connect((uuid) => {
					this.tool.unselectAll();
					this.tool.selectBlockByUuid(uuid);
				});
				configControl.submitted.Connect((config) => {
					const selected = this.tool.selected.get();
					const countChanged =
						spur &&
						selected.any((b) => config[BlockManager.manager.uuid.get(b)]?.teeth?.config !== gearTeeth(b));
					$log(`Sending (${selected.size()}) block config values ${JSON.serialize(asMap(config).values())}`);

					const plot = this.tool.targetPlot.get();
					const images = this.enteredImages([...selected], onedef, config as never);
					const response = this.clientBuilding.updateConfigOperation.execute({
						plot,
						configs: selected.map((b) => {
							const cfg = config[BlockManager.manager.uuid.get(b)] as PlacedBlockConfig;
							const pitch = holeScales.get(b);
							if (pitch === undefined || cfg.holeSize?.type !== "number") return { block: b, cfg };
							const size = holeSizeForGear(gearTeeth(b), cfg.holeSize.config / pitch);
							return { block: b, cfg: { ...cfg, holeSize: { type: "number", config: size } } };
						}),
					});
					if (!response.success) {
						LogControl.instance.addLine(response.message, Colors.red);
						this.updateConfigs([...selected]);
						return;
					}
					if (countChanged) this.updateConfigs([...selected]);
					for (const image of images) {
						task.spawn(() => this.resolveImage(plot, image));
					}
				});
			} catch (err) {
				// rethrown on its own thread so ScriptContext.Error, and so ClientTelemetry, sees it
				task.spawn(error, err, 0);
			}

			// shown only once filled: shown first, a list taller than the panel took no mouse input, so the wheel did not
			// scroll it, until it was hidden and shown again
			gui.Visible = true;
		}

		/** The image inputs that `config` is about to change, read before it is applied */
		private enteredImages(
			blocks: readonly BlockModel[],
			definitions: BlockLogicBothDefinitions["input"],
			config: { readonly [k in BlockUuid]: PlacedBlockConfig },
		): readonly EnteredImage[] {
			const result: EnteredImage[] = [];
			for (const [key, definition] of pairs(definitions)) {
				for (const block of blocks) {
					const entered = config[BlockManager.manager.uuid.get(block)]?.[key];
					if (!entered || (entered.type !== "string" && entered.type !== "number")) continue;

					const def = definition.types[entered.type];
					if (!def?.imageId) continue;

					const value = entered.config;
					if (value === "" || value === def.config) continue;
					if (value === BlockManager.manager.config.get(block)?.[key]?.config) continue;

					const same = result.find((r) => r.key === key && r.value === value);
					if (same) same.blocks.push(block);
					else result.push({ key: key as string, value, blocks: [block] });
				}
			}

			return result;
		}

		/** Swaps an entered decal id or link for its image's id. The selection may change while the server answers */
		private resolveImage(plot: SharedPlot, { key, value, blocks }: EnteredImage) {
			const id = AssetUtils.idOf(value) ?? (typeIs(value, "string") ? AssetUtils.idInLink(value) : undefined);
			if (id === undefined) {
				LogControl.instance.addLine("That is not an image ID", Colors.yellow);
				return;
			}

			const found = CustomRemotes.imageId.send(id);
			if (!found.success) {
				LogControl.instance.addLine(found.message, Colors.yellow);
				return;
			}

			const image = typeIs(value, "number") ? found.id : tostring(found.id);
			if (image === value) return;

			const configs = blocks
				.filter(
					(b) => b.IsDescendantOf(Workspace) && BlockManager.manager.config.get(b)?.[key]?.config === value,
				)
				.map((block) => {
					const cfg = BlockManager.manager.config.get(block)!;
					return { block, cfg: { ...cfg, [key]: { ...cfg[key], config: image } } as PlacedBlockConfig };
				});
			if (configs.size() === 0) return;

			const response = this.clientBuilding.updateConfigOperation.execute({ plot, configs });
			if (!response.success) {
				LogControl.instance.addLine(response.message, Colors.yellow);
				return;
			}

			this.configParent
				.get()
				?.replaceConfigs(
					key,
					asObject(configs.mapToMap((c) => $tuple(BlockManager.manager.uuid.get(c.block), c.cfg[key]))),
				);
		}
	}
}

type TutorialConfigBlockHighlight = { position: Vector3 }; // TODO: config tool tutorial something delete this or not
@injectable
export class ConfigTool extends ToolBase {
	readonly blocksToConfigure: TutorialConfigBlockHighlight[] = [];
	readonly selected = new ObservableCollectionSet<BlockModel>();
	readonly gui;

	constructor(
		@inject mode: BuildingMode,
		@inject readonly blockList: BlockList,
		@inject keybinds: Keybinds,
		@inject di: DIContainer,
	) {
		super(mode);
		this.gui = this.parent(di.resolveForeignClass(Scene.ConfigToolScene));

		this.parent(di.resolveForeignClass(SelectedBlocksHighlighter, [this.selected]));

		const canBeSelected = (block: BlockModel): boolean => {
			if (this.blocksToConfigure.size() > 0) {
				if (
					!this.blocksToConfigure.any(
						(value) =>
							VectorUtils.roundVector3(value.position) ===
							VectorUtils.roundVector3(
								this.targetPlot
									.get()
									.instance.BuildingArea.GetPivot()
									.PointToObjectSpace(block.GetPivot().Position),
							),
					)
				) {
					return false;
				}
			}

			const configDef = blockList.blocks[BlockManager.manager.id.get(block)]?.logic?.definition;
			if (!configDef) return false;

			if (!asMap((configDef as BlockLogicBothDefinitions).input).findValue((k, v) => !v.configHidden)) {
				return false;
			}

			return true;
		};
		const filter = (blocks: readonly BlockModel[]): readonly BlockModel[] => {
			blocks = blocks.filter(canBeSelected);

			let selected = this.selected.get();
			if (!InputController.isShiftPressed() && InputController.inputType.get() === "Desktop") {
				selected = new Set();
			}

			const newBlocks = new Set<BlockModel>();
			const getIdentifier = (block: BlockModel) =>
				blockList.blocks[BlockManager.manager.id.get(block)]?.logic?.definition;

			for (const block of blocks) {
				const id = getIdentifier(block);
				const differentId =
					selected.find((s) => getIdentifier(s) !== id) ?? blocks.find((s) => getIdentifier(s) !== id);

				if (differentId === undefined) {
					newBlocks.add(block);
				}
			}

			return [...newBlocks];
		};

		this.parent(new MultiBlockHighlightedSelector(mode.targetPlot, this.selected, { filter }, keybinds));
		this.onDisable(() => this.unselectAll());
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
	}

	selectBlockByUuid(uuid: BlockUuid) {
		this.selected.setRange([this.targetPlot.get().getBlock(uuid)]);
	}
	unselectAll() {
		this.selected.clear();
	}

	getDisplayName(): string {
		return "Configuring";
	}
	getSelectKeybind(): KeybindDefinition {
		return selectKeybind;
	}

	getImageID(): string {
		return "http://www.roblox.com/asset/?id=15414751900";
	}
}
