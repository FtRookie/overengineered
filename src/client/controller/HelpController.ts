import { TextChatService } from "@rbxts/services";
import { ClientTelemetry } from "client/ClientTelemetry";
import { HelpPopup } from "client/gui/HelpPopup";
import { AlertPopup } from "client/gui/popup/AlertPopup";
import { TextCopyPopup } from "client/gui/popup/TextCopyPopup";
import { Keybinds } from "engine/client/Keybinds";
import { HostedService } from "engine/shared/di/HostedService";
import { CustomRemotes } from "shared/Remotes";
import type { PopupController } from "client/gui/PopupController";

const helpKeybind = Keybinds.registerDefinition("help", ["Help"], [["F1"]]);

@injectable
export class HelpController extends HostedService {
	private open?: HelpPopup;

	constructor(
		@inject keybinds: Keybinds,
		@inject private readonly popupController: PopupController,
	) {
		super();

		this.event.subscribeRegistration(() =>
			keybinds.fromDefinition(helpKeybind).onDown(() => {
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
	}

	private showLinkCode() {
		const response = CustomRemotes.accountLink.request.send();
		if (!response.success) {
			this.popupController.showPopup(new AlertPopup(response.message, undefined, 0));
			return;
		}

		this.popupController.showPopup(
			new TextCopyPopup(
				response.code,
				`Run /verify ${response.code} in our Discord server within ${response.minutes} minutes to link your account.`,
				"LINK DISCORD",
			),
		);
	}

	show() {
		if (this.open && !this.open.isDestroyed()) return;

		ClientTelemetry.featureUsed("help");
		this.open = new HelpPopup();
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
