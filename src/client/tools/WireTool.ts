import { GamepadService, GuiService, ReplicatedStorage, RunService } from "@rbxts/services";
import { getCursorPoint, isOutOfReach } from "client/CursorService";
import { MarkerWireVisualizer } from "client/gui/MarkerWireVisualizer";
import { LogControl } from "client/gui/static/LogControl";
import { ToolBase } from "client/tools/ToolBase";
import { Action } from "engine/client/Action";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { InputController } from "engine/client/InputController";
import { Keybinds } from "engine/client/Keybinds";
import { Component } from "engine/shared/component/Component";
import { ComponentChild } from "engine/shared/component/ComponentChild";
import { ComponentChildren } from "engine/shared/component/ComponentChildren";
import { Element } from "engine/shared/Element";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { BlockWireManager } from "shared/blockLogic/BlockWireManager";
import { BlockManager } from "shared/building/BlockManager";
import { Colors } from "shared/Colors";
import type { MainScreenLayout } from "client/gui/MainScreenLayout";
import type { Tooltip } from "client/gui/static/TooltipsControl";
import type { ActionController } from "client/modes/build/ActionController";
import type { BuildingMode } from "client/modes/build/BuildingMode";
import type { ClientBuilding } from "client/modes/build/ClientBuilding";
import type { Theme } from "client/Theme";
import type { KeybindDefinition } from "engine/client/Keybinds";
import type { ReadonlyObservableValue } from "engine/shared/event/ObservableValue";
import type { SharedPlot } from "shared/building/SharedPlot";

const wireKeybinds = {
	hideConnected: Keybinds.registerDefinition("wire_hideConnected", ["Wire tool", "Hide connected markers"], [["F"]]),
	cancel: Keybinds.registerDefinition("wire_cancel", ["Wire tool", "Cancel"], [["ButtonX"]]),
	select: Keybinds.registerDefinition("wire_select", ["Wire tool", "Equip"], []),
	markerSelection: Keybinds.registerDefinition(
		"wire_markerSelection",
		["Wire tool", "Marker selection mode"],
		[["ButtonY"]],
	),
};

namespace Markers {
	export abstract class Marker extends MarkerWireVisualizer.Marker {
		readonly data;
		readonly availableTypes;
		sameGroupMarkers?: readonly Marker[];

		constructor(
			readonly block: BlockModel,
			instance: MarkerWireVisualizer.MarkerDefinition,
			marker: BlockWireManager.Markers.Marker,
			readonly plot: SharedPlot,
		) {
			super(instance);

			this.data = marker.data;
			this.availableTypes = marker.availableTypes;

			this.initTooltip(
				() => this.data.name,
				() => this.availableTypes.get(),
			);
			this.colors.sub(
				this.event.addObservable(
					this.availableTypes.fReadonlyCreateBased((c) => c.map(MarkerWireVisualizer.getTypeColor)),
				),
			);
		}
	}
	export class Input extends Marker {
		private connected = false;
		protected readonly children;

		constructor(
			blockInstance: BlockModel,
			gui: MarkerWireVisualizer.MarkerDefinition,
			readonly marker: BlockWireManager.Markers.Input,
			plot: SharedPlot,
			componentMap: ReadonlyMap<BlockWireManager.Markers.Marker, Marker>,
		) {
			super(blockInstance, gui, marker, plot);

			this.children = this.parent(new ComponentChildren().withParentInstance(blockInstance));
			this.instance.TextButton.White.Visible = true;

			this.event.subscribeObservable(
				marker.connected,
				(connected) => {
					this.updateConnectedVisual(connected !== undefined);
					this.children.clear();

					// a source outside the open block group has no marker to draw from
					const from = connected && (componentMap.get(connected) as Output | undefined);
					if (from) {
						const wire = this.children.add(
							MarkerWireVisualizer.Wire.create(
								(gui.Size.X.Scale / ReplicatedStorage.Assets.Wires.WireMarker.Size.X.Scale) * 0.15,
								from.position,
								this.position,
							),
						);
						wire.colors.sub(
							this.event.addObservable(
								from.availableTypes.fReadonlyCreateBased((c) =>
									c.map(MarkerWireVisualizer.getTypeColor),
								),
							),
						);
					}
				},
				true,
			);
		}

		private updateConnectedVisual(connected: boolean) {
			this.connected = connected;
			this.instance.TextButton.Filled.Visible = connected;
		}

		isConnected() {
			return this.connected;
		}
	}
	export class Output extends Marker {
		constructor(
			blockInstance: BlockModel,
			gui: MarkerWireVisualizer.MarkerDefinition,
			readonly marker: BlockWireManager.Markers.Output,
			plot: SharedPlot,
		) {
			super(blockInstance, gui, marker, plot);

			this.instance.TextButton.White.Visible = false;
			this.instance.TextButton.Filled.Visible = false;
		}
	}

	const guideColor = Color3.fromRGB(0, 255, 255);

	/** A wire someone is being shown how to make: both markers outlined and a line between them until it is made */
	export class Guide extends Component {
		constructor(from: Output, to: Input) {
			super();

			const shown = this.parent(new ComponentChild(true));
			const show = () => {
				const visual = new Component();
				for (const marker of [from, to]) {
					const stroke = Element.create("UIStroke", {
						Color: guideColor,
						Thickness: 3,
						ApplyStrokeMode: Enum.ApplyStrokeMode.Border,
						Parent: marker.instance.TextButton,
					});
					visual.onDestroy(() => stroke.Destroy());
				}

				const line = visual.parent(MarkerWireVisualizer.Wire.create(0.1, from.position, to.position));
				line.colors.set([guideColor]);
				return visual;
			};

			this.event.subscribeObservable(
				to.marker.connected,
				(connected) => {
					if (connected === from.marker) shown.clear();
					else if (!shown.get()) shown.set(show());
				},
				true,
			);
		}
	}
}

/** A wire for the tool to point out, from an output of one block to an input of another */
export type WireGuide = {
	readonly from: BlockUuid;
	readonly output: string;
	readonly to: BlockUuid;
	readonly input: string;
};

namespace Scene {
	export type WireToolSceneDefinition = GuiObject & {
		readonly Bottom: {
			readonly CancelButton: GuiButton;
		};
		readonly NameLabel: TextLabel;
		readonly TextLabel: TextLabel;
	};

	@injectable
	export class WireToolScene extends Component {
		constructor(
			@inject tool: WireTool,
			@inject mainScreen: MainScreenLayout,
			@inject theme: Theme,
			@inject keybinds: Keybinds,
		) {
			super();

			const update = () => {
				cancelLayer.setVisibleAndEnabled(false);
				wireTooltip.instance.Visible = false;
				nameTooltip.instance.Visible = false;

				const inputType = InputController.inputType.get();
				if (inputType !== "Desktop") {
					wireTooltip.instance.Visible = true;

					if (!tool.selectedMarker.get()) {
						wireTooltip.instance.TextLabel.Text = "CLICK ON THE FIRST POINT";
						cancelLayer.setVisibleAndEnabled(false);
					} else {
						wireTooltip.instance.TextLabel.Text = "CLICK ON THE SECOND POINT";
						if (InputController.inputType.get() !== "Gamepad") {
							cancelLayer.setVisibleAndEnabled(true);
						}
					}
				}

				if (InputController.inputType.get() === "Gamepad") {
					if (GamepadService.GamepadCursorEnabled) {
						if (GuiService.SelectedObject) {
							nameTooltip.instance.Visible = true;
							nameTooltip.instance.TextLabel.Text = GuiService.SelectedObject.Name;
							nameTooltip.instance.TextLabel.TextColor3 = GuiService.SelectedObject.BackgroundColor3;
						} else {
							nameTooltip.instance.Visible = false;
						}
					}
				}
			};

			const wireTooltipLayer = this.parentGui(mainScreen.bottom.push());
			const nameTooltip = wireTooltipLayer.parent(
				new Control(
					Interface.getInterface<{
						Tools: { Shared: { Bottom: { WireToolTip: GuiObject & { TextLabel: TextLabel } } } };
					}>().Tools.Shared.Bottom.WireToolTip.Clone(),
				),
			);
			const wireTooltip = wireTooltipLayer.parent(
				new Control(
					Interface.getInterface<{
						Tools: { Shared: { Bottom: { WireToolTip: GuiObject & { TextLabel: TextLabel } } } };
					}>().Tools.Shared.Bottom.WireToolTip.Clone(),
				),
			);

			const cancel = this.parent(
				new Action(() => {
					tool.stopDragging();
					update();
				}),
			);
			cancel.initKeybind(keybinds.fromDefinition(wireKeybinds.cancel));
			const cancelLayer = this.parentGui(mainScreen.bottom.push());
			cancelLayer.addButton("Cancel").subscribeToAction(cancel);

			tool.selectedMarker.subscribe(update, true);
			this.event.subscribe(GuiService.GetPropertyChangedSignal("SelectedObject"), update);
			this.event.onPrepare(update);

			const hideConnectedButton = this.parentGui(mainScreen.right.push("HIDE CONNECTED")).addButtonAction(() =>
				tool.hideConnected.toggle(),
			);

			hideConnectedButton
				.valuesComponent()
				.get("BackgroundColor3")
				.addChildOverlay(
					this.event.addObservable(
						tool.hideConnected.fReadonlyCreateBased((active) =>
							theme.get(active ? "buttonActive" : "buttonNormal"),
						),
					),
				)
				.addBasicTransform();
		}
	}
}

namespace Visual {
	const hidden: Record<string, Set<Markers.Marker> | undefined> = {};
	let guides: readonly WireGuide[] = [];

	/** While there are any, an output only connects where one leads */
	export function setGuides(value: readonly WireGuide[]) {
		guides = value;
	}
	function isGuided(from: Markers.Output, to: Markers.Input): boolean {
		if (guides.isEmpty()) return true;

		const fromUuid = BlockManager.manager.uuid.get(from.block);
		const toUuid = BlockManager.manager.uuid.get(to.block);
		return guides.any(
			(g) => g.from === fromUuid && g.output === from.data.id && g.to === toUuid && g.input === to.data.id,
		);
	}

	function hide(tipe: string, marker: Markers.Marker) {
		(hidden[tipe] ??= new Set()).add(marker);
	}
	function show(tipe: string, markers: readonly Markers.Marker[]) {
		for (const marker of markers) {
			hidden[tipe]?.delete(marker);

			const h = asMap(hidden).any((k, v) => v.has(marker));
			if (h) continue;

			marker.enable();
		}
	}

	export function hideNonConnectableMarkers(from: Markers.Output, markers: readonly Markers.Marker[]) {
		for (const marker of markers) {
			if (marker === from) continue;

			if (
				marker instanceof Markers.Output ||
				(marker instanceof Markers.Input &&
					(!BlockWireManager.canConnect(from.marker, marker.marker) || !isGuided(from, marker)))
			) {
				marker.disable();
				hide("connectable", marker);
			}
		}
	}
	export function showNonConnectableMarkers(markers: readonly Markers.Marker[]) {
		show("connectable", markers);
	}

	export function hideConnectedMarkers(markers: readonly Markers.Marker[]) {
		for (const marker of markers) {
			if (marker instanceof Markers.Input && marker.isConnected()) {
				marker.disable();
				hide("connected", marker);
			}
		}
	}
	export function showConnectedMarkers(markers: readonly Markers.Marker[]) {
		show("connected", markers);
	}
}

namespace Controllers {
	const connectMarkers = (clientBuilding: ClientBuilding, from: Markers.Output, to: Markers.Input) => {
		if (from.plot !== to.plot) {
			throw "Interplot connections are not supported";
		}

		from.marker.connect(to.marker);
		task.spawn(async () => {
			const result = clientBuilding.logicConnectOperation.execute({
				plot: from.plot,
				inputBlock: to.block,
				inputConnection: to.data.id,
				outputBlock: from.block,
				outputConnection: from.data.id,
			});

			if (!result.success) {
				LogControl.instance.addLine(result.message, Colors.red);
			}
		});
	};
	const disconnectMarker = (clientBuilding: ClientBuilding, marker: Markers.Input) => {
		marker.marker.disconnect();

		task.spawn(async () => {
			const result = clientBuilding.logicDisconnectOperation.execute({
				plot: marker.plot,
				inputBlock: marker.block,
				inputConnection: marker.data.id,
			});

			if (!result.success) {
				LogControl.instance.addLine(result.message, Colors.red);
			}
		});
	};

	export interface IController extends Component {
		readonly selectedMarker: ReadonlyObservableValue<Markers.Output | undefined>;

		stopDragging(): void;
	}
	@injectable
	export class Desktop extends Component implements IController {
		readonly selectedMarker = new ObservableValue<Markers.Output | undefined>(undefined);
		private readonly currentMoverContainer;

		constructor(markers: readonly Markers.Marker[], @inject clientBuilding: ClientBuilding) {
			class WireMover extends Component {
				readonly marker;

				constructor(wire: MarkerWireVisualizer.Wire, marker: Markers.Output) {
					super();
					this.marker = marker;
					this.parentDestroyOnly(wire);

					Visual.hideNonConnectableMarkers(marker, markers);
					this.onDestroy(() => Visual.showNonConnectableMarkers(markers));

					this.event.subscribe(RunService.PostSimulation, () => {
						const endPosition = hoverMarker !== undefined ? hoverMarker.position : getCursorPoint();

						MarkerWireVisualizer.Wire.staticSetPosition(wire.instance, marker.position, endPosition);
					});
					this.event.subInput((ih) =>
						ih.onMouse1Up(() => {
							if (hoverMarker) {
								connectMarkers(clientBuilding, this.marker, hoverMarker);
							}

							this.destroy();
						}, true),
					);
					this.event.subInput((ih) =>
						ih.onMouse2Down(() => {
							if (hoverMarker) {
								connectMarkers(clientBuilding, this.marker, hoverMarker);
							}
						}, true),
					);
				}
			}

			super();

			const currentMoverContainer = this.parent(new ComponentChild<WireMover>(true));
			this.currentMoverContainer = currentMoverContainer;
			currentMoverContainer.childSet.Connect((child) => this.selectedMarker.set(child?.marker));
			let hoverMarker: Markers.Input | undefined;

			for (const marker of markers) {
				if (marker instanceof Markers.Input) {
					this.event.subscribe(marker.instance.TextButton.MouseButton1Click, () => {
						disconnectMarker(clientBuilding, marker);
					});

					this.event.subscribe(marker.instance.TextButton.MouseEnter, () => {
						const currentMove = currentMoverContainer.get();
						if (!currentMove) return;

						hoverMarker = marker;
					});
					this.event.subscribe(marker.instance.TextButton.MouseLeave, () => {
						if (hoverMarker !== marker) return;
						hoverMarker = undefined;
					});
				} else if (marker instanceof Markers.Output) {
					this.event.subscribe(marker.instance.TextButton.MouseButton1Down, () => {
						if (currentMoverContainer.get()) return;

						const wire = this.parent(
							MarkerWireVisualizer.Wire.create(
								(marker.instance.Size.X.Scale /
									ReplicatedStorage.Assets.Wires.WireMarker.Size.X.Scale) *
									0.15,
							),
						);
						currentMoverContainer.set(new WireMover(wire, marker));
					});
				}
			}
		}

		stopDragging() {
			this.currentMoverContainer.clear();
		}
	}
	@injectable
	export class Touch extends Component implements IController {
		readonly selectedMarker = new ObservableValue<Markers.Output | undefined>(undefined);
		private readonly markers: readonly Markers.Marker[];

		constructor(markers: readonly Markers.Marker[], @inject clientBuilding: ClientBuilding) {
			super();
			this.markers = markers;

			this.onEnable(() => {
				for (const marker of markers) {
					marker.instance.TextButton.Active = true;
				}
			});
			this.onDisable(() => this.unset());

			for (const marker of markers) {
				if (marker instanceof Markers.Input) {
					this.event.subscribe(marker.instance.TextButton.Activated, () => {
						const selected = this.selectedMarker.get();
						if (!selected) {
							disconnectMarker(clientBuilding, marker);
							return;
						}

						connectMarkers(clientBuilding, selected!, marker);
						this.unset();
					});
				} else if (marker instanceof Markers.Output) {
					this.event.subscribe(marker.instance.TextButton.Activated, () => {
						if (this.selectedMarker.get()) this.unset();
						else this.set(marker);
					});
				}
			}
		}

		private set(marker: Markers.Output) {
			this.selectedMarker.set(marker);
			marker.highlight();
			Visual.hideNonConnectableMarkers(marker, this.markers);
		}
		private unset() {
			if (this.selectedMarker.get()?.isDestroyed()) return;
			this.selectedMarker.get()?.unhighlight();
			this.selectedMarker.set(undefined);

			Visual.showNonConnectableMarkers(this.markers);
		}

		stopDragging() {
			this.unset();
		}
	}
	@injectable
	export class Gamepad extends Desktop implements IController {
		constructor(
			markers: readonly Markers.Marker[],
			@inject clientBuilding: ClientBuilding,
			@inject keybinds: Keybinds,
		) {
			super(markers, clientBuilding);

			this.event.subscribeRegistration(() =>
				keybinds.fromDefinition(wireKeybinds.markerSelection).onDown(() => {
					if (GamepadService.GamepadCursorEnabled) {
						GamepadService.DisableGamepadCursor();
					} else {
						GamepadService.EnableGamepadCursor(undefined);
					}
					return "Pass";
				}),
			);

			this.onDisable(() => GamepadService.DisableGamepadCursor());
		}
	}
}

/** A tool for wiring */
@injectable
export class WireTool extends ToolBase {
	readonly selectedMarker = new ObservableValue<Markers.Output | undefined>(undefined);
	readonly hideConnected = new ObservableValue<boolean>(false);
	readonly guides = new ObservableValue<readonly WireGuide[]>([]);
	private readonly markers = this.parent(new ComponentChildren<Markers.Marker>(true));
	private readonly guideVisuals = this.parent(new ComponentChildren<Markers.Guide>(true));
	private readonly controllerContainer = this.parent(new ComponentChild<Controllers.IController>(true));

	constructor(
		@inject mode: BuildingMode,
		@inject actionController: ActionController,
		@inject private readonly blockList: BlockList,
		@inject private readonly clientBuilding: ClientBuilding,
		@inject di: DIContainer,
	) {
		super(mode);

		this.parent(di.resolveForeignClass(Scene.WireToolScene));
		this.event.onPrepare(() => this.createEverything());

		this.event.subscribe(actionController.onUndo, () => {
			this.disable();
			this.enable();
		});
		this.event.subscribe(actionController.onRedo, () => {
			this.disable();
			this.enable();
		});

		const controllers = {
			Desktop: Controllers.Desktop,
			Touch: Controllers.Touch,
			Gamepad: Controllers.Gamepad,
		} as const satisfies Record<
			InputType,
			new (markers: readonly Markers.Marker[], ...args: any[]) => Controllers.IController
		>;

		const setController = () => {
			const inputType = InputController.inputType.get();
			const controller = this.controllerContainer.set(
				di.resolveForeignClass<Controllers.IController, [readonly Markers.Marker[], ...never[]]>(
					controllers[inputType],
					[this.markers.getAll()],
				),
			);
			controller.selectedMarker.subscribe((m) => this.selectedMarker.set(m), true);
		};
		this.event.onPrepare(setController);
		const refresh = () => {
			this.createEverything();
			setController();
		};
		this.event.subscribe(clientBuilding.pendingBlocks.changed, (pending) => {
			if (pending === 0) refresh();
		});
		this.refreshOnArrival(
			(instance) => instance.IsA("Model") && instance.Parent?.Name === "Blocks",
			() => this.selectedMarker.get() !== undefined,
			refresh,
		);
		this.event.subscribeRegistration(() => {
			const hide = di.resolve<Keybinds>().fromDefinition(wireKeybinds.hideConnected);
			return [
				hide.onDown(() => {
					this.hideConnected.set(true);
					return "Pass";
				}),
				hide.onUp(() => {
					this.hideConnected.set(false);
					return "Pass";
				}),
			];
		});

		this.event.subscribeObservable(this.hideConnected, (active) => {
			if (active) {
				Visual.hideConnectedMarkers(this.markers.getAll());
			} else {
				Visual.showConnectedMarkers(this.markers.getAll());
			}
		});
		this.onDisable(() => this.hideConnected.set(false));
		this.guides.subscribe((guides) => Visual.setGuides(guides));
		this.event.subscribeObservable(this.guides, () => this.showGuides());
	}

	private showGuides() {
		this.guideVisuals.clear();

		const markers = this.markers.getAll();
		const find = (uuid: BlockUuid, id: string) =>
			markers.find((m) => m.data.id === id && BlockManager.manager.uuid.get(m.block) === uuid);

		for (const guide of this.guides.get()) {
			const from = find(guide.from, guide.output);
			const to = find(guide.to, guide.input);
			if (!(from instanceof Markers.Output) || !(to instanceof Markers.Input)) continue;

			this.guideVisuals.add(new Markers.Guide(from, to));
		}
	}

	stopDragging() {
		this.controllerContainer.get()?.stopDragging();
	}

	private createEverything() {
		// created once they finish
		if (this.clientBuilding.pendingBlocks.get() !== 0) {
			this.guideVisuals.clear();
			this.markers.clear();
			return;
		}

		this.createEverythingOnPlot(this.targetPlot.get());
	}
	private createEverythingOnPlot(plot: SharedPlot) {
		this.hasArrivals = false;
		this.guideVisuals.clear();
		this.markers.clear();

		const components = new Map<BlockWireManager.Markers.Marker, Markers.Marker>();
		const plotMarkers = BlockWireManager.fromPlot(plot, this.blockList);

		// a block out of reach keeps only the connectors wired to a block in reach, so every wire into or out of the
		// open group still shows
		const outside = (uuid: BlockUuid) => isOutOfReach(plot.getBlock(uuid));
		const linked = new Set<BlockWireManager.Markers.Marker>();
		for (const [, markers] of plotMarkers) {
			for (const [, marker] of pairs(markers)) {
				if (!(marker instanceof BlockWireManager.Markers.Input)) continue;

				const from = marker.connected.get();
				if (!from || outside(marker.data.blockUuid) === outside(from.data.blockUuid)) continue;

				linked.add(marker);
				linked.add(from);
			}
		}

		for (const [uuid, markers] of plotMarkers) {
			const isOutside = outside(uuid);
			if (isOutside && !markers.any((_, marker) => linked.has(marker))) continue;

			const slots = MarkerWireVisualizer.newConnectorSlots();
			const isHidden = (marker: BlockWireManager.Markers.Marker) => {
				const configDef = this.blockList.blocks[marker.data.blockId]?.logic?.definition;
				return (
					(configDef?.input[marker.data.id] ?? configDef?.output[marker.data.id])?.connectorHidden === true
				);
			};
			const size = markers.count((_, marker) => !isHidden(marker));

			for (const [, marker] of pairs(markers)) {
				const block = this.blockList.blocks[marker.data.blockId];
				if (!block) continue;

				const configDef = block.logic?.definition;
				if (!configDef) continue;
				if (isHidden(marker)) continue;

				const offset = MarkerWireVisualizer.resolveConnectorOffset(
					block.markerPositions,
					configDef,
					marker.data.id,
					marker instanceof BlockWireManager.Markers.Input ? "input" : "output",
					size,
					slots,
				);
				if (isOutside && !linked.has(marker)) continue;

				const blockInstance = plot.getBlock(uuid);
				if (!blockInstance.PrimaryPart) {
					LogControl.instance.addLine(`PrimaryPart of ${uuid} is nil, skipping marker creation`, Colors.red);
					continue;
				}

				const markerInstance = Markers.Marker.createInstanceAt(
					blockInstance.PrimaryPart,
					offset,
					BlockManager.manager.scale.get(blockInstance) ?? Vector3.one,
					this.blockList.blocks[BlockManager.manager.id.get(blockInstance)]!.model.PrimaryPart!,
				);

				const component =
					marker instanceof BlockWireManager.Markers.Input
						? new Markers.Input(blockInstance, markerInstance, marker, plot, components)
						: new Markers.Output(blockInstance, markerInstance, marker, plot);

				components.set(marker, component);
			}
		}

		for (const [, component] of components) {
			this.markers.add(component);
		}
		this.showGuides();
	}

	getDisplayName(): string {
		return "Wiring";
	}
	getSelectKeybind(): KeybindDefinition {
		return wireKeybinds.select;
	}

	getImageID(): string {
		return "http://www.roblox.com/asset/?id=15895880948";
	}

	protected getTooltips(): readonly Tooltip[] {
		return [
			{ keys: wireKeybinds.hideConnected.keys, text: "Hide connected markers" },
			{ keys: wireKeybinds.markerSelection.keys, text: "Marker selection mode" },
			{ keys: [["ButtonA"]], text: "Click on marker" },
			{ keys: [["ButtonB"]], text: "Unequip" },
		];
	}
}
