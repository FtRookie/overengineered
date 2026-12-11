import { Lighting } from "@rbxts/services";
import { Keybinds } from "engine/client/Keybinds";
import { Component } from "engine/shared/component/Component";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { KeybindDefinition } from "engine/client/Keybinds";

const dayCycleKeybinds = {
	automatic: Keybinds.registerDefinition(
		"environment_dayCycleAutomatic",
		["Environment", "Toggle Automatic time"],
		[],
	),
	forward: Keybinds.registerDefinition("environment_timeForward", ["Environment", "Time forward"], []),
	back: Keybinds.registerDefinition("environment_timeBack", ["Environment", "Time back"], []),
} as const;
const hourStep = 1;

@injectable
export class DayCycleController extends Component {
	constructor(@inject playerData: PlayerDataStorage, @inject keybinds: Keybinds) {
		super();

		Lighting.SetMinutesAfterMidnight(14 * 60);

		const timePerDayCycle = 20 * 60;

		const getMinutesAfterMidnightTime = () => {
			const config = playerData.config.get().environment.dayCycle;
			if (config.automatic) {
				return (((DateTime.now().UnixTimestampMillis / 1000) % timePerDayCycle) / timePerDayCycle) * (60 * 24);
			}

			return config.manual * 60;
		};

		const update = () => {
			Lighting.SetMinutesAfterMidnight(getMinutesAfterMidnightTime());
		};

		this.event.loop(1 / 4, update);
		this.event
			.addObservable(playerData.config.fReadonlyCreateBased((c) => c.environment.dayCycle))
			.subscribe(update);

		const on = (definition: KeybindDefinition, func: () => void) =>
			this.event.subscribeRegistration(() =>
				keybinds.fromDefinition(definition).onDown(() => {
					func();
					return "Sink";
				}),
			);
		on(dayCycleKeybinds.automatic, () =>
			playerData.sendPlayerConfig({
				environment: { dayCycle: { automatic: !playerData.config.get().environment.dayCycle.automatic } },
			}),
		);
		// stepping from the time on screen, so leaving automatic time does not jump to the old manual hour
		const step = (by: number) =>
			playerData.sendPlayerConfig({
				environment: {
					dayCycle: { automatic: false, manual: (getMinutesAfterMidnightTime() / 60 + by) % 24 },
				},
			});
		on(dayCycleKeybinds.forward, () => step(hourStep));
		on(dayCycleKeybinds.back, () => step(-hourStep));
	}
}
