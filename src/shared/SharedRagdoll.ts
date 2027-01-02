import { C2SRemoteEvent, S2CRemoteEvent } from "engine/shared/event/PERemoteEvent";
import { Instances } from "engine/shared/fixes/Instances";

/**
 * A character's limb joints, whichever kind its rig has. A classic rig joins limbs with Motor6Ds. Under Roblox's Avatar
 * Joint Upgrade (every R15 avatar from February 18, 2027) the engine builds an AnimationConstraint in their place, in the
 * limb and named as the Motor6D was, beside its own BallSocketConstraint `<name>BallSocket`; `IsA("Motor6D")` does not
 * find it, and its C0, C1, Part0 and Part1 throw. Measured on a rig from CreateHumanoidModelFromDescription: 15
 * AnimationConstraints, 14 sockets, none for `Root`.
 */
export namespace CharacterJoints {
	export type LimbJoint = Motor6D | AnimationConstraint;

	export function isLimbJoint(instance: Instance): instance is LimbJoint {
		return instance.IsA("Motor6D") || instance.IsA("AnimationConstraint");
	}

	export function all(character: Model): LimbJoint[] {
		const joints: LimbJoint[] = [];
		for (const descendant of character.GetDescendants()) {
			if (isLimbJoint(descendant)) joints.push(descendant);
		}
		return joints;
	}

	/** The part the joint holds to its parent part: Part1, or the part Attachment1 sits in */
	export function limbOf(joint: LimbJoint): BasePart | undefined {
		if (joint.IsA("Motor6D")) return joint.Part1;

		const attached = joint.Attachment1?.Parent;
		return attached?.IsA("BasePart") ? attached : undefined;
	}

	/**
	 * The socket a limb hangs from while its joint is off: the engine's own on an upgraded rig, or the one
	 * RagdollController built for a Motor6D in the character's ConstraintsFolder
	 */
	export function socketOf(character: Model, joint: LimbJoint): BallSocketConstraint | undefined {
		if (joint.IsA("AnimationConstraint")) {
			const socket = joint.Parent?.FindFirstChild(`${joint.Name}BallSocket`);
			return socket?.IsA("BallSocketConstraint") ? socket : undefined;
		}

		return Instances.findChild<BallSocketConstraint>(character, "ConstraintsFolder", `${joint.Name} Socket`);
	}
}

export namespace SharedRagdoll {
	export const event = new C2SRemoteEvent<boolean>("ragdoll_trigger");
	/** Plays the scream of a character that died, from this part of it */
	export const scream = new S2CRemoteEvent<BasePart>("death_scream", "RemoteEvent");
	const ragdollAttributeName = "Radgoll";

	export function subscribeToPlayerRagdollChange(humanoid: Humanoid, func: () => void): RBXScriptConnection {
		return humanoid.GetAttributeChangedSignal(ragdollAttributeName).Connect(func);
	}

	/** @server */
	export function setPlayerRagdoll(humanoid: Humanoid, ragdolling: boolean): void {
		humanoid.SetAttribute(ragdollAttributeName, ragdolling);
	}
	export function isPlayerRagdolling(humanoid: Humanoid): boolean {
		return humanoid.GetAttribute(ragdollAttributeName) === true;
	}

	/** True once both upper-leg joints are dismembered — the character can no longer stand. */
	export function isLegless(character: Model): boolean {
		let leftGone = false;
		let rightGone = false;
		for (const joint of CharacterJoints.all(character)) {
			if (joint.GetAttribute("Dismembered") !== true) continue;

			// Upper-leg root only (R15 "…UpperLeg", R6 "… Leg"); a lost lower leg / foot doesn't stop you standing.
			const limb = CharacterJoints.limbOf(joint);
			if (!limb || !limb.Name.contains("Leg") || limb.Name.contains("Lower")) continue;
			if (limb.Name.contains("Left")) leftGone = true;
			else if (limb.Name.contains("Right")) rightGone = true;
		}
		return leftGone && rightGone;
	}
}
