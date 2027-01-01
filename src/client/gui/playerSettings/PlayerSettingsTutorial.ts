import { ConfigControlList } from "client/gui/configControls/ConfigControlsList";
import { BasicCarTutorial } from "client/tutorial/tutorials/BasicCarTutorial";
import { BasicPlaneTutorial } from "client/tutorial/tutorials/BasicPlaneTutorial";
import { PlaneTutorial } from "client/tutorial2/tutorials/PlaneTutorial";
import { PlaneTutorialV3 } from "client/tutorial2/tutorials/PlaneTutorialV3";
import type {
	ConfigControlListDefinition,
	ConfigControlTemplateList,
} from "client/gui/configControls/ConfigControlsList";
import type { SettingsPopup } from "client/gui/popup/SettingsPopup";
import type { TutorialDescriber } from "client/tutorial/TutorialController";
import type { TutorialsService } from "client/tutorial/TutorialService";
import type { TutorialService } from "client/tutorial2/TutorialService";
import type { ObservableValue } from "engine/shared/event/ObservableValue";

export class PlayerSettingsTutorial extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList, value: ObservableValue<PlayerConfig>) {
		super(gui);

		this.$onInjectAuto((tutorialsService: TutorialsService, settingsPopup: SettingsPopup, di: DIContainer) => {
			this.addCategory("Tutorial");
			{
				const run = (clazz: ConstructorOf<TutorialDescriber>) => {
					task.spawn(() => tutorialsService.run(di.resolveForeignClass(clazz)));
					settingsPopup.destroy();
				};
				const tutorials = di.tryResolve<TutorialService>();
				if (tutorials) {
					this.addButton("Basic plane (v3)", () => {
						task.spawn(() => tutorials.run(PlaneTutorialV3));
						settingsPopup.destroy();
					}).setDescription("The plane new players build");
					this.addButton("Basic plane", () => {
						task.spawn(() => tutorials.run(PlaneTutorial));
						settingsPopup.destroy();
					}).setDescription("Basic controls and mechanics");
				}
				this.addButton("Basic car", () => run(BasicCarTutorial)) //
					.setDescription("Basic controls and mechanics [2]");
				this.addButton("Basic plane (old)", () => run(BasicPlaneTutorial)) //
					.setDescription("Basic controls and mechanics but old");
			}
		});
	}
}
