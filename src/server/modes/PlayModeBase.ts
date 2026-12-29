import type { SpawnPosition, SpawnSpot } from "shared/SpawnPositions";

export interface PlayModeBase {
	/** Returns a response, or undefined if the transition is invalid */
	onTransitionFrom(
		player: Player,
		prevmode: PlayModes | undefined,
		pos?: SpawnPosition,
		spot?: SpawnSpot,
	): Response | undefined;

	/** Returns a response, or undefined if the transition is invalid */
	onTransitionTo(player: Player, nextmode: PlayModes | undefined): Response | undefined;
}
