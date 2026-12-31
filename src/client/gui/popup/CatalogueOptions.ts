import { Control } from "engine/client/gui/Control";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import type { Theme, ThemeColorKey } from "client/Theme";

/** Buttons of which one is on; the value is that one's name. One with a UIStroke is outlined rather than colored */
@injectable
export class OptionFilter extends Control {
	readonly value;

	constructor(
		gui: GuiObject,
		private readonly initial: string,
	) {
		super(gui);

		this.value = new ObservableValue<string>(initial);
		this.$onInjectAuto((theme: Theme) => {
			for (const button of gui.GetDescendants()) {
				if (!button.IsA("GuiButton")) continue;

				const name = button.Name;
				const control = this.parent(new Control(button)).addButtonAction(() => this.value.set(name));
				const outline = button.FindFirstChildOfClass("UIStroke");
				if (outline) {
					control.event.subscribeObservable(this.value, (v) => (outline.Enabled = v === name), true);
					continue;
				}
				control.themeButton(
					theme,
					this.value.createBased((v): ThemeColorKey => (v === name ? "buttonActive" : "backgroundSecondary")),
				);
			}
		});
	}

	reset() {
		this.value.set(this.initial);
	}
}

/** Buttons of which any number is on; the value has their names */
@injectable
export class ToggleFilter extends Control {
	readonly value = new ObservableValue<readonly string[]>([]);

	constructor(gui: GuiObject) {
		super(gui);

		this.$onInjectAuto((theme: Theme) => {
			for (const button of gui.GetDescendants()) {
				if (!button.IsA("GuiButton")) continue;

				const name = button.Name;
				this.parent(new Control(button))
					.addButtonAction(() => {
						const on = this.value.get();
						this.value.set(on.includes(name) ? on.filter((n) => n !== name) : [...on, name]);
					})
					.themeButton(
						theme,
						this.value.createBased((on): ThemeColorKey =>
							on.includes(name) ? "buttonActive" : "backgroundSecondary",
						),
					);
			}
		});
	}

	reset() {
		this.value.set([]);
	}
}
