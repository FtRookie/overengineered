import { ServerBlockLogic } from "server/blocks/ServerBlockLogic";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { AblatorBlockLogic } from "shared/blocks/blocks/AblatorBlock";

@injectable
export class AblatorServerLogic extends ServerBlockLogic<typeof AblatorBlockLogic> {
	/** Ablators whose coating has worn away, which only clients see */
	private static readonly spent = new Set<BlockModel>();

	constructor(logic: typeof AblatorBlockLogic, @inject playModeController: PlayModeController) {
		super(logic, playModeController);

		logic.events.worn.addServerMiddleware((invoker, arg) => {
			const { block, left } = arg;
			if (invoker && left === 0 && !AblatorServerLogic.spent.has(block)) {
				AblatorServerLogic.spent.add(block);
				block.Destroying.Once(() => AblatorServerLogic.spent.delete(block));
			}
			return { success: true, value: arg };
		});
	}

	static isSpent(block: BlockModel): boolean {
		return AblatorServerLogic.spent.has(block);
	}
}
