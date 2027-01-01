import { UserInputService } from "@rbxts/services";
import { FloatingWindow } from "client/gui/FloatingWindow";
import { ButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import { initDragging } from "engine/client/gui/Draggable";
import { HoldPress, holdSeconds, holdSlop } from "engine/client/gui/HoldPress";
import { Interface } from "engine/client/gui/Interface";
import { initResizing } from "engine/client/gui/Resizable";
import { Component } from "engine/shared/component/Component";
import { ComponentChild } from "engine/shared/component/ComponentChild";
import { ComponentChildren } from "engine/shared/component/ComponentChildren";
import { Colors } from "shared/Colors";
import type { FloatingWindowDefinition } from "client/gui/FloatingWindow";
import type { GraphGroup, GraphSessionStore } from "client/gui/graph/GraphSessionStore";
import type { Theme } from "client/Theme";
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

// dragging a row onto another, as the Groups panel drags its rows
const DROP_STROKE = 2;
const DRAGGED_TRANSPARENCY = 0.5;
/** How far a merged group's row sits in under the group whose window shows it */
const GUEST_INDENT = 16;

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

	// the icons added to a row are clones of these
	row.Visibility.Selectable = true;
	row.Delete.Selectable = true;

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
	constructor(
		gui: TreeRowDefinition,
		group: GraphGroup,
		remove: () => void,
		indent: number,
		pressed: (input: InputObject) => void,
		held: () => void,
	) {
		super(gui);

		styleTreeRow(gui, {
			height: gui.Size.Y.Offset,
			textSize: gui.GraphName.TextSize,
			background: gui.GraphName.BackgroundColor3,
			indent,
		});

		// over the name, so a held press picks the row up to drag it and a quick click renames it
		const grab = new Instance("TextButton");
		grab.Name = "Grab";
		grab.Text = "";
		grab.BackgroundTransparency = 1;
		grab.AutoButtonColor = false;
		grab.Selectable = false;
		grab.Size = UDim2.fromScale(1, 1);
		grab.Parent = gui.GraphName;
		this.event.subscribe(grab.InputBegan, pressed);
		this.parent(new HoldPress(grab, holdSeconds, held));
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

		const list = gui.Content.List;
		let strokeColor = Colors.white;
		this.$onInjectAuto((theme: Theme) => (strokeColor = theme.get("buttonActive").get()));

		/** The rows as laid out, top to bottom */
		let shownRows: { readonly group: GraphGroup; readonly instance: TreeRowDefinition }[] = [];
		type Press = {
			readonly group: GraphGroup;
			readonly row: TreeRowDefinition;
			readonly from: Vector2;
		};
		let press: Press | undefined;
		let dragging = false;
		let marked: { readonly into: GraphGroup | undefined; readonly stroke: UIStroke } | undefined;

		const isPress = (input: InputObject) =>
			input.UserInputType === Enum.UserInputType.MouseButton1 || input.UserInputType === Enum.UserInputType.Touch;
		// an InputObject's position is in the same space as AbsolutePosition, as TouchButtonController notes
		const positionOf = (input: InputObject) => new Vector2(input.Position.X, input.Position.Y);

		/**
		 * Where a dragged group lands: onto another row shows it in that row's window, anywhere else back in its own.
		 * Undefined where the drop would change nothing
		 */
		const dropTarget = (
			dragged: GraphGroup,
			at: Vector2,
		): { readonly into: GraphGroup | undefined } | undefined => {
			const isOver = (item: GuiObject) => {
				const min = item.AbsolutePosition;
				const max = min.add(item.AbsoluteSize);
				return at.X >= min.X && at.X <= max.X && at.Y >= min.Y && at.Y <= max.Y;
			};
			// a row scrolled out of the list still has a position on the screen
			const into = isOver(list) ? shownRows.find((row) => isOver(row.instance))?.group : undefined;

			const host = into?.mergedInto.get() ?? into;
			if (host === dragged || host === dragged.mergedInto.get()) return;

			return { into: host };
		};
		const unmark = () => {
			marked?.stroke.Destroy();
			marked = undefined;
		};
		/** Outlines the row a drop would merge into, or the whole list for a split */
		const mark = (target: { readonly into: GraphGroup | undefined } | undefined) => {
			if (marked && target && marked.into === target.into) return;
			unmark();
			if (!target) return;

			const holder = target.into ? shownRows.find((row) => row.group === target.into)?.instance : list;
			if (!holder) return;

			const stroke = new Instance("UIStroke");
			stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
			stroke.Thickness = DROP_STROKE;
			stroke.Color = strokeColor;
			stroke.Parent = holder;
			marked = { into: target.into, stroke };
		};
		/** Listens to the pointer only from a press on a row to its release, not for the whole session */
		const pressListener = this.parent(new ComponentChild<Component>(true));
		const endPress = () => {
			unmark();
			if (press) press.row.BackgroundTransparency = 0;
			list.ScrollingEnabled = true;
			press = undefined;
			dragging = false;

			// deferred: this runs inside the listener's own InputEnded, and destroying it there unwinds that signal
			const listener = pressListener.get();
			if (listener) task.defer(() => pressListener.get() === listener && pressListener.clear());
		};
		this.onDisable(endPress);

		const moved = (input: InputObject) => {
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

			mark(dropTarget(p.group, at));
		};
		const pickUp = (group: GraphGroup) => {
			const p = press;
			if (!p || p.group !== group || dragging) return;

			dragging = true;
			p.row.BackgroundTransparency = DRAGGED_TRANSPARENCY;
			list.ScrollingEnabled = false;
			mark(dropTarget(p.group, p.from));
		};
		const released = (input: InputObject) => {
			const p = press;
			if (!p || !isPress(input)) return;

			const dragged = dragging;
			const target = dragged ? dropTarget(p.group, positionOf(input)) : undefined;
			endPress();

			if (dragged) {
				// deferred: merging rebuilds the rows, and the row that started this press is one of them
				if (target) task.defer(() => store.merge(p.group, target.into));
				return;
			}

			p.row.GraphName.CaptureFocus();
		};

		// The list is short and only changes on an explicit add, delete, merge or split, so a full rebuild is cheaper
		// to reason about than diffing, and costs nothing between edits.
		const rebuild = () => {
			endPress();
			rows.clear();
			shownRows = [];
			hint.Visible = store.groups.get().isEmpty();

			const addRow = (group: GraphGroup, indent: number) => {
				const instance = rowTemplate();
				const pressed = (input: InputObject) => {
					if (!isPress(input)) return;
					press = {
						group,
						row: instance,
						from: positionOf(input),
					};

					const listener = pressListener.set(new Component());
					listener.event.subscribe(UserInputService.InputChanged, moved);
					listener.event.subscribe(UserInputService.InputEnded, released);
				};

				rows.add(
					new GraphManagerRow(
						instance,
						group,
						() => store.removeGroup(group),
						indent,
						pressed,
						() => pickUp(group),
					),
				);
				instance.LayoutOrder = shownRows.size();
				shownRows.push({ group, instance });
			};

			for (const group of store.groups.get()) {
				if (group.mergedInto.get()) continue;

				addRow(group, 0);
				for (const guest of store.guestsOf(group)) addRow(guest, GUEST_INDENT);
			}
		};
		this.event.subscribeCollection(store.groups, rebuild, true, true);
		this.event.subscribe(store.mergesChanged, rebuild);
	}
}
