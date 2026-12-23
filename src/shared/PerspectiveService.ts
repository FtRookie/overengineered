import { Players, Workspace } from "@rbxts/services";
import { PartUtils } from "shared/utils/PartUtils";

/** Where the camera and the players' characters are and which way they face: everything that reads or moves them */
export namespace PerspectiveService {
	// #region camera

	/** The camera being looked through; a Camera block in use swaps it for its own */
	export function camera(): Camera | undefined {
		return Workspace.CurrentCamera;
	}
	export function cameraCFrame(): CFrame | undefined {
		return Workspace.CurrentCamera?.CFrame;
	}
	export function cameraPosition(): Vector3 | undefined {
		return Workspace.CurrentCamera?.CFrame.Position;
	}
	/** The point the camera looks at: the character's head, or wherever freecam is */
	export function cameraFocus(): Vector3 | undefined {
		return Workspace.CurrentCamera?.Focus.Position;
	}

	export function moveCamera(camera: Camera, cframe: CFrame, focus?: CFrame) {
		camera.CFrame = cframe;
		if (focus) camera.Focus = focus;
	}
	export function lookThrough(camera: Camera) {
		Workspace.CurrentCamera = camera;
	}
	export function follow(camera: Camera, subject: Humanoid | BasePart | undefined) {
		camera.CameraSubject = subject;
	}

	/** Keeps the camera still until the returned function is called */
	export function holdCamera(): () => void {
		const held = Workspace.CurrentCamera;
		if (!held) return () => {};

		const cameraType = held.CameraType;
		held.CameraType = Enum.CameraType.Scriptable;
		return () => {
			const current = Workspace.CurrentCamera;
			if (current) current.CameraType = cameraType;
		};
	}

	// #endregion
	// #region character

	export function rootOf(player: Player): BasePart | undefined {
		return player.Character?.FindFirstChild("HumanoidRootPart") as BasePart | undefined;
	}
	/** The local player's character position, from its model's pivot */
	export function characterPosition(): Vector3 | undefined {
		return Players.LocalPlayer.Character?.GetPivot().Position;
	}

	/** Moves a character and stops it. One sitting in a seat takes the seat along */
	export function teleport(root: BasePart, cframe: CFrame) {
		root.CFrame = cframe;
		root.AssemblyLinearVelocity = Vector3.zero;
		root.AssemblyAngularVelocity = Vector3.zero;
	}
	/** Moves a whole character, a ragdolled one's loose limbs included, and keeps its speed */
	export function moveCharacter(root: BasePart, cframe: CFrame) {
		const character = root.Parent;
		if (!character) return;

		const parts = character.GetDescendants().filter((d): d is BasePart => d.IsA("BasePart"));
		PartUtils.bulkMove(parts, cframe.mul(root.CFrame.Inverse()));
	}
	export function stopCharacter(root: BasePart) {
		const character = root.Parent;
		if (!character) return;

		// every part: a ragdolled character's limbs are assemblies of their own and pull the root back to their speed
		PartUtils.applyToAllDescendantsOfType("BasePart", character, (part) => {
			part.AssemblyLinearVelocity = Vector3.zero;
			part.AssemblyAngularVelocity = Vector3.zero;
		});
	}

	// #endregion
}
