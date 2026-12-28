import { Players, Workspace } from "@rbxts/services";
import { CustomRemotes } from "shared/Remotes";
import { PartUtils } from "shared/utils/PartUtils";

const DETACH_TIMEOUT = 3; // seconds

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

	/** What holds a character to something else, such as a seat or a worn Back Mount; moving either then moves both */
	export function outsideJoints(root: BasePart): JointInstance[] {
		const character = root.Parent;
		if (!character) return [];

		const isOutside = (part: BasePart | undefined) => part !== undefined && !part.IsDescendantOf(character);
		return character
			.GetDescendants()
			.filter((d): d is BasePart => d.IsA("BasePart"))
			.flatmap((part) => part.GetJoints())
			.filter((j): j is JointInstance => j.IsA("JointInstance"))
			.filter((j) => isOutside(j.Part0) || isOutside(j.Part1));
	}
	/** @server */
	export function detachCharacter(humanoid: Humanoid, root: BasePart) {
		for (const joint of outsideJoints(root)) joint.Destroy();
		humanoid.Sit = false;
	}
	/**
	 * Gets the local character off any seat or mount; yields if it was on one. While this returns false, moving the
	 * character would take that build and everyone else on it along.
	 * @client
	 */
	export function detachLocalCharacter(humanoid: Humanoid, root: BasePart): boolean {
		const isHeld = () => humanoid.SeatPart !== undefined || !outsideJoints(root).isEmpty();
		if (!isHeld()) return true;

		// the server's own joint is what counts: with it still there, moving the character here moves the build there
		humanoid.Sit = false;
		if (!CustomRemotes.modes.detachCharacter.send().success) return false;

		const giveUpAt = os.clock() + DETACH_TIMEOUT;
		while (isHeld()) {
			if (os.clock() > giveUpAt) return false;
			task.wait();
		}

		return true;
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
