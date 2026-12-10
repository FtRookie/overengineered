import { ConfigControlList } from "client/gui/configControls/ConfigControlsList";
import { BugReportPopup } from "client/gui/popup/BugReportPopup";
import { Observables } from "engine/shared/event/Observables";
import type { HelpController } from "client/controller/HelpController";
import type {
	ConfigControlListDefinition,
	ConfigControlTemplateList,
} from "client/gui/configControls/ConfigControlsList";
import type { PopupController } from "client/gui/PopupController";
import type { PlayModeController } from "client/modes/PlayModeController";
import type { ObservableValue } from "engine/shared/event/ObservableValue";

export class PlayerSettingsGeneral extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList, value: ObservableValue<PlayerConfig>) {
		super(gui);

		this.addCategory("General");
		{
			this.addLine(`Music volume is changed in the "Playlist" tab`);
			{
				this.addToggle("Automatic slot loading") //
					.initToObjectPart(value, ["plot", "autoLoad"])
					.setDescription("Automatically load 'Last Exit' slot on join");

				this.addToggle("Automatic teleport to plot") //
					.initToObjectPart(value, ["plot", "autoPlotTeleport"])
					.setDescription("Automatically teleport to plot after despawning your vehicle");
				this.addToggle("Center of Plot")
					.initToObjectPart(value, ["plot", "autoPlotTeleportCenter"])
					.setDescription("Teleport to the center of the plot, otherwise at the back");
			}
			this.addCategory("Replication");
			{
				this.addToggle("Public speakers") //
					.initToObjectPart(value, ["replication", "publicSpeakers"])
					.setDescription("Allow others to hear your speaker block and hear speakers of others");
				this.addToggle("Public Text-To-Speech") //
					.initToObjectPart(value, ["replication", "publicTTS"])
					.setDescription("Allows others to hear your TTS blocks and hear TTS of others");

				this.addToggle("Public particles") //
					.initToObjectPart(value, ["replication", "publicParticles"])
					.setDescription(
						"Allow others to see your particles and see particles of others (Particle Block only)",
					);
				this.addToggle("Public tracers") //
					.initToObjectPart(value, ["replication", "publicTracers"])
					.setDescription("Allow others to see your tracers and see tracers of others (Tracer Block only)");
				const lasers = this.event.addObservable(
					Observables.createObservableSwitchFromObject(value, {
						Off: { replication: { publicLasers: false } },
						Simple: { replication: { publicLasers: true, lasers: "Simple" } },
						Full: { replication: { publicLasers: true, lasers: "Full" } },
					}),
				);
				this.addSwitch("Public lasers", [
					["Off", { description: "Nobody sees your lasers and you see nobody else's" }],
					["Simple", { description: "Other players' lasers update about twice a second" }],
					["Full", { description: "Other players' lasers update as often as they are sent" }],
				])
					.initToObservable(lasers)
					.setDescription(
						"How you see other players' lasers; Off also hides yours from them (Laser pointer only)",
					);
				this.addToggle("Public parachutes") //
					.initToObjectPart(value, ["replication", "publicParachutes"])
					.setDescription("Allow others to see your parachutes and see parachutes of others");

				const displays = this.event.addObservable(
					Observables.createObservableSwitchFromObject(value, {
						None: { replication: { displays: "None" } },
						Simple: { replication: { displays: "Simple" } },
						Medium: { replication: { displays: "Medium" } },
						Full: { replication: { displays: "Full" } },
					}),
				);
				this.addSwitch("Displays", [
					["None", { description: "Other players' displays stay blank" }],
					["Simple", { description: "Custom Displays show one average color" }],
					["Medium", { description: "Custom Displays up to 64 by 64 pixels, about twice a second" }],
					["Full", { description: "Custom Displays in full, about ten times a second" }],
				])
					.initToObservable(displays)
					.setDescription(
						"How much of other players' Displays and Custom Displays you see. Screens and Seven Segment Displays always show",
					);

				const pvp = this.addToggle("PvP") //
					.initToObjectPart(value, ["replication", "pvp"])
					.setDescription(
						"Allow combat with other players. Damage between players only happens when both have PvP on",
					);
				this.$onInjectAuto((playModeController: PlayModeController) =>
					this.event.subscribeObservable(
						playModeController.playmode,
						(mode) => pvp.setInteractable(mode === "build"),
						true,
					),
				);
				this.addCategory("Feedback");
				{
					let popups: PopupController | undefined;
					this.$onInjectAuto((popupController: PopupController) => (popups = popupController));
					this.addButton("Report a Bug", () => {
						if (popups) popups.showPopup(new BugReportPopup(popups));
					})
						.setDescription("Tell the developers what went wrong; they see which server and when")
						.button.setButtonText("Report");
				}
				const account = this.addCategory("Account");
				{
					let help: HelpController | undefined;
					const link = this.addButton("Link account", () => help?.showLinkCode()) //
						.setDescription(
							"Get a command to link your Roblox account in our Community Server, same as /verify",
						);
					link.button.setButtonText("Get code");
					this.$onInjectAuto((helpController: HelpController) => {
						help = helpController;
						this.event.subscribeObservable(
							helpController.atLeast13,
							(v) => {
								account.setVisibleAndEnabled(v);
								link.setVisibleAndEnabled(v);
							},
							true,
						);
					});
				}
				// this.addToggle("Enable projectiles") //
				// 	.initToObjectPart(value, ["replication", "enableProjectiles"])
				// 	.setDescription(
				// 		"Enable weapon projectiles. Disabling this option will lead to projectiles not being spawned at all.",
				// 	);
			}
		}
	}
}
