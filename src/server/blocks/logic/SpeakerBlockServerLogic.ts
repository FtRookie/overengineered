import { t } from "engine/shared/t";
import { ServerBlockLogic } from "server/blocks/ServerBlockLogic";
import { BLOCKED_SECONDS, SpeakerBlock } from "shared/blocks/blocks/sound/SpeakerBlock";
import { CustomRemotes } from "shared/Remotes";
import { AssetUtils } from "shared/utils/AssetUtils";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { KafkaController } from "server/kafka/KafkaController";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { SpeakerBlockLogic } from "shared/blocks/blocks/sound/SpeakerBlock";
import type { SharedPlots } from "shared/building/SharedPlots";

/** PlaybackLoudness is 0 to 1000 for a plain sound; an equalizer boost measured 1274 */
const MAX_LOUDNESS = 5000;
const loudReportType = t.strictInterface({
	block: t.instance("Model").nominal("blockModel"),
	peak: t.number,
	mean: t.number,
});
const blockReportType = t.strictInterface({ block: t.instance("Model").nominal("blockModel") });

@injectable
export class SpeakerServerLogic extends ServerBlockLogic<typeof SpeakerBlockLogic> {
	constructor(
		logic: typeof SpeakerBlockLogic,
		@inject playModeController: PlayModeController,
		@inject database: PlayerDatabase,
		@inject plots: SharedPlots,
		@inject kafka: KafkaController,
	) {
		super(logic, playModeController);

		const events = SpeakerBlock.logic.events;
		// the default is the game's own content, not the player's
		const defaultSound = AssetUtils.idOf(SpeakerBlock.logic.definition.input.sound.types.sound.config.id);

		// the sound each speaker last broadcast, which a loud report is about: the client names only the block
		// `shown` once another player has been sent it, as only that is recorded
		const lastSound = new Map<BlockModel, { readonly id: number; readonly volume?: number; shown: boolean }>();

		events.update.addServerMiddleware((invoker, arg) => {
			const id = arg.sound?.id;
			if (invoker && id !== undefined) {
				if (!lastSound.has(arg.block)) arg.block.Destroying.Once(() => lastSound.delete(arg.block));
				lastSound.set(arg.block, { id, volume: arg.volume, shown: false });
			}
			return { success: true, value: arg };
		});

		/** userId to the sound ids blocked from that player, to the os.clock() they are blocked until */
		const blocked = new Map<number, Map<number, number>>();
		const isBlocked = (userId: number, id: number): boolean => {
			const expiry = blocked.get(userId)?.get(id);
			return expiry !== undefined && os.clock() < expiry;
		};

		CustomRemotes.telemetry.tooLoudSpeaker.invoked.Connect((player, arg) => {
			if (!t.typeCheck(arg, blockReportType)) return;
			if (!this.isValidBlock(arg.block, player)) return;

			// the sound the server saw broadcast, not one the client names
			const sound = lastSound.get(arg.block);
			if (!sound) return;

			let ids = blocked.get(player.UserId);
			if (!ids) blocked.set(player.UserId, (ids = new Map()));
			for (const [id, expiry] of ids) {
				if (os.clock() >= expiry) ids.delete(id);
			}
			ids.set(sound.id, os.clock() + BLOCKED_SECONDS);
		});
		events.update.addServerMiddleware((invoker, arg) => {
			const id = arg.sound?.id;
			if (invoker && arg.play && id !== undefined && isBlocked(invoker.UserId, id)) return "dontsend";
			return { success: true, value: arg };
		});

		CustomRemotes.telemetry.loudSpeaker.invoked.Connect((player, arg) => {
			if (!t.typeCheck(arg, loudReportType)) return;
			if (!this.isValidBlock(arg.block, player)) return;
			if (!(arg.peak >= 0 && arg.peak <= MAX_LOUDNESS && arg.mean >= 0 && arg.mean <= arg.peak)) return;

			const sound = lastSound.get(arg.block);
			if (!sound?.shown || sound.id === defaultSound) return;

			kafka.reportBlockContent(player, "speaker", "loud", sound.id, sound.volume, {
				peak: math.round(arg.peak),
				mean: math.round(arg.mean),
			});
		});
		events.update.addServerMiddleware((invoker, arg) => {
			if (!invoker) return { success: true, value: arg };

			if (database.get(invoker.UserId)?.settings?.replication?.publicSpeakers === false) {
				return "dontsend";
			}

			return { success: true, value: arg };
		});
		events.update.addServerMiddlewarePerPlayer((invoker, player, arg) => {
			if (database.get(player.UserId)?.settings?.replication?.publicSpeakers === false) {
				return "dontsend";
			}
			// the global middleware only sees live sends; this also covers the replay to a joining player
			if (invoker && database.get(invoker.UserId)?.settings?.replication?.publicSpeakers === false) {
				return "dontsend";
			}
			if (invoker && plots.tryGetPlotByOwnerID(invoker.UserId)?.isBlacklisted(player)) {
				return "dontsend";
			}
			if (invoker && plots.tryGetPlotByOwnerID(player.UserId)?.isBlacklisted(invoker)) {
				return "dontsend";
			}

			return { success: true, value: arg };
		});
		// last, so only a sound another player is sent is recorded
		events.update.addServerMiddlewarePerPlayer((invoker, player, arg) => {
			const sound = lastSound.get(arg.block);
			if (!invoker || !sound || sound.shown) return { success: true, value: arg };

			sound.shown = true;
			if (sound.id !== defaultSound)
				kafka.reportBlockContent(invoker, "speaker", "sound", sound.id, sound.volume);
			return { success: true, value: arg };
		});
	}
}
