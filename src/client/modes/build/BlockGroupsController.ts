import { isOutsideOpenGroup, openBlockGroup } from "client/CursorService";
import { FloatingWindow } from "client/gui/FloatingWindow";
import { LogControl } from "client/gui/static/LogControl";
import { Action } from "engine/client/Action";
import { ButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import { initDragging } from "engine/client/gui/Draggable";
import { Interface } from "engine/client/gui/Interface";
import { initResizing } from "engine/client/gui/Resizable";
import { Keybinds } from "engine/client/Keybinds";
import { Component } from "engine/shared/component/Component";
import { ComponentChildren } from "engine/shared/component/ComponentChildren";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { BlockGroups } from "shared/building/BlockGroups";
import { BlockManager } from "shared/building/BlockManager";
import { Colors } from "shared/Colors";
import type { FloatingWindowDefinition } from "client/gui/FloatingWindow";
import type { MainScreenLayout } from "client/gui/MainScreenLayout";
import type { ActionController } from "client/modes/build/ActionController";
import type { BuildingMode } from "client/modes/build/BuildingMode";
import type { ClientBuilding } from "client/modes/build/ClientBuilding";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { EditTool } from "client/tools/EditTool";
import type { ToolController } from "client/tools/ToolController";

const CLOSED_ICON = "rbxassetid://125716871945612";
const OPEN_ICON = "rbxassetid://13321848320";
const OPEN_HIDING_ICON = "rbxassetid://71984938082856";
const BUTTON_ICON = 96962286209256;
const MIN_SIZE = new Vector2(0, 120);

type RowDefinition = GuiObject & {
	readonly GraphName: TextBox;
	readonly Visibility: ImageButton;
	readonly Delete: GuiButton;
};
type ManagerDefinition = FloatingWindowDefinition & {
	readonly TextLabel: TextLabel & {
		readonly Icon: GuiObject & { readonly Image: ImageLabel };
	};
	readonly Content: GuiObject & {
		readonly Frame: GuiObject & {
			readonly AddGroup: GuiButton;
			readonly GroupName: TextBox;
		};
		readonly List: ScrollingFrame & {
			readonly Template: RowDefinition;
		};
	};
};

/**
 * Named groups of blocks. Opening one fades every other block, and every tool then works on that group alone; blocks
 * placed meanwhile join it. A group exists while any block carries its name.
 */
const toggleKeybind = Keybinds.registerDefinition("buildMode_groups", ["Build mode", "Block groups"], []);

@injectable
export class BlockGroupsController extends Component {
	constructor(
		@inject mode: BuildingMode,
		@inject editTool: EditTool,
		@inject clientBuilding: ClientBuilding,
		@inject actionController: ActionController,
		@inject toolController: ToolController,
		@inject mainScreen: MainScreenLayout,
		@inject playerData: PlayerDataStorage,
		@inject keybinds: Keybinds,
	) {
		super();

		const visible = new ObservableValue(false);
		const toggle = this.parent(new Action(() => visible.toggle()));
		toggle.initKeybind(keybinds.fromDefinition(toggleKeybind));
		this.parent(mainScreen.addTopRightButton("Groups", BUTTON_ICON))
			.subscribeToAction(toggle)
			.subscribeVisibilityFrom({ main_enabled: this.enabledState });

		const template = Interface.getInterface<{ Floating: { GraphManager: ManagerDefinition } }>().Floating
			.GraphManager;
		const gui = template.Clone();
		gui.Name = "BlockGroups";
		gui.TextLabel.Text = "GROUPS";
		gui.TextLabel.Icon.Image.Image = `rbxassetid://${BUTTON_ICON}`;
		gui.Content.Frame.GroupName.PlaceholderText = "Group the Edit tool's selection";
		gui.Parent = template.Parent;

		const window = this.parent(FloatingWindow.create(gui));
		this.event.subscribeObservable(visible, (v) => window.setVisibleAndEnabled(v), true);
		this.onDisable(() => visible.set(false));
		initDragging(this.event, gui.TextLabel, gui);
		initResizing(this.event, gui, { min: MIN_SIZE, edges: { left: false, right: false, top: false } });

		const plot = () => mode.targetPlot.get();
		const blocksIn = (group: string) =>
			plot()
				.getBlocks()
				.filter((block) => BlockManager.manager.group.get(block) === group);
		const groupNames = (): string[] => {
			const names = new Set<string>();
			for (const block of plot().getBlocks()) {
				const group = BlockManager.manager.group.get(block);
				if (group !== undefined) names.add(group);
			}

			return [...names].sort();
		};

		const nameOf = (typed: string, fallback: string): string | undefined => {
			const name = typed.trim();
			if (name === "") return fallback;
			if (BlockGroups.isValidName(name)) return name;

			LogControl.instance.addLine(`A group name is at most ${BlockGroups.maxNameLength} characters`, Colors.red);
		};

		const nameBox = gui.Content.Frame.GroupName;
		this.parent(
			new ButtonControl(gui.Content.Frame.AddGroup, () => {
				const selected = [...editTool.selected.get()];
				if (selected.isEmpty()) {
					LogControl.instance.addLine("Select blocks with the Edit tool first", Colors.red);
					return;
				}

				const name = nameOf(nameBox.Text, `Group ${groupNames().size() + 1}`);
				if (name === undefined) return;

				nameBox.Text = "";
				clientBuilding.regroupOperation.execute({ plot: plot(), blocks: selected, group: name });
			}),
		);

		const amount = playerData.config.createBased((c) => c.interface.groupFade);
		/** While a group is open: false fades the other blocks by the setting, true hides them */
		const hideOthers = new ObservableValue(false);
		const faded = new Set<BasePart | Decal>();
		const restores: (() => void)[] = [];
		const unfade = () => {
			for (const part of faded) part.LocalTransparencyModifier = 0;
			faded.clear();
			for (const restore of restores) restore();
			restores.clear();
		};
		const fadeGui = (gui: GuiObject | UIStroke, fade: number) => {
			const more = (transparency: number) => 1 - (1 - transparency) * (1 - fade);
			if (gui.IsA("UIStroke")) {
				const stroke = gui.Transparency;
				gui.Transparency = more(stroke);
				restores.push(() => (gui.Transparency = stroke));
				return;
			}

			const background = gui.BackgroundTransparency;
			gui.BackgroundTransparency = more(background);
			restores.push(() => (gui.BackgroundTransparency = background));
			if (gui.IsA("TextLabel") || gui.IsA("TextButton") || gui.IsA("TextBox")) {
				const [text, textStroke] = [gui.TextTransparency, gui.TextStrokeTransparency];
				gui.TextTransparency = more(text);
				gui.TextStrokeTransparency = more(textStroke);
				restores.push(() => {
					gui.TextTransparency = text;
					gui.TextStrokeTransparency = textStroke;
				});
			} else if (gui.IsA("ImageLabel") || gui.IsA("ImageButton")) {
				const image = gui.ImageTransparency;
				gui.ImageTransparency = more(image);
				restores.push(() => (gui.ImageTransparency = image));
			}
		};
		const switchOff = (effect: Light | ParticleEmitter | Beam | Trail | Fire | Smoke | Sparkles) => {
			if (!effect.Enabled) return;

			effect.Enabled = false;
			restores.push(() => (effect.Enabled = true));
		};
		const fade = () => {
			unfade();
			if (openBlockGroup.get() === undefined) return;

			const hidden = hideOthers.get();
			const fadeAmount = hidden ? 1 : amount.get();
			for (const block of plot().getBlocks()) {
				if (!isOutsideOpenGroup(block)) continue;

				for (const instance of block.GetDescendants()) {
					if (instance.IsA("BasePart") || instance.IsA("Decal")) {
						instance.LocalTransparencyModifier = fadeAmount;
						faded.add(instance);
					} else if (instance.IsA("GuiObject") || instance.IsA("UIStroke")) {
						fadeGui(instance, fadeAmount);
					} else if (
						hidden &&
						(instance.IsA("Light") ||
							instance.IsA("ParticleEmitter") ||
							instance.IsA("Beam") ||
							instance.IsA("Trail") ||
							instance.IsA("Fire") ||
							instance.IsA("Smoke") ||
							instance.IsA("Sparkles"))
					) {
						switchOff(instance);
					}
				}
			}
		};
		this.event.subscribeObservable(amount, fade);
		this.onDisable(() => openBlockGroup.set(undefined));
		this.onDestroy(unfade);

		const rowTemplate = this.asTemplate(gui.Content.List.Template);
		const rows = this.parent(new ComponentChildren<Control<RowDefinition>>().withParentInstance(gui.Content.List));
		const refresh = () => {
			const names = groupNames();
			const open = openBlockGroup.get();
			if (open === undefined) hideOthers.set(false);
			if (open !== undefined && !names.includes(open)) {
				openBlockGroup.set(undefined);
				return;
			}

			fade();
			rows.clear();
			for (const name of names) {
				const row = rows.add(new Control(rowTemplate()));
				const box = row.instance.GraphName;
				box.Text = name;
				row.instance.Visibility.Image =
					name !== open ? CLOSED_ICON : hideOthers.get() ? OPEN_HIDING_ICON : OPEN_ICON;

				row.event.subscribe(box.FocusLost, () => {
					const renamed = nameOf(box.Text, name);
					if (renamed === undefined || renamed === name) {
						box.Text = name;
						return;
					}

					const wasOpen = openBlockGroup.get() === name;
					clientBuilding.regroupOperation.execute({ plot: plot(), blocks: blocksIn(name), group: renamed });
					if (wasOpen) openBlockGroup.set(renamed);
				});
				// deferred: each of these rebuilds the rows, and destroying a button inside its own click handler
				// unwinds the signal still firing it
				row.parent(
					// each press: open with the others faded, then with them hidden, then closed
					new ButtonControl(row.instance.Visibility, () =>
						task.defer(() => {
							if (openBlockGroup.get() !== name) {
								hideOthers.set(false);
								openBlockGroup.set(name);
							} else if (!hideOthers.get()) {
								hideOthers.set(true);
							} else {
								openBlockGroup.set(undefined);
							}
						}),
					),
				);
				row.parent(
					new ButtonControl(row.instance.Delete, () =>
						task.defer(() =>
							clientBuilding.regroupOperation.execute({
								plot: plot(),
								blocks: blocksIn(name),
								group: undefined,
							}),
						),
					),
				);
			}
		};

		this.event.subscribeObservable(
			openBlockGroup,
			() => {
				editTool.selected.clear();
				refresh();

				// tools build their markers and lists when equipped
				const tool = toolController.selectedTool.get();
				if (!tool?.isEnabled()) return;
				tool.disable();
				tool.enable();
			},
			true,
		);
		this.event.subscribe(plot().changed, refresh);
		this.event.subscribeObservable(hideOthers, refresh);
		this.event.subscribe(actionController.onUndo, refresh);
		this.event.subscribe(actionController.onRedo, refresh);
	}
}
