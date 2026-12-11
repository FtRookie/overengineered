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

		// the default is the game's own content, not the player's
		const defaultAssetId = TextureBlock.logic.definition.input.assetid.types.string.config;
		// per player, so only an image another player is shown is recorded
		TextureBlock.logic.events.update.addServerMiddlewarePerPlayer((invoker, player, arg) => {
			if (invoker && arg.assetId !== undefined && arg.assetId !== 0 && tostring(arg.assetId) !== defaultAssetId) {
				kafka.reportBlockContent(invoker, "textureblock", "image", arg.assetId);
			}
			return { success: true, value: arg };
		});
	}
}
