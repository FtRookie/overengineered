import { castCursor } from "client/CursorService";
import { BlockPipetteButton } from "client/gui/controls/BlockPipetteButton";
import { NumberTextBoxControl } from "client/gui/controls/NumberTextBoxControl";
import { ButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import type { EditMode, RotatePivot } from "client/modes/build/BuildingMode";
import type { ObservableValue } from "engine/shared/event/ObservableValue";

type NumberControlDefinition = GuiObject & {
	readonly SubButton: GuiButton;
	readonly AddButton: GuiButton;
	readonly ValueTextBox: TextBox;
};
class NumberControl extends Control<NumberControlDefinition> {
	constructor(gui: NumberControlDefinition, value: ObservableValue<number>) {
		super(gui);

		this.add(new ButtonControl(gui.AddButton, () => value.set(value.get() * 2)));
		this.add(new ButtonControl(gui.SubButton, () => value.set(value.get() / 2)));
		this.add(new NumberTextBoxControl(gui.ValueTextBox, value));
	}
}

type DoubleSwitchDefinition = GuiObject & {
	readonly Frame: GuiObject;
	readonly LocalButton: GuiButton;
	readonly GlobalButton: GuiButton;
};
class DoubleSwitch extends Control<DoubleSwitchDefinition> {
	constructor(gui: DoubleSwitchDefinition, mode: ObservableValue<EditMode>) {
		super(gui);

		this.event.subscribeObservable(
			mode,
			(mode) => {
				gui.Frame.AnchorPoint = new Vector2(mode === "local" ? 0 : 1, 0);
				gui.Frame.Position = new UDim2(mode === "local" ? 0 : 1, 0, 0, 0);
			},
			true,
		);

		this.add(new ButtonControl(gui.LocalButton, () => mode.set("local")));
		this.add(new ButtonControl(gui.GlobalButton, () => mode.set("global")));
	}
}

type PivotSwitchDefinition = GuiObject & {
	readonly Frame: GuiObject;
	readonly Rect: GuiButton;
	readonly Sphere: GuiButton;
	readonly Custom: GuiButton;
};
class PivotSwitch extends Control<PivotSwitchDefinition> {
	constructor(
		gui: PivotSwitchDefinition,
		pivot: ObservableValue<RotatePivot>,
		custom: ObservableValue<Vector3 | undefined>,
	) {
		super(gui);

		this.event.subscribeObservable(
			pivot,
			(pivot) => {
				const x = pivot === "rect" ? 0 : pivot === "sphere" ? 0.5 : 1;
				gui.Frame.AnchorPoint = new Vector2(x, 0);
				gui.Frame.Position = new UDim2(x, 0, 0, 0);
			},
			true,
		);

		this.add(new ButtonControl(gui.Rect, () => pivot.set("rect")));
		this.add(new ButtonControl(gui.Sphere, () => pivot.set("sphere")));

		const pipette = this.add(new BlockPipetteButton(gui.Custom));
		pipette.onStart.Connect(() => pivot.set("custom"));
		pipette.onSelect.Connect((selected) => {
			// a block turns around its centre, anything else around the point clicked on it
			if (!selected.IsA("BasePart")) return custom.set(selected.GetPivot().Position);
			custom.set(castCursor("world")?.position ?? selected.Position);
		});
	}
}

export type GridEditorControlDefinition = GuiObject & {
	readonly Move: GuiObject & {
		readonly Control: NumberControlDefinition;
	};
	readonly Rotate: GuiObject & {
		readonly Control: NumberControlDefinition;
	};
	readonly ShapeThickness: GuiObject & {
		readonly Control: NumberControlDefinition;
	};
	readonly RelativeSwitch: DoubleSwitchDefinition;
	readonly PivotSwitch: PivotSwitchDefinition;
};
export class GridEditorControl extends Control<GridEditorControlDefinition> {
	constructor(
		gui: GridEditorControlDefinition,
		moveStep: ObservableValue<number>,
		rotateStep: ObservableValue<number>,
		shapeThickness: ObservableValue<number>,
		mode?: ObservableValue<EditMode>,
		pivot?: {
			readonly pivot: ObservableValue<RotatePivot>;
			readonly custom: ObservableValue<Vector3 | undefined>;
		},
	) {
		super(gui);

		gui.RelativeSwitch.Visible = mode !== undefined;
		if (mode) {
			this.add(new DoubleSwitch(gui.RelativeSwitch, mode));
		}

		gui.PivotSwitch.Visible = pivot !== undefined;
		if (pivot) {
			this.add(new PivotSwitch(gui.PivotSwitch, pivot.pivot, pivot.custom));
		}

		this.add(new NumberControl(gui.Move.Control, moveStep));
		this.add(new NumberControl(gui.Rotate.Control, rotateStep));
		this.add(new NumberControl(gui.ShapeThickness.Control, shapeThickness));
	}
}
