import { FloatingWindow } from "client/gui/FloatingWindow";
import { ButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import { initDragging } from "engine/client/gui/Draggable";
import { Interface } from "engine/client/gui/Interface";
import { initResizing } from "engine/client/gui/Resizable";
import { Component } from "engine/shared/component/Component";
import { ComponentChildren } from "engine/shared/component/ComponentChildren";
import type { FloatingWindowDefinition } from "client/gui/FloatingWindow";
import type { GraphGroup, GraphSessionStore } from "client/gui/graph/GraphSessionStore";
import type { ObservableValue } from "engine/shared/event/ObservableValue";

const VISIBLE_ICON = "rbxassetid://13321848320";
const HIDDEN_ICON = "rbxassetid://125716871945612";
const DELETE_ICON = "rbxassetid://12539349041";

// the Blocks panel's search strip and square buttons: their corners, and the placeholder colour, which its
// "NO RESULTS" text shares
const STRIP_CORNER = 10;
const BUTTON_CORNER = 8;
const MUTED_TEXT = Color3.fromRGB(205, 217, 221);
const STRIP_GAP = 5;
const HINT_TEXT_SIZE = 14;
const HINT_SIDE_PADDING = 0.15;
// how much of a square button its icon fills, leaving a margin around it as the bottom bar's buttons do
const SQUARE_ICON_SCALE = 0.6;

/** Width is fixed by the template; only the height is grabbable, and only from the bottom edge. */
const MIN_SIZE = new Vector2(0, 120);

export type TreeRowDefinition = GuiObject & {
	readonly GraphName: TextBox;
	readonly Visibility: ImageButton;
	readonly Delete: GuiButton;
};
export type NameStripDefinition = GuiObject & {
	readonly GroupName: TextBox;
	readonly AddGroup: TextButton;
};
type GraphManagerDefinition = FloatingWindowDefinition & {
	readonly TextLabel: GuiObject;
	readonly Content: GuiObject & {
		readonly Frame: NameStripDefinition;
		/** Scrolls on its own: AutomaticCanvasSize grows the canvas as rows are added, so nothing here sizes it. */
		readonly List: ScrollingFrame & {
			readonly Template: TreeRowDefinition;
		};
	};
};

/**
 * Draws the manager's name box and add button the way the Blocks panel draws its search strip: the box fills the
 * row with its text centred, and the add button is a "+" square at the end. Shared with the Groups panel, which is
 * cloned from the same template
 */
export function styleNameStrip(strip: NameStripDefinition, height: number, placeholder: string): void {
	strip.Size = new UDim2(1, 0, 0, height);

	const box = strip.GroupName;
	box.Size = new UDim2(1, -(height + STRIP_GAP), 1, 0);
	box.FontFace = new Font(box.FontFace.Family, Enum.FontWeight.Regular);
	box.TextScaled = true;
	box.TextXAlignment = Enum.TextXAlignment.Center;
	box.PlaceholderText = placeholder;
	box.PlaceholderColor3 = MUTED_TEXT;
	const padding = box.FindFirstChildOfClass("UIPadding");
	if (padding) {
		padding.PaddingTop = new UDim(0.1, 0);
		padding.PaddingBottom = new UDim(0.1, 0);
	}

	const add = strip.AddGroup;
	add.Size = UDim2.fromOffset(height, height);
	add.Text = "+";
	add.TextScaled = true;
	add.FontFace = new Font(add.FontFace.Family, Enum.FontWeight.Regular);
	add.FindFirstChildOfClass("UIPadding")?.Destroy();

	const boxCorner = box.FindFirstChildOfClass("UICorner");
	if (boxCorner) boxCorner.CornerRadius = new UDim(0, STRIP_CORNER);
	const addCorner = add.FindFirstChildOfClass("UICorner");
	if (addCorner) addCorner.CornerRadius = new UDim(0, BUTTON_CORNER);
}

/**
 * Lays out a list row the way the Groups panel's tree does: the row carries the background, its name sits on it in
 * bold on the left with no box of its own, and the delete square shows the delete icon instead of a letter. Shared
 * with the Groups panel, whose rows come from the same template
 */
export function styleTreeRow(
	row: TreeRowDefinition,
	style: { readonly height: number; readonly textSize: number; readonly background: Color3; readonly indent: number },
): void {
	const padding = new Instance("UIPadding");
	padding.PaddingLeft = new UDim(0, 4 + style.indent);
	padding.PaddingRight = new UDim(0, 3);
	padding.Parent = row;
	row.Size = new UDim2(1, 0, 0, style.height);
	row.BackgroundColor3 = style.background;
	row.BackgroundTransparency = 0;

	const box = row.GraphName;
	box.BackgroundTransparency = 1;
	box.TextXAlignment = Enum.TextXAlignment.Left;
	box.FontFace = new Font(box.FontFace.Family, Enum.FontWeight.Bold);
	// the interface's UIScale already shrinks the text per device; TextScaled also wraps, which turned a long name into
	// unreadable lines a few pixels high
	box.TextScaled = false;
	box.TextWrapped = false;
	box.TextSize = style.textSize;
	box.TextTruncate = Enum.TextTruncate.AtEnd;

	if (row.Delete.IsA("TextButton")) row.Delete.Text = "";
	setSquareIcon(row.Delete, DELETE_ICON);
}

/**
 * Shows `image` centred in a square button with a margin around it. An ImageButton's own image fills the whole button
 * whatever its UIPadding, so the icon is a child instead
 */
export function setSquareIcon(button: GuiButton, image: string): void {
	if (button.IsA("ImageButton")) button.Image = "";

	let icon = button.FindFirstChild("Icon") as ImageLabel | undefined;
	if (!icon) {
		icon = new Instance("ImageLabel");
		icon.Name = "Icon";
		icon.AnchorPoint = new Vector2(0.5, 0.5);
		icon.Position = UDim2.fromScale(0.5, 0.5);
		icon.Size = UDim2.fromScale(SQUARE_ICON_SCALE, SQUARE_ICON_SCALE);
		icon.BackgroundTransparency = 1;
		icon.ScaleType = Enum.ScaleType.Fit;
		icon.Parent = button;
	}
	icon.Image = image;
}

/** An icon button on the row's own background, placed by `order` among the row's parts; the name is at 1 */
export function addRowIcon(
	row: TreeRowDefinition,
	name: string,
	order: number,
	image: string,
): { readonly button: ImageButton; readonly icon: ImageLabel } {
	const button = row.Visibility.Clone();
	button.Name = name;
	button.LayoutOrder = order;
	button.BackgroundTransparency = 1;
	button.FindFirstChild("Icon")?.Destroy();
	setSquareIcon(button, image);
	button.Parent = row;

	return { button, icon: button.FindFirstChild("Icon") as ImageLabel };
}

/** A line telling how to add the first entry, drawn like the Blocks panel's "NO RESULTS"; show it while the list is empty */
export function createEmptyHint(
	list: GuiObject,
	strip: NameStripDefinition,
	text: string,
	textSize = HINT_TEXT_SIZE,
): TextLabel {
	const hint = new Instance("TextLabel");
	hint.Name = "Hint";
	hint.Size = UDim2.fromScale(1, 1);
	hint.BackgroundTransparency = 1;
	hint.FontFace = new Font(strip.GroupName.FontFace.Family, Enum.FontWeight.SemiBold);
	hint.TextColor3 = MUTED_TEXT;
	hint.TextSize = textSize;
	hint.TextWrapped = true;
	hint.Text = text;
	hint.LayoutOrder = -1;

	const padding = new Instance("UIPadding");
	padding.PaddingLeft = new UDim(HINT_SIDE_PADDING, 0);
	padding.PaddingRight = new UDim(HINT_SIDE_PADDING, 0);
	padding.Parent = hint;
	hint.Parent = list;

	return hint;
}

class GraphManagerRow extends Control<TreeRowDefinition> {
	constructor(gui: TreeRowDefinition, group: GraphGroup, remove: () => void) {
		super(gui);

		styleTreeRow(gui, {
			height: gui.Size.Y.Offset,
			textSize: gui.GraphName.TextSize,
			background: gui.GraphName.BackgroundColor3,
			indent: 0,
		});
		// the eye goes before the name on the row's background, as in the Groups panel
		gui.Visibility.LayoutOrder = -1;
		gui.Visibility.BackgroundTransparency = 1;

		gui.GraphName.Text = group.name;
		// The window title polls group.name every redraw, so it picks the new name up without a signal here.
		// An empty or whitespace-only box reverts rather than leaving a group with no way to tell it apart.
		this.event.subscribe(gui.GraphName.FocusLost, () => {
			const typed = gui.GraphName.Text.trim();
			if (typed === "") {
				gui.GraphName.Text = group.name;
				return;
			}

			group.name = typed;
			gui.GraphName.Text = typed;
		});

		this.event.subscribeObservable(
			group.visible,
			(visible) => setSquareIcon(gui.Visibility, visible ? VISIBLE_ICON : HIDDEN_ICON),
			true,
			true,
		);

		this.parent(new ButtonControl(gui.Visibility, () => group.visible.toggle()));
		// Deferred: removing the group destroys this row, and destroying a button inside its own click handler
		// unwinds the signal that is still firing it.
		this.parent(new ButtonControl(gui.Delete, () => task.defer(remove)));
	}
}

/** The always-available window listing every graph group, with the per-group show/hide and delete. */
export class GraphManagerWindow extends Component {
	constructor(store: GraphSessionStore, visible: ObservableValue<boolean>) {
		super();

		const template = Interface.getInterface<{
			Floating: { GraphManager: GraphManagerDefinition };
		}>().Floating.GraphManager;

		const gui = template.Clone();
		gui.Parent = template.Parent;

		const window = this.parent(FloatingWindow.create(gui));
		this.event.subscribeObservable(visible, (v) => window.setVisibleAndEnabled(v), true);

		initDragging(this.event, gui.TextLabel, gui);
		// Bottom only: the title bar owns the top, and the width is whatever the rows need.
		initResizing(this.event, gui, { min: MIN_SIZE, edges: { left: false, right: false, top: false } });

		const rowTemplate = this.asTemplate(gui.Content.List.Template);
		const rows = this.parent(new ComponentChildren<GraphManagerRow>().withParentInstance(gui.Content.List));

		styleNameStrip(gui.Content.Frame, gui.Content.Frame.Size.Y.Offset, "New graph name..");
		const hint = createEmptyHint(gui.Content.List, gui.Content.Frame, "Type a name, press\u{A0}+");

		const nameBox = gui.Content.Frame.GroupName;
		this.parent(
			new ButtonControl(gui.Content.Frame.AddGroup, () => {
				const typed = nameBox.Text.trim();
				store.addGroup(typed !== "" ? typed : `Graph ${store.groups.get().size() + 1}`);
				nameBox.Text = "";
			}),
		);

		// The list is short and only changes on an explicit add or delete, so a full rebuild is cheaper to reason
		// about than diffing, and costs nothing between edits.
		this.event.subscribeCollection(
			store.groups,
			() => {
				rows.clear();
				hint.Visible = store.groups.get().isEmpty();
				for (const group of store.groups.get()) {
					rows.add(new GraphManagerRow(rowTemplate(), group, () => store.removeGroup(group)));
				}
			},
			true,
			true,
		);
	}
}
