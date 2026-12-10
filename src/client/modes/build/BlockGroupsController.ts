import { isOutsideOpenGroup, openBlockGroup } from "client/CursorService";
import { FloatingWindow } from "client/gui/FloatingWindow";
import { LogControl } from "client/gui/static/LogControl";
import { ButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import { initDragging } from "engine/client/gui/Draggable";
import { Interface } from "engine/client/gui/Interface";
import { initResizing } from "engine/client/gui/Resizable";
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
import type { EditTool } from "client/tools/EditTool";
import type { ToolController } from "client/tools/ToolController";

const OPEN_ICON = "rbxassetid://13321848320";
const CLOSED_ICON = "rbxassetid://125716871945612";
const BUTTON_ICON = 12539306575;
/** How far blocks outside the open group fade, 1 being invisible */
const FADE = 0.8;
const MIN_SIZE = new Vector2(0, 120);

type RowDefinition = GuiObject & {
	readonly GraphName: TextBox;
	readonly Visibility: ImageButton;
	readonly Delete: GuiButton;
};
type ManagerDefinition = FloatingWindowDefinition & {
	readonly TextLabel: TextLabel;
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
@injectable
export class BlockGroupsController extends Component {
	constructor(
		@inject mode: BuildingMode,
		@inject editTool: EditTool,
		@inject clientBuilding: ClientBuilding,
		@inject actionController: ActionController,
		@inject toolController: ToolController,
		@inject mainScreen: MainScreenLayout,
	) {
		super();

		const visible = new ObservableValue(false);
		this.parent(mainScreen.addTopRightButton("Groups", BUTTON_ICON))
			.addButtonAction(() => visible.toggle())
			.subscribeVisibilityFrom({ main_enabled: this.enabledState });

		const template = Interface.getInterface<{ Floating: { GraphManager: ManagerDefinition } }>().Floating
			.GraphManager;
		const gui = template.Clone();
		gui.Name = "BlockGroups";
		gui.TextLabel.Text = "GROUPS";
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

		const faded = new Set<BasePart>();
		const unfade = () => {
			for (const part of faded) part.LocalTransparencyModifier = 0;
			faded.clear();
		};
		const fade = () => {
			unfade();
			if (openBlockGroup.get() === undefined) return;

			for (const block of plot().getBlocks()) {
				if (!isOutsideOpenGroup(block)) continue;

				for (const part of block.GetDescendants()) {
					if (!part.IsA("BasePart")) continue;

					part.LocalTransparencyModifier = FADE;
					faded.add(part);
				}
			}
		};
		this.onDisable(() => openBlockGroup.set(undefined));
		this.onDestroy(unfade);

		const rowTemplate = this.asTemplate(gui.Content.List.Template);
		const rows = this.parent(new ComponentChildren<Control<RowDefinition>>().withParentInstance(gui.Content.List));
		const refresh = () => {
			const names = groupNames();
			const open = openBlockGroup.get();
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
				row.instance.Visibility.Image = name === open ? OPEN_ICON : CLOSED_ICON;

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
					new ButtonControl(row.instance.Visibility, () =>
						task.defer(() => openBlockGroup.set(openBlockGroup.get() === name ? undefined : name)),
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
		this.event.subscribe(actionController.onUndo, refresh);
		this.event.subscribe(actionController.onRedo, refresh);
	}
}
