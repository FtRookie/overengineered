import { ReplicatedStorage, ContentProvider, RunService } from "@rbxts/services";
import { Component } from "engine/shared/component/Component";
import { Element } from "engine/shared/Element";
import { ArgsSignal } from "engine/shared/event/Signal";
import type { ButtonDefinition } from "engine/client/gui/Button";
import type { InstanceComponent } from "engine/shared/component/InstanceComponent";

const clickSound = Element.create("Sound", {
	Name: "Click",
	SoundId: "rbxassetid://876939830",
	Parent: ReplicatedStorage,
});
task.spawn(() => ContentProvider.PreloadAsync([clickSound]));

/** Studio only: what a click on each live button does, so the agent's tooling can press one without the mouse */
export const studioButtonPresses = new Map<GuiButton, () => void>();
const recordPresses = RunService.IsStudio();

/** Component that handles {@link GuiButton.Activated} event and provides a signal for it. */
export class ButtonComponent extends Component {
	readonly activated: ReadonlyArgsSignal;

	constructor(parent: InstanceComponent<ButtonDefinition>) {
		super();

		const activated = new ArgsSignal();
		this.activated = activated;

		const silent = parent.getAttribute<boolean>("silent") === true;
		const press = () => {
			if (!silent) clickSound.Play();
			activated.Fire();
		};
		this.event.subscribe(parent.instance.Activated, press);

		if (!recordPresses) return;

		const button = parent.instance;
		studioButtonPresses.set(button, press);
		this.onDestroy(() => {
			if (studioButtonPresses.get(button) === press) studioButtonPresses.delete(button);
		});
	}
}
