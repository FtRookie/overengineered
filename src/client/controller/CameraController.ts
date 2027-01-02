import { HttpService, Players, Workspace } from "@rbxts/services";
import { Freecam } from "client/Freecam";
import { windowGestures } from "engine/client/gui/WindowGeometry";
import { Keybinds } from "engine/client/Keybinds";
import { HostedService } from "engine/shared/di/HostedService";
import { Objects } from "engine/shared/fixes/Objects";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { KeybindDefinition } from "engine/client/Keybinds";

const fovStep = 5;
const cameraKeybinds = {
	zoom: Keybinds.registerDefinition("camera_zoom", ["Camera", "Zoom"], []),
	fovUp: Keybinds.registerDefinition("camera_fovUp", ["Camera", "Field of View up"], []),
	fovDown: Keybinds.registerDefinition("camera_fovDown", ["Camera", "Field of View down"], []),
	improved: Keybinds.registerDefinition("camera_improved", ["Camera", "Toggle Improved"], []),
	strictFollow: Keybinds.registerDefinition("camera_strictFollow", ["Camera", "Toggle Strict Follow"], []),
	playerCentered: Keybinds.registerDefinition("camera_playerCentered", ["Camera", "Toggle Player Centered"], []),
} as const;

@injectable
export class CameraController extends HostedService {
	constructor(@inject playerData: PlayerDataStorage, @inject keybinds: Keybinds) {
		super();

		const camera = () => playerData.config.get().graphics.camera;

		// the PlayerModule's cameras read CameraInput.getRotation on every turn, so wrapping it scales every input
		const cameraInput = require(
			Players.LocalPlayer.FindFirstChildOfClass("PlayerScripts")!
				.WaitForChild("PlayerModule")
				.WaitForChild("CameraModule")
				.WaitForChild("CameraInput") as ModuleScript,
		) as { getRotation: (disableKeyboardRotation?: boolean) => Vector2 };
		const getRotation = cameraInput.getRotation;
		cameraInput.getRotation = (disableKeyboardRotation) => {
			const rotation = getRotation(disableKeyboardRotation);
			if (!windowGestures.isEmpty()) return Vector2.zero;

			const settings = camera();
			if (!settings.fovSensitivity || !Workspace.CurrentCamera) return rotation;

			// the ratio of the views' widths, so a pan moves the picture as far at any Field of View
			const current = math.tan(math.rad(Workspace.CurrentCamera.FieldOfView) / 2);
			return rotation.mul(current / math.tan(math.rad(settings.fov) / 2));
		};
		this.onDestroy(() => (cameraInput.getRotation = getRotation));
		const on = (definition: KeybindDefinition, func: () => void) =>
			this.event.subscribeRegistration(() =>
				keybinds.fromDefinition(definition).onDown(() => {
					func();
					return "Sink";
				}),
			);
		const stepFov = (step: number) =>
			playerData.sendPlayerConfig({
				graphics: { camera: { fov: math.clamp(camera().fov + step, 1, 120) } },
			});
		on(cameraKeybinds.fovUp, () => stepFov(fovStep));
		on(cameraKeybinds.fovDown, () => stepFov(-fovStep));
		on(cameraKeybinds.improved, () =>
			playerData.sendPlayerConfig({ graphics: { camera: { improved: !camera().improved } } }),
		);
		on(cameraKeybinds.strictFollow, () =>
			playerData.sendPlayerConfig({ graphics: { camera: { strictFollow: !camera().strictFollow } } }),
		);
		on(cameraKeybinds.playerCentered, () =>
			playerData.sendPlayerConfig({ graphics: { camera: { playerCentered: !camera().playerCentered } } }),
		);

		// freecam sets its own field of view and has its own zoom keys
		let zoomed = false;
		this.event.subscribeRegistration(() => {
			const zoom = keybinds.fromDefinition(cameraKeybinds.zoom);
			return [
				zoom.onDown(() => {
					if (Freecam.isFreecaming.get() || !Workspace.CurrentCamera) return "Pass";
					zoomed = true;
					Workspace.CurrentCamera.FieldOfView = camera().zoomFov;
					return "Sink";
				}),
				zoom.onUp(() => {
					if (!zoomed) return "Pass";
					zoomed = false;
					if (Workspace.CurrentCamera) Workspace.CurrentCamera.FieldOfView = camera().fov;
					return "Sink";
				}),
			];
		});
		// fires before freecam reads the field of view it puts back when it closes
		this.event.subscribeObservable(Freecam.isFreecaming, (freecaming) => {
			if (!freecaming || !zoomed) return;
			zoomed = false;
			if (Workspace.CurrentCamera) Workspace.CurrentCamera.FieldOfView = camera().fov;
		});

		this.event.readonlyObservableFromInstanceParam(Workspace, "CurrentCamera").subscribe((camera) => {
			if (camera) {
				camera.FieldOfView = playerData.config.get().graphics.camera.fov;
			}
		}, true);
		this.event.subscribeRegistration(() =>
			playerData.config
				.fReadonlyCreateBased((c) => c.graphics.camera)
				.subscribeWithCustomEquality(
					(betterCamera) => {
						$log("better_camera set to " + HttpService.JSONEncode(betterCamera));
						Workspace.SetAttribute("camera_improved", betterCamera?.improved === true);
						Workspace.SetAttribute("camera_playerCentered", betterCamera?.playerCentered === true);
						Workspace.SetAttribute("camera_strictFollow", betterCamera?.strictFollow === true);

						if (Workspace.CurrentCamera) {
							Workspace.CurrentCamera.FieldOfView = betterCamera.fov;
						}
					},
					Objects.deepEquals,
					true,
				),
		);
	}
}
