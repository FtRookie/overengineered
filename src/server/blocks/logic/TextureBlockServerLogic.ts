import { ServerBlockLogic } from "server/blocks/ServerBlockLogic";
import { TextureBlock } from "shared/blocks/blocks/TextureBlock";
import type { KafkaController } from "server/kafka/KafkaController";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { TextureBlockLogic } from "shared/blocks/blocks/TextureBlock";

@injectable
export class TextureBlockServerLogic extends ServerBlockLogic<typeof TextureBlockLogic> {
	constructor(
		logic: typeof TextureBlockLogic,
		@inject playModeController: PlayModeController,
		@inject kafka: KafkaController,
	) {
		super(logic, playModeController);

		TextureBlock.logic.events.update.addServerMiddleware((invoker, arg) => {
			if (invoker && arg.assetId !== undefined)
				kafka.reportBlockContent(invoker, "textureblock", "image", arg.assetId);
			return { success: true, value: arg };
		});
	}
}
