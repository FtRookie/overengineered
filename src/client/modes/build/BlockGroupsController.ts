import { GuiService, UserInputService } from "@rbxts/services";
import { castCursor, hiddenBlockGroups, isOutOfReach, lockedBlockGroups, openBlockGroup } from "client/CursorService";
import {
	addRowIcon,
	createEmptyHint,
	setSquareIcon,
	styleNameStrip,
	styleTreeRow,
} from "client/gui/graph/GraphManagerWindow";
import { LogControl } from "client/gui/static/LogControl";
import { ServiceIntegrityChecker } from "client/integrity/ServiceIntegrityChecker";
import { GROUP_TOOL_ICON } from "client/tools/GroupTool";
import { BlockSelect } from "client/tools/highlighters/BlockSelect";
import { ButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import { HoldPress, holdSeconds, holdSlop } from "engine/client/gui/HoldPress";
import { Interface } from "engine/client/gui/Interface";
import { ancestry } from "engine/client/gui/WindowGeometry";
import { InputController } from "engine/client/InputController";
import { Keybinds } from "engine/client/Keybinds";
import { Component } from "engine/shared/component/Component";
import { ComponentChildren } from "engine/shared/component/ComponentChildren";
import { ObservableCollectionSet } from "engine/shared/event/ObservableCollection";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { BlockGroups } from "shared/building/BlockGroups";
import { BlockManager } from "shared/building/BlockManager";
import { Colors } from "shared/Colors";
import type { TreeRowDefinition } from "client/gui/graph/GraphManagerWindow";
import type { MainScreenLayout } from "client/gui/MainScreenLayout";
import type { ActionController } from "client/modes/build/ActionController";
import type { BuildingMode } from "client/modes/build/BuildingMode";
import type { ClientBuilding } from "client/modes/build/ClientBuilding";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { Theme, ThemeColorKey } from "client/Theme";
import type { GroupTool } from "client/tools/GroupTool";
import type { ToolController } from "client/tools/ToolController";

const VISIBLE_ICON = "rbxassetid://13321848320";
const HIDDEN_ICON = "rbxassetid://125716871945612";
const LOCK_ICON = "rbxassetid://138299995195175";
const OPEN_ICON = "rbxassetid://71984938082856";
const ARROW_ICON = "rbxassetid://121443116751749";
// Roblox's icon font, which writes an icon by its name
const ICON_FONT = "rbxasset://LuaPackages/Packages/_Index/BuilderIcons/BuilderIcons/BuilderIcons.json";
const GRIP_ICON = "six-dots-two-column-grid";
const HEADER_HEIGHT = 30;
const NAME_HEIGHT = 34;
const BAR_HEIGHT = 50;
const ROW_HEIGHT = 60;
const isTouch = InputController.getPhysicalInputType() === "Touch";
const ICON_SIZE = isTouch ? 44 : 36;
const ARROW_SIZE = 28;
const GRIP_WIDTH = isTouch ? 28 : 18;
const GRIP_TEXT_SIZE = 26;
const INDENT = 26;
const BUTTON_TEXT_SIZE = 20;
const BUTTON_ICON_SIZE = 24;
const NAME_TEXT_SIZE = 24;
const HINT_TEXT_SIZE = 24;
// the Blocks panel's corner
const PANEL_CORNER = 8;
// how see-through a row's eye or lock is when it is off, and when a group around it already hides or locks it
const OFF_TRANSPARENCY = 0.75;
const INHERITED_TRANSPARENCY = 0.45;
const HIDDEN_TEXT_TRANSPARENCY = 0.5;
// tree lines, and dragging a row
const BRANCH_WIDTH = 2;
const BRANCH_TRANSPARENCY = 0.6;
const DOUBLE_CLICK = 0.4;
// how much of a row's height at its top drops above it, and at its bottom below it; between them, inside it
const DROP_EDGE = 1 / 3;
const DROP_STROKE = 2;
const DROP_LINE = 4;
const GAP_TRANSPARENCY = 0.75;
const LIFTED_SCALE = 1.04;
const LIFTED_ZINDEX = 100;
// the list of the button at the top right
const LIST_ROW_HEIGHT = 50;
const LIST_INDENT = 22;
const LIST_PADDING = 6;
const LIST_ROWS_SHOWN = 8;

const groupKeybinds = {
	open: Keybinds.registerDefinition("group_open", ["Group tool", "Open hovered group"], []),
	close: Keybinds.registerDefinition("group_close", ["Group tool", "Close group"], []),
	isolate: Keybinds.registerDefinition("group_isolate", ["Group tool", "Isolate open group"], []),
	hide: Keybinds.registerDefinition("group_hide", ["Group tool", "Hide hovered group"], []),
} as const;

type ButtonRow = GuiObject & {
	readonly GroupName: TextBox;
	readonly AddGroup: TextButton;
};
type ManagerDefinition = GuiObject & {
	readonly TextLabel: TextLabel & { readonly Icon: GuiObject };
	readonly UIScale: UIScale;
	readonly Content: GuiObject & {
		readonly Frame: ButtonRow;
		readonly List: ScrollingFrame & {
			readonly Template: TreeRowDefinition;
		};
	};
};

type GroupListRow = TextButton & { readonly UIPadding: UIPadding };
type GroupListDefinition = GuiObject & {
	readonly List: ScrollingFrame & { readonly Row: GroupListRow; readonly UIListLayout: UIListLayout };
};

/**
 * Named groups of blocks, nested by path, laid out as an outliner. Opening a group fades every block outside it, and
 * every tool then works on that group and the groups inside it alone; blocks placed meanwhile join it. Isolating hides
 * the other blocks instead of fading them. Any group can also be hidden or locked without opening it, which puts its
 * blocks out of every tool's reach; both last for the session only. The panel shows in the left column, where the
 * Blocks and Configure panels do, while the Group tool is equipped; an open group stays open after it is put away. The
 * button at the top right lists the groups instead, to open one with any tool out.
 */
@injectable
export class BlockGroupsController extends Component {
	constructor(
		@inject mode: BuildingMode,
		@inject groupTool: GroupTool,
		@inject clientBuilding: ClientBuilding,
		@inject actionController: ActionController,
		@inject toolController: ToolController,
		@inject playerData: PlayerDataStorage,
		@inject keybinds: Keybinds,
		@inject theme: Theme,
		@inject mainScreen: MainScreenLayout,
	) {
		super();

		const template = Interface.getInterface<{ Floating: { GraphManager: ManagerDefinition } }>().Floating
			.GraphManager;
		const gui = template.Clone();
		gui.Name = "BlockGroups";
		gui.Visible = false;
		// the left column is already scaled with the screen
		gui.UIScale.Destroy();
		gui.Size = UDim2.fromScale(1, 1);
		gui.AnchorPoint = Vector2.zero;
		gui.Position = new UDim2();
		gui.TextLabel.Text = "GROUPS";
		gui.TextLabel.Icon.Destroy();

		// styled after the Blocks and Configure panels
		const color = (key: ThemeColorKey) => theme.get(key).get();
		gui.BackgroundColor3 = color("buttonNormal");
		gui.BackgroundTransparency = 0.05;
		const panelCorner = gui.FindFirstChildOfClass("UICorner");
		if (panelCorner) panelCorner.CornerRadius = new UDim(0, PANEL_CORNER);
		gui.TextLabel.BackgroundColor3 = color("backgroundSecondary");
		gui.TextLabel.Size = new UDim2(1, 0, 0, HEADER_HEIGHT);
		gui.Content.Size = new UDim2(1, 0, 1, -HEADER_HEIGHT);

		const header = gui.Content.Frame;
		header.Size = new UDim2(1, 0, 0, BAR_HEIGHT);
		header.LayoutOrder = 0;
		const actions = header.Clone();
		actions.Name = "Actions";
		actions.LayoutOrder = 1;
		actions.GroupName.Destroy();
		const hideAllButton = actions.AddGroup;
		hideAllButton.Name = "HideAll";
		const collapseAllButton = hideAllButton.Clone();
		collapseAllButton.Name = "CollapseAll";
		collapseAllButton.LayoutOrder = hideAllButton.LayoutOrder + 1;
		collapseAllButton.Parent = actions;
		// laid out like the bottom bar's buttons: an icon, then the label
		// fixme: should be a Studio asset
		const labelButton = (button: TextButton, image: string) => {
			button.Text = "";
			button.Size = new UDim2(0.5, -3, 1, 0);
			const frame = new Instance("Frame");
			frame.Size = UDim2.fromScale(1, 1);
			frame.BackgroundTransparency = 1;
			const layout = new Instance("UIListLayout");
			layout.FillDirection = Enum.FillDirection.Horizontal;
			layout.HorizontalAlignment = Enum.HorizontalAlignment.Center;
			layout.VerticalAlignment = Enum.VerticalAlignment.Center;
			layout.SortOrder = Enum.SortOrder.LayoutOrder;
			layout.Padding = new UDim(0, 6);
			layout.Parent = frame;
			const icon = new Instance("ImageLabel");
			icon.Size = UDim2.fromOffset(BUTTON_ICON_SIZE, BUTTON_ICON_SIZE);
			icon.BackgroundTransparency = 1;
			icon.Image = image;
			icon.LayoutOrder = 1;
			icon.Parent = frame;
			const label = new Instance("TextLabel");
			label.AutomaticSize = Enum.AutomaticSize.X;
			label.Size = new UDim2(0, 0, 1, 0);
			label.BackgroundTransparency = 1;
			label.FontFace = new Font(button.FontFace.Family, Enum.FontWeight.SemiBold);
			label.TextColor3 = button.TextColor3;
			label.TextSize = BUTTON_TEXT_SIZE;
			label.LayoutOrder = 2;
			label.Parent = frame;
			frame.Parent = button;
			return { icon, label };
		};
		const hideAllLabel = labelButton(hideAllButton, HIDDEN_ICON);
		const collapseAllLabel = labelButton(collapseAllButton, ARROW_ICON);
		actions.Parent = gui.Content;

		const nameBox = header.GroupName;
		nameBox.BackgroundColor3 = color("backgroundSecondary");
		styleNameStrip(header, NAME_HEIGHT, "New group name..");

		const list = gui.Content.List;
		list.LayoutOrder = 2;
		list.Size = new UDim2(1, 0, 1, -(NAME_HEIGHT + BAR_HEIGHT + 2 * 5));

		const hint = createEmptyHint(list, header, "Select blocks, type a name, press\u{A0}+", HINT_TEXT_SIZE);
		ServiceIntegrityChecker.whitelistInstance(gui);
		const left = Interface.getInterface<{ Main: { Left: GuiObject } }>().Main.Left;
		gui.Parent = left;

		const panel = this.parent(mainScreen.registerLeft<ManagerDefinition>(gui.Name));
		this.event.subscribeObservable(groupTool.enabledState, (v) => panel.setVisibleAndEnabled(v), true);
		this.onDisable(() => panel.setVisibleAndEnabled(false));

		// a list to open a group from, whatever tool is out
		const listGui = Interface.getInterface<{ Main: { GroupList: GroupListDefinition } }>().Main.GroupList;
		const listRow = this.asTemplate(listGui.List.Row);
		const listRows = this.parent(new ComponentChildren<Control<GroupListRow>>().withParentInstance(listGui.List));
		const listShown = new ObservableValue(false);
		this.onDisable(() => listShown.set(false));

		const buttonColor = new ObservableValue<ThemeColorKey>("buttonNormal");
		const groupsButton = this.parent(mainScreen.addTopRightButton("Groups", GROUP_TOOL_ICON))
			.subscribeVisibilityFrom({ main_enabled: this.enabledState })
			.themeButton(theme, buttonColor)
			.addButtonAction(() => {
				if (toolController.enabledTools.isEnabled(groupTool)) listShown.toggle();
			});
		const showOpened = (opened: string | undefined) => {
			buttonColor.set(opened !== undefined || listShown.get() ? "buttonActive" : "buttonNormal");
			groupsButton.setTooltipText(opened === undefined ? "Groups" : `Groups. Open: ${opened}`);
		};

		const plot = () => mode.targetPlot.get();
		const groupOf = (block: BlockModel) => BlockManager.manager.group.get(block);
		const blocksIn = (path: string) =>
			plot()
				.getBlocks()
				.filter((block) => BlockGroups.isIn(groupOf(block), path));
		/** Every group, keyed by the group directly around it, "" for the top; a group holding no block directly is included */
		const groupTree = (): Map<string, string[]> => {
			const children = new Map<string, string[]>();
			const known = new Set<string>();
			for (const block of plot().getBlocks()) {
				const group = groupOf(block);
				if (group === undefined || known.has(group)) continue;

				for (const path of BlockGroups.ancestry(group)) {
					if (known.has(path)) continue;

					known.add(path);
					children.getOrSet(BlockGroups.parentOf(path) ?? "", () => []).push(path);
				}
			}
			const places = new Map(
				BlockGroups.getOrder(plot().instance.WaitForChild("Blocks")).map((path, i) => [path, i] as const),
			);
			for (const [, paths] of children) {
				paths.sort((a, b) => {
					const [placeA, placeB] = [places.get(a) ?? math.huge, places.get(b) ?? math.huge];
					if (placeA !== placeB) return placeA < placeB;
					return BlockGroups.nameOf(a).lower() < BlockGroups.nameOf(b).lower();
				});
			}

			return children;
		};

		const report = (text: string) => LogControl.instance.addLine(text, Colors.red);
		const invalidName = () =>
			report(
				`A group name is 1 to ${BlockGroups.maxNameLength} characters, and groups go at most ${BlockGroups.maxDepth} deep`,
			);
		const fitsDepth = (paths: readonly (string | undefined)[]) =>
			paths.all(
				(path) =>
					path === undefined ||
					(BlockGroups.depthOf(path) < BlockGroups.maxDepth && path.size() <= BlockGroups.maxPathLength),
			);

		const collapsed = new ObservableCollectionSet<string>();
		/** While a group is open: false fades the other blocks by the setting, true hides them */
		const isolated = new ObservableValue(false);
		/**
		 * Moves the open group and the hidden, locked and collapsed groups along with a renamed or removed group. Read
		 * before the regroup, whose refresh forgets the groups that no longer exist, and applied after it
		 */
		const follow = (from: string, to: string | undefined, removed: boolean) => {
			const move = (path: string): string[] => {
				if (!BlockGroups.isIn(path, from)) return [path];
				if (removed && path === from) return [];

				const moved = BlockGroups.moved(path, from, to);
				return moved === undefined ? [] : [moved];
			};
			const sets = [hiddenBlockGroups, lockedBlockGroups, collapsed].map((set) => ({
				set,
				paths: set.getArr().flatmap(move),
			}));
			const opened = openBlockGroup.get();
			const reopen =
				opened === undefined || !BlockGroups.isIn(opened, from) ? opened : BlockGroups.moved(opened, from, to);
			const reisolate = reopen !== undefined && isolated.get();

			return () => {
				for (const { set, paths } of sets) set.setRange(paths);
				openBlockGroup.set(reopen);
				isolated.set(reisolate);
			};
		};

		/** Puts the selected blocks into `path`; one already in `path` stays where it is. False when nothing was regrouped */
		const groupSelected = (path: string, description: string): boolean => {
			const selected = [...groupTool.selected.get()];
			if (selected.isEmpty()) {
				report("Select blocks first");
				return false;
			}

			const nest = (group: string | undefined) =>
				group !== undefined && BlockGroups.isIn(group, path) ? group : path;
			if (!fitsDepth(selected.map((block) => nest(groupOf(block))))) {
				invalidName();
				return false;
			}

			return clientBuilding.regroupOperation.execute({
				plot: plot(),
				blocks: selected,
				group: nest,
				description,
			}).success;
		};
		// blocks taken out of the open group move up into the group around it
		this.event.subscribe(groupTool.removeClicked, (clicked) => {
			const opened = openBlockGroup.get();
			if (opened === undefined) {
				report("Open a group to take blocks out of it");
				return;
			}

			const blocks = clicked.filter((block) => BlockGroups.isIn(groupOf(block), opened));
			if (blocks.isEmpty()) return;

			const outer = BlockGroups.parentOf(opened);
			groupTool.selected.removeRange(blocks);
			clientBuilding.regroupOperation.execute({
				plot: plot(),
				blocks,
				group: () => outer,
				description: `Remove blocks from ${opened}`,
			});
		});
		this.parent(
			new ButtonControl(header.AddGroup, () => {
				if (groupTool.selected.get().size() === 0) {
					report("Select blocks first");
					return;
				}

				// the new group goes inside the deepest group holding every selected block, so blocks picked from
				// Cannon make Cannon/Name; the open group holds them all whenever one is open
				let around: string | undefined;
				const selected = [...groupTool.selected.get()];
				// an array of groups would end at the first undefined one
				if (selected.all((block) => groupOf(block) !== undefined)) {
					const groups = selected.map((block) => groupOf(block));
					const first = BlockGroups.ancestry(groups[0]!);
					for (const candidate of first) {
						if (groups.all((group) => BlockGroups.isIn(group, candidate))) around = candidate;
					}
				}
				around ??= openBlockGroup.get();

				let name: string | undefined;
				if (nameBox.Text.trim() === "") {
					const siblings = groupTree().get(around ?? "") ?? [];
					let number = siblings.size() + 1;
					while (siblings.includes(BlockGroups.join(around, `Group ${number}`))) number++;
					name = `Group ${number}`;
				} else {
					name = BlockGroups.parse(nameBox.Text);
				}
				if (name === undefined) return invalidName();

				const path = BlockGroups.join(around, name);
				if (groupSelected(path, `Group blocks as ${path}`)) nameBox.Text = "";
			}),
		).themeButton(theme, "buttonActive");

		const amount = playerData.config.createBased((c) => c.interface.groupFade);
		type FadedBlock = {
			readonly amount: number;
			readonly parts: Set<BasePart | Decal>;
			readonly restores: (() => void)[];
			readonly added: RBXScriptConnection;
		};
		const fadedBlocks = new Map<BlockModel, FadedBlock>();
		const unfadeBlock = (block: BlockModel, { parts, restores, added }: FadedBlock) => {
			fadedBlocks.delete(block);
			added.Disconnect();
			for (const part of parts) part.LocalTransparencyModifier = 0;
			// newest first, as each puts back the value it found
			for (let i = restores.size() - 1; i >= 0; i--) restores[i]();
		};
		const unfade = () => {
			for (const [block, state] of fadedBlocks) unfadeBlock(block, state);
		};
		const fadeGui = (gui: GuiObject | UIStroke, fade: number, restores: (() => void)[]) => {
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
		const switchOff = (
			effect: Light | ParticleEmitter | Beam | Trail | Fire | Smoke | Sparkles,
			restores: (() => void)[],
		) => {
			if (!effect.Enabled) return;

			effect.Enabled = false;
			restores.push(() => (effect.Enabled = true));
		};
		const fadeBlock = (block: BlockModel, fadeAmount: number) => {
			const hidden = fadeAmount >= 1;
			const parts = new Set<BasePart | Decal>();
			const restores: (() => void)[] = [];
			const fadeInstance = (instance: Instance) => {
				if (instance.IsA("BasePart") || instance.IsA("Decal")) {
					instance.LocalTransparencyModifier = fadeAmount;
					parts.add(instance);
					// on this client only, which simulates its own character, so the player walks through what they hid
					if (hidden && instance.IsA("BasePart") && instance.CanCollide) {
						instance.CanCollide = false;
						restores.push(() => (instance.CanCollide = true));
					}
				} else if (instance.IsA("GuiObject") || instance.IsA("UIStroke")) {
					fadeGui(instance, fadeAmount, restores);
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
					switchOff(instance, restores);
				}
			};
			for (const instance of block.GetDescendants()) fadeInstance(instance);

			// a block's parts can still be arriving from the server
			const added = block.DescendantAdded.Connect(fadeInstance);
			fadedBlocks.set(block, { amount: fadeAmount, parts, restores, added });
		};
		const isHidden = (group: string | undefined) =>
			group !== undefined && hiddenBlockGroups.getArr().any((path) => BlockGroups.isIn(group, path));
		const fade = () => {
			const open = openBlockGroup.get();
			if (open === undefined && hiddenBlockGroups.size() === 0) return unfade();

			const wanted = new Map<BlockModel, number>();
			const outsideAmount = isolated.get() ? 1 : amount.get();
			for (const block of plot().getBlocks()) {
				const group = groupOf(block);
				if (isHidden(group)) wanted.set(block, 1);
				else if (open !== undefined && !BlockGroups.isIn(group, open)) wanted.set(block, outsideAmount);
			}

			for (const [block, state] of fadedBlocks) {
				if (wanted.get(block) !== state.amount) unfadeBlock(block, state);
			}
			for (const [block, wantedAmount] of wanted) {
				if (!fadedBlocks.has(block)) fadeBlock(block, wantedAmount);
			}
		};
		this.event.subscribeObservable(amount, fade);

		/** Hidden and locked groups kept while build mode is off, so they come back with it */
		let kept: { readonly hidden: readonly string[]; readonly locked: readonly string[] } | undefined;
		this.onEnable(() => {
			if (!kept) return;

			hiddenBlockGroups.setRange(kept.hidden);
			lockedBlockGroups.setRange(kept.locked);
			kept = undefined;
		});
		this.onDisable(() => {
			kept = { hidden: hiddenBlockGroups.getArr(), locked: lockedBlockGroups.getArr() };
			hiddenBlockGroups.clear();
			lockedBlockGroups.clear();
			openBlockGroup.set(undefined);
			isolated.set(false);
			unfade();
		});
		this.onDestroy(unfade);

		const toggle = (set: ObservableCollectionSet<string>, path: string) =>
			set.has(path) ? set.remove(path) : set.add(path);
		const isolate = () => {
			if (openBlockGroup.get() === undefined) {
				report("Open a group to isolate it");
				return;
			}

			isolated.set(!isolated.get());
		};
		const open = (path: string | undefined) => {
			isolated.set(false);
			openBlockGroup.set(path);
		};
		/** Every group except the open one and the groups around it, at the outermost level that leaves those shown */
		const othersThanOpen = (): string[] => {
			const tree = groupTree();
			const kept = openBlockGroup.get();
			const levels = ["", ...(kept === undefined ? [] : BlockGroups.ancestry(kept))];
			return levels.flatmap((level) =>
				(tree.get(level) ?? []).filter((path) => kept === undefined || !BlockGroups.isIn(kept, path)),
			);
		};
		this.parent(
			new ButtonControl(hideAllButton, () => {
				if (hiddenBlockGroups.size() > 0) hiddenBlockGroups.clear();
				else hiddenBlockGroups.setRange(othersThanOpen());
			}),
		).themeButton(theme, "backgroundSecondary");
		this.parent(
			new ButtonControl(collapseAllButton, () => {
				if (collapsed.size() > 0) {
					collapsed.clear();
					return;
				}

				const parents: string[] = [];
				for (const [parent] of groupTree()) {
					if (parent !== "") parents.push(parent);
				}
				collapsed.setRange(parents);
			}),
		).themeButton(theme, "backgroundSecondary");

		/** The group one level inside the open one that holds the block under the cursor */
		const hoveredGroup = (): string | undefined => {
			const block = castCursor("plot")?.block;
			const group = block && groupOf(block);
			if (group === undefined) return;

			return BlockGroups.stepToward(group, openBlockGroup.get());
		};
		this.event.subscribeRegistration(() =>
			keybinds.fromDefinition(groupKeybinds.open).onDown(() => {
				const group = hoveredGroup();
				if (group === undefined) return "Pass";

				open(group);
				return "Sink";
			}),
		);
		this.event.subscribeRegistration(() =>
			keybinds.fromDefinition(groupKeybinds.close).onDown(() => {
				if (openBlockGroup.get() === undefined) return "Pass";

				open(undefined);
				return "Sink";
			}),
		);
		this.event.subscribeRegistration(() =>
			keybinds.fromDefinition(groupKeybinds.isolate).onDown(() => {
				if (openBlockGroup.get() === undefined) return "Pass";

				isolate();
				return "Sink";
			}),
		);
		this.event.subscribeRegistration(() =>
			keybinds.fromDefinition(groupKeybinds.hide).onDown(() => {
				const group = hoveredGroup();
				if (group === undefined) return "Pass";

				hiddenBlockGroups.add(group);
				return "Sink";
			}),
		);

		for (const square of [list.Template.Visibility, list.Template.Delete]) {
			square.Size = UDim2.fromOffset(ICON_SIZE, ICON_SIZE);
		}
		/** Every group as it is listed, folded ones included, once `path` has become `to`, which stands next to `beside` */
		const orderAfter = (path: string, to: string, beside?: { readonly path: string; readonly below: boolean }) => {
			const tree = groupTree();
			const listed = (parent: string): string[] =>
				(tree.get(parent) ?? []).flatmap((group) => [group, ...listed(group)]);
			const order = listed("").map((group) =>
				BlockGroups.isIn(group, path) ? (BlockGroups.moved(group, path, to) ?? group) : group,
			);
			if (!beside) return order;

			const others = order.filter((group) => group !== to);
			others.insert(others.indexOf(beside.path) + (beside.below ? 1 : 0), to);
			return others;
		};
		/**
		 * Moves group `path` and the groups inside it to `to`, next to the group `beside` where given; false when that
		 * would be too deep or too long, or was refused
		 */
		const moveGroup = (
			path: string,
			to: string,
			description: string,
			beside?: { readonly path: string; readonly below: boolean },
		): boolean => {
			const blocks = blocksIn(path);
			const regroup = (group: string | undefined) =>
				group === undefined ? undefined : BlockGroups.moved(group, path, to);
			if (!fitsDepth(blocks.map((block) => regroup(groupOf(block))))) {
				invalidName();
				return false;
			}
			if (to === path && !beside) return true;

			// nothing to keep up while the player has not ordered any
			const ordered =
				beside !== undefined || !BlockGroups.getOrder(plot().instance.WaitForChild("Blocks")).isEmpty();
			const order = ordered ? orderAfter(path, to, beside) : undefined;
			const followed = follow(path, to, false);
			const response = clientBuilding.regroupOperation.execute({
				plot: plot(),
				blocks,
				group: regroup,
				description,
				order,
			});
			if (response.success) followed();
			return response.success;
		};

		const rowTemplate = this.asTemplate(list.Template);
		const rows = this.parent(new ComponentChildren<Control<TreeRowDefinition>>().withParentInstance(list));
		/** The rows as laid out, top to bottom */
		let shownRows: { readonly path: string; readonly instance: TreeRowDefinition }[] = [];

		type Press = {
			readonly path: string;
			readonly row: TreeRowDefinition;
			readonly from: Vector2;
		};
		/** A press on a row's name: a click selects the group's blocks, a second click renames it, a held press or its grip drags it */
		let press: Press | undefined;
		let dragging = false;
		let lastClick: { readonly path: string; readonly at: number } | undefined;
		let marked: { readonly key: string; readonly mark: Instance } | undefined;
		/** The copy of a dragged row that follows the pointer, and what its own row hides meanwhile to leave a gap */
		let lifted:
			{ readonly copy: GuiObject; readonly grabbed: Vector2; readonly hidden: readonly GuiObject[] } | undefined;

		const isPress = (input: InputObject) =>
			input.UserInputType === Enum.UserInputType.MouseButton1 || input.UserInputType === Enum.UserInputType.Touch;
		// an InputObject's position is in the same space as AbsolutePosition, as TouchButtonController notes
		const positionOf = (input: InputObject) => new Vector2(input.Position.X, input.Position.Y);

		type DropTarget = {
			readonly into: string | undefined;
			readonly beside?: { readonly path: string; readonly below: boolean };
		};
		/**
		 * Where a dragged group lands: a row's top third puts it above that row, the bottom third and the gap under it
		 * below, the middle inside that row's group. Under the last row it goes last at the top. Undefined off the list,
		 * or where it is already or cannot go
		 */
		const dropTarget = (dragged: string, at: Vector2): DropTarget | undefined => {
			const min = list.AbsolutePosition;
			const max = min.add(list.AbsoluteSize);
			if (at.X < min.X || at.X > max.X || at.Y < min.Y || at.Y > max.Y) return;

			let over: (typeof shownRows)[number] | undefined;
			for (const row of shownRows) {
				if (row.instance.AbsolutePosition.Y <= at.Y) over = row;
			}
			over ??= shownRows[0];
			if (!over) return;

			const along = (at.Y - over.instance.AbsolutePosition.Y) / over.instance.AbsoluteSize.Y;
			if (along > DROP_EDGE && along < 1 - DROP_EDGE) {
				if (BlockGroups.isIn(over.path, dragged) || over.path === BlockGroups.parentOf(dragged)) return;
				return { into: over.path };
			}
			if (along >= 1 && over === shownRows[shownRows.size() - 1]) {
				const top = groupTree().get("") ?? [];
				const last = top[top.size() - 1];
				return last === dragged ? undefined : { into: undefined, beside: { path: last, below: true } };
			}

			if (BlockGroups.isIn(over.path, dragged)) return;
			return { into: BlockGroups.parentOf(over.path), beside: { path: over.path, below: along >= 0.5 } };
		};

		const scale = () => ancestry(gui)[0];
		/** A point on the screen as a position inside the layer that drags are drawn on, which is scaled as the panel is */
		const inLayer = (at: Vector2) => at.sub(ancestry(gui)[1]?.AbsolutePosition ?? Vector2.zero).div(scale());
		const drawOnTop = (instance: GuiObject) => {
			ServiceIntegrityChecker.whitelistInstance(instance);
			instance.Parent = left.Parent;
		};

		const unmark = () => {
			marked?.mark.Destroy();
			marked = undefined;
		};
		/** Outlines the group a drop would go into, or draws a line where it would go between two */
		const mark = (target: DropTarget | undefined) => {
			const key = target && `${target.into}|${target.beside?.path}|${target.beside?.below}`;
			if (marked?.key === key) return;
			unmark();
			if (!target || key === undefined) return;

			const path = target.beside?.path ?? target.into;
			const holder = shownRows.find((row) => row.path === path)?.instance;
			if (!holder) return;

			// fixme: should be Studio assets, this stroke and the drop line
			if (!target.beside) {
				const stroke = new Instance("UIStroke");
				stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
				stroke.Thickness = DROP_STROKE;
				stroke.Color = color("buttonActive");
				stroke.Parent = holder;
				marked = { key, mark: stroke };
				return;
			}

			const edge = holder.AbsolutePosition.add(new Vector2(0, target.beside.below ? holder.AbsoluteSize.Y : 0));
			const at = inLayer(edge);
			const line = new Instance("Frame");
			line.Name = "GroupDropLine";
			line.BorderSizePixel = 0;
			line.BackgroundColor3 = color("buttonActive");
			line.AnchorPoint = new Vector2(0, 0.5);
			line.Position = UDim2.fromOffset(at.X, at.Y);
			line.Size = UDim2.fromOffset(holder.AbsoluteSize.X / scale(), DROP_LINE);
			line.ZIndex = LIFTED_ZINDEX * 2;
			drawOnTop(line);
			marked = { key, mark: line };
		};

		const moveLifted = (at: Vector2) => {
			if (!lifted) return;

			const position = inLayer(at.sub(lifted.grabbed));
			lifted.copy.Position = UDim2.fromOffset(position.X, position.Y);
		};
		const lift = (row: TreeRowDefinition, at: Vector2) => {
			const copy = row.Clone();
			copy.Name = "LiftedGroup";
			copy.AnchorPoint = Vector2.zero;
			copy.Size = UDim2.fromOffset(row.AbsoluteSize.X / scale(), row.AbsoluteSize.Y / scale());
			copy.FindFirstChild("Branches")?.Destroy();
			copy.BackgroundColor3 = color("backgroundSecondaryLight");
			// the interface draws by ZIndex alone, whatever is inside what
			for (const instance of [copy, ...copy.GetDescendants()]) {
				if (instance.IsA("GuiObject")) instance.ZIndex += LIFTED_ZINDEX;
			}
			// fixme: should be a Studio asset
			const stroke = new Instance("UIStroke");
			stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
			stroke.Thickness = DROP_STROKE;
			stroke.Color = color("buttonActive");
			stroke.Parent = copy;
			const grown = new Instance("UIScale");
			grown.Scale = LIFTED_SCALE;
			grown.Parent = copy;

			const hidden = row.GetChildren().filter((c): c is GuiObject => c.IsA("GuiObject") && c.Visible);
			for (const child of hidden) child.Visible = false;
			row.BackgroundTransparency = GAP_TRANSPARENCY;

			lifted = { copy, grabbed: at.sub(row.AbsolutePosition), hidden };
			moveLifted(at);
			drawOnTop(copy);
		};
		const endPress = () => {
			unmark();
			for (const child of lifted?.hidden ?? []) child.Visible = true;
			lifted?.copy.Destroy();
			lifted = undefined;
			if (press) press.row.BackgroundTransparency = 0;
			list.ScrollingEnabled = true;
			press = undefined;
			dragging = false;
		};
		this.onDisable(endPress);

		this.event.subscribe(UserInputService.InputChanged, (input) => {
			const p = press;
			if (!p) return;
			if (
				input.UserInputType !== Enum.UserInputType.MouseMovement &&
				input.UserInputType !== Enum.UserInputType.Touch
			) {
				return;
			}

			const at = positionOf(input);
			if (!dragging) {
				// moving before the hold is a finger scrolling the list or a slip, neither a drag nor a click
				if (at.sub(p.from).Magnitude > holdSlop) endPress();
				return;
			}

			moveLifted(at);
			mark(dropTarget(p.path, at));
		});
		const pickUp = (path: string) => {
			const p = press;
			if (!p || p.path !== path || dragging) return;

			dragging = true;
			lift(p.row, p.from);
			list.ScrollingEnabled = false;
			mark(dropTarget(p.path, p.from));
		};
		this.event.subscribe(UserInputService.InputEnded, (input) => {
			const p = press;
			if (!p || !isPress(input)) return;

			const dragged = dragging;
			const target = dragged ? dropTarget(p.path, positionOf(input)) : undefined;
			endPress();

			if (dragged) {
				if (!target) return;

				const to = BlockGroups.join(target.into, BlockGroups.nameOf(p.path));
				const { beside } = target;
				const description = to === p.path ? `Reorder group ${to}` : `Move group ${p.path} to ${to}`;
				task.defer(() => moveGroup(p.path, to, description, beside));
				return;
			}

			clickName(p.path, p.row);
		});
		const clickName = (path: string, row: TreeRowDefinition) => {
			if (lastClick && lastClick.path === path && os.clock() - lastClick.at < DOUBLE_CLICK) {
				lastClick = undefined;
				row.GraphName.CaptureFocus();
				return;
			}

			lastClick = { path, at: os.clock() };
			const reachable = blocksIn(path).filter((block) => !isOutOfReach(block));
			BlockSelect.selectBlocksByClick(groupTool.selected, reachable, InputController.isShiftPressed());
		};

		/**
		 * Draws the tree's lines in the space a row is indented by: a line down from each group around it that has
		 * more groups after it, and a branch from its own group's line to its arrow
		 */
		const addBranches = (row: TreeRowDefinition, path: string, tree: ReadonlyMap<string, readonly string[]>) => {
			const depth = BlockGroups.depthOf(path);
			if (depth === 0) return;

			const rowGap = row.FindFirstChildOfClass("UIListLayout")?.Padding.Offset ?? 0;
			const listGap = list.FindFirstChildOfClass("UIListLayout")?.Padding.Offset ?? 0;
			const isLast = (group: string) => {
				const siblings = tree.get(BlockGroups.parentOf(group) ?? "") ?? [];
				return siblings[siblings.size() - 1] === group;
			};
			// under the arrow of the group `level` deep around this one
			const columnX = (level: number) => level * INDENT + (level > 0 ? rowGap : 0) + ARROW_SIZE / 2;

			// fixme: should be a Studio asset
			const branches = new Instance("Frame");
			branches.Name = "Branches";
			branches.BackgroundTransparency = 1;
			branches.Size = new UDim2(0, depth * INDENT, 1, 0);
			branches.LayoutOrder = -4;
			const line = (position: UDim2, size: UDim2) => {
				const frame = new Instance("Frame");
				frame.BorderSizePixel = 0;
				frame.BackgroundColor3 = Colors.white;
				frame.BackgroundTransparency = BRANCH_TRANSPARENCY;
				frame.Position = position;
				frame.Size = size;
				frame.Parent = branches;
			};

			const ancestors = BlockGroups.ancestry(path);
			for (let level = 1; level < depth; level++) {
				if (isLast(ancestors[level])) continue;

				const x = columnX(level - 1) - BRANCH_WIDTH / 2;
				line(new UDim2(0, x, 0, -listGap), new UDim2(0, BRANCH_WIDTH, 1, listGap));
			}

			// up to the bottom of the arrow above, and on down past this row unless it is the last in its group
			const own = columnX(depth - 1);
			const reach = listGap + (ROW_HEIGHT - ARROW_SIZE) / 2;
			line(
				new UDim2(0, own - BRANCH_WIDTH / 2, 0, -reach),
				new UDim2(0, BRANCH_WIDTH, isLast(path) ? 0.5 : 1, isLast(path) ? reach : reach + listGap),
			);
			line(
				new UDim2(0, own, 0.5, -BRANCH_WIDTH / 2),
				new UDim2(0, depth * INDENT - own + rowGap, 0, BRANCH_WIDTH),
			);

			branches.Parent = row;
		};

		const fillList = (tree: ReadonlyMap<string, readonly string[]>, opened: string | undefined) => {
			listRows.clear();
			let count = 0;
			const add = (text: string, depth: number, active: boolean, pick?: () => void) => {
				const row = listRows.add(new Control(listRow()));
				row.instance.Text = text;
				row.instance.LayoutOrder = count++;
				row.instance.UIPadding.PaddingLeft = new UDim(0, 14 + depth * LIST_INDENT);
				row.instance.BackgroundColor3 = color(active ? "buttonActive" : "backgroundSecondary");
				// deferred: it rebuilds the rows, this one included
				if (pick) row.parent(new ButtonControl(row.instance, () => task.defer(pick)));
				else row.instance.Interactable = false;
			};
			const addGroups = (parent: string, depth: number) => {
				for (const path of tree.get(parent) ?? []) {
					add(BlockGroups.nameOf(path), depth, path === opened, () => open(path));
					addGroups(path, depth + 1);
				}
			};

			if ((tree.get("") ?? []).isEmpty()) {
				add("No groups yet", 0, false);
			} else {
				add("All blocks", 0, opened === undefined, () => open(undefined));
				addGroups("", 0);
			}

			const gap = listGui.List.UIListLayout.Padding.Offset;
			const rowsShown = math.min(count, LIST_ROWS_SHOWN);
			listGui.Size = new UDim2(
				listGui.Size.X,
				new UDim(0, rowsShown * (LIST_ROW_HEIGHT + gap) - gap + LIST_PADDING * 2),
			);
		};

		const refresh = () => {
			const tree = groupTree();
			const exists = (path: string) => (tree.get(BlockGroups.parentOf(path) ?? "") ?? []).includes(path);
			const opened = openBlockGroup.get();
			if (opened !== undefined && !exists(opened)) {
				open(undefined);
				return;
			}
			if (opened === undefined) isolated.set(false);

			const gone = (paths: readonly string[]) => paths.filter((path) => !exists(path));
			for (const set of [hiddenBlockGroups, lockedBlockGroups, collapsed]) {
				set.removeRange(gone(set.getArr()));
			}

			showOpened(opened);
			if (listShown.get()) fillList(tree, opened);
			const anyHidden = hiddenBlockGroups.size() > 0;
			hideAllLabel.label.Text = anyHidden ? "SHOW ALL" : "HIDE ALL";
			hideAllLabel.icon.Image = anyHidden ? VISIBLE_ICON : HIDDEN_ICON;
			const anyCollapsed = collapsed.size() > 0;
			collapseAllLabel.label.Text = anyCollapsed ? "EXPAND ALL" : "COLLAPSE ALL";
			collapseAllLabel.icon.Rotation = anyCollapsed ? -90 : 0;
			let nested = false;
			for (const [parent] of tree) {
				if (parent !== "") nested = true;
			}
			for (const [{ icon, label }, usable] of [
				[hideAllLabel, anyHidden || !(tree.get("") ?? []).isEmpty()],
				[collapseAllLabel, anyCollapsed || nested],
			] as const) {
				label.TextTransparency = usable ? 0 : 0.5;
				icon.ImageTransparency = usable ? 0 : 0.5;
			}
			hint.Visible = (tree.get("") ?? []).isEmpty();

			fade();
			endPress();
			if (!groupTool.isEnabled()) return; // the panel is hidden, and equipping the tool refreshes it
			const selected = GuiService.SelectedObject;
			const selectedRow = selected ? shownRows.findIndex((r) => selected.IsDescendantOf(r.instance)) : -1;
			const selectedPath = shownRows[selectedRow]?.path;
			rows.clear();
			shownRows = [];

			// deferred: each of these rebuilds the rows, and destroying a button inside its own click handler unwinds
			// the signal still firing it
			const button = (row: Control<TreeRowDefinition>, instance: GuiButton, action: () => void) =>
				row.parent(new ButtonControl(instance, () => task.defer(action)));
			const iconButton = (row: Control<TreeRowDefinition>, name: string, order: number, image: string) =>
				addRowIcon(row.instance, name, order, image);

			const addRows = (parent: string) => {
				for (const path of tree.get(parent) ?? []) {
					const row = rows.add(new Control(rowTemplate()));
					const inside = tree.get(path) ?? [];
					const parentPath = BlockGroups.parentOf(path);
					const above = BlockGroups.ancestry(path).filter((ancestor) => ancestor !== path);

					styleTreeRow(row.instance, {
						height: ROW_HEIGHT,
						textSize: NAME_TEXT_SIZE,
						background: color(path === opened ? "backgroundSecondaryLight" : "backgroundSecondary"),
						indent: 0,
					});
					addBranches(row.instance, path, tree);
					shownRows.push({ path, instance: row.instance });

					// fixme: should be a Studio asset
					const grip = new Instance("TextButton");
					grip.Name = "Grip";
					grip.Size = new UDim2(0, GRIP_WIDTH, 1, 0);
					grip.BackgroundTransparency = 1;
					grip.AutoButtonColor = false;
					grip.Selectable = false;
					grip.FontFace = new Font(ICON_FONT, Enum.FontWeight.Bold);
					grip.Text = GRIP_ICON;
					grip.TextSize = GRIP_TEXT_SIZE;
					grip.TextColor3 = Colors.white;
					grip.TextTransparency = INHERITED_TRANSPARENCY;
					grip.LayoutOrder = -5;
					grip.Parent = row.instance;
					row.event.subscribe(grip.InputBegan, (input) => {
						if (!isPress(input)) return;
						press = { path, row: row.instance, from: positionOf(input) };
						pickUp(path);
					});

					const expand = iconButton(row, "Expand", -3, ARROW_ICON);
					expand.button.Size = UDim2.fromOffset(ARROW_SIZE, ARROW_SIZE);
					expand.button.Rotation = collapsed.has(path) ? -90 : 0;
					expand.icon.ImageTransparency = inside.isEmpty() ? 1 : 0;
					expand.button.Selectable = !inside.isEmpty();
					if (!inside.isEmpty()) button(row, expand.button, () => toggle(collapsed, path));

					const eye = iconButton(row, "Hide", -2, hiddenBlockGroups.has(path) ? HIDDEN_ICON : VISIBLE_ICON);
					eye.icon.ImageTransparency = above.any((a) => hiddenBlockGroups.has(a))
						? INHERITED_TRANSPARENCY
						: 0;
					button(row, eye.button, () => toggle(hiddenBlockGroups, path));

					const lock = iconButton(row, "Lock", -1, LOCK_ICON);
					lock.icon.ImageTransparency = lockedBlockGroups.has(path)
						? 0
						: above.any((a) => lockedBlockGroups.has(a))
							? INHERITED_TRANSPARENCY
							: OFF_TRANSPARENCY;
					button(row, lock.button, () => toggle(lockedBlockGroups, path));

					const box = row.instance.GraphName;
					const name = BlockGroups.nameOf(path);
					box.Text = name;
					box.TextTransparency = isHidden(path) ? HIDDEN_TEXT_TRANSPARENCY : 0;
					// over the name, so a click selects the group's blocks rather than focusing the box to rename it
					// fixme: should be a Studio asset
					const grab = new Instance("TextButton");
					grab.Name = "Grab";
					grab.Text = "";
					grab.BackgroundTransparency = 1;
					grab.AutoButtonColor = false;
					grab.Size = UDim2.fromScale(1, 1);
					grab.Parent = box;
					row.event.subscribe(grab.InputBegan, (input) => {
						if (!isPress(input)) return;
						press = {
							path,
							row: row.instance,
							from: positionOf(input),
						};
					});
					row.event.subscribe(grab.Activated, (input) => {
						if (input.UserInputType !== Enum.UserInputType.Gamepad1) return;
						clickName(path, row.instance);
					});
					row.parent(new HoldPress(grab, holdSeconds, () => pickUp(path)));
					row.event.subscribe(box.FocusLost, () => {
						const typed = box.Text.trim();
						if (typed === "" || typed === name) {
							box.Text = name;
							return;
						}

						// a name with a slash is a whole path from the top, which moves the group; a leading slash
						// alone moves it to the top
						const isPath = typed.find(BlockGroups.separator, 1, true)[0] !== undefined;
						const parsed = BlockGroups.parse(
							isPath && typed.sub(1, 1) === BlockGroups.separator ? typed.sub(2) : typed,
						);
						const renamed = parsed === undefined || isPath ? parsed : BlockGroups.join(parentPath, parsed);
						if (renamed === undefined) {
							box.Text = name;
							return invalidName();
						}
						if (!moveGroup(path, renamed, `Rename group ${path} to ${renamed}`)) box.Text = name;
					});

					// adds the selected blocks to this group; after the name, before the open and delete buttons
					const append = row.instance.Delete.Clone() as TextButton;
					append.Name = "Append";
					append.FindFirstChild("Icon")?.Destroy();
					append.Text = "+";
					append.TextScaled = true;
					append.FontFace = new Font(append.FontFace.Family, Enum.FontWeight.Regular);
					append.LayoutOrder = 2;
					append.Parent = row.instance;
					button(row, append, () => groupSelected(path, `Add blocks to ${path}`)).themeButton(
						theme,
						"buttonActive",
					);
					row.instance.Visibility.LayoutOrder = 3;
					row.instance.Delete.LayoutOrder = 4;

					const openButton = row.instance.Visibility;
					setSquareIcon(openButton, OPEN_ICON);
					button(row, openButton, () => open(openBlockGroup.get() === path ? undefined : path)).themeButton(
						theme,
						path === opened ? "buttonActive" : "buttonNormal",
					);

					// removes the group and keeps its blocks, which move up into the group around it
					button(row, row.instance.Delete, () => {
						const followed = follow(path, parentPath, true);
						const response = clientBuilding.regroupOperation.execute({
							plot: plot(),
							blocks: blocksIn(path),
							group: (group) =>
								group === undefined ? undefined : BlockGroups.moved(group, path, parentPath),
							description: `Remove group ${path}`,
						});
						if (response.success) followed();
					}).themeButton(theme, "buttonNegative");

					if (!collapsed.has(path)) addRows(path);
				}
			};
			addRows("");

			// the row a gamepad had selected a button of is a new one now
			if (!selected || selectedRow === -1) return;
			const kept =
				shownRows.find((r) => r.path === selectedPath) ??
				shownRows[math.min(selectedRow, shownRows.size() - 1)];
			GuiService.SelectedObject = kept?.instance.FindFirstChild(selected.Name, true) as GuiObject | undefined;
		};

		/** Tools build their markers and lists when equipped, so a change to what they can reach re-equips them */
		const reequip = () => {
			groupTool.selected.clear();
			refresh();

			const tool = toolController.selectedTool.get();
			if (!tool?.isEnabled()) return;
			tool.disable();
			tool.enable();
		};
		this.event.subscribeObservable(openBlockGroup, reequip, true);
		this.event.subscribe(hiddenBlockGroups.changed, reequip);
		this.event.subscribe(lockedBlockGroups.changed, reequip);
		this.event.subscribe(collapsed.changed, refresh);
		this.event.subscribe(plot().changed, refresh);
		this.event.subscribe(
			BlockGroups.orderChanged(plot().instance.WaitForChild("Blocks")),
			() => (groupTool.isEnabled() || listShown.get()) && refresh(),
		);
		// a slot load places its blocks on the server and does not fire the plot's changed
		this.event.subscribeObservable(groupTool.enabledState, (enabled) => enabled && refresh());
		this.event.subscribeObservable(isolated, refresh);
		this.event.subscribeObservable(listShown, (shown) => {
			listGui.Visible = shown;
			refresh();
			if (shown && InputController.inputType.get() === "Gamepad") {
				GuiService.SelectedObject = listRows.getAll()[0]?.instance;
			}
		});
		// either can change the collision or look of a block that stays faded
		const refade = () => {
			unfade();
			refresh();
		};
		this.event.subscribe(actionController.onUndo, refade);
		this.event.subscribe(actionController.onRedo, refade);
	}
}
