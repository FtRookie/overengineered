import { PolicyService, RunService, VoiceChatService } from "@rbxts/services";
import { DomainUser } from "engine/shared/DomainUser";
export namespace PlayerRank {
	type PolicyInfoWithAvatar = PolicyInfo & { readonly IsPhotoToAvatarAllowed?: boolean }; // typings predate it

	const founder = 238427763;

	export const developers: readonly number[] = [
		10897692300, // Maks_gaming2
		8377191303, // samlovedeveloping
		8215244948, // rickjealous139
		894261194, // No_2name2
		666948278, // Touched_Pork
	];

	export const moderators: readonly number[] = [
		10897692300, // Maks_gaming2
		8377191303, // samlovedeveloping
		894261194, // No_2name2
	];

	export function isFounder(player: Player | number): boolean {
		if (typeOf(player) === "number") return player === founder;
		if (typeOf(player) === "Instance" && (player as Instance).IsA("Player"))
			return (player as Player).UserId === founder;
		return false;
	}

	export function isDev(player: Player): boolean {
		if (RunService.IsStudio()) return true;
		return developers.includes(player.UserId) || isFounder(player);
	}
	export function isDevById(playerId: number): boolean {
		if (RunService.IsStudio()) return true;
		return developers.includes(playerId) || isFounder(playerId);
	}

	export function isMod(player: Player): boolean {
		if (RunService.IsStudio()) return true;
		return moderators.includes(player.UserId) || isFounder(player);
	}
	export function isModById(playerId: number): boolean {
		if (RunService.IsStudio()) return true;
		return moderators.includes(playerId) || isFounder(playerId);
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
