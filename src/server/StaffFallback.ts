import { GroupService } from "@rbxts/services";
import type { StaffList } from "engine/shared/PlayerRank";

const ownerId = (): number => {
	if (game.CreatorType !== Enum.CreatorType.Group) return game.CreatorId;

	const [ok, result] = pcall(() => GroupService.GetGroupInfoAsync(game.CreatorId).Owner.Id);
	if (ok) return result;

	$warn(`Group owner not found, nobody is the founder: ${result}`);
	return 0;
};

/** The staff when the private anticheat submodule is absent: the game's owner, or its group's, and any ids added here */
export const getFallbackStaff = (): StaffList => ({
	founder: ownerId(),
	developers: [],
	moderators: [],
});
