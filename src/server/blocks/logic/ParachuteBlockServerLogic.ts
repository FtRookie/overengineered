import { ServerBlockLogic } from "server/blocks/ServerBlockLogic";
import { GliderParachuteBlock, isValidGliderPose } from "shared/blocks/blocks/GliderParachuteBlock";
import { isValidParachutePose, ParachuteBlock } from "shared/blocks/blocks/ParachuteBlock";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import type { GliderParachuteBlockLogic } from "shared/blocks/blocks/GliderParachuteBlock";
import type { ParachuteBlockLogic } from "shared/blocks/blocks/ParachuteBlock";
import type { SharedPlots } from "shared/building/SharedPlots";

/** Relays an event only between players who both have Public parachutes on and do not blacklist each other */
const publicParachutesOnly = (database: PlayerDatabase, plots: SharedPlots) => {
	// unset until the player saves a setting, and the setting defaults to on
	const isPublic = (player: Player) => database.get(player.UserId)?.settings?.replication?.publicParachutes !== false;

	return <T extends { readonly block: BlockModel }>(event: BlockSynchronizer<T>) => {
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
};

@injectable
export class ParachuteServerLogic extends ServerBlockLogic<typeof ParachuteBlockLogic> {
	constructor(
		logic: typeof ParachuteBlockLogic,
		@inject playModeController: PlayModeController,
		@inject database: PlayerDatabase,
		@inject plots: SharedPlots,
	) {
		super(logic, playModeController);

		const shownOnlyInPublic = publicParachutesOnly(database, plots);
		const events = ParachuteBlock.logic.events;
		events.pose.addServerMiddleware((invoker, arg) => {
			if (!isValidParachutePose(arg.rim, arg.crown)) return "dontsend";
			return { success: true, value: arg };
		});
		shownOnlyInPublic(events.update);
		shownOnlyInPublic(events.pose);
	}
}

@injectable
export class GliderParachuteServerLogic extends ServerBlockLogic<typeof GliderParachuteBlockLogic> {
	constructor(
		logic: typeof GliderParachuteBlockLogic,
		@inject playModeController: PlayModeController,
		@inject database: PlayerDatabase,
		@inject plots: SharedPlots,
	) {
		super(logic, playModeController);

		const shownOnlyInPublic = publicParachutesOnly(database, plots);
		const events = GliderParachuteBlock.logic.events;
		events.pose.addServerMiddleware((invoker, arg) => {
			if (!isValidGliderPose(arg.heading, arg.up)) return "dontsend";
			return { success: true, value: arg };
		});
		shownOnlyInPublic(events.update);
		shownOnlyInPublic(events.pose);
	}
}
