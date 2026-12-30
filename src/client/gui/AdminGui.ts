import { Players } from "@rbxts/services";
import { FlyController } from "client/controller/FlyController";
import { SpectateController } from "client/controller/SpectateController";
import { ConfigControlList } from "client/gui/configControls/ConfigControlsList";
import { SavePopup } from "client/gui/popup/SavePopup";
import { Content, Sidebar } from "client/gui/popup/SettingsPopup";
import { LogControl } from "client/gui/static/LogControl";
import { PlayerDataStorage } from "client/PlayerDataStorage";
import { Ponder } from "client/ponders/Ponder";
import { BuildingDiffer } from "client/tutorial2/BuildingDiffer";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { InputController } from "engine/client/InputController";
import { HostedService } from "engine/shared/di/HostedService";
import { Element } from "engine/shared/Element";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { PlayerRank } from "engine/shared/PlayerRank";
import { Colors } from "shared/Colors";
import { CustomRemotes, sendAdminCommand } from "shared/Remotes";
import { TestFramework } from "shared/test/TestFramework";
import type { FoliageController } from "client/controller/FoliageController";
import type {
	ConfigControlListDefinition,
	ConfigControlTemplateList,
} from "client/gui/configControls/ConfigControlsList";
import type { SettingsPopup2Definition } from "client/gui/popup/SettingsPopup";
import type { Popup, PopupController } from "client/gui/PopupController";
import type { PlayModeController } from "client/modes/PlayModeController";
import type { TutorialsService } from "client/tutorial/TutorialService";
import type { TutorialService } from "client/tutorial2/TutorialService";
import type { Component } from "engine/shared/component/Component";
import type { GameHostBuilder } from "engine/shared/GameHostBuilder";
import type { Switches } from "engine/shared/Switches";
import type { ReadonlyPlot } from "shared/building/ReadonlyPlot";
import type { AnnouncementDisplay, ServerKind } from "shared/Remotes";

const getNumberID = (idOrName: string) => tonumber(idOrName) ?? Players.GetUserIdFromNameAsync(idOrName);

// Spawned because the remote yields for the round trip, and a button handler should not hold the UI thread
// for it. The server answers rather than announcing: only the client can raise a toast.
const report = (done: string, request: () => Response) =>
	task.spawn(() => {
		const [ok, result] = pcall(request);
		if (!ok) {
			LogControl.instance.addLine(tostring(result), Colors.red);
			return;
		}
		if (!result.success) {
			LogControl.instance.addLine(result.message, Colors.red);
			return;
		}

		LogControl.instance.addLine(done, Colors.green);
	});

const join = (jobId: string) => report(`Joining ${jobId}`, () => sendAdminCommand("joinServer", jobId));

@injectable
export class ShowAdminGui extends HostedService {
	static initializeIfAdminOrStudio(host: GameHostBuilder) {
		if (!PlayerRank.isDev(Players.LocalPlayer) && !PlayerRank.isMod(Players.LocalPlayer)) return;
		host.services.registerService(this);
		host.services.registerService(FlyController);
		host.services.registerService(SpectateController);
	}
	avatarMimic = new ObservableValue<boolean>(true);
	useExternal = new ObservableValue<boolean>(false);

	constructor(@inject popupController: PopupController) {
		super();

		let popup: Popup | undefined;
		const hideUnhide = () => {
			if (popup && !popup.isDestroyed()) {
				popup.destroy();
				popup = undefined;
				return;
			}

			popup = popupController.showPopup(new AdminPopup());
		};

		// samlovebutter
		const mobileGui = Element.create("ScreenGui", {
			Name: "AdminMobile",
			IgnoreGuiInset: true,
			Parent: Interface.getPlayerGui(),
		});
		const mobileButton = Element.create("TextButton", {
			Position: new UDim2(1, 0, 0, 0),
			Size: new UDim2(0, 40, 0, 20),
			Text: "samlovebutter",
			AnchorPoint: new Vector2(1, 0),
		});
		mobileButton.Activated.Connect(hideUnhide);
		mobileButton.Parent = mobileGui;

		this.event.onInputBegin((input) => {
			if (input.UserInputType !== Enum.UserInputType.Keyboard) return;
			if (input.KeyCode !== Enum.KeyCode.F7) return;
			if (!InputController.isShiftPressed()) return;
			hideUnhide();
		});
	}
}

const template = Interface.getInterface<{ Popups: { Crossplatform: { Settings: SettingsPopup2Definition } } }>().Popups
	.Crossplatform.Settings;
template.Visible = false;

export class AdminPopup extends Control<SettingsPopup2Definition> {
	private content?: Content;

	rebuild<T extends GuiObject>(
		clazz: ConstructorOf<Component, [T & ConfigControlTemplateList, ObservableValue<PlayerConfig>]>,
	): void {
		this.content?.set(undefined);
		this.content?.set(clazz);
	}

	constructor() {
		const gui = template.Clone();
		super(gui);

		this.$onInjectAuto((playerData: PlayerDataStorage, playModeController: PlayModeController) => {
			const mode = playModeController.get();

			const content = this.parent(new Content(gui.Content.Content, playerData.config));
			const sidebar = this.parent(new Sidebar(gui.Content.Sidebar.ScrollingFrame));
			this.content = content;

			const isDev = PlayerRank.isDev(Players.LocalPlayer);
			const isMod = PlayerRank.isMod(Players.LocalPlayer);

			sidebar
				.addButton("Announcement", 3209694600, () => content.set(DeveloperAnnouncementTab))
				.setButtonInteractable(isMod || isDev);
			sidebar
				.addButton("Moderation", 73572164006663, () => content.set(DeveloperModerationTab))
				.setButtonInteractable(isMod);
			sidebar
				.addButton("Servers", 9692125126, () => content.set(DeveloperServersTab))
				.setButtonInteractable(isDev || isMod);
			sidebar
				.addButton("Toggles", 18627409276, () => content.set(DeveloperSwitchesTab))
				.setButtonInteractable(isDev);
			sidebar
				.addButton("Manage Data", 18627409276, () => content.set(DeveloperManageDataTab))
				.setButtonInteractable(isDev && mode === "build"); // Only because you can load saves while in Ride Mode
			sidebar
				.addButton("Tutorial", 98943721557973, () => content.set(DeveloperTutorialTab))
				.setButtonInteractable(mode === "build")
				.setButtonInteractable(isDev);
			sidebar.addButton("Tests", 18627409276, () => content.set(DeveloperTestsTab)).setButtonInteractable(isDev);

			this.onEnable(() => content.set(isMod ? DeveloperModerationTab : DeveloperManageDataTab));

			this.parent(new Control(gui.Heading.CloseButton)) //
				.addButtonAction(() => this.hideThenDestroy());
		});
	}
}

class DeveloperAnnouncementTab extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList, value: ObservableValue<PlayerConfig>) {
		super(gui);

		const msgv = new ObservableValue<string>("");
		const displayv = new ObservableValue<AnnouncementDisplay>("both");
		const ttlv = new ObservableValue<number>(60);
		const allv = new ObservableValue<boolean>(false);

		this.addCategory("Announcement");
		{
			this.addString("Message") //
				.setDescription("Message to be displayed, avoid profanity.")
				.initToObservable(msgv);
			this.addSwitch<AnnouncementDisplay>("Display", [
				["chat", { name: "Chat", description: "System message in chat" }],
				["popup", { name: "Popup", description: "Warning Popup" }],
				["both", { name: "Both", description: "System Message and Popup" }],
			]).initToObservable(displayv);
			this.addSlider("Duration", { min: 0, max: 3600, step: 5 })
				.setDescription("Seconds it keeps showing to players who join late. 0 shows it once")
				.initToObservable(ttlv);
			this.addToggle("Send to All")
				.setDescription("When true, announces to all servers and not just this one")
				.initToObservable(allv);
			this.addButton("Announce", () => {
				report(allv.get() ? "Announced to all servers" : "Announced to this server", () =>
					sendAdminCommand("announce", {
						payload: {
							text: msgv.get(),
							display: displayv.get(),
							ttl: ttlv.get(),
						},
						all: allv.get(),
					}),
				);
			}).button.setButtonText("Announce");
		}
	}
}

class DeveloperModerationTab extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList, value: ObservableValue<PlayerConfig>) {
		super(gui);
		this.$onInjectAuto((adminPopup: AdminPopup, di: DIContainer) => {
			const pid = new ObservableValue<string>("19823479");
			const durationv = new ObservableValue<string>("");
			const dreasonv = new ObservableValue<string>("No reason was given");
			const preasonv = new ObservableValue<string>("No reason was given");

			this.addCategory("Moderation");
			{
				const target = this.addString("Target Player") //
					.setDescription("Player ID or Username")
					.initToObservable(pid);
				this.addString("Duration") //
					.setDescription("e.g. 30s, 1m, 1d, 30d, 1w2d; a bare number is seconds; -1 = forever")
					.initToObservable(durationv);
				this.addString("Display Reason") //
					.setDescription("Reason shown to player")
					.initToObservable(dreasonv);
				this.addString("Private Reason") //
					.setDescription("Record keeping")
					.initToObservable(preasonv);

				this.addButton("Spectate", () => {
					const player = Players.GetPlayerByUserId(getNumberID(pid.get()));
					if (!player) {
						LogControl.instance.addLine(`${pid.get()} is not in this server`, Colors.red);
						return;
					}

					adminPopup.hideThenDestroy();
					di.resolve<SpectateController>().target.set(player);
				})
					.setDescription("Follows the target with your camera; switch players with the bottom bar")
					.button.setButtonText("Spectate");
				this.addButton("Kick", () => {
					report(`Kicked ${pid.get()}`, () =>
						sendAdminCommand("kick", {
							plrID: getNumberID(pid.get()),
							displayReason: dreasonv.get(),
							privateReason: preasonv.get(),
						}),
					);
				}).button.setButtonText("Kick");
				this.addButton("Ban", () => {
					const input = durationv.get().trim();
					const duration = input === "-1" ? -1 : Strings.parseDuration(input);
					if (duration === undefined || duration === 0) {
						LogControl.instance.addLine(`Invalid duration "${input}"`, Colors.red);
						return;
					}

					const shown = duration === -1 ? "permanently" : `for ${Strings.prettyTime(duration)}`;
					report(`Banned ${pid.get()} ${shown}`, () =>
						sendAdminCommand("ban", {
							plrID: getNumberID(pid.get()),
							duration,
							displayReason: dreasonv.get(),
							privateReason: preasonv.get(),
						}),
					);
				}).button.setButtonText("Ban");
				this.addButton("Unban", () => {
					report(`Unbanned ${pid.get()}`, () => sendAdminCommand("unban", { plrID: getNumberID(pid.get()) }));
				}).button.setButtonText("Unban");
			}

			this.addCategory("Message");
			{
				const messagev = new ObservableValue<string>("");
				this.addString("Message") //
					.setDescription("Warns the target player with a popup they cannot close for 10 seconds")
					.initToObservable(messagev);
				this.addButton("Send Message", () => {
					report(`Messaged ${pid.get()}`, () =>
						sendAdminCommand("message", {
							plrID: getNumberID(pid.get()),
							text: messagev.get(),
						}),
					);
				}).button.setButtonText("Send");
			}

			this.addCategory("Fun");
			{
				const speedv = new ObservableValue<number>(150);
				this.addSlider("Fling Speed", { min: 10, max: 1000, step: 10 })
					.setDescription("Studs per second, thrown up and to a random side")
					.initToObservable(speedv);
				this.addButton("Fling", () => {
					report(`Flung ${pid.get()}`, () =>
						sendAdminCommand("fling", {
							plrID: getNumberID(pid.get()),
							speed: speedv.get(),
						}),
					);
				}).button.setButtonText("Fling");
				this.addButton("Smite", () => {
					report(`Smote ${pid.get()}`, () => sendAdminCommand("smite", { plrID: getNumberID(pid.get()) }));
				}).button.setButtonText("Smite");
			}
		});
	}
}

// game.ServerRegion's IATA codes, by the airport's city and ISO country. Roblox publishes no list and adds regions
// over time, so a code missing here is shown as "Unknown (code)"
const serverRegions: { readonly [code in string]?: readonly [city: string, country: string] } = {
	IAD: ["Washington", "US"],
	JFK: ["New York", "US"],
	LGA: ["New York", "US"],
	EWR: ["Newark", "US"],
	ATL: ["Atlanta", "US"],
	MIA: ["Miami", "US"],
	ORD: ["Chicago", "US"],
	DFW: ["Dallas", "US"],
	DEN: ["Denver", "US"],
	PHX: ["Phoenix", "US"],
	LAX: ["Los Angeles", "US"],
	SJC: ["San Jose", "US"],
	SFO: ["San Francisco", "US"],
	SEA: ["Seattle", "US"],
	YYZ: ["Toronto", "CA"],
	YUL: ["Montreal", "CA"],
	GRU: ["São Paulo", "BR"],
	SCL: ["Santiago", "CL"],
	LHR: ["London", "GB"],
	AMS: ["Amsterdam", "NL"],
	FRA: ["Frankfurt", "DE"],
	HAM: ["Hamburg", "DE"],
	CDG: ["Paris", "FR"],
	MAD: ["Madrid", "ES"],
	MXP: ["Milan", "IT"],
	WAW: ["Warsaw", "PL"],
	ARN: ["Stockholm", "SE"],
	DXB: ["Dubai", "AE"],
	JNB: ["Johannesburg", "ZA"],
	BOM: ["Mumbai", "IN"],
	DEL: ["Delhi", "IN"],
	SIN: ["Singapore", "SG"],
	HKG: ["Hong Kong", "HK"],
	ICN: ["Seoul", "KR"],
	NRT: ["Tokyo", "JP"],
	HND: ["Tokyo", "JP"],
	KIX: ["Osaka", "JP"],
	SYD: ["Sydney", "AU"],
	MEL: ["Melbourne", "AU"],
};

// a flag is the country's two letters as Unicode regional indicator symbols, which start at U+1F1E6 for A
const flagOf = (country: string) => utf8.char(0x1f1e6 + country.byte(1)[0] - 65, 0x1f1e6 + country.byte(2)[0] - 65);

const regionLabelOf = (code: string): string | undefined => {
	if (code === "") return undefined;

	const known = serverRegions[code];
	return known ? `${flagOf(known[1])} ${known[0]}` : `Unknown (${code})`;
};

const kindLabels: { readonly [k in ServerKind]: string } = {
	public: "Public",
	private: "Private",
	reserved: "Reserved",
};

class DeveloperServersTab extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList, value: ObservableValue<PlayerConfig>) {
		super(gui);
		this.$onInjectAuto((adminPopup: AdminPopup) => {
			const jobId = new ObservableValue<string>("");

			this.addCategory("Join by Job ID");
			{
				this.addString("Target Server") //
					.setDescription("Job id of a public server; private and reserved servers cannot be joined")
					.initToObservable(jobId);
				this.addButton("Join Server", () => join(jobId.get())) //
					.button.setButtonText("Join");
			}

			this.addCategory("Live Servers");
			{
				this.addButton("Refresh", () => adminPopup.rebuild(DeveloperServersTab)) //
					.setDescription("Peers appear within one announce interval of starting up")
					.button.setButtonText("Refresh");

				// The roster arrives over a remote function, so the rows are appended once it answers rather
				// than blocking the tab's construction on the round trip.
				task.spawn(() => {
					const result = sendAdminCommand("serverList", undefined);
					if (this.isDestroyed()) return;

					if (!result.success) {
						this.addLine(`Could not fetch the roster: ${result.message}`);
						return;
					}

					for (const server of result.servers) {
						const isSelf = server.jobId === game.JobId;
						const row = this.addButton(server.jobId, () => join(server.jobId));

						const ping = server.pingMs === undefined ? "" : ` · ${math.round(server.pingMs)} ms`;
						const load = server.highLoad ? " · HIGH LOAD" : "";
						const players = `${server.players} player${server.players === 1 ? "" : "s"}${ping}${load}`;
						const details = isSelf
							? `This server · ${players}`
							: `${players} · Announced ${Strings.prettySecondsAgo(server.secondsAgo)}`;
						const region = regionLabelOf(server.region);
						const kind = server.kind === undefined ? "" : `${kindLabels[server.kind]} · `;
						const names = server.names && server.names.size() > 0 ? `\n${server.names.join("\n")}` : "";
						row.setDescription(
							`${kind}${region !== undefined ? `${region} · ${details}` : details}${names}`,
						);
						row.button.setButtonText(isSelf ? "Current" : "Join");
						if (isSelf) row.button.setButtonInteractable(false);
					}
				});
			}
		});
	}
}

class DeveloperSwitchesTab extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList, value: ObservableValue<PlayerConfig>) {
		super(gui);
		this.$onInjectAuto((adminGui: ShowAdminGui, di: DIContainer, playerData: PlayerDataStorage) => {
			this.addCategory("Logs");
			{
				for (const [k, v] of asMap(di.resolve<Switches>().registered)) {
					const btn = this.addToggle(k) //
						.initToObservable(v);
				}
			}
			this.addCategory("Other");
			{
				this.addToggle("Always save to external") //
					.setDescription("Toggles whether or not saves are saved to external as well")
					.initToObservable(adminGui.useExternal);
				this.addToggle("Avatar Mimic")
					.setDescription("Toggle replacing your avatar with your original account's")
					.initToObservable(adminGui.avatarMimic);

				const customChat = new ObservableValue(value.get().interface.customChat);
				this.addToggle("Custom chat")
					.setDescription("The game's chat window, with images, instead of Roblox's. Only for you")
					.initToObservable(customChat);
				this.event.subscribeObservable(customChat, (enabled) =>
					playerData.sendPlayerConfig({ interface: { customChat: enabled } }),
				);

				const fly = di.tryResolve<FlyController>();
				if (fly) {
					this.addToggle("Fly / Noclip")
						.setDescription("Fly through everything. WASD and E/Q move, Shift speeds up, Ctrl slows")
						.initToObservable(fly.enabled);
				}

				const foliage = di.tryResolve<FoliageController>();
				if (foliage) {
					this.addToggle("Collidable trees")
						.setDescription("Trees you run into fall over flat. Only you see it")
						.initToObservable(foliage.collidableTrees);
				}
			}
			this.event.subscribeObservable(adminGui.avatarMimic, (s) =>
				report(`Avatar mimic ${s ? "on" : "off"}`, () => CustomRemotes.admin.adminToggleMimic.send(s)),
			);
		});
	}
}

class DeveloperManageDataTab extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList, value: ObservableValue<PlayerConfig>) {
		super(gui);
		this.$onInjectAuto((adminPopup: AdminPopup, di: DIContainer) => {
			const pid = new ObservableValue<string>("238427763");
			const SAFETYLOCK = new ObservableValue<boolean>(false);

			const target = this.addString("Target Player") //
				.setDescription("Player ID or Username")
				.initToObservable(pid);
			pid.subscribe((v) => {
				target.setValues({ value: `${getNumberID(v)}` });
			});
			this.addCategory("Save Data");
			{
				this.addButton("Show Slots", () => {
					adminPopup.destroy();
					const val = pid.get();
					const pds = PlayerDataStorage.forPlayer(getNumberID(val));
					if (!pds) return;

					const scope = di.beginScope((builder) => {
						builder.registerSingletonValue(pds);
					});

					const popup = scope.resolveForeignClass(SavePopup);
					const wrapper = new Control(popup.instance);
					wrapper.cacheDI(pds);
					wrapper.parent(popup);
					popup.onDisable(() => {
						wrapper.destroy();
					});

					scope.resolve<PopupController>().showPopup(wrapper);
				}).button.setButtonText("Load");

				const slotv = new ObservableValue<number>(0);
				this.addNumber("Slot", undefined, undefined, 1) //
					.setDescription("The slot's number, as shown on it in Show Slots")
					.initToObservable(slotv);
				this.addButton("Unlock Slot", () => {
					report(`Unlocked ${pid.get()}'s slot ${slotv.get()}`, () =>
						sendAdminCommand("unlockSlot", { plrID: getNumberID(pid.get()), index: slotv.get() }),
					);
				}).button.setButtonText("Unlock");
			}
			this.addCategory("Player Data");
			{
				this.addButton("Load and Set", () => {
					const val = pid.get();
					report(`Reloaded and saved ${val}'s data`, () =>
						sendAdminCommand("updateMeta", { plrID: getNumberID(val) }),
					);
				}).button.setButtonText("Submit");
			}
			this.addCategory("Block Limits");
			{
				const blockIdv = new ObservableValue<string>("luacircuit");
				const limitv = new ObservableValue<number>(1);

				this.addString("Block ID") //
					.setDescription("Overrides that block's global limit for this player only")
					.initToObservable(blockIdv);
				this.addNumber("Limit", 0, undefined, undefined) //
					.setDescription("How many they may place")
					.initToObservable(limitv);

				this.addButton("Grant", () => {
					report(`Granted ${limitv.get()}x ${blockIdv.get()} to ${pid.get()}`, () =>
						sendAdminCommand("grantBlock", {
							plrID: getNumberID(pid.get()),
							blockId: blockIdv.get(),
							limit: limitv.get(),
						}),
					);
				}).button.setButtonText("Grant");
				this.addButton("Remove", () => {
					report(`Removed ${blockIdv.get()} from ${pid.get()}`, () =>
						sendAdminCommand("grantBlock", {
							plrID: getNumberID(pid.get()),
							blockId: blockIdv.get(),
							limit: undefined,
						}),
					);
				}).button.setButtonText("Remove");
			}
			this.addCategory("Achievements");
			{
				const achievementIdv = new ObservableValue<string>("");

				this.addString("Achievement ID") //
					.setDescription("Completes it for this player, who must be on this server")
					.initToObservable(achievementIdv);

				this.addButton("Grant", () => {
					report(`Granted ${achievementIdv.get()} to ${pid.get()}`, () =>
						sendAdminCommand("grantAchievement", {
							plrID: getNumberID(pid.get()),
							achievementId: achievementIdv.get(),
						}),
					);
				}).button.setButtonText("Grant");
			}
			this.addCategory("Migrate");
			{
				const fromV = new ObservableValue("238427763");
				const toV = new ObservableValue("10897692300");

				this.addString("From ID") //
					.setDescription("The player to copy data from")
					.initToObservable(fromV);

				this.addString("To ID") //
					.setDescription("The player receiving the data ⚠️ existing entries will be wiped")
					.initToObservable(toV);

				this.addButton("Submit", () => {
					report(`Migrated ${fromV.get()} to ${toV.get()}`, () =>
						sendAdminCommand("migrate", {
							from: getNumberID(fromV.get()),
							to: getNumberID(toV.get()),
						}),
					);
				});
			}
			this.addCategory("");
			this.addCategory("⚠️ I KNOW WHAT IM DOING ⚠️");
			this.addToggle("sudo").initToObservable(SAFETYLOCK);
			const wipe = this.addButton("Wipe Meta", () => {
				if (!SAFETYLOCK.get()) return;
				const val = pid.get();
				report(`Wiped ${val}'s slot list`, () => sendAdminCommand("wipeData", getNumberID(val)));
			})
				.setDescription("Hides all the target's saves. Nothing is deleted; restore the list to undo")
				.button.setButtonText("DEATH");
			wipe.setVisibleAndEnabled(false);

			SAFETYLOCK.subscribe((v) => wipe.setVisibleAndEnabled(v));
		});
	}
}

class DeveloperTutorialTab extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList, value: ObservableValue<PlayerConfig>) {
		super(gui);

		this.$onInjectAuto((adminPopup: AdminPopup, di: DIContainer) => {
			this.addCategory("Tutorial");
			{
				this.addButton("Set BEFORE", () => BuildingDiffer.setBefore(di.resolve<ReadonlyPlot>()));
				this.addButton("Print DIFF", () =>
					print(BuildingDiffer.serializeDiffToTsCode(di.resolve<ReadonlyPlot>())),
				);
				this.addButton("Print FULL", () =>
					print(BuildingDiffer.serializePlotToTsCode(di.resolve<ReadonlyPlot>())),
				);
				for (const tutorial of di.resolve<TutorialsService>().allTutorials) {
					this.addButton(`run '${tutorial.name}'`, () => {
						adminPopup.destroy();
						task.spawn(() => di.resolve<TutorialsService>().run(tutorial));
					});
				}
				for (const tutorial of di.resolve<TutorialService>().allTutorials) {
					this.addButton(`[2] run '${tutorial.name}'`, () => {
						adminPopup.destroy();
						task.spawn(() => di.resolve<TutorialService>().run(tutorial));
					});
				}
			}
		});
	}
}

class DeveloperTestsTab extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList, value: ObservableValue<PlayerConfig>) {
		super(gui);

		// Every other tab has a designed row count; this one grows with however many tests exist, so it is the
		// only one that can outgrow the template's canvas.
		gui.AutomaticCanvasSize = Enum.AutomaticSize.Y;
		gui.ScrollingEnabled = true;

		this.$onInjectAuto((di: DIContainer, popupController: PopupController) => {
			this.addCategory("Ponders");
			this.addButton("Ponder TEST", () => {
				const blockList = di.resolve<BlockList>();
				Ponder.open(blockList.blocks.particleemitter!, blockList, popupController);
			}).button.setButtonText("Run");
			// a block dropped from height, and two welded blocks tipped off a ledge, to check physics and pausing
			this.addButton("Ponder physics TEST", () => {
				Ponder.openBuilt(
					(p) =>
						p
							.setTitle("Physics", "Falling and welded blocks")
							.step(2, (s) => s.placeBlock("ledge", "block", new CFrame(-3, 0, 0)))
							.step(6, (s) =>
								s
									.placeBlock("faller", "block", new CFrame(5, 8, 0))
									.placeBlock("pairA", "block", new CFrame(-2, 2, 0))
									.placeBlock("pairB", "block", new CFrame(0, 2, 0))
									.weld("pairA", "pairB")
									.unanchor("faller")
									.unanchor("pairA")
									.unanchor("pairB")
									.text("The faller drops, and the welded pair tips off the ledge as one"),
							),
					di.resolve<BlockList>(),
					popupController,
				);
			}).button.setButtonText("Run");

			const tests = TestFramework.findAllTests();

			this.addCategory(`Tests (${tests.size()})`);
			for (const { label, run } of tests) {
				this.addButton(label, () => run(di)).button.setButtonText("Run");
			}
		});
	}
}
