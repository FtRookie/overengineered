import { ConfigControlBase } from "client/gui/configControls/ConfigControlBase";
import { SoundEditorPopup } from "client/gui/popup/SoundEditorPopup";
import { Control } from "engine/client/gui/Control";
import { TextBoxControl } from "engine/client/gui/TextBoxControl";
import { Objects } from "engine/shared/fixes/Objects";
import type { ConfigControlBaseDefinition } from "client/gui/configControls/ConfigControlBase";
import type { SoundEditorFields } from "client/gui/popup/SoundEditorPopup";
import type { PopupController } from "client/gui/PopupController";
import type { TextBoxControlDefinition } from "engine/client/gui/TextBoxControl";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";

declare module "client/gui/configControls/ConfigControlsList" {
	export interface ConfigControlTemplateList {
		readonly Sound: ConfigControlSoundDefinition;
	}
}

export type ConfigControlSoundDefinition = ConfigControlBaseDefinition & {
	readonly Buttons: GuiObject & {
		readonly TextBox: TextBoxControlDefinition;
		readonly Open: GuiButton;
	};
};

/** What the editor sets besides the sound value, read when it opens; `closed` runs when it is closed */
export type ConfigControlSoundExtras = Omit<SoundEditorFields, "sound"> & { readonly closed?: () => void };

@injectable
export class ConfigControlSound extends ConfigControlBase<ConfigControlSoundDefinition, BlockLogicTypes.SoundValue> {
	@inject private readonly popupController: PopupController = undefined!;

	constructor(
		gui: ConfigControlSoundDefinition,
		name: string,
		defaultValue: BlockLogicTypes.SoundValue,
		extras: () => ConfigControlSoundExtras,
	) {
		super(gui, name);

		const control = this.parent(new TextBoxControl(gui.Buttons.TextBox));
		const shownId = () => this.multiOf(this.multiMap((_, v) => v.id)) ?? "";
		this.valueChanged(() => control.text.set(shownId()));
		this.event.subscribe(control.submitted, (value) => {
			if (value === shownId()) return;
			this.submit(this.multiMap((_, v) => ({ ...v, id: value })));
		});

		let popup: SoundEditorPopup | undefined;
		this.onDestroy(() => popup?.destroy());

		this.parent(new Control(gui.Buttons.Open)).addButtonAction(() => {
			const { closed, ...fields } = extras();
			popup = new SoundEditorPopup({
				...fields,
				sound: {
					values: () => Objects.values(this.multiMap((_, v) => v)),
					edit: (change) => this.submit(this.multiMap((_, v) => change(v))),
					default: defaultValue,
				},
			});
			if (closed) popup.onDestroy(closed);

			this.popupController.showPopup(popup);
		});
	}
}
