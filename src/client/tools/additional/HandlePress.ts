import { UserInputService } from "@rbxts/services";
import type { ComponentEvents } from "engine/shared/component/ComponentEvents";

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
