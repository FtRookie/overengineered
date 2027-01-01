import { GamepadService, UserInputService } from "@rbxts/services";
import { InputController } from "engine/client/InputController";
import { Keybinds } from "engine/client/Keybinds";
import type { Component } from "engine/shared/component/Component";
import type { ComponentEvents } from "engine/shared/component/ComponentEvents";

export const handleCursorKeybind = Keybinds.registerDefinition(
	"edit_handleCursor",
	["Edit tool", "Cursor for the handles"],
	[["ButtonY"]],
);
/** Lets a gamepad pull the handles: its key shows or hides the engine's cursor, which goes with `component` */
export function initHandleCursor(component: Component, keybinds: Keybinds, canUse?: () => boolean): void {
	component.event.subscribeRegistration(() =>
		keybinds.fromDefinition(handleCursorKeybind).onDown(() => {
			if (InputController.inputType.get() !== "Gamepad" || canUse?.() === false) return "Pass";

			if (GamepadService.GamepadCursorEnabled) GamepadService.DisableGamepadCursor();
			else GamepadService.EnableGamepadCursor(undefined);
			return "Sink";
		}),
	);
	component.onDisable(() => {
		if (GamepadService.GamepadCursorEnabled) GamepadService.DisableGamepadCursor();
	});
}

/**
 * Follows the presses of a drag handle, which is not told when the button is let go over a gui. `released` runs once
 * for each press, wherever it ends. Returns whether the handle is pressed, as drags can still arrive after that.
 */
export function followHandlePress(
	event: ComponentEvents,
	handle: Handles | ArcHandles,
	released: () => void,
): () => boolean {
	let pressed = false;
	const finish = () => {
		if (!pressed) return;

		pressed = false;
		released();
	};

	event.subscribe(handle.MouseButton1Down as RBXScriptSignal, () => (pressed = true));
	event.subscribe(handle.MouseButton1Up as RBXScriptSignal, finish);
	event.subscribe(UserInputService.InputEnded, ({ UserInputType }) => {
		if (UserInputType === Enum.UserInputType.MouseButton1 || UserInputType === Enum.UserInputType.Touch) finish();
	});

	return () => pressed;
}
