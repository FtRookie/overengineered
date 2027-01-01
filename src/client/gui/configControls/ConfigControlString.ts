import { ConfigControlBase } from "client/gui/configControls/ConfigControlBase";
import { TextBoxControl } from "engine/client/gui/TextBoxControl";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import type { ConfigControlBaseDefinition } from "client/gui/configControls/ConfigControlBase";
import type { TextBoxControlDefinition } from "engine/client/gui/TextBoxControl";

declare module "client/gui/configControls/ConfigControlsList" {
	export interface ConfigControlTemplateList {
		readonly String: ConfigControlStringDefinition;
	}
}

export type ConfigControlStringDefinition = ConfigControlBaseDefinition & {
	readonly Buttons: GuiObject & {
		readonly TextBox: TextBoxControlDefinition;
	};
};
/** A GuiObject refuses Text of 200000 characters or more */
export const MAX_TEXT_LENGTH = 200_000;

export class ConfigControlString extends ConfigControlBase<ConfigControlStringDefinition, string> {
	/** With `unlimited`, text over the limit can be entered, and is replaced as a whole afterwards */
	constructor(gui: ConfigControlStringDefinition, name: string, unlimited = false) {
		super(gui, name);

		const control = this.parent(new TextBoxControl(gui.Buttons.TextBox));

		const value = new ObservableValue<string>("");
		this.initFromMultiWithDefault(value, () => "");

		if (unlimited) {
			const box = gui.Buttons.TextBox;
			const placeholder = box.PlaceholderText;

			// a script may not set text that long, though a player may type or paste it
			let hidden = false;
			this.event.subscribeObservable(
				value,
				(v) => {
					if (control.text.get() === v) return;

					hidden = v.size() >= MAX_TEXT_LENGTH;
					box.PlaceholderText = hidden ? `${v.size()} characters. Type to replace` : placeholder;
					control.text.set(hidden ? "" : v);
				},
				true,
			);
			this.event.subscribe(control.submitted, (v) => {
				if (hidden && v === "") return;

				hidden = false;
				box.PlaceholderText = placeholder;
				value.set(v);
				this.submit(this.multiMap(() => v));
			});
			return;
		}

		// shown in place of a value the box cannot hold, and locked so focusing it out cannot submit the notice
		let tooLong = false;
		this.event.subscribeObservable(
			value,
			(v) => {
				tooLong = v.size() >= MAX_TEXT_LENGTH;
				gui.Buttons.TextBox.TextEditable = !tooLong;
				control.text.set(tooLong ? `Too long to show (${v.size()} characters)` : v);
			},
			true,
		);
		this.event.subscribeObservable(control.text, (v) => {
			if (tooLong) return;
			value.set(v);
		});
		this.event.subscribe(control.submitted, (v) => {
			if (tooLong) return;
			this.submit(this.multiMap(() => v));
		});
	}
}
