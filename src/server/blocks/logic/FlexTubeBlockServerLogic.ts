import { ServerBlockLogic } from "server/blocks/ServerBlockLogic";
import { FlexTubeBlock, isValidFlexTubeShape } from "shared/blocks/blocks/FlexTubeBlock";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { FlexTubeBlockLogic } from "shared/blocks/blocks/FlexTubeBlock";

@injectable
export class FlexTubeServerLogic extends ServerBlockLogic<typeof FlexTubeBlockLogic> {
	constructor(logic: typeof FlexTubeBlockLogic, @inject playModeController: PlayModeController) {
		super(logic, playModeController);

		FlexTubeBlock.logic.events.shape.addServerMiddleware((invoker, arg) => {
			if (!isValidFlexTubeShape(arg.block, arg.relative)) return "dontsend";
			return { success: true, value: arg };
		});
	}
}
