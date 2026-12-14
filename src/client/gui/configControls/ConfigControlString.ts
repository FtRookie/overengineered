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
	constructor(gui: ConfigControlStringDefinition, name: string) {
		super(gui, name);

		const control = this.parent(new TextBoxControl(gui.Buttons.TextBox));

		const value = new ObservableValue<string>("");
		this.initFromMultiWithDefault(value, () => "");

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
