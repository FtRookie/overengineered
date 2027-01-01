import { Players } from "@rbxts/services";
import { LoadingController } from "client/controller/LoadingController";
import { ExportCodeParts } from "client/controller/SaveImportController";
import { AlertPopup } from "client/gui/popup/AlertPopup";
import { creationsReady } from "client/gui/popup/CatalogueCreations";
import { CataloguePopup } from "client/gui/popup/CataloguePopup";
import { ConfirmPopup } from "client/gui/popup/ConfirmPopup";
import { ExportSlotPopup } from "client/gui/popup/ExportSlotPopup";
import { SaveHistoryPopup } from "client/gui/popup/SaveHistory";
import { TextPopup } from "client/gui/popup/TextPopup";
import { Action } from "engine/client/Action";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { PartialControl } from "engine/client/gui/PartialControl";
import { TextBoxControl } from "engine/client/gui/TextBoxControl";
import { ComponentKeyedChildren } from "engine/shared/component/ComponentKeyedChildren";
import { Transforms } from "engine/shared/component/Transforms";
import { Observables } from "engine/shared/event/Observables";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { Objects } from "engine/shared/fixes/Objects";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { PlayerRank } from "engine/shared/PlayerRank";
import { Colors } from "shared/Colors";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { Serializer } from "shared/Serializer";
import { SlotsMeta } from "shared/SlotsMeta";
import type { SaveImportController } from "client/controller/SaveImportController";
import type { ShowAdminGui } from "client/gui/AdminGui";
import type { PopupController } from "client/gui/PopupController";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { Theme } from "client/Theme";
import type { ReadonlyObservableValue } from "engine/shared/event/ObservableValue";
import type { ReadonlyPlot } from "shared/building/ReadonlyPlot";

/**
 * Escalates instead of asking once because the usual "are you sure?" leans on the player being able to SEE
 * what is in the slot — and while the database is down, they can't.
 */
const confirmOfflineSave = (popupController: PopupController, slotName: string, save: () => void) => {
	const areYouReallySure = () =>
		popupController.showPopup(
			new ConfirmPopup(
				"<b>THIS CANNOT BE UNDONE</b>",
				`If "${slotName}" holds something you care about, it will be gone for good. Save anyway?`,
				save,
			),
		);

	const youCannotSeeIt = () =>
		popupController.showPopup(
			new ConfirmPopup(
				`This will <b>OVERWRITE</b> "${slotName}"`,
				"That slot cannot be read right now, so we cannot show you what is in it. It will be replaced as soon as the database comes back.",
				areYouReallySure,
			),
		);

	popupController.showPopup(
		new ConfirmPopup(
			"<b>THE DATABASE IS UNAVAILABLE</b>",
			"Your saved builds cannot be read at the moment. A save made now is stored locally and applied later.",
			youCannotSeeIt,
		),
	);
};

interface SlotMetaLike {
	readonly index: number;
	readonly order: number | undefined;
	readonly name: string;
	readonly color: SerializedColor;
	readonly blocks: number;
	readonly locked?: boolean;
}

interface CurrentItem {
	readonly meta: ReadonlyObservableValue<SlotMetaLike>;

	readonly save: Action;
	readonly load: Action;
	readonly delete: Action;
	readonly openHistory: Action;
	readonly toggleLock: Action;
	readonly exportSlot: Action;

	readonly setColor: Action<[color: Color3]>;
	readonly setName: Action<[name: string]>;
}

const findFreeSlot = (slots: { readonly [x: number]: SlotMeta }, p: Player) => {
	for (let i = 0; i < GameDefinitions.getMaxSlots(p); i++) {
		if (!(i in slots)) {
			return i;
		}
	}
};

const isWritable = (meta: SlotMetaLike) => {
	if (SlotsMeta.isTestSlot(meta.index)) return false;
	if (SlotsMeta.isReadonly(meta.index)) return false;

	return true;
};

const isLocalAdmin = () => PlayerRank.isDev(Players.LocalPlayer) || PlayerRank.isMod(Players.LocalPlayer);
const isSavable = (meta: SlotMetaLike) =>
	isWritable(meta) || (isLocalAdmin() && SlotsMeta.isAdminOverwritable(meta.index));

type SaveItemParts = {
	readonly IconImage: ImageLabel;
	readonly Title: TextLabel;
	readonly DateText: TextLabel;
	readonly IdText: TextLabel;
};
type SaveItemDefinition = GuiButton;

class SaveItem extends PartialControl<SaveItemParts, SaveItemDefinition> implements CurrentItem {
	readonly save: Action;
	readonly load: Action;
	readonly delete: Action;
	readonly openHistory: Action;
	readonly toggleLock: Action;
	readonly exportSlot: Action;
	readonly setColor: Action<[color: Color3]>;
	readonly setName: Action<[name: string]>;
	readonly meta: ObservableValue<SlotMeta>;

	constructor(
		gui: SaveItemDefinition,
		current: ObservableValue<CurrentItem | undefined>,
		meta: ObservableValue<SlotMeta>,
		canExport: boolean,
	) {
		super(gui);
		this.meta = meta;

		this.save = this.parent(new Action()) //
			.subCanExecuteFrom({
				can: this.event.addObservable(meta.fReadonlyCreateBased((c) => isSavable(c) && !c.locked)),
			});
		this.toggleLock = this.parent(new Action()) //
			.subCanExecuteFrom({ can: this.event.addObservable(meta.fReadonlyCreateBased(isWritable)) });
		this.load = this.parent(new Action());
		this.delete = this.parent(new Action()) //
			.subCanExecuteFrom({
				can: this.event.addObservable(
					meta.fReadonlyCreateBased((c) => (isSavable(c) || SlotsMeta.isTestSlot(c.index)) && !c.locked),
				),
			});
		this.openHistory = this.parent(new Action()) //
			.subCanExecuteFrom({
				can: this.event.addObservable(meta.fReadonlyCreateBased((c) => !SlotsMeta.isTestSlot(c.index))),
			});
		this.exportSlot = this.parent(new Action()) //
			.subCanExecuteFrom({
				can: this.event.addObservable(
					meta.fReadonlyCreateBased((c) => isWritable(c) && !SlotsMeta.isTestSlot(c.index) && canExport),
				),
			});
		this.setColor = this.parent(new Action<[Color3]>()) //
			.subCanExecuteFrom({ can: this.event.addObservable(meta.fReadonlyCreateBased(isWritable)) });
		this.setName = this.parent(new Action<[string]>()) //
			.subCanExecuteFrom({ can: this.event.addObservable(meta.fReadonlyCreateBased(isWritable)) });

		this.$onInjectAuto(
			(
				popup: SavePopup,
				popupController: PopupController,
				playerData: PlayerDataStorage,
				plot: ReadonlyPlot,
				di: DIContainer,
			) => {
				this.load.subscribe(() => {
					const load = () => {
						popup.destroy();
						task.spawn(() => playerData.loadPlayerSlot(slot.index));
					};

					const slot = meta.get();
					if (plot.getBlocks().size() === 0) {
						load();
					} else {
						popupController.showPopup(new ConfirmPopup("Load this slot?", "you might regret this", load));
					}
				});

				this.save.subscribe(() => {
					const external = di.tryResolve<ShowAdminGui>()?.useExternal.get() ?? false;
					const save = () => {
						task.spawn(() => {
							const response = playerData.sendPlayerSlot({
								index: slot.index,
								save: true,
								external,
								color: slot.color,
								name: slot.name,
								order: slot.order,
							});

							if (!response.success) {
								popupController.showPopup(new AlertPopup(`Could not save:\n${response.message}`));
								return;
							}

							if (response.externalError !== undefined) {
								popupController.showPopup(new AlertPopup(response.externalError));
							}
						});
					};

					const slot = meta.get();

					// The status check yields, so it cannot run inline in the click handler.
					task.spawn(() => {
						if (!playerData.getDatabaseStatus().available) {
							confirmOfflineSave(popupController, slot.name, save);
							return;
						}

						if (slot.blocks === 0) {
							save();
						} else {
							popupController.showPopup(
								new ConfirmPopup("Save this slot?", "YOU WILL REGRET THIS", save),
							);
						}
					});
				});

				this.setColor.subscribe((color) => {
					const slot = meta.get();
					playerData.sendPlayerSlot({
						index: slot.index,
						save: false,
						color: Serializer.Color3Serializer.serialize(color),
					});
				});
				this.setName.subscribe((name) => {
					const slot = meta.get();
					playerData.sendPlayerSlot({
						index: slot.index,
						save: false,
						name,
					});
				});
				this.toggleLock.subscribe(() => {
					const slot = meta.get();
					playerData.setSlotLocked(slot.index, !slot.locked);
				});

				this.delete.subscribe(() => {
					const del = () => {
						current.set(undefined);
						playerData.deletePlayerSlot({ index: slot.index });
					};

					const slot = meta.get();
					if (slot.blocks === 0) {
						del();
					} else {
						popupController.showPopup(
							new ConfirmPopup("<b>DELETE</b> this slot?", "THERE WILL BE CONSEQUENCES", del),
						);
					}
				});

				this.openHistory.subscribe(() => {
					popup.hide();
					LoadingController.run(`Loading history for slot ${meta.get().index}`, () => {
						const history = playerData.loadPlayerSlotHistory(meta.get().index);
						if (!history.success) {
							popupController.showPopup(
								new AlertPopup(
									// "This slot doesn't have a saved history\n(The slot history is only saved up to a month)",
									"Slot history is defunct and not available in this current version",
									undefined,
									0,
								),
							);
							return;
						}

						popupController.showPopup(new SaveHistoryPopup(history.history));
					});
				});

				this.exportSlot.subscribe(() => {
					popup.destroy();
					const doExport = (data: PlayerExportSlotRequest) => {
						return playerData.exportPlayerSlot(data);
					};
					popupController.showPopup(new ExportSlotPopup(meta.get().index, doExport));
				});
			},
		);

		//

		this.addButtonAction(() => current.set(this));

		this.$onInjectAuto((theme: Theme) => {
			this.event.subscribeObservable(
				current,
				(current) => {
					this.valuesComponent()
						.get("BackgroundColor3")
						.overlay("bg", theme.get(current === this ? "buttonActive" : "backgroundSecondary"));
				},
				true,
			);
		});

		this.event.subscribeObservable(
			meta,
			(meta) => {
				this.parts.IdText.Text = tostring(meta.index);
				this.parts.Title.Text = meta.name;
				this.parts.Title.Text = meta.name;
				this.parts.IconImage.ImageColor3 = Serializer.Color3Serializer.deserialize(meta.color);
				this.setTooltipText(
					meta.stored === undefined ? "unknown" : `${Strings.commaSeparated(meta.stored)} bytes`,
				);
			},
			true,
		);

		const updateTime = () => {
			const m = meta.get();
			if (!m.saveTime) {
				this.parts.DateText.Text = "long ago";
				return;
			}

			const sec = (DateTime.now().UnixTimestampMillis - m.saveTime) / 1000;
			this.parts.DateText.Text = Strings.prettySecondsAgo(sec);
		};
		this.event.loop(1, updateTime);
		this.onEnable(updateTime);
	}
}

class NewSaveItem extends Control<GuiButton> implements CurrentItem {
	readonly meta: ReadonlyObservableValue<SlotMetaLike>;
	readonly save: Action;
	readonly load: Action;
	readonly delete: Action;
	readonly openHistory: Action;
	readonly toggleLock: Action;
	readonly exportSlot: Action;
	readonly setColor: Action<[color: Color3]>;
	readonly setName: Action<[name: string]>;

	constructor(gui: GuiButton, current: ObservableValue<CurrentItem | undefined>, playerData: PlayerDataStorage) {
		super(gui);

		this.save = this.parent(new Action());
		this.toggleLock = this.parent(new Action()) //
			.subCanExecuteFrom({ can: new ObservableValue(false) });
		this.load = this.parent(new Action()) //
			.subCanExecuteFrom({ can: new ObservableValue(false) });
		this.delete = this.parent(new Action()) //
			.subCanExecuteFrom({ can: new ObservableValue(false) });
		this.openHistory = this.parent(new Action()) //
			.subCanExecuteFrom({ can: new ObservableValue(false) });
		this.exportSlot = this.parent(new Action()) //
			.subCanExecuteFrom({ can: new ObservableValue(false) });
		this.setColor = this.parent(new Action<[Color3]>());
		this.setName = this.parent(new Action<[string]>());

		this.$onInjectAuto((popupController: PopupController, di: DIContainer) => {
			this.save.subscribe(() => {
				const external = di.tryResolve<ShowAdminGui>()?.useExternal.get() ?? false;
				task.spawn(() => {
					const slot = this.meta.get();
					const response = playerData.sendPlayerSlot({
						index: slot.index,
						save: true,
						external,
						color: slot.color,
						name: slot.name,
						order: slot.order,
					});

					if (!response.success) {
						popupController.showPopup(new AlertPopup(`Could not save:\n${response.message}`));
						return;
					}

					if (response.externalError !== undefined) {
						popupController.showPopup(new AlertPopup(response.externalError));
					}
				});
			});
		});
		this.setColor.subscribe((color) => {
			meta.set({ ...meta.get(), color: Serializer.Color3Serializer.serialize(color) });
		});
		this.setName.subscribe((name) => {
			meta.set({ ...meta.get(), name });
		});

		this.$onInjectAuto((theme: Theme) => {
			this.event.subscribeObservable(
				current,
				(current) => {
					this.valuesComponent()
						.get("BackgroundColor3")
						.overlay("bg", theme.get(current === this ? "buttonActive" : "backgroundSecondaryLight"));
				},
				true,
			);
		});

		const newMeta = (index: number): SlotMetaLike => ({
			index,
			name: `New Slot ${index}`,
			blocks: 0,
			color: Serializer.Color3Serializer.serialize(new Color3(math.random(), math.random(), math.random())),
			order:
				(playerData.data
					.get()
					.slots.map((c) => c.order ?? c.index)
					.max() ?? 0) + 1,
		});

		const meta = new ObservableValue<SlotMetaLike>(newMeta(0));
		this.meta = meta;

		this.addButtonAction(() => {
			const index = findFreeSlot(playerData.slots.get(), Players.LocalPlayer);
			if (!index) {
				Transforms.create() //
					.flashColor(this.instance, Colors.red)
					.run(this);

				return;
			}

			meta.set(newMeta(index));
			current.set(this);
		});
	}
}

class ImportSaveItem extends Control<GuiButton> {
	constructor(gui: GuiButton) {
		super(gui);

		this.$onInjectAuto(
			(popupController: PopupController, popup: SavePopup, saveImportController: SaveImportController) => {
				const handleImportString = (payloadString: string) => {
					saveImportController.importSlot(payloadString).then((response) => {
						if (response && response.success) {
							popup.destroy();
							return;
						}
						if (!response?.success) {
							warn("Failed to load packet:", response?.message ?? "[Unknown error]");
						}
					});
				};

				// a code too long for one box arrives in parts; a cancel drops what was collected
				const collector = new ExportCodeParts.Collector();
				const ask = (title: string, hint: string) => {
					const input = new TextPopup(
						title,
						hint,
						(text) => receive(text.trim()),
						() => collector.reset(),
					);

					// shows which part was pasted as soon as its header is in the box
					const box = input.instance.Content.Frame.ScrollingFrame.TextBox;
					input.event.subscribe(box.GetPropertyChangedSignal("Text"), () => {
						const part = ExportCodeParts.header(ExportCodeParts.trimStart(box.Text));
						input.instance.Heading.TitleLabel.Text = part ? `PART ${part.index}/${part.total}` : title;
					});

					return this.parent(popupController.showPopup(input));
				};
				const receive = (text: string) => {
					if (ExportCodeParts.isCutByDiscord(text)) {
						collector.reset();
						popupController.showPopup(
							new AlertPopup("Cut off by Discord. Download the file there and copy all of its text."),
						);
						return;
					}

					const code = ExportCodeParts.trimStart(text);
					if (ExportCodeParts.isSpliced(code)) {
						collector.reset();
						popupController.showPopup(
							new AlertPopup(
								"Paste one part at a time: a text box can't hold a whole long code. Press Import & Load and paste part 1, then each next part when asked.",
							),
						);
						return;
					}

					const part = ExportCodeParts.parse(code);
					if (!part) {
						collector.reset();
						// as pasted: the server takes out what is not part of a code and reports it
						handleImportString(text);
						return;
					}

					const added = collector.add(part);
					if ("missing" in added) {
						return ask(
							`PART ${added.received} OF ${part.total} ADDED`,
							`Paste part ${added.missing} of ${part.total}`,
						);
					}
					handleImportString(added.code);
				};

				this.addButtonAction(() =>
					ask("Import a build", "Enter a build number, or paste a code. A code in parts: paste part 1 first"),
				);
			},
		);
	}
}

type SaveBottomDefinition = GuiObject & {
	readonly Head: GuiObject & {
		readonly Frame: GuiObject & {
			readonly BlockCount: GuiObject & {
				readonly TextLabel: TextLabel;
			};
			readonly SlotName: GuiObject & {
				readonly SlotNameTextBox: TextBox;
			};
		};
		readonly ImageLabel: ImageLabel;
		readonly Delete: GuiButton;
		readonly History: GuiButton;
		readonly Export: GuiButton;
	};
	readonly Colors: GuiObject;
};
class SaveBottom extends Control<SaveBottomDefinition> {
	constructor(gui: SaveBottomDefinition, current: ReadonlyObservableValue<CurrentItem | undefined>) {
		super(gui);

		const deleteAction = this.parent(new Action()) //
			.subscribeActionObservable(this.event.addObservable(current.fReadonlyCreateBased((c) => c?.delete)));
		this.parent(new Control(gui.Head.Delete)) //
			.subscribeToAction(deleteAction);

		const openHistoryAction = this.parent(new Action()) //
			.subscribeActionObservable(this.event.addObservable(current.fReadonlyCreateBased((c) => c?.openHistory)));
		this.parent(new Control(gui.Head.History)) //
			.subscribeToAction(openHistoryAction);

		const lockButton = gui.Head.FindFirstChild("Lock") as GuiButton | undefined;
		const lockIcon = lockButton?.FindFirstChildWhichIsA("ImageLabel");
		const toggleLockAction = this.parent(new Action()) //
			.subscribeActionObservable(this.event.addObservable(current.fReadonlyCreateBased((c) => c?.toggleLock)));
		if (lockButton) {
			this.parent(new Control(lockButton)) //
				.subscribeToAction(toggleLockAction);
		}

		const exportSlotAction = this.parent(new Action()) //
			.subscribeActionObservable(this.event.addObservable(current.fReadonlyCreateBased((c) => c?.exportSlot)));
		this.parent(new Control(gui.Head.Export)) //
			.subscribeToAction(exportSlotAction);

		const name = this.parent(new TextBoxControl(gui.Head.Frame.SlotName.SlotNameTextBox));
		this.event.subscribe(name.submitted, (name) => current.get()?.setName.execute(name));

		this.event.subscribeObservable(
			current,
			(c) => {
				if (!c) return;

				gui.Head.Frame.SlotName.SlotNameTextBox.TextEditable = c.setName.canExecute.get();

				const canChangeColor = c.setColor.canExecute.get();
				gui.Colors.Interactable = canChangeColor;

				for (const instance of gui.Colors.GetChildren()) {
					if (!instance.IsA("GuiButton")) continue;
					instance.BackgroundTransparency = canChangeColor ? 0 : 0.5;
				}
			},
			true,
		);

		for (const instance of gui.Colors.GetChildren()) {
			if (!instance.IsA("GuiButton")) continue;

			this.parent(new Control(instance)) //
				.addButtonAction(() => current.get()?.setColor.execute(instance.BackgroundColor3));
		}

		let sub: SignalConnection | undefined;
		this.onDestroy(() => sub?.Disconnect());

		this.event.subscribeObservable(
			current,
			(current) => {
				if (!current) {
					gui.Visible = false;
					return;
				}

				gui.Visible = true;
				sub?.Disconnect();

				sub = current.meta.subscribe((meta) => {
					name.text.set(meta.name);
					gui.Head.Frame.BlockCount.TextLabel.Text = meta.blocks === 1 ? "1 block" : `${meta.blocks} blocks`;
					gui.Head.ImageLabel.ImageColor3 = Serializer.Color3Serializer.deserialize(meta.color);
					if (lockIcon) {
						lockIcon.Image = meta.locked ? "rbxassetid://138299995195175" : "rbxassetid://92473953568721";
					}
				}, true);
			},
			true,
		);
	}
}

/** The special slots stay first whatever order they carry */
const slotSortKey = (slot: SlotMeta) => (slot.index < 0 ? slot.index : (slot.order ?? slot.index));

type SaveSlotsDefinition = ScrollingFrame & {
	readonly NewSlotButton: GuiButton;
	readonly ImportBuildButton: GuiButton;
	readonly SlotTemplate: SaveItemDefinition;
};
class SaveSlots extends Control<SaveSlotsDefinition> {
	readonly search = new ObservableValue<string>("");
	readonly current;

	constructor(gui: SaveSlotsDefinition, playerData: PlayerDataStorage) {
		super(gui);

		const current = new ObservableValue<CurrentItem | undefined>(undefined);
		this.current = current;

		this.parent(new NewSaveItem(gui.NewSlotButton, current, playerData));
		this.parent(new ImportSaveItem(gui.ImportBuildButton));

		const template = this.asTemplate(gui.SlotTemplate, true);

		const children = this.parent(new ComponentKeyedChildren<number, SaveItem>(true)) //
			.withParentInstance(gui);

		const setItemVisibililtyBySearch = (item: SaveItem) => {
			const has = item.meta.get().name.lower().find(this.search.get().lower(), 1, true)[0] !== undefined;
			item.setVisibleAndEnabled(has);
		};
		this.event.subscribeObservable(
			this.search,
			() => {
				for (const [, child] of children.getAll()) {
					setItemVisibililtyBySearch(child);
				}
			},
			true,
		);

		this.event.subscribeObservable(
			playerData.slots,
			(slotList) => {
				const loadedSlot = playerData.loadedSlot.get();

				for (const [index] of pairs(slotList)) {
					if (children.get(index)) continue;

					const ov = Observables.createObservableFromObjectPropertyTyped(playerData.slots, [index]);
					const ov2 = new ObservableValue<SlotMeta>(ov.get()!);

					const item = children.add(
						index,
						new SaveItem(template(), current, ov2, playerData.foreignPlayerId === undefined),
					);
					setItemVisibililtyBySearch(item);
					item.event.addObservable(ov);

					ov.subscribe((c) => {
						if (!c) {
							children.remove(index);
							return;
						}

						ov2.set(c);
					});

					if (loadedSlot === index) {
						current.set(item);

						task.delay(0, () => {
							gui.CanvasPosition = new Vector2(
								0,
								item.instance.AbsolutePosition.Y - gui.AbsolutePosition.Y - gui.AbsoluteSize.Y / 3,
							);
						});
					}
				}

				for (const [index] of [...children.getAll()]) {
					if (index in slotList) continue;
					children.remove(index);
				}

				// a rank per row: rows with equal LayoutOrder fall back to the order they were added in, which
				// follows pairs() and differs between openings
				const ranked = Objects.values(slotList).sort((l, r) =>
					slotSortKey(l) !== slotSortKey(r) ? slotSortKey(l) < slotSortKey(r) : l.index < r.index,
				);
				ranked.forEach((slot, rank) => {
					const item = children.get(slot.index);
					if (item) item.instance.LayoutOrder = rank;
				});
			},
			true,
		);
	}
}

const template = Interface.getInterface<{
	Popups: { Crossplatform: { Slots: GuiObject } };
}>().Popups.Crossplatform.Slots;
template.Visible = false;

type SlotsPopupParts = {
	readonly CloseButton: TextButton;
	readonly CatalogueButton: GuiButton;
	readonly SizeLabel: TextLabel;
	readonly SearchTextBox: TextBox;

	readonly Bottom: SaveBottomDefinition;
	readonly SlotList: SaveSlotsDefinition;

	readonly SaveButton: GuiButton;
	readonly LoadButton: GuiButton;
};

export class SavePopup extends PartialControl<SlotsPopupParts> {
	constructor() {
		super(template.Clone());

		this.$onInjectAuto(
			(
				playerData: PlayerDataStorage,
				saveImportController: SaveImportController,
				popupController: PopupController,
			) => {
				this.onDestroy(() => task.spawn(() => playerData.flushLocks()));

				const sizeLabel = this.parts.SizeLabel;
				const sizeColor = sizeLabel.TextColor3;
				this.event.subscribeObservable(
					playerData.data,
					({ slots, storage }) => {
						let used = 0;
						for (const slot of slots) {
							if (SlotsMeta.countsTowardStorage(slot.index)) used += slot.stored ?? 0;
						}

						const cap = GameDefinitions.PLAYER_STORAGE_CAP + storage;
						sizeLabel.Text = `(${Strings.commaSeparated(used)}/${Strings.commaSeparated(cap)} bytes)`;
						sizeLabel.TextColor3 = used > cap ? Colors.red : sizeColor;
					},
					true,
				);

				this.parent(new Control(this.parts.CloseButton)) //
					.addButtonAction(() => this.hideThenDestroy());

				this.parts.CatalogueButton.Visible = creationsReady;
				this.parent(new Control(this.parts.CatalogueButton)) //
					.addButtonAction(() => {
						const catalogue = new CataloguePopup("Creations");
						this.visibilityComponent().hide("catalogue");
						catalogue.onDisable(() => {
							if (!this.isDestroyed()) this.visibilityComponent().show("catalogue");
						});
						popupController.showPopup(catalogue);
					});

				const slots = this.parent(new SaveSlots(this.parts.SlotList, playerData));
				this.parent(new SaveBottom(this.parts.Bottom, slots.current));
				this.event.focusOnGamepad(this.parts.SlotList.NewSlotButton);

				const search = this.parent(new TextBoxControl(this.parts.SearchTextBox));
				this.event.subscribeObservable(search.text, (text) => slots.search.set(text), true);

				const saveAction = this.parent(new Action()) //
					.subscribeActionObservable(
						this.event.addObservable(slots.current.fReadonlyCreateBased((c) => c?.save ?? new Action())),
					);
				const loadAction = this.parent(new Action()) //
					.subscribeActionObservable(
						this.event.addObservable(slots.current.fReadonlyCreateBased((c) => c?.load ?? new Action())),
					);

				this.parent(new Control(this.parts.SaveButton)) //
					.subscribeToAction(saveAction);
				this.parent(new Control(this.parts.LoadButton)) //
					.subscribeToAction(loadAction);

				this.event.subscribe(saveImportController.importPopupClosed, () => this.hideThenDestroy());
			},
		);
	}
}
