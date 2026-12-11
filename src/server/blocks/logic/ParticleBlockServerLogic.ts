import { ServerBlockLogic } from "server/blocks/ServerBlockLogic";
import { ParticleEmitter } from "shared/blocks/blocks/particle/ParticleBlocks";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { KafkaController } from "server/kafka/KafkaController";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { ParticleEmitterBlockLogic } from "shared/blocks/blocks/particle/ParticleBlocks";
import type { SharedPlots } from "shared/building/SharedPlots";

@injectable
export class ParticleServerLogic extends ServerBlockLogic<ParticleEmitterBlockLogic> {
	constructor(
		logic: ParticleEmitterBlockLogic,
		@inject playModeController: PlayModeController,
		@inject database: PlayerDatabase,
		@inject plots: SharedPlots,
		@inject kafka: KafkaController,
	) {
		super(logic, playModeController);

		const events = logic.events;
		// the default is the game's own content, not the player's
		const defaultParticle = ParticleEmitter.Block.logic.definition.input.particle.types.particle.config.particleID;
		const isPublic = (player: Player) =>
			database.get(player.UserId)?.settings?.replication?.publicParticles !== false;
		const allowedFrom = (invoker: Player | undefined) => !invoker || isPublic(invoker);
		const allowedTo = (invoker: Player | undefined, player: Player) => {
			if (!isPublic(player)) return false;
			// the global middleware only sees live sends; this also covers the replay to a joining player
			if (invoker && !isPublic(invoker)) return false;
			if (invoker && plots.tryGetPlotByOwnerID(invoker.UserId)?.isBlacklisted(player)) return false;
			if (invoker && plots.tryGetPlotByOwnerID(player.UserId)?.isBlacklisted(invoker)) return false;

			return true;
		};

		events.updateParameters.addServerMiddleware((invoker, arg) =>
			allowedFrom(invoker) ? { success: true, value: arg } : "dontsend",
		);
		events.updateParameters.addServerMiddlewarePerPlayer((invoker, player, arg) =>
			allowedTo(invoker, player) ? { success: true, value: arg } : "dontsend",
		);
		// last, so only an image another player is shown is recorded
		events.updateParameters.addServerMiddlewarePerPlayer((invoker, player, arg) => {
			const id = arg.properties.particleID;
			if (invoker && id !== undefined && tostring(id) !== defaultParticle)
				kafka.reportBlockContent(invoker, "particleemitter", "image", id);
			return { success: true, value: arg };
		});
		events.emit.addServerMiddleware((invoker, arg) =>
			allowedFrom(invoker) ? { success: true, value: arg } : "dontsend",
		);
		events.emit.addServerMiddlewarePerPlayer((invoker, player, arg) =>
			allowedTo(invoker, player) ? { success: true, value: arg } : "dontsend",
		);
	}
}
