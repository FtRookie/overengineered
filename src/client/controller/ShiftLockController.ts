import { Keybinds } from "engine/client/Keybinds";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { HostedService } from "engine/shared/di/HostedService";

const shiftLockKeybind = Keybinds.registerDefinition(
	"camera_shiftlock",
	["Camera", "Shift lock"],
	[["LeftShift"], ["RightShift"]],
);

type MouseLockController = {
	/** Whether the player's Roblox settings allow the lock */
	readonly enabled: boolean;
	OnMouseLockToggled(this: MouseLockController): void;
};

@injectable
export class ShiftLockController extends HostedService {
	constructor(@inject keybinds: Keybinds) {
		super();

		const registration = keybinds.fromDefinition(shiftLockKeybind);

		task.spawn(() => {
			const { activeMouseLockController: mouseLock } = LocalPlayer.getPlayerModule().GetCameras() as unknown as {
				readonly activeMouseLockController?: MouseLockController;
			};
			// a device with a touch screen has none
			if (!mouseLock) return;

			// Roblox's own binding takes single keys only and sinks them, which stops sprinting on the same key
			const boundKeys = LocalPlayer.player
				.WaitForChild("PlayerScripts")
				.WaitForChild("PlayerModule")
				.WaitForChild("CameraModule")
				.WaitForChild("MouseLockController")
				.WaitForChild("BoundKeys") as StringValue;
			boundKeys.Value = "";

			this.event.subscribeRegistration(() =>
				registration.onDown(() => {
					if (mouseLock.enabled) mouseLock.OnMouseLockToggled();
					return "Pass";
				}),
			);
		});
	}
}
