import { ArgsSignal } from "engine/shared/event/Signal";
import { ServerBlockLogic } from "server/blocks/ServerBlockLogic";
import { ledDisplayEvents } from "shared/blocks/blocks/grouped/LedDisplayBlocks";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { LedDisplayBlockLogic } from "shared/blocks/blocks/grouped/LedDisplayBlocks";

@injectable
export class LedDisplayServerLogic extends ServerBlockLogic<LedDisplayBlockLogic> {
	/** A pixel of a display this player drives shows the cat */
	static readonly catShown = new ArgsSignal<[owner: Player]>();

	constructor(
		logic: LedDisplayBlockLogic,
		@inject playModeController: PlayModeController,
		@inject database: PlayerDatabase,
	) {
		super(logic, playModeController);

		ledDisplayEvents.update.addServerMiddleware((invoker, arg) => {
			if (invoker && arg.cats && !arg.cats.isEmpty()) LedDisplayServerLogic.catShown.Fire(invoker);
			return { success: true, value: arg };
		});
		ledDisplayEvents.update.addServerMiddlewarePerPlayer((invoker, player, arg) => {
			if (database.get(player.UserId)?.settings?.replication?.displays === "None") return "dontsend";
			return { success: true, value: arg };
		});
	}
}
