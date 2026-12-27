import { Keybinds } from "engine/client/Keybinds";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { HostedService } from "engine/shared/di/HostedService";

const shiftLockKeybind = Keybinds.registerDefinition(
	"camera_shiftlock",
	["Camera", "Shift lock"],
	[["LeftShift"], ["RightShift"]],
);

const gameSettings = UserSettings().GetService("UserGameSettings");
const isShiftLockAvailable = () =>
	gameSettings.ControlMode === Enum.ControlMode.MouseLockSwitch &&
	gameSettings.ComputerMovementMode !== Enum.ComputerMovementMode.ClickToMove;

@injectable
export class ShiftLockController extends HostedService {
	constructor(@inject keybinds: Keybinds) {
		super();

		const { keys } = keybinds.fromDefinition(shiftLockKeybind);

		task.spawn(() => {
			const boundKeys = LocalPlayer.player
				.WaitForChild("PlayerScripts")
				.WaitForChild("PlayerModule")
				.WaitForChild("CameraModule")
				.WaitForChild("MouseLockController")
				.WaitForChild("BoundKeys") as StringValue;

			const update = () => {
				if (!isShiftLockAvailable()) {
					boundKeys.Value = "";
					return;
				}

				boundKeys.Value = keys
					.get()
					.filter((combo) => combo.size() === 1)
					.map((combo) => combo[0])
					.join(",");
			};

			this.event.subscribe(gameSettings.GetPropertyChangedSignal("ControlMode"), update);
			this.event.subscribe(gameSettings.GetPropertyChangedSignal("ComputerMovementMode"), update);
			this.event.subscribeObservable(keys, update, true);
		});
	}
}
