import { ConfigControlString } from "client/gui/configControls/ConfigControlString";
import { CataloguePopup } from "client/gui/popup/CataloguePopup";
import { Control } from "engine/client/gui/Control";
import type { ConfigControlStringDefinition } from "client/gui/configControls/ConfigControlString";
import type { PopupController } from "client/gui/PopupController";

declare module "client/gui/configControls/ConfigControlsList" {
	export interface ConfigControlTemplateList {
		readonly Image: ConfigControlImageDefinition;
	}
}

export type ConfigControlImageDefinition = ConfigControlStringDefinition & {
	readonly Buttons: GuiObject & {
		readonly Open: GuiButton;
	};
};

/** An image's id, typed or picked in the Catalogue */
@injectable
export class ConfigControlImage extends ConfigControlString {
	@inject private readonly popupController: PopupController = undefined!;

	constructor(gui: ConfigControlImageDefinition, name: string) {
		super(gui, name);

		let popup: CataloguePopup | undefined;
		this.onDestroy(() => popup?.destroy());

		this.parent(new Control(gui.Buttons.Open)).addButtonAction(() => {
			popup = new CataloguePopup("Images", (id) => this.submit(this.multiMap(() => id)));
			this.popupController.showPopup(popup);
		});
	}
}
