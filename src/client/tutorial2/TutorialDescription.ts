import type { TutorialStarter } from "client/tutorial2/TutorialStarter";
import type { LatestSerializedBlock } from "shared/building/BlocksSerializer";

export interface TutorialDescription {
	readonly name: string;
	readonly description: string;
	// a picture of the finished build for its help page, with its width over its height
	readonly photo?: { readonly image: number; readonly aspect: number };
	// a few sentences under the photo on its help page
	readonly about?: string;
	// `firstTime` when started for a player with no builds yet
	readonly start: (tutorial: TutorialStarter, firstTime: boolean) => void;
	// the build as the last step leaves it, plot-relative, its controls bound for `inputType`
	readonly finished?: (blockList: BlockList, inputType: InputType) => readonly LatestSerializedBlock[];
	// ride-mode touch button layout given to the player along with the build
	readonly touchControls?: TouchControlInfo;
	// the layout given with the finished build instead, when its controls differ from the tutorial's
	readonly finishedTouchControls?: TouchControlInfo;
}
