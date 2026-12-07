import { ServerBlockLogic } from "server/blocks/ServerBlockLogic";
import { isValidParachutePose, ParachuteBlock } from "shared/blocks/blocks/ParachuteBlock";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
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

		// unset until the player saves a setting, and the setting defaults to on
		const isPublic = (player: Player) =>
			database.get(player.UserId)?.settings?.replication?.publicParachutes !== false;
		const shownOnlyInPublic = <T extends { readonly block: BlockModel }>(event: BlockSynchronizer<T>) => {
			event.addServerMiddleware((invoker, arg) => {
				if (invoker && !isPublic(invoker)) return "dontsend";
				return { success: true, value: arg };
			});
			event.addServerMiddlewarePerPlayer((invoker, player, arg) => {
				if (!isPublic(player)) return "dontsend";
				if (invoker && !isPublic(invoker)) return "dontsend";
				if (invoker && plots.tryGetPlotByOwnerID(invoker.UserId)?.isBlacklisted(player)) return "dontsend";
				if (invoker && plots.tryGetPlotByOwnerID(player.UserId)?.isBlacklisted(invoker)) return "dontsend";

				return { success: true, value: arg };
			});
		};

		const events = ParachuteBlock.logic.events;
		events.pose.addServerMiddleware((invoker, arg) => {
			if (!isValidParachutePose(arg.rim, arg.crown)) return "dontsend";
			return { success: true, value: arg };
		});
		shownOnlyInPublic(events.update);
		shownOnlyInPublic(events.pose);
	}
}
