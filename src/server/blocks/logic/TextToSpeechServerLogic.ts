import { filterBlockText } from "server/blocks/BlockTextFilter";
import { ServerBlockLogic } from "server/blocks/ServerBlockLogic";
import { TTSBlock } from "shared/blocks/blocks/TextToSpeechBlock";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { KafkaController } from "server/kafka/KafkaController";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { TTSBlockLogic } from "shared/blocks/blocks/TextToSpeechBlock";
import type { SharedPlots } from "shared/building/SharedPlots";

@injectable
export class TextToSpeechServerLogic extends ServerBlockLogic<typeof TTSBlockLogic> {
	constructor(
		logic: typeof TTSBlockLogic,
		@inject playModeController: PlayModeController,
		@inject database: PlayerDatabase,
		@inject plots: SharedPlots,
		@inject kafka: KafkaController,
	) {
		super(logic, playModeController);

		const events = TTSBlock.logic.events;
		// the default is the game's own content, not the player's
		const defaultText = TTSBlock.logic.definition.input.text.types.string.config;
		events.update.addServerMiddleware((invoker, arg) => {
			if (!invoker) return { success: true, value: arg };

			if (arg.text.size() === 0 || arg.text.size() > 300) {
				// Empty or too long
				return "dontsend";
			}
			if (database.get(invoker.UserId)?.settings?.replication?.publicTTS === false) {
				return "dontsend";
			}
			if (arg.text === defaultText) return { success: true, value: arg };

			try {
				if (filterBlockText(arg.block, arg.text, invoker) !== arg.text) return "dontsend";
			} catch (e) {
				$warn("TTS text filter failed:", e);
				return "dontsend";
			}

			return { success: true, value: arg };
		});
		events.update.addServerMiddlewarePerPlayer((invoker, player, arg) => {
			if (database.get(player.UserId)?.settings?.replication?.publicTTS === false) {
				return "dontsend";
			}
			// the global middleware only sees live sends; this also covers the replay to a joining player
			if (invoker && database.get(invoker.UserId)?.settings?.replication?.publicTTS === false) {
				return "dontsend";
			}
			if (invoker && plots.tryGetPlotByOwnerID(invoker.UserId)?.isBlacklisted(player)) {
				return "dontsend";
			}
			if (invoker && plots.tryGetPlotByOwnerID(player.UserId)?.isBlacklisted(invoker)) {
				return "dontsend";
			}

			if (!invoker) {
				$warn("Unknown player");
				// Unknown player - dont send to be safe
				return "dontsend";
			}

			return { success: true, value: arg };
		});
		// last, so only text another player is shown is recorded
		events.update.addServerMiddlewarePerPlayer((invoker, player, arg) => {
			if (invoker && arg.text !== defaultText)
				kafka.reportBlockContent(invoker, "texttospeech", "speech", arg.text);
			return { success: true, value: arg };
		});
	}
}
