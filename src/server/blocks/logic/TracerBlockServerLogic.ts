import { ServerBlockLogic } from "server/blocks/ServerBlockLogic";
import { TracerBlock } from "shared/blocks/blocks/TracerBlock";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { KafkaController } from "server/kafka/KafkaController";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { TracerBlockLogic } from "shared/blocks/blocks/TracerBlock";
import type { SharedPlots } from "shared/building/SharedPlots";

@injectable
export class TracerServerLogic extends ServerBlockLogic<TracerBlockLogic> {
	constructor(
		logic: TracerBlockLogic,
		@inject playModeController: PlayModeController,
		@inject database: PlayerDatabase,
		@inject plots: SharedPlots,
		@inject kafka: KafkaController,
	) {
		super(logic, playModeController);

		const events = logic.events;
		// a default is the game's own content, not the player's
		const defaultTexture = TracerBlock.logic.definition.input.texture.types.string.config;
		// ahead of the visibility checks, so an image is recorded whoever it ends up reaching
		events.update.addServerMiddleware((invoker, arg) => {
			if (invoker && arg.texture !== defaultTexture)
				kafka.reportBlockContent(invoker, "tracerblock", "image", arg.texture);
			return { success: true, value: arg };
		});
		events.update.addServerMiddleware((invoker, arg) => {
			if (!invoker) return { success: true, value: arg };

			if (!database.get(invoker.UserId)?.settings?.replication?.publicTracers) {
				return "dontsend";
			}

			return { success: true, value: arg };
		});
		events.update.addServerMiddlewarePerPlayer((invoker, player, arg) => {
			if (!database.get(player.UserId)?.settings?.replication?.publicTracers) return "dontsend";
			// the global middleware only sees live sends; this also covers the replay to a joining player
			if (invoker && !database.get(invoker.UserId)?.settings?.replication?.publicTracers) return "dontsend";
			if (invoker && plots.tryGetPlotByOwnerID(invoker.UserId)?.isBlacklisted(player)) return "dontsend";
			if (invoker && plots.tryGetPlotByOwnerID(player.UserId)?.isBlacklisted(invoker)) return "dontsend";
			return { success: true, value: arg };
		});
	}
}
