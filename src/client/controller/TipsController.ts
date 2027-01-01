import { TextChatService } from "@rbxts/services";
import { bindingKeys, unbound } from "client/gui/help/HelpArticle";
import { tipGroups } from "client/IngameTips";
import { InputController } from "engine/client/InputController";
import { HostedService } from "engine/shared/di/HostedService";
import { Instances } from "engine/shared/fixes/Instances";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

const tips = tipGroups.flatmap((group) => group.tips);
const hasKeys = (tip: string) => tip.find("{key:", 1, true)[0] !== undefined;

const chatTipSeconds = 5 * 60;

@injectable
export class TipsController extends HostedService {
	constructor(@inject playerData: PlayerDataStorage) {
		super();

		// every tip is drawn once, in random order, before any comes round again
		let deck: number[] = [];
		let last: number | undefined;
		const draw = () => {
			if (deck.isEmpty()) deck = tips.map((_, i) => i);

			let at = math.random(0, deck.size() - 1);
			// a fresh deck still holds the tip drawn last
			if (deck[at] === last && deck.size() > 1) at = (at + 1) % deck.size();
			const index = deck[at];
			deck.remove(at);
			return (last = index);
		};

		const post = () => {
			const inputType = InputController.inputType.get();
			const overrides = playerData.config.get().keybinds.overrides;

			for (let tries = 0; tries < tips.size(); tries++) {
				const tip = tips[draw()];
				// a touch screen has no keys to press
				if (inputType === "Touch" && hasKeys(tip)) continue;

				let usable = true;
				const text = tip.gsub("{key:([%w_]+)}", (action: string) => {
					const keys = bindingKeys(action, overrides, inputType);
					if (inputType === "Gamepad" && keys?.includes(unbound)) usable = false;
					return keys ? `<b>${keys.join(" + ")}</b>` : action;
				})[0];
				if (!usable) continue;

				const channel = Instances.findChild<TextChannel>(TextChatService, "TextChannels", "RBXGeneral");
				channel?.DisplaySystemMessage(`<font color='#8FD3FF'>Tip: ${text}</font>`);
				return;
			}
		};

		let thread: thread | undefined;
		const stop = () => {
			if (thread) task.cancel(thread);
			thread = undefined;
		};
		this.onDestroy(stop);
		this.event.subscribeObservable(
			playerData.config.createBased((c) => c.interface.chatTips),
			(enabled) => {
				stop();
				if (!enabled) return;

				thread = task.spawn(() => {
					while (true as boolean) {
						task.wait(chatTipSeconds);
						post();
					}
				});
			},
			true,
		);
	}
}
