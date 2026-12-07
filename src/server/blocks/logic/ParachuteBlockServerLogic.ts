import { ServerBlockLogic } from "server/blocks/ServerBlockLogic";
import { ParachuteBlock } from "shared/blocks/blocks/ParachuteBlock";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { ParachuteBlockLogic } from "shared/blocks/blocks/ParachuteBlock";
import type { SharedPlots } from "shared/building/SharedPlots";

@injectable
export class ParachuteServerLogic extends ServerBlockLogic<typeof ParachuteBlockLogic> {
	constructor(
		logic: typeof ParachuteBlockLogic,
		@inject playModeController: PlayModeController,
		@inject database: PlayerDatabase,
		@inject plots: SharedPlots,
	) {
		super(logic, playModeController);

		const events = ParachuteBlock.logic.events;
		events.update.addServerMiddleware((invoker, arg) => {
			if (!invoker) return { success: true, value: arg };
			if (!database.get(invoker.UserId)?.settings?.replication?.publicParachutes) return "dontsend";

			return { success: true, value: arg };
		});
		events.update.addServerMiddlewarePerPlayer((invoker, player, arg) => {
			if (!database.get(player.UserId)?.settings?.replication?.publicParachutes) return "dontsend";
			if (invoker && !database.get(invoker.UserId)?.settings?.replication?.publicParachutes) return "dontsend";
			if (invoker && plots.tryGetPlotByOwnerID(invoker.UserId)?.isBlacklisted(player)) return "dontsend";
			if (invoker && plots.tryGetPlotByOwnerID(player.UserId)?.isBlacklisted(invoker)) return "dontsend";

			return { success: true, value: arg };
		});
	}
}
