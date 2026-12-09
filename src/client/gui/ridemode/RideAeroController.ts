import { AeroReadout, AeroVisualizer } from "client/blocks/AeroVisualizer";
import { CheckBoxControl } from "client/gui/controls/CheckBoxControl";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { Component } from "engine/shared/component/Component";
import { ComponentChild } from "engine/shared/component/ComponentChild";
import { WingBlocks } from "shared/blocks/blocks/grouped/WingsBlocks";
import type { ClientMachine } from "client/blocks/ClientMachine";
import type { CheckBoxControlDefinition } from "client/gui/controls/CheckBoxControl";
import type { WindowPositionController } from "client/gui/WindowPositions";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { ObservableValue } from "engine/shared/event/ObservableValue";
import type { WingsBlockLogic } from "shared/blocks/blocks/grouped/WingsBlocks";

/**
 * The aerodynamics window of one ride. Physics settings are locked during a ride, so the aerodynamics mode read at the
 * start holds for all of it
 */
export class RideAeroController extends Component {
	/** Whether the machine has anything for the window to show; without it, no window is made */
	readonly available: boolean;

	constructor(
		machine: ClientMachine,
		visible: ObservableValue<boolean>,
		playerData: PlayerDataStorage,
		windowPositions: WindowPositionController,
	) {
		super();

		const wingLogic = WingBlocks[0].logic!.ctor;
		const surfaces = machine.blocks
			.getAll()
			.filter((b): b is WingsBlockLogic => b instanceof wingLogic)
			.map((b) => b.instance.WingSurface);

		// simplified wings carry their own forces; the realistic modes are Roblox fluid forces on the whole vehicle
		const simplified = playerData.config.get().environment.physics.simplified_aerodynamics;
		this.available = simplified ? surfaces.size() > 0 : machine.blocks.getAll().size() > 0;
		if (!this.available) return;

		const template = Interface.getInterface<{
			Floating: {
				AeroDebug: GuiObject & {
					readonly TextLabel: GuiObject;
					readonly Tint: GuiObject & { readonly Control: CheckBoxControlDefinition };
					readonly Values: GuiObject & { readonly Control: CheckBoxControlDefinition };
					readonly Readout: GuiObject & { readonly Text: TextLabel };
					readonly Pressure: GuiObject & { readonly Control: CheckBoxControlDefinition };
				};
			};
		}>().Floating.AeroDebug;
		const gui = template.Clone();

		const window = this.parent(new Control(gui));
		window.instance.Parent = template.Parent;
		windowPositions.attach(window.event, gui.TextLabel, gui, "AeroVisualizer", { min: new Vector2(150, 0) });
		window.event.subscribeObservable(visible, (visible) => (gui.Visible = visible), true);

		const checked = (control: CheckBoxControl) =>
			window.event.addObservable(control.value.fReadonlyCreateBased((v) => v === true));

		gui.Tint.Visible = simplified;
		gui.Values.Visible = simplified;
		gui.Readout.Visible = !simplified;
		gui.Pressure.Visible = !simplified;

		if (!simplified) {
			const pressure = checked(window.add(new CheckBoxControl(gui.Pressure.Control)));
			const parts = () => {
				const result: BasePart[] = [];
				for (const block of machine.blocks.getAll()) {
					const primary = block.instance?.PrimaryPart;
					if (primary) result.push(primary);
				}
				return result;
			};

			const readout = this.parent(new ComponentChild(true));
			window.event.subscribeObservable(
				visible,
				(visible) => {
					if (visible) readout.set(new AeroReadout(parts, gui.Readout.Text, pressure));
					else readout.clear();
				},
				true,
			);
			return;
		}

		const tint = checked(window.add(new CheckBoxControl(gui.Tint.Control)));
		const values = checked(window.add(new CheckBoxControl(gui.Values.Control)));

		const visualizer = this.parent(new ComponentChild(true));
		const update = () => {
			const shown = tint.get() || values.get();
			if (shown && !visualizer.get()) {
				visualizer.set(new AeroVisualizer(surfaces, tint, values));
			} else if (!shown) {
				visualizer.clear();
			}
		};
		window.event.subscribeObservable(tint, update);
		window.event.subscribeObservable(values, update);
	}
}
