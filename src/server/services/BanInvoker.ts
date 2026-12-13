import { HostedService } from "engine/shared/di/HostedService";
import { Kafka } from "server/kafka/Kafka";
import { Smite } from "server/Smite";
import { CustomRemotes } from "shared/Remotes";

@injectable
export class BanInvoker extends HostedService {
	constructor() {
		super();
		this.event.subscribe(CustomRemotes.integrityViolation.invoked, (invoker: Player, reason: string) => {
			// needs to be validated otherwise anything can be sent
			const r: unknown = reason;
			// the kick record's reason is capped at 1000, minus the "ServiceIntegrityChecker: " prefix
			const safeReason = typeIs(r, "string") ? r.sub(1, 975) : "invalid violation report";

			pcall(() => Smite.smite(invoker));

			const details = Kafka.truncate(safeReason, 975);
			Kafka.publish("game.anticheat", { userId: invoker.UserId, kind: "integrity", details });
			Kafka.publish("game.player_kick", {
				userId: invoker.UserId,
				source: "anticheat",
				privateReason: `ServiceIntegrityChecker: ${details}`,
			});
			invoker.Kick();
		});
	}
}
