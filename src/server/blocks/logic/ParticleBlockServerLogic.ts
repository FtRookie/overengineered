import { Players } from "@rbxts/services";
import { ServerBlockLogic } from "server/blocks/ServerBlockLogic";
import { ConfigSequences } from "shared/blockLogic/ConfigSequences";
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

		// how many particles each player's public emitters keep alive on everyone else's screen, warned past a limit
		type Emitter = { owner: number; rate: number; lifetime: number; alive: number; emitted: number };
		const emitters = new Map<BlockModel, Emitter>();
		/** By owner: the sum of their enabled emitters' rate × lifetime, and how many are enabled */
		const steady = new Map<number, { alive: number; enabled: number }>();
		/** By owner: particles from `emit`, each burst alive until its emitter's lifetime has passed */
		const bursts = new Map<number, { readonly until: number; readonly count: number }[]>();
		const checkedAt = new Map<number, number>();

		const emitterOf = (block: BlockModel, owner: number): Emitter => {
			let emitter = emitters.get(block);
			if (emitter) return emitter;

			// the server's copy keeps the template's values, which apply until the player's particle sets its own
			const template = block.FindFirstChild("Body")?.FindFirstChild("ParticleEmitter");
			const lifetime = template?.IsA("ParticleEmitter") ? template.Lifetime : new NumberRange(0);
			emitter = {
				owner,
				rate: template?.IsA("ParticleEmitter") ? template.Rate : 0,
				lifetime: (lifetime.Min + lifetime.Max) / 2,
				alive: 0,
				emitted: 0,
			};
			emitters.set(block, emitter);
			block.Destroying.Once(() => {
				setAlive(emitter!, 0);
				emitters.delete(block);
			});
			return emitter;
		};
		const setAlive = (emitter: Emitter, alive: number) => {
			const total = steady.getOrSet(emitter.owner, () => ({ alive: 0, enabled: 0 }));
			total.alive += alive - emitter.alive;
			total.enabled += (alive > 0 ? 1 : 0) - (emitter.alive > 0 ? 1 : 0);
			emitter.alive = alive;
		};
		const check = (player: Player) => {
			const now = os.clock();
			const last = checkedAt.get(player.UserId);
			if (last !== undefined && now - last < 0.5) return;
			checkedAt.set(player.UserId, now);

			let alive = steady.get(player.UserId)?.alive ?? 0;
			const recent = bursts.get(player.UserId);
			if (recent) {
				const live = recent.filter((b) => b.until > now);
				bursts.set(player.UserId, live);
				for (const burst of live) alive += burst.count;
			}
			kafka.reportParticles(player, alive, steady.get(player.UserId)?.enabled ?? 0);
		};
		/** NaN and infinities count as none */
		const finite = (value: number) => (value >= 0 && value < math.huge ? value : 0);

		events.updateParameters.addServerMiddleware((invoker, arg) => {
			if (!invoker) return { success: true, value: arg };

			const emitter = emitterOf(arg.block, invoker.UserId);
			const { rate, lifetime } = arg.properties;
			if (rate !== undefined) emitter.rate = finite(rate);
			if (lifetime !== undefined) {
				const range = typeIs(lifetime, "number")
					? new NumberRange(lifetime)
					: ConfigSequences.toNumberRange(lifetime);
				emitter.lifetime = finite((range.Min + range.Max) / 2);
			}
			setAlive(emitter, arg.enabled ? emitter.rate * emitter.lifetime : 0);
			check(invoker);
			return { success: true, value: arg };
		});
		events.emit.addServerMiddleware((invoker, arg) => {
			if (!invoker) return { success: true, value: arg };

			const emitter = emitterOf(arg.block, invoker.UserId);
			const count = finite(arg.count - emitter.emitted);
			emitter.emitted = math.max(emitter.emitted, finite(arg.count));
			if (count > 0) {
				bursts.getOrSet(invoker.UserId, () => []).push({ until: os.clock() + emitter.lifetime, count });
			}
			check(invoker);
			return { success: true, value: arg };
		});
		Players.PlayerRemoving.Connect((player) => {
			bursts.delete(player.UserId);
			checkedAt.delete(player.UserId);
		});
	}
}
