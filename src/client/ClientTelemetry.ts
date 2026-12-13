import { RunService, ScriptContext, Stats } from "@rbxts/services";
import { InputController } from "engine/client/InputController";
import { HostedService } from "engine/shared/di/HostedService";
import { CustomRemotes, MAX_ERRORS_PER_BATCH } from "shared/Remotes";
import type { SampleState, TelemetryFeature } from "shared/Remotes";

/** Seconds errors are gathered before one batch goes to the server; repeats in it are counted */
const ERROR_BATCH_DELAY = 30;
/** Seconds between performance samples, and how long each one counts frames */
const SAMPLE_INTERVAL = 60;
const SAMPLE_DURATION = 5;

/**
 * What this client reports about itself for Kafka, through the server, which budgets each player: its script errors
 * (`game.error`, source "client"), a performance sample a minute (`game.server_stats` clients) and the features the
 * player opens (`game.server_stats` tallies)
 */
@injectable
export class ClientTelemetry extends HostedService {
	private static state = 0;
	private static sendSample?: () => void;

	static featureUsed(feature: TelemetryFeature) {
		CustomRemotes.telemetry.featureUsed.send(feature);
	}

	/** Adds integrity findings to every sample from now on, and sends one at once */
	static flag(state: SampleState) {
		ClientTelemetry.state |= state;
		ClientTelemetry.sendSample?.();
	}

	constructor() {
		super();

		const pending = new Map<string, { message: string; stack: string; count: number }>();
		let scheduled = false;
		const sendErrors = () => {
			scheduled = false;
			const batch: { message: string; stack: string; count: number }[] = [];
			for (const [, error] of pending) batch.push(error);
			pending.clear();

			CustomRemotes.telemetry.errors.send(batch);
		};

		this.event.subscribe(ScriptContext.Error, (message, stack) => {
			const key = `${message}\n${stack}`;
			const existing = pending.get(key);
			if (existing) existing.count++;
			else if (pending.size() < MAX_ERRORS_PER_BATCH) pending.set(key, { message, stack, count: 1 });
			else return;

			if (scheduled) return;
			scheduled = true;
			task.delay(ERROR_BATCH_DELAY, sendErrors);
		});

		// frames are counted only while a sample runs, so nothing is connected every frame in between
		const gameSettings = UserSettings().GetService("UserGameSettings");
		let fps = 0;
		const sendSample = () =>
			CustomRemotes.telemetry.sample.send({
				fps,
				memoryMb: Stats.GetTotalMemoryUsageMb(),
				device: InputController.inputType.get(),
				quality: gameSettings.SavedQualityLevel.Value,
				state: ClientTelemetry.state,
			});
		ClientTelemetry.sendSample = sendSample;
		if (ClientTelemetry.state !== 0) sendSample();

		this.event.loop(SAMPLE_INTERVAL, (dt) => {
			// the loop's first run is at once, while the game is still loading
			if (dt === 0) return;

			let frames = 0;
			const counting = RunService.PreRender.Connect(() => frames++);
			task.wait(SAMPLE_DURATION);
			counting.Disconnect();

			fps = frames / SAMPLE_DURATION;
			sendSample();
		});
	}
}
