import { RunService, UserInputService, Workspace } from "@rbxts/services";
import { LoadingController } from "client/controller/LoadingController";
import { LocalPlayerController } from "client/controller/LocalPlayerController";
import { Freecam } from "client/Freecam";
import { ManualBeacon } from "client/gui/Beacon";
import { CheckBoxControl } from "client/gui/controls/CheckBoxControl";
import { FormattedLabelControl } from "client/gui/controls/FormattedLabelControl";
import { ProgressBarControl } from "client/gui/controls/ProgressBarControl";
import { ConfirmPopup } from "client/gui/popup/ConfirmPopup";
import { RideAeroController } from "client/gui/ridemode/RideAeroController";
import { RideKeyHints } from "client/gui/ridemode/RideKeyHints";
import { TouchModeButtonControl } from "client/gui/ridemode/TouchModeButtonControl";
import { LogControl } from "client/gui/static/LogControl";
import { requestMode } from "client/modes/PlayModeRequest";
import { Action } from "engine/client/Action";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { InputController } from "engine/client/InputController";
import { Keybinds } from "engine/client/Keybinds";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { Colors } from "engine/shared/Colors";
import { Component } from "engine/shared/component/Component";
import { ComponentChild } from "engine/shared/component/ComponentChild";
import { ComponentChildren } from "engine/shared/component/ComponentChildren";
import { ComponentKeyedChildren } from "engine/shared/component/ComponentKeyedChildren";
import { Transforms } from "engine/shared/component/Transforms";
import { EventHandler } from "engine/shared/event/EventHandler";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { Signal } from "engine/shared/event/Signal";
import { MathUtils } from "engine/shared/fixes/MathUtils";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { BeaconBlock } from "shared/blocks/blocks/BeaconBlock";
import { RocketBlocks } from "shared/blocks/blocks/RocketEngineBlocks";
import { VehicleSeatBlock } from "shared/blocks/blocks/VehicleSeatBlock";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { Physics } from "shared/Physics";
import { CustomRemotes } from "shared/Remotes";
import type { ClientMachine } from "client/blocks/ClientMachine";
import type { LogicStatDefinition } from "client/blocks/LogicHeatVisualizer";
import type { CheckBoxControlDefinition } from "client/gui/controls/CheckBoxControl";
import type { ProgressBarControlDefinition } from "client/gui/controls/ProgressBarControl";
import type { MainScreenLayout } from "client/gui/MainScreenLayout";
import type { PopupController } from "client/gui/PopupController";
import type { RideKeyHintsDefinition } from "client/gui/ridemode/RideKeyHints";
import type { WindowPositionController } from "client/gui/WindowPositions";
import type { BuildingMode } from "client/modes/build/BuildingMode";
import type { RideMode } from "client/modes/ride/RideMode";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { Theme } from "client/Theme";
import type { TextButtonDefinition } from "engine/client/gui/Button";
import type { KeybindDefinition } from "engine/client/Keybinds";
import type { ReadonlyComponentChildren } from "engine/shared/component/ComponentChildren";
import type { InstanceComponent } from "engine/shared/component/InstanceComponent";
import type { GenericBlockLogic } from "shared/blockLogic/BlockLogic";
import type { BeaconBlockLogic } from "shared/blocks/blocks/BeaconBlock";
import type { RocketBlockLogic } from "shared/blocks/blocks/RocketEngineBlocks";

type RideModeControlsDefinition = GuiObject & {
	readonly Overlay: GuiObject;
	readonly Button: TextButtonDefinition;
};
const rideModeKeybinds = {
	stop: Keybinds.registerDefinition("rideMode_stop", ["Ride mode", "Stop"], []),
	sit: Keybinds.registerDefinition("rideMode_sit", ["Ride mode", "Sit"], []),
	respawn: Keybinds.registerDefinition("rideMode_respawn", ["Ride mode", "Respawn"], []),
	// above the bare R of blocks and tools, so the combination wins the key
	respawnHere: Keybinds.registerDefinition(
		"rideMode_respawnHere",
		["Ride mode", "Respawn here"],
		[["LeftAlt", "R"]],
		Enum.ContextActionPriority.Medium.Value + 100,
	),
	logic: Keybinds.registerDefinition("rideMode_logic", ["Ride mode", "Logic"], []),
	aero: Keybinds.registerDefinition("rideMode_aero", ["Ride mode", "Aerodynamics"], []),
	logicPause: Keybinds.registerDefinition("rideMode_logicPause", ["Ride mode", "Pause or resume logic"], []),
	logicStep: Keybinds.registerDefinition("rideMode_logicStep", ["Ride mode", "Step logic"], []),
	logicVisualizer: Keybinds.registerDefinition("rideMode_logicVisualizer", ["Ride mode", "Logic visualizer"], []),
	logicTimeHeat: Keybinds.registerDefinition("rideMode_logicTimeHeat", ["Ride mode", "Logic time heat"], []),
	logicActivityHeat: Keybinds.registerDefinition(
		"rideMode_logicActivityHeat",
		["Ride mode", "Logic activity heat"],
		[],
	),
} as const;

type Telemetry = PlayerConfig["interface"]["telemetry"];
type Units = PlayerConfig["interface"]["units"];
const telemetryKeybinds: { readonly [k in keyof Telemetry]: KeybindDefinition } = {
	altitude: Keybinds.registerDefinition("telemetry_altitude", ["Telemetry", "Toggle Altitude"], []),
	gravity: Keybinds.registerDefinition("telemetry_gravity", ["Telemetry", "Toggle Gravity"], []),
	position: Keybinds.registerDefinition("telemetry_position", ["Telemetry", "Toggle Position"], []),
	time: Keybinds.registerDefinition("telemetry_time", ["Telemetry", "Toggle Time"], []),
};
/** Each unit setting's choices, in the order the Interface settings list them */
const unitCycles: { readonly [k in Exclude<keyof Units, "targetSpeed">]: readonly Units[k][] } = {
	speed: ["Studs/s", "m/s", "km/h", "MPH", "Mach"],
	altitude: ["Studs", "Meters", "Kilometers", "Feet"],
	position: ["Studs", "Meters", "Kilometers", "Miles"],
	gravity: ["Studs/s²", "Meters/s²"],
};
const unitKeybinds: { readonly [k in keyof typeof unitCycles]: KeybindDefinition } = {
	speed: Keybinds.registerDefinition("units_speed", ["Units", "Next Speedometer unit"], []),
	altitude: Keybinds.registerDefinition("units_altitude", ["Units", "Next Altimeter unit"], []),
	position: Keybinds.registerDefinition("units_position", ["Units", "Next Position unit"], []),
	gravity: Keybinds.registerDefinition("units_gravity", ["Units", "Next Gravity unit"], []),
};

export class RideModeControls extends Control<RideModeControlsDefinition> {
	readonly onEnterSettingsMode = new Signal<() => void>();
	readonly onQuitSettingsMode = new Signal<() => void>();
	readonly buttonPressed = new Signal<() => void>();

	private readonly overlayTemplate;
	private quitSettingsMode?: () => void;

	private readonly keyedChildren;

	constructor(
		gui: RideModeControlsDefinition,
		private readonly playerData: PlayerDataStorage,
	) {
		super(gui, { showOnEnable: true });

		this.keyedChildren = this.parent(
			new ComponentKeyedChildren<string, InstanceComponent<GuiObject>>().withParentInstance(gui),
		);
		this.overlayTemplate = this.asTemplate(this.gui.Overlay);
		this.event.subscribe(gui.GetPropertyChangedSignal("AbsoluteSize"), () => {
			for (const [, button] of this.keyedChildren.getAll()) this.keepOnScreen(button.instance);
		});

		this.onDisable(() => {
			if (this.quitSettingsMode) {
				this.toggleSettingsMode();
			}
		});
	}

	/** Stacks the buttons up from the bottom right, in columns that end below the top bar */
	resetControl(btn: InstanceComponent<GuiObject>, pos: number) {
		const screen = this.gui.AbsoluteSize;
		const gap = 0.01 * screen.Y;
		const cell = btn.instance.AbsoluteSize.add(Vector2.one.mul(gap));
		// 0 is right under the top bar, which the controls reach above
		const height = screen.Y + math.min(this.gui.AbsolutePosition.Y, 0);
		const rows = math.max(math.floor((height + gap) / cell.Y), 1);

		const jump = Interface.getPlayerGui().FindFirstChild("JumpButton", true);
		const covers = jump?.IsA("GuiObject") && jump.Visible && InputController.isTouch.get();
		const right = covers ? (jump.AbsolutePosition.X - gap - this.gui.AbsolutePosition.X) / screen.X : 0.95;
		btn.instance.Position = UDim2.fromScale(
			right - (math.floor(pos / rows) * cell.X) / screen.X,
			1 - ((pos % rows) * cell.Y) / screen.Y,
		);
		this.keepOnScreen(btn.instance);
	}
	/** Positions are of the bottom right corner */
	private keepOnScreen(button: GuiObject) {
		const screen = this.gui.AbsoluteSize;
		if (screen.X === 0 || screen.Y === 0) return;

		const size = button.AbsoluteSize.div(screen);
		const { X, Y } = button.Position;
		button.Position = UDim2.fromScale(
			math.clamp(X.Scale, math.min(size.X, 1), 1),
			math.clamp(Y.Scale, math.min(size.Y, 1), 1),
		);
	}
	resetControls() {
		let pos = 0;
		for (const [key, btn] of this.keyedChildren.getAll()) {
			this.resetControl(btn, pos);
			pos++;
		}
	}

	toggleSettingsMode() {
		if (this.quitSettingsMode) {
			this.quitSettingsMode();
			this.quitSettingsMode = undefined;
			return;
		}

		const mode = new Component();

		const overlayInstance = new Instance("Frame");
		mode.onDestroy(() => overlayInstance.Destroy());
		const overlay = mode.parent(new ComponentChildren().withParentInstance(overlayInstance));
		const ehandlers: EventHandler[] = [];
		let inputting = false;

		for (const [_, child] of this.keyedChildren.getAll()) {
			const instance = this.overlayTemplate();
			instance.Position = new UDim2(0, 0, 0, 0);
			instance.Size = new UDim2(1, 0, 1, 0);
			instance.Parent = child.instance;
			child.instance.Active = false;

			instance.InputBegan.Connect((input) => {
				if (inputting) return;

				if (
					input.UserInputType !== Enum.UserInputType.MouseButton1 &&
					input.UserInputType !== Enum.UserInputType.Touch
				)
					return;
				inputting = true;

				let prevpos = input.Position;

				const eh = new EventHandler();
				ehandlers.push(eh);
				eh.subscribe(UserInputService.InputChanged, (input) => {
					if (
						input.UserInputType !== Enum.UserInputType.MouseMovement &&
						input.UserInputType !== Enum.UserInputType.Touch
					)
						return;

					const delta = input.Position.sub(prevpos);
					prevpos = input.Position;
					child.instance.Position = child.instance.Position.add(
						new UDim2(delta.X / this.gui.AbsoluteSize.X, 0, delta.Y / this.gui.AbsoluteSize.Y, 0),
					);
				});

				eh.subscribe(UserInputService.InputEnded, (input) => {
					if (
						input.UserInputType !== Enum.UserInputType.MouseButton1 &&
						input.UserInputType !== Enum.UserInputType.Touch
					)
						return;

					{
						let abs = new Vector2(
							child.instance.Position.X.Scale * this.gui.AbsoluteSize.X,
							child.instance.Position.Y.Scale * this.gui.AbsoluteSize.Y,
						);

						const grid = child.instance.AbsoluteSize.div(4);
						abs = new Vector2(math.round(abs.X / grid.X) * grid.X, math.round(abs.Y / grid.Y) * grid.Y);

						child.instance.Position = new UDim2(
							abs.X / this.gui.AbsoluteSize.X,
							0,
							abs.Y / this.gui.AbsoluteSize.Y,
							0,
						);
						this.keepOnScreen(child.instance);
					}

					eh.unsubscribeAll();
					ehandlers.remove(ehandlers.indexOf(eh));
					inputting = false;
				});
			});

			const box = new Control(instance);
			overlay.add(box);
		}

		this.onEnterSettingsMode.Fire();
		this.quitSettingsMode = async () => {
			for (const child of overlay.getAll()) {
				if (!(child instanceof Control)) continue;
				child.instance.Active = true;
			}

			this.onQuitSettingsMode.Fire();
			mode.destroy();

			for (const eh of ehandlers) {
				eh.unsubscribeAll();
			}

			const touchControls: Record<string, TouchControlInfo[string]> = {};
			for (const [keycode, child] of this.keyedChildren.getAll()) {
				touchControls[keycode] = {
					pos: [child.instance.Position.X.Scale, child.instance.Position.Y.Scale],
				};
			}

			const result = this.playerData.sendPlayerSlot({
				index: this.playerData.loadedSlot.get() ?? -1,
				touchControls,
				save: false,
			});
			if (!result.success) {
				LogControl.instance.addLine(result.message, Colors.red);
			}
		};
	}

	start(machine: ClientMachine) {
		this.keyedChildren.clear();
		machine.onDestroy(() => this.keyedChildren.clear());
		machine.occupiedByLocalPlayer.subscribe((occupied) => {
			this.setVisibleAndEnabled(occupied, "machineSeatOccupiedByPlayer");
		}, true);

		const inputType = InputController.inputType.get();

		const inputLogics = machine.getLogicInputs();
		const controls = [
			...TouchModeButtonControl.fromBlocks(inputType, inputLogics),
			//
		];

		const controlsInfo = this.playerData.slots.get()[this.playerData.loadedSlot.get() ?? -1]?.touchControls;

		// a button that has not been shown yet can still measure zero
		const onceMeasured = (button: GuiObject, func: () => void) => {
			if (button.AbsoluteSize.Y > 0) func();
			else button.GetPropertyChangedSignal("AbsoluteSize").Once(func);
		};

		let pos = 0;
		for (const control of controls) {
			this.keyedChildren.add(control.text.get(), control);
			control.pressed.Connect(() => this.buttonPressed.Fire());

			const keycode = control.text.get() as KeyCode;

			const saved = controlsInfo?.[keycode]?.pos;
			// more than 1 was saved in pixels, of another screen
			if (saved && saved[0] <= 1 && saved[1] <= 1) {
				control.instance.Position = UDim2.fromScale(saved[0], saved[1]);
				onceMeasured(control.instance, () => this.keepOnScreen(control.instance));
			} else {
				const at = pos++;
				onceMeasured(control.instance, () => this.resetControl(control, at));
			}
		}
	}
}

export type RideModeInfoControlDefinition = GuiObject & ProgressBarControlDefinition & { FormattedText: TextLabel };
export class RideModeInfoControl extends Control<RideModeInfoControlDefinition> {
	readonly slider;
	readonly text;

	constructor(gui: RideModeInfoControlDefinition, min: number, max: number, step: number) {
		super(gui);

		this.slider = this.add(new ProgressBarControl(this.gui, min, max, step));
		this.text = this.add(new FormattedLabelControl(this.gui.FormattedText));
	}
}

export type RideModeSceneDefinition = GuiObject & {
	readonly Controls: RideModeControlsDefinition;
	readonly Info: GuiObject & {
		readonly Template: RideModeInfoControlDefinition & { Title: TextLabel };
		readonly TextTemplate: RideModeInfoControlDefinition & { Title: TextLabel };
	};
	readonly KeyHints: RideKeyHintsDefinition;
};

@injectable
export class RideModeScene extends Control<RideModeSceneDefinition> {
	private readonly stopAction;
	private readonly sitAction;

	private readonly controls;
	private readonly info;
	private readonly keyHints = this.parent(new ComponentChild<RideKeyHints>(true));
	private readonly keyHintsTemplate;

	readonly infoTemplate;
	readonly infoTextTemplate;

	private readonly logicVisible = new ObservableValue(false);
	private readonly aeroVisible = new ObservableValue(false);
	/** Simplified aerodynamics was on when the ride started and the build has wings */
	private readonly aeroAvailable = new ObservableValue(false);
	private meteredMachine?: Component & { readonly blocks: ReadonlyComponentChildren<GenericBlockLogic> };
	private rideStartedAt = DateTime.now();

	constructor(
		gui: RideModeSceneDefinition,
		@inject readonly mode: RideMode,
		@inject building: BuildingMode,
		@inject private readonly playerData: PlayerDataStorage,
		@inject private readonly windowPositions: WindowPositionController,
		@inject popupController: PopupController,
		@inject mainScreen: MainScreenLayout,
		@inject theme: Theme,
		@inject private readonly keybinds: Keybinds,
	) {
		super(gui);

		const on = (definition: KeybindDefinition, func: () => void) =>
			this.event.subscribeRegistration(() =>
				keybinds.fromDefinition(definition).onDown(() => {
					func();
					return "Sink";
				}),
			);
		for (const [key, definition] of pairs(telemetryKeybinds)) {
			on(definition, () => {
				const shown = this.playerData.config.get().interface.telemetry[key];
				this.playerData.sendPlayerConfig({ interface: { telemetry: { [key]: !shown } } });
			});
		}
		for (const [key, definition] of pairs(unitKeybinds)) {
			on(definition, () => {
				const cycle = unitCycles[key] as readonly string[];
				const at = cycle.indexOf(this.playerData.config.get().interface.units[key]);
				this.playerData.sendPlayerConfig({ interface: { units: { [key]: cycle[(at + 1) % cycle.size()] } } });
			});
		}

		let units = this.playerData.config.get().interface.units;
		let telemetry = this.playerData.config.get().interface.telemetry;
		this.event.subscribeObservable(this.playerData.config, (config) => {
			if (config.interface.units === units && config.interface.telemetry === telemetry) return;
			units = config.interface.units;
			telemetry = config.interface.telemetry;

			const machine = this.meteredMachine;
			if (machine) this.addMeters(machine);
		});

		const controlsEditMode = new ObservableValue(false);
		const notControlsEditMode = controlsEditMode.fReadonlyCreateBased((b) => !b);

		this.stopAction = this.parent(new Action(() => requestMode("build")));
		this.stopAction.initKeybind(keybinds.fromDefinition(rideModeKeybinds.stop));
		this.stopAction.subCanExecuteFrom({
			ride_editcontrols: notControlsEditMode,
			ride_isntloading: LoadingController.isNotLoading,
		});
		this.parent(
			mainScreen.top.main.addButton("Stop", { iconId: 15448899035, background: "buttonNegative", width: 200 }),
		) //
			.themeButton(theme, "accent")
			.subscribeToAction(this.stopAction)
			.subscribeVisibilityFrom({ main_enabled: this.enabledState });

		this.sitAction = this.parent(new Action(() => CustomRemotes.modes.ride.teleportOnSeat.send()));
		this.sitAction.initKeybind(keybinds.fromDefinition(rideModeKeybinds.sit));
		this.sitAction.subCanExecuteFrom({
			ride_editcontrols: notControlsEditMode,
			ride_isntloading: LoadingController.isNotLoading,
		});
		this.parent(mainScreen.top.main.addButton("Sit", { iconId: 15568720419 })) //
			.subscribeToAction(this.sitAction)
			.subscribeVisibilityFrom({ main_enabled: this.enabledState });

		const addRespawn = (here: boolean, definition: KeybindDefinition) => {
			const action = this.parent(
				new Action(() => {
					if (here && playerData.config.get().replication.pvp) {
						popupController.showPopup(
							new ConfirmPopup(
								"You cannot respawn in place while PVP is enabled",
								"Respawn at the spawn?",
								() => building.respawn(false),
							),
						);
						return;
					}
					building.respawn(here);
				}),
			);
			action.initKeybind(keybinds.fromDefinition(definition));
			return action.subCanExecuteFrom({
				ride_canrespawn: building.canRespawn,
				ride_editcontrols: notControlsEditMode,
				ride_isntloading: LoadingController.isNotLoading,
			});
		};
		addRespawn(false, rideModeKeybinds.respawn);
		this.parent(mainScreen.addTopRightButton("RespawnHere", 15654861713)) //
			.subscribeToAction(addRespawn(true, rideModeKeybinds.respawnHere))
			.subscribeVisibilityFrom({
				ride_editcontrols: notControlsEditMode,
				ride_isntloading: LoadingController.isNotLoading,
				ride_enabled: this.enabledState,
			});

		this.parent(mainScreen.top.main.addButton("Update Logs", { iconId: 87846110657364 })) //
			.subscribeToAction(mode.openUpdateLogsAction)
			.subscribeVisibilityFrom({ main_enabled: this.enabledState });

		this.parent(mainScreen.addTopRightButton("EditControls", 18474772799))
			.addButtonAction(() => this.controls.toggleSettingsMode())
			.subscribeVisibilityFrom({
				ride_touchOnly: InputController.isTouch,
				ride_isntloading: LoadingController.isNotLoading,
				ride_enabled: this.enabledState,
			})
			.addValueOverlayChild(
				"BackgroundColor3",
				controlsEditMode.fReadonlyCreateBased((c) => (c ? theme.get("buttonActive") : undefined)),
			);

		this.parent(mainScreen.addTopRightButton("ResetControls", 15654861713))
			.addButtonAction(() =>
				popupController.showPopup(
					new ConfirmPopup("Reset the controls?", "It will be impossible to undo this action", () =>
						this.controls.resetControls(),
					),
				),
			)
			.subscribeVisibilityFrom({
				ride_editcontrols: controlsEditMode,
				ride_isntloading: LoadingController.isNotLoading,
				ride_enabled: this.enabledState,
			});

		const toggleLogic = this.parent(new Action(() => this.logicVisible.toggle()));
		toggleLogic.subCanExecuteFrom({
			ride_editcontrols: notControlsEditMode,
			ride_isntloading: LoadingController.isNotLoading,
		});
		toggleLogic.initKeybind(keybinds.fromDefinition(rideModeKeybinds.logic));
		this.parent(mainScreen.addTopRightButton("Logic", 18626718502, "Show logic")) //
			.subscribeToAction(toggleLogic)
			.subscribeVisibilityFrom({
				ride_editcontrols: notControlsEditMode,
				ride_isntloading: LoadingController.isNotLoading,
				ride_enabled: this.enabledState,
			});

		const toggleAero = this.parent(new Action(() => this.aeroVisible.toggle()));
		toggleAero.subCanExecuteFrom({
			ride_editcontrols: notControlsEditMode,
			ride_isntloading: LoadingController.isNotLoading,
			ride_aero: this.aeroAvailable,
		});
		toggleAero.initKeybind(keybinds.fromDefinition(rideModeKeybinds.aero));
		this.parent(mainScreen.addTopRightButton("Aero", 18626659577, "Show aerodynamics")) //
			.subscribeToAction(toggleAero)
			.subscribeVisibilityFrom({
				ride_editcontrols: notControlsEditMode,
				ride_isntloading: LoadingController.isNotLoading,
				ride_enabled: this.enabledState,
				ride_aero: this.aeroAvailable,
			});

		// The plot-bounded freecam is build-only, so ride gets the cinematic one — and its own button, since
		// a keybind is unreachable on touch.
		const freecamButton = this.parent(mainScreen.addTopRightButton("Freecam", 85551851050331)) //
			.subscribeToAction(Freecam.cinematicToggle)
			.subscribeVisibilityFrom({
				ride_editcontrols: notControlsEditMode,
				ride_isntloading: LoadingController.isNotLoading,
				ride_enabled: this.enabledState,
			});
		this.event.subscribeObservable(
			Freecam.isFreecaming,
			(enabled) =>
				Transforms.create()
					.transform(
						freecamButton.instance,
						"Transparency",
						enabled ? 0 : 0.5,
						Transforms.commonProps.quadOut02,
					)
					.run(freecamButton.instance),
			true,
		);

		//

		this.controls = this.parent(new RideModeControls(this.gui.Controls, playerData));
		this.controls.onEnterSettingsMode.Connect(() => controlsEditMode.set(true));
		this.controls.onQuitSettingsMode.Connect(() => controlsEditMode.set(false));

		this.info = this.parent(new ComponentChildren<Control>().withParentInstance(this.gui.Info));

		this.infoTemplate = this.asTemplate(this.gui.Info.Template);
		this.infoTextTemplate = this.asTemplate(this.gui.Info.TextTemplate);
		this.keyHintsTemplate = this.asTemplate(this.gui.KeyHints);
		this.controls.buttonPressed.Connect(() => this.keyHints.get()?.notifyPressed());
	}

	private addMeters(machine: Component & { readonly blocks: ReadonlyComponentChildren<GenericBlockLogic> }) {
		this.meteredMachine = machine;
		this.info.clear();
		const s2m = GameDefinitions.STUDS_TO_METERS;
		const s2mi = GameDefinitions.STUDS_TO_MILES;
		const s2kmh = GameDefinitions.STUDS_TO_KMH;
		const telemetry = this.playerData.config.get().interface.telemetry;

		const init = (
			title: string,
			textformat: string,
			gui: RideModeInfoControlDefinition & { Title: TextLabel },
			min: number,
			max: number,
			step: number,
			update: (control: RideModeInfoControl) => void,
		) => {
			gui.Title.Text = title.upper();
			gui.FormattedText!.Text = textformat;

			const control = new RideModeInfoControl(gui, min, max, step);
			control.event.subscribe(RunService.PostSimulation, () => update(control));
			this.info.add(control);
		};

		{
			const targetSpeed = this.playerData.config.get().interface.units.targetSpeed ?? 800;
			const setting = this.playerData.config.get().interface.units.speed;
			let format = (v: number, y: number): string => `${v}`;
			switch (setting) {
				case "Studs/s":
					format = (v: number) => `${Strings.prettyKMB(MathUtils.round(v, 0.1))} st/s`;
					break;
				case "m/s":
					format = (v: number) => `${Strings.prettyKMB(MathUtils.round(v * s2m, 0.1))} m/s`;
					break;
				case "km/h":
					format = (v: number) => `${Strings.prettyKMB(math.floor(v * s2kmh))} km/h`;
					break;
				case "MPH":
					format = (v: number) => `${Strings.prettyKMB(math.floor(v * s2mi * 60 * 60))} MPH`;
					break;
				case "Mach":
					format = (v: number, y: number) => {
						const speedOfSound = Physics.GetSpeedOfSoundOnHeight(Physics.LocalHeight.fromGlobal(y));
						return `Mach ${Strings.prettyKMB(v / speedOfSound)}`;
					};
					break;
			}

			init("Speed", "%s", this.infoTemplate(), 0, targetSpeed, targetSpeed / 1000, (control) => {
				const rootPart = LocalPlayer.rootPart.get();
				if (!rootPart) return;

				const spd = rootPart.GetVelocityAtPosition(rootPart.Position).Magnitude;

				control.slider.value.set(spd);
				control.text.value.set(format(spd, rootPart.Position.Y));
			});
		}

		{
			const rocketClass = RocketBlocks[0]!.logic!.ctor; // maybe add support for jet engines too

			const rockets = machine.blocks
				.getAll()
				.filter((c) => c instanceof rocketClass) as unknown as readonly RocketBlockLogic[];
			if (rockets.size() !== 0) {
				init("Thrust", "%s %%", this.infoTemplate(), 0, 100, 1, (control) => {
					let avgg = 0;
					let amount = 0;
					for (const rocket of rockets) {
						if (!rocket.isEnabled()) continue;

						avgg += rocket.getThrust();
						amount++;
					}

					control.slider.value.set(amount === 0 ? 0 : avgg / amount);
					control.text.value.set(math.round(control.slider.value.get()));
				});
			}
		}

		if (telemetry.altitude) {
			const setting = this.playerData.config.get().interface.units.altitude;
			let format = (v: number): string => `${v}`;
			switch (setting) {
				case "Studs":
					format = (v: number) => `${Strings.prettyKMB(v)} st`;
					break;
				case "Meters":
					format = (v: number) => `${Strings.prettyKMB(v * s2m)} m`;
					break;
				case "Kilometers":
					format = (v: number) => `${Strings.prettyKMB((v * s2m) / 1000)} km`;
					break;
				case "Feet":
					format = (v: number) => `${Strings.prettyKMB(math.floor(v * GameDefinitions.STUDS_TO_FEET))} ft`;
					break;
			}

			const maxAltitude = 420;
			init("Altitude", "%s", this.infoTextTemplate(), 0, maxAltitude, 0.1, (control) => {
				const rootPart = LocalPlayer.rootPart.get();
				if (!rootPart) return;

				const alt = LocalPlayerController.getPlayerRelativeHeight();
				control.slider.value.set(alt);
				control.text.value.set(format(alt));
			});
		}

		if (telemetry.gravity) {
			const setting = this.playerData.config.get().interface.units.gravity;
			let format = "%.1f st²";
			let multiplier = 1;
			switch (setting) {
				case "Studs/s²":
					format = "%.1f st²";
					multiplier = 1;
					break;
				case "Meters/s²":
					format = "%.1f m²";
					multiplier = s2m;
					break;
			}

			init("Gravity", format, this.infoTextTemplate(), 0, 55, 0.1, (control) => {
				const alt = Workspace.Gravity * multiplier;

				control.text.value.set(alt);
			});
		}

		if (telemetry.position) {
			const setting = this.playerData.config.get().interface.units.position;
			let format = (v: number): number => 0;
			let unit = "";
			switch (setting) {
				case "Studs":
					format = (v: number) => math.floor(v);
					break;
				case "Meters":
					format = (v) => math.floor(v * s2m);
					unit = "(m)";
					break;
				case "Kilometers":
					format = (v) => math.floor((v * s2m) / 10) / 100;
					unit = "(km)";
					break;
				case "Miles":
					format = (v) => math.floor(v * s2mi * 100) / 100;
					unit = "(mi)";
					break;
			}

			init(`Position ${unit}`, "%s", this.infoTextTemplate(), 0, 1, 1, (control) => {
				const rootPart = LocalPlayer.rootPart.get();
				if (!rootPart) return;

				const x = Strings.prettyKMB(format(rootPart.Position.X));
				const z = Strings.prettyKMB(format(rootPart.Position.Z));
				control.text.value.set(`${x} ${z}`);
			});
		}

		if (telemetry.time) {
			const startTime = this.rideStartedAt;
			const pretty = (ms: number) => {
				return `${math.floor(ms / 1000 / 60 / 60)}h ${math.floor(ms / 1000 / 60) % 60}m ${
					math.floor(ms / 1000) % 60
				}s`;
			};

			let shownSecond: number | undefined;
			init("Time", "%s", this.infoTextTemplate(), 0, 1, 1, (control) => {
				const ms = DateTime.now().UnixTimestampMillis - startTime.UnixTimestampMillis;
				const second = math.floor(ms / 1000);
				if (second === shownSecond) return;

				shownSecond = second;
				control.text.value.set(pretty(ms));
			});
		}
	}

	/** Once per ride: a second marker for a beacon would leave the first on screen for good */
	private addBeacons(machine: ClientMachine) {
		//Beacon Block (Workaround)
		const beaconBlockClass = BeaconBlock!.logic!.ctor;

		const beacons = machine.blocks
			.getAll()
			.filter((c) => c instanceof beaconBlockClass) as unknown as readonly BeaconBlockLogic[];

		for (const beacon of beacons) {
			// its marker goes when it is disabled, which has already happened or never will
			if (!beacon.isEnabled()) continue;

			beacon.beaconInstance = new ManualBeacon(beacon.definition.input.text.displayName);
			beacon.updateData(beacon.definition.input.text.displayName, true);
		}
	}

	addMeter(gui: RideModeInfoControlDefinition & { Title: TextLabel }) {
		const control = new RideModeInfoControl(gui, 0, 1, 0);
		this.info.add(control);

		return control;
	}

	private initLogicController(machine: ClientMachine, runLogic: boolean) {
		const component = this.current.set(new Component());

		const template = Interface.getInterface<{
			Floating: {
				LogicDebug: GuiObject & {
					readonly TextLabel: GuiObject;
					readonly Visualizer: GuiObject & {
						readonly Control: CheckBoxControlDefinition;
					};
					readonly TimeHeat: GuiObject & {
						readonly Control: CheckBoxControlDefinition;
					};
					readonly ActivityHeat: GuiObject & {
						readonly Control: CheckBoxControlDefinition;
					};
					readonly TotalActivity: LogicStatDefinition;
					readonly FrameTime: LogicStatDefinition;
					readonly Content: GuiObject & {
						readonly Pause: TextButtonDefinition & {
							readonly ImageLabel: ImageLabel;
						};
						readonly Step: GuiButton;
					};
				};
			};
		}>().Floating.LogicDebug;
		const logicDebugGui = template.Clone();

		const logicDebug = component.parent(new Control(logicDebugGui));
		logicDebug.instance.Parent = template.Parent;
		// Width only until the template drops AutomaticSize.Y, which refuses a vertical grab.
		this.windowPositions.attach(logicDebug.event, logicDebugGui.TextLabel, logicDebugGui, "LogicVisualizer", {
			min: new Vector2(150, 0),
		});

		this.logicVisible.set(!runLogic);
		const sub = this.logicVisible.subscribe((v) => (logicDebugGui.Visible = v), true);
		logicDebug.onDestroy(() => sub.Disconnect());

		const visualizer = component.parent(new ComponentChild(true));
		const vcb = logicDebug.add(new CheckBoxControl(logicDebug.instance.Visualizer.Control));
		vcb.value.subscribe((c) => {
			if (c) {
				visualizer.set(machine.createVisualizer());
			} else {
				visualizer.clear();
			}
		});

		component
			.parent(new Action(() => vcb.value.set(!vcb.value.get())))
			.initKeybind(this.keybinds.fromDefinition(rideModeKeybinds.logicVisualizer));

		// one at a time, as both color the same blocks
		const heat = component.parent(new ComponentChild(true));
		const timeHeat = logicDebug.add(new CheckBoxControl(logicDebug.instance.TimeHeat.Control));
		const activityHeat = logicDebug.add(new CheckBoxControl(logicDebug.instance.ActivityHeat.Control));
		for (const [kind, box, other, key] of [
			["time", timeHeat, activityHeat, rideModeKeybinds.logicTimeHeat],
			["activity", activityHeat, timeHeat, rideModeKeybinds.logicActivityHeat],
		] as const) {
			box.value.subscribe((on) => {
				if (on) {
					other.value.set(false);
					heat.set(machine.createHeatVisualizer(kind));
				} else if (!other.value.get()) {
					heat.clear();
				}
			});
			component
				.parent(new Action(() => box.value.set(!box.value.get())))
				.initKeybind(this.keybinds.fromDefinition(key));
		}

		const stats = component.parent(new ComponentChild(true));
		const { TotalActivity, FrameTime } = logicDebug.instance;
		component.event.subscribeObservable(
			this.logicVisible,
			(visible) => {
				if (visible) stats.set(machine.createLogicStats(TotalActivity, FrameTime));
				else stats.clear();
			},
			true,
		);

		const step = component.parent(new Action(() => machine.runner.tick()));
		step.initKeybind(this.keybinds.fromDefinition(rideModeKeybinds.logicStep));
		logicDebug.add(new Control(logicDebug.instance.Content.Step).subscribeToAction(step));

		const pause = component.parent(
			new Action(() => {
				if (machine.runner.isRunning.get()) {
					machine.runner.stopTicking();
					machine.logicInputs.setEnabled(false);
				} else {
					machine.runner.startTicking();
					machine.logicInputs.setEnabled(true);
				}
			}),
		);
		pause.initKeybind(this.keybinds.fromDefinition(rideModeKeybinds.logicPause));
		const pauseButton = logicDebug.add(new Control(logicDebug.instance.Content.Pause));
		pauseButton.parent(new Control(pauseButton.instance).subscribeToAction(pause));

		component.event.subscribeObservable(
			machine.runner.isRunning,
			(running) => {
				pauseButton.setButtonText(running ? "PAUSE" : "RESUME");
				pauseButton.instance.ImageLabel.Image = running
					? "rbxassetid://18627572768"
					: "rbxassetid://15266883073";
			},
			true,
		);
	}

	private initAeroController(machine: ClientMachine) {
		this.currentAero.clear();
		this.aeroVisible.set(false);

		const aero = this.currentAero.set(
			new RideAeroController(machine, this.aeroVisible, this.playerData, this.windowPositions),
		);
		this.aeroAvailable.set(aero.available);
	}

	private readonly current = this.parent(new ComponentChild(true));
	private readonly currentAero = this.parent(new ComponentChild(true));

	start(machine: ClientMachine, runLogic: boolean) {
		this.rideStartedAt = DateTime.now();

		if (InputController.inputType.get() === "Touch") {
			this.controls.start(machine);
		}

		this.sitAction.canExecute.and(
			"canNotSitIfNoSeat",
			machine.blocks.getAll().any((b) => b instanceof VehicleSeatBlock.logic.ctor),
		);

		this.addMeters(machine);
		this.addBeacons(machine);
		this.initLogicController(machine, runLogic);
		this.initAeroController(machine);
		this.showKeyHints(machine);
	}

	private showKeyHints(machine: ClientMachine) {
		this.keyHints.clear();
		if (!this.playerData.config.get().interface.rideKeys || machine.keyedInputs.isEmpty()) return;

		const gui = this.keyHintsTemplate();
		gui.Parent = this.gui;
		const hints = this.keyHints.set(new RideKeyHints(gui, machine));
		machine.onDestroy(() => hints.destroy());
	}
}
