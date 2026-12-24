import { Players, PolicyService, RunService, VoiceChatService } from "@rbxts/services";
import { DomainUser } from "engine/shared/DomainUser";

export type StaffList = {
	readonly founder: number;
	readonly developers: readonly number[];
	readonly moderators: readonly number[];
};

export namespace PlayerRank {
	type PolicyInfoWithAvatar = PolicyInfo & { readonly IsPhotoToAvatarAllowed?: boolean }; // typings predate it

	const ranks = ["founder", "developers", "moderators"] as const;
	type Rank = (typeof ranks)[number];
	const attributeOf = (rank: Rank) => `staff_${rank}`;

	/** @server */
	let staff: StaffList | undefined;

	/** On a client, only players on this server have a rank */
	function has(playerId: number, rank: Rank): boolean {
		if (!RunService.IsServer()) {
			return Players.GetPlayerByUserId(playerId)?.GetAttribute(attributeOf(rank)) === true;
		}
		if (!staff) return false;

		return playerId === staff.founder || (rank !== "founder" && staff[rank].includes(playerId));
	}

	/**
	 * Sets who the staff are, and marks each of them with attributes on their Player, as clients never get the list
	 * @server
	 */
	export function setStaff(list: StaffList): void {
		staff = list;

		const mark = (player: Player) => {
			for (const rank of ranks) {
				if (has(player.UserId, rank)) player.SetAttribute(attributeOf(rank), true);
			}
		};
		// not through PlayerWatcher, which the headless tests that load this module cannot run
		Players.PlayerAdded.Connect(mark);
		for (const player of Players.GetPlayers()) mark(player);
	}

	export function isFounder(player: Player): boolean {
		return has(player.UserId, "founder");
	}

	export function isDev(player: Player): boolean {
		return isDevById(player.UserId);
	}
	export function isDevById(playerId: number): boolean {
		return RunService.IsStudio() || has(playerId, "developers");
	}

	export function isMod(player: Player): boolean {
		return isModById(player.UserId);
	}
	export function isModById(playerId: number): boolean {
		return RunService.IsStudio() || has(playerId, "moderators");
	}

	/** Developers and moderators */
	export function isAdminById(playerId: number): boolean {
		return isDevById(playerId) || isModById(playerId);
	}

	/**
	 * True if ads, Photo-to-Avatar (documented off under 13) or voice chat (documented 13+ only) is on; a 13+ player
	 * with none of them reads as younger. Yields; a failed lookup counts as no. Only players in this server can be
	 * asked about, and on the client only the local player.
	 */
	export function isAtLeast13(player: Player): boolean {
		const [policyOk, policy] = pcall(
			() => PolicyService.GetPolicyInfoForPlayerAsync(player) as PolicyInfoWithAvatar,
		);
		if (policyOk && (policy.AreAdsAllowed || policy.IsPhotoToAvatarAllowed === true)) return true;

		const [voiceOk, voice] = pcall(() =>
			VoiceChatService.IsVoiceEnabledForUserIdAsync(DomainUser.fromId(player.UserId)),
		);
		return voiceOk && voice;
	}
}
