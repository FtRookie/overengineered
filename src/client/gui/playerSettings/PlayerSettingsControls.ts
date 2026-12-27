import { ConfigControlList } from "client/gui/configControls/ConfigControlsList";
import type {
	ConfigControlListDefinition,
	ConfigControlTemplateList,
} from "client/gui/configControls/ConfigControlsList";
import type { ObservableValue } from "engine/shared/event/ObservableValue";

export class PlayerSettingsControls extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList, value: ObservableValue<PlayerConfig>) {
		super(gui);

		this.addCategory("General");
		{
			this.addSlider("Sprint speed", { min: 20, max: 1000, inputStep: 0.01 }) //
				.initToObjectPart(value, ["character", "sprintSpeed"]);
			this.addSlider("Jump power", { min: 0, max: 200, inputStep: 0.01 }) //
				.initToObjectPart(value, ["character", "jumpPower"]);
			this.addToggle("Mortality")
				.setDescription("Take fire and impact damage, lose limbs and die. Always on with PvP")
				.initToObjectPart(value, ["character", "mortality"]);
			this.addToggle("Despawn upon death")
				.setDescription("Return to build mode when you die in ride mode")
				.initToObjectPart(value, ["character", "despawnOnDeath"]);
			this.addToggle("Break build upon death")
				.setDescription("Every block of your build breaks off when you die in ride mode")
				.initToObjectPart(value, ["character", "breakOnDeath"]);
		}

		this.addCategory("Ragdoll");
		{
			this.addToggle("Automatic trigger") //
				.initToObjectPart(value, ["character", "ragdoll", "autoFall"]);

			this.addToggle("Automatic recovery after 4 seconds") //
				.initToObjectPart(value, ["character", "ragdoll", "autoRecovery"]);

			this.addToggle("Automatic recovery when trying to move") //
				.initToObjectPart(value, ["character", "ragdoll", "autoRecoveryByMoving"]);
		}
	}
}
