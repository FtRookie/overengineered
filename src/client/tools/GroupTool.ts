import { isOutsideOpenGroup } from "client/CursorService";
import { MultiBlockHighlightedSelector } from "client/tools/highlighters/MultiBlockHighlightedSelector";
import { SelectedBlocksHighlighter } from "client/tools/highlighters/SelectedBlocksHighlighter";
import { ToolBase } from "client/tools/ToolBase";
import { Action } from "engine/client/Action";
import { Keybinds } from "engine/client/Keybinds";
import { EventHandler } from "engine/shared/event/EventHandler";
import { ObservableCollectionSet } from "engine/shared/event/ObservableCollection";
import type { MainScreenLayout } from "client/gui/MainScreenLayout";
import type { BuildingMode } from "client/modes/build/BuildingMode";
import type { KeybindDefinition } from "engine/client/Keybinds";

export const GROUP_TOOL_ICON = 96962286209256;

const groupKeybinds = {
	selectAll: Keybinds.registerDefinition("group_selectAll", ["Group tool", "Select all"], []),
	deselectAll: Keybinds.registerDefinition("group_deselectAll", ["Group tool", "Deselect all"], []),
	select: Keybinds.registerDefinition("group_select", ["Group tool", "Equip"], []),
} as const;

/** Picks the blocks for a new block group; the Groups window, which BlockGroupsController owns, shows while equipped */
@injectable
export class GroupTool extends ToolBase {
	readonly selected = new ObservableCollectionSet<BlockModel>();

	constructor(
		@inject mode: BuildingMode,
		@inject keybinds: Keybinds,
		@inject mainScreen: MainScreenLayout,
		@inject di: DIContainer,
	) {
		super(mode);

		this.parent(di.resolveForeignClass(SelectedBlocksHighlighter, [this.selected]));
		this.parent(new MultiBlockHighlightedSelector(this.targetPlot, this.selected, undefined, keybinds));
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

		const selectAll = this.parent(
			new Action(() =>
				this.selected.setRange(
					this.targetPlot
						.get()
						.getBlocks()
						.filter((block) => !isOutsideOpenGroup(block)),
				),
			),
		);
		const deselectAll = this.parent(new Action(() => this.selected.clear()));
		selectAll.initKeybind(keybinds.fromDefinition(groupKeybinds.selectAll));
		deselectAll.initKeybind(keybinds.fromDefinition(groupKeybinds.deselectAll));

		this.parentGui(mainScreen.right.push("SELECT ALL")).subscribeToAction(selectAll);
		this.parentGui(mainScreen.right.push("DESELECT ALL")).subscribeToAction(deselectAll);
	}

	getDisplayName(): string {
		return "Grouping";
	}
	getSelectKeybind(): KeybindDefinition {
		return groupKeybinds.select;
	}

	getImageID(): string {
		return `rbxassetid://${GROUP_TOOL_ICON}`;
	}
}
