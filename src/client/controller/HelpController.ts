import { Players, TextChatService } from "@rbxts/services";
import { ClientTelemetry } from "client/ClientTelemetry";
import { LoadingController } from "client/controller/LoadingController";
import { HelpPopup } from "client/gui/HelpPopup";
import { HelpQuickStartPopup } from "client/gui/HelpQuickStartPopup";
import { AlertPopup } from "client/gui/popup/AlertPopup";
import { VerificationCodePopup } from "client/gui/popup/VerificationCodePopup";
import { Cutscene } from "client/scene/Cutscene";
import { Keybinds } from "engine/client/Keybinds";
import { HostedService } from "engine/shared/di/HostedService";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { PlayerRank } from "engine/shared/PlayerRank";
import { CustomRemotes } from "shared/Remotes";
import type { PopupController } from "client/gui/PopupController";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

const helpKeybind = Keybinds.registerDefinition("help", ["Help"], [["F1"]]);

@injectable
export class HelpController extends HostedService {
	private open?: HelpPopup | HelpQuickStartPopup;
	readonly atLeast13 = new ObservableValue(false);

	constructor(
		@inject keybinds: Keybinds,
		@inject private readonly popupController: PopupController,
		@inject playerData: PlayerDataStorage,
	) {
		super();

		// shown in place of the tutorial, to a player whose slots are all empty
		this.onEnable(() => {
			if (asMap(playerData.slots.get()).any((_, slot) => slot.blocks !== 0)) return;
			LoadingController.isNotLoading.waitOnceFor(
				(loaded) => loaded,
				() =>
					task.delay(0, () =>
						// after the rules, which a new player gets as well
						popupController.isShown.waitOnceFor(
							(shown) => !shown,
							() => this.showQuickStart(),
						),
					),
			);
		});

		this.event.subscribeRegistration(() =>
			keybinds.fromDefinition(helpKeybind).onDown(() => {
				if (Cutscene.isPlaying) return "Pass";

				this.toggle();
				return "Sink";
			}),
		);

		const command = new Instance("TextChatCommand");
		command.Name = "Info";
		command.PrimaryAlias = "/info";
		command.Parent = TextChatService;
		this.event.subscribe(command.Triggered, () => this.show());
		this.onDestroy(() => command.Destroy());

		const verify = new Instance("TextChatCommand");
		verify.Name = "Verify";
		verify.PrimaryAlias = "/verify";
		verify.Parent = TextChatService;
		this.event.subscribe(verify.Triggered, () => this.showLinkCode());
		this.onDestroy(() => verify.Destroy());

		// the in-game suggestions to link an account are only shown to players found to be 13+
		task.spawn(() => {
			if (!PlayerRank.isAtLeast13(Players.LocalPlayer) || this.isDestroyed()) return;
			this.atLeast13.set(true);
		});
	}

	showLinkCode() {
		const response = CustomRemotes.accountLink.request.send();
		if (!response.success) {
			this.popupController.showPopup(new AlertPopup(response.message, undefined, 0));
			return;
		}

		this.popupController.showPopup(new VerificationCodePopup(response.code, response.minutes));
	}

	show() {
		if (this.open && !this.open.isDestroyed()) return;

		ClientTelemetry.featureUsed("help");
		this.open = new HelpPopup();
		this.popupController.showPopup(this.open);
	}

	showQuickStart() {
		if (this.open && !this.open.isDestroyed()) return;

		this.open = new HelpQuickStartPopup();
		this.popupController.showPopup(this.open);
	}

	close() {
		this.open?.destroy();
		this.open = undefined;
	}

	toggle() {
		if (this.open && !this.open.isDestroyed()) {
			this.open.destroy();
			this.open = undefined;
			return;
		}

		this.show();
	}
}
