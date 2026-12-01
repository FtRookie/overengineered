import { GuiService } from "@rbxts/services";
import { InputHandler } from "engine/client/event/InputHandler";
import { InputController } from "engine/client/InputController";
import { Component } from "engine/shared/component/Component";
import { ComponentInstance } from "engine/shared/component/ComponentInstance";
import type { ComponentEvents } from "engine/shared/component/ComponentEvents";
import type { EventHandler } from "engine/shared/event/EventHandler";

// function to force hoisting of the macros, because it does not but still tries to use them
// do NOT remove and should ALWAYS be before any other code
const _ = () => [ComponentEventsMacros];

//

class InputHandlerComponent extends Component {
	readonly inputHandler = new InputHandler();

	constructor(parent: Component) {
		super();

		parent.onDisable(() => this.inputHandler.unsubscribeAll());
		parent.onDestroy(() => this.inputHandler.destroy());

		this.event.subscribeObservable(InputController.inputType, () => {
			parent.disable();
			parent.enable();
		});
	}
}

declare module "engine/shared/component/ComponentEvents" {
	interface ComponentEvents {
		/** Register an event that fires on enable and input type change
		 * @client
		 */
		onPrepare(
			callback: (inputType: InputType, eventHandler: EventHandler, inputHandler: InputHandler) => void,
		): void;

		/** Register an event that fires on enable and input type change to Desktop */
		onPrepareDesktop(callback: (eventHandler: EventHandler, inputHandler: InputHandler) => void): void;

		/** Register an event that fires on enable and input type change to Touch */
		onPrepareTouch(callback: (eventHandler: EventHandler, inputHandler: InputHandler) => void): void;

		/** Register an event that fires on enable and input type change to Gamepad */
		onPrepareGamepad(callback: (eventHandler: EventHandler, inputHandler: InputHandler) => void): void;

		/** Select `target` for Gamepad navigation once it can be selected: when this instance is shown, when `target`
		 * becomes interactable, and on switching to Gamepad, unless the selection is already inside this instance.
		 * Selection is refused on a hidden or non-interactable `GuiObject`; a control shown on enable is still hidden
		 * during that enable, so `onPrepareGamepad` cannot select in it. */
		focusOnGamepad(target: GuiObject): void;

		/** Run this component's {@link focusOnGamepad} again, for when what covered it closes */
		refocusGamepad(): void;

		/** Register an InputBegan event */
		onInputBegin(callback: (input: InputObject) => void): void;

		/** Register an InputEnded event */
		onInputEnd(callback: (input: InputObject) => void): void;

		/** Register an InputBegan event, filtered by a keyboard key */
		onKeyDown(key: KeyCode, callback: (input: InputObject) => void): void;

		/** Register an InputEnded event, filtered by a keyboard key */
		onKeyUp(key: KeyCode, callback: (input: InputObject) => void): void;

		subInput(setup: (inputHandler: InputHandler, eventHandler: EventHandler) => void): void;
	}
}

const getInputHandler = (component: Component) => component.getComponent(InputHandlerComponent).inputHandler;

const gamepadFocus = new Map<Component, () => void>();

export const ComponentEventsMacros: PropertyMacros<ComponentEvents> = {
	onPrepare: (
		selv,
		callback: (inputType: InputType, eventHandler: EventHandler, inputHandler: InputHandler) => void,
	): void =>
		selv.onEnable(() => callback(InputController.inputType.get(), selv.eventHandler, getInputHandler(selv.state))),

	onPrepareDesktop: (selv, callback): void => {
		selv.onPrepare((inputType) => {
			if (inputType !== "Desktop") return;
			callback(selv.eventHandler, getInputHandler(selv.state));
		});
	},
	onPrepareTouch: (selv, callback): void => {
		selv.onPrepare((inputType) => {
			if (inputType !== "Touch") return;
			callback(selv.eventHandler, getInputHandler(selv.state));
		});
	},
	onPrepareGamepad: (selv, callback): void => {
		selv.onPrepare((inputType) => {
			if (inputType !== "Gamepad") return;
			callback(selv.eventHandler, getInputHandler(selv.state));
		});
	},
	focusOnGamepad: (selv, target): void => {
		const component = selv.state;
		if (!ComponentInstance.isInstanceComponent(component) || !component.instance.IsA("GuiObject")) {
			throw "focusOnGamepad needs a GuiObject component";
		}

		const instance = component.instance;
		const focus = () => {
			if (InputController.inputType.get() !== "Gamepad") return;
			if (!instance.Visible || !target.Interactable) return;

			const selected = GuiService.SelectedObject;
			if (selected && selected !== target && selected.IsDescendantOf(instance)) return;

			GuiService.SelectedObject = target;
		};

		selv.subscribe(instance.GetPropertyChangedSignal("Visible"), focus);
		selv.subscribe(target.GetPropertyChangedSignal("Interactable"), focus);
		selv.onPrepare(focus);

		gamepadFocus.set(component, focus);
		component.onDestroy(() => gamepadFocus.delete(component));
	},
	refocusGamepad: (selv): void => {
		if (!selv.state.isEnabled()) return;
		gamepadFocus.get(selv.state)?.();
	},

	onInputBegin: (selv, callback: (input: InputObject) => void) => {
		selv.subInput((ih) => ih.onInputBegan(callback));
	},
	onInputEnd: (selv, callback: (input: InputObject) => void) => {
		selv.subInput((ih) => ih.onInputEnded(callback));
	},
	onKeyDown: (selv, key: KeyCode, callback: (input: InputObject) => void) => {
		selv.subInput((ih) => ih.onKeyDown(key, callback));
	},
	onKeyUp: (selv, key: KeyCode, callback: (input: InputObject) => void) => {
		selv.subInput((ih) => ih.onKeyUp(key, callback));
	},
	subInput: (selv, setup) => {
		selv.onEnable(() => setup(getInputHandler(selv.state), selv.eventHandler));
	},
};
