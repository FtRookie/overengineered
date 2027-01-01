import { ConfigControlList } from "client/gui/configControls/ConfigControlsList";
import { InputController } from "engine/client/InputController";
import type {
	ConfigControlListDefinition,
	ConfigControlTemplateList,
} from "client/gui/configControls/ConfigControlsList";
import type { ObservableValue } from "engine/shared/event/ObservableValue";

export class PlayerSettingsCamera extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList, value: ObservableValue<PlayerConfig>) {
		super(gui);

		this.addCategory("Camera");
		{
			this.addSlider("Field of View", { min: 1, max: 120, inputStep: 1 }) //
				.initToObjectPart(value, ["graphics", "camera", "fov"], "value");

			const zoom = this.addSlider("Zoom Field of View", { min: 1, max: 120, inputStep: 1 }) //
				.initToObjectPart(value, ["graphics", "camera", "zoomFov"], "value")
				.setDescription("Field of View while the Zoom key is held, set in Keybinds");
			this.event.subscribeObservable(InputController.isTouch, (touch) => zoom.setVisibleAndEnabled(!touch), true);

			this.addToggle("Sensitivity follows Field of View") //
				.initToObjectPart(value, ["graphics", "camera", "fovSensitivity"])
				.setDescription("The camera turns slower as you zoom in, so aiming feels the same");

			this.addToggle("Improved") //
				.initToObjectPart(value, ["graphics", "camera", "improved"]);

			this.addToggle("Strict Follow") //
				.initToObjectPart(value, ["graphics", "camera", "strictFollow"])
				.setDescription("Strictly follow the player");

			this.addToggle("Player Centered") //
				.initToObjectPart(value, ["graphics", "camera", "playerCentered"])
				.setDescription("Center camera at the player instead of the vehicle");
		}
	}
}
