import type { TutorialStarter } from "client/tutorial2/TutorialStarter";
import type { LatestSerializedBlock } from "shared/building/BlocksSerializer";

export interface TutorialDescription {
	readonly name: string;
	readonly description: string;
	// `firstTime` when started for a player with no builds yet
	readonly start: (tutorial: TutorialStarter, firstTime: boolean) => void;
	// the build as the last step leaves it, plot-relative, its controls bound for `inputType`
	readonly finished?: (blockList: BlockList, inputType: InputType) => readonly LatestSerializedBlock[];
	// ride-mode touch button layout given to the player along with the build
	readonly touchControls?: TouchControlInfo;
	// the layout given with the finished build instead, when its controls differ from the tutorial's
	readonly finishedTouchControls?: TouchControlInfo;
}
