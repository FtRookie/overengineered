import { GamepadService, GuiService, RunService, UserInputService, Workspace } from "@rbxts/services";
import { ButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { ancestry } from "engine/client/gui/WindowGeometry";
import { InputController } from "engine/client/InputController";
import { Transforms } from "engine/shared/component/Transforms";
import { Colors } from "shared/Colors";
import { CustomRemotes } from "shared/Remotes";
import { CUSTOM_SPAWN, getSpawnPositions } from "shared/SpawnPositions";
import type { HideInterfaceController } from "client/gui/HideInterfaceController";
import type { Theme, ThemeColorKey } from "client/Theme";
import type { Action } from "engine/client/Action";
import type { ObservableValue } from "engine/shared/event/ObservableValue";
import type { SpawnPosition, SpawnPositionDefinition } from "shared/SpawnPositions";

/** The island seen from above: -Z is to the right and +X is down */
const MAP = {
	center: new Vector2(7300, -2300), // world X and Z at the image's centre
	studs: new Vector2(44000, 38000), // across the image's width, along Z, and its height, along X
} as const;

/** Above the island rather than on it, so chosen from a list */
const OFF_MAP: ReadonlySet<SpawnPosition> = new Set(["space"]);

/** Seconds the list waits for the map's spawn positions, which streaming sends after the game has loaded */
const POSITIONS_TIMEOUT = 30;

const FADE = { duration: 1, style: "Linear" } as const;

const MAX_ZOOM = 5;
/** How much of the map, or of the screen where that is smaller, stays in view however far it is moved */
const KEPT_IN_VIEW = 0.25;
const WHEEL_ZOOM = 1.25;
/** Pixels a press may travel and still count as a tap */
const TAP_SLOP = 8;
/** Pixels around a dot in which a tap still means it */
const TAP_REACH = 26;

/** Pixels: names stay readable where the interface's scale would shrink them below this */
const MIN_LABEL_TEXT_SIZE = 12;
/** Names are laid out again each time the zoom changes by this much */
const LAYOUT_ZOOM_STEP = 1.15;

/** Seconds between two taps that make a double tap */
const DOUBLE_TAP = 0.35;
const MAX_NAME_LENGTH = 24;

/** Of the thumbstick, which rarely rests at exactly 0 */
const STICK_DEADZONE = 0.15;
/** Screen heights a second the map moves by with the stick all the way over, and how many times larger a trigger makes it */
const STICK_SPEED = 0.8;
const TRIGGER_ZOOM = 3;

export type CustomSpawn = {
	// an empty name is one the player has not given
	readonly get: () => { readonly position: Vector3; readonly name: string } | undefined;
	readonly trySet: (at: Vector3) => boolean; // false where the build would reach into a plot
	readonly rename: (name: string) => void;
	readonly remove: () => void;
};

type DotDefinition = Frame & { readonly UIStroke: UIStroke };
type SpawnMapPopupDefinition = GuiObject & {
	readonly View: GuiObject & {
		readonly Map: ImageLabel & {
			readonly DotTemplate: DotDefinition;
			readonly NameTemplate: TextLabel;
		};
	};
	readonly List: GuiObject & {
		readonly Template: TextButton;
		readonly HintLabel: TextLabel;
	};
	readonly Info: GuiObject & {
		readonly TitleLabel: TextLabel;
		readonly DescriptionLabel: TextLabel;
		readonly NameBox: TextBox; // takes the title's place while the custom spawn is renamed
		readonly Actions: GuiObject & {
			readonly RenameButton: TextButton;
			readonly RemoveButton: TextButton;
		};
	};
	readonly PlayButton: TextButton;
	readonly CloseButton: TextButton;
};

type Marker = {
	readonly key: SpawnPosition;
	readonly dot: DotDefinition;
	readonly label: TextLabel;
	at: Vector2; // on the image, 0 to 1
};
type Rect2 = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

const overlap = (a: Rect2, b: Rect2) =>
	math.max(0, math.min(a.x + a.w, b.x + b.w) - math.max(a.x, b.x)) *
	math.max(0, math.min(a.y + a.h, b.y + b.h) - math.max(a.y, b.y));

const isOver = ({ AbsolutePosition: corner, AbsoluteSize: size }: GuiObject, at: Vector2) =>
	at.X >= corner.X && at.Y >= corner.Y && at.X <= corner.X + size.X && at.Y <= corner.Y + size.Y;

const onMap = (position: Vector3) =>
	new Vector2(0.5 - (position.Z - MAP.center.Y) / MAP.studs.X, 0.5 + (position.X - MAP.center.X) / MAP.studs.Y);

const fromMap = (at: Vector2) =>
	new Vector3(MAP.center.X + (at.Y - 0.5) * MAP.studs.Y, 0, MAP.center.Y - (at.X - 0.5) * MAP.studs.X);

/** Picks where the ride starts, at a spawn or any empty place, on a map that is dragged and zoomed, by mouse or touch */
export class SpawnMapPopup extends Control<SpawnMapPopupDefinition> {
	private readonly view;
	private readonly map;
	private readonly dotTemplate;
	private readonly nameTemplate;
	private readonly drawn; // sizes in the asset, before textGrowth
	private readonly markers: Marker[] = [];

	private zoom = 1;
	private center = Vector2.zero; // the image's, in pixels from the view's corner
	private laidOutZoom = 0;

	constructor(
		private readonly selected: ObservableValue<SpawnPosition>,
		private readonly plotPosition: Vector3,
		play: Action<[runLogic?: boolean]>,
		private readonly custom: CustomSpawn,
		// why the player may not start there, or undefined
		private readonly refusalOf: (position: SpawnPositionDefinition) => string | undefined,
	) {
		const gui = Interface.getInterface<{
			Popups: { Crossplatform: { SpawnMap: SpawnMapPopupDefinition } };
		}>().Popups.Crossplatform.SpawnMap.Clone();
		super(gui);

		this.view = gui.View;
		this.map = gui.View.Map;
		this.drawn = {
			dot: gui.View.Map.DotTemplate.Size.X.Offset,
			nameHeight: gui.View.Map.NameTemplate.Size.Y.Offset,
			nameText: gui.View.Map.NameTemplate.TextSize,
			descriptionText: gui.Info.DescriptionLabel.TextSize,
		};
		this.dotTemplate = this.asTemplate(gui.View.Map.DotTemplate);
		this.nameTemplate = this.asTemplate(gui.View.Map.NameTemplate);

		this.$onInjectAuto((theme: Theme, hideInterface: HideInterfaceController) => {
			this.onEnable(() => hideInterface.hud.and(this, false)); // again after a change of input type
			this.onDisable(() => hideInterface.hud.and(this, undefined));

			this.parent(new Control(gui.PlayButton)) //
				.themeButton(theme, "accent")
				.addButtonAction(() => {
					this.hideThenDestroy();
					play.execute();
				});
			this.event.focusOnGamepad(gui.PlayButton);

			this.parent(new ButtonControl(gui.CloseButton, () => this.hideThenDestroy())) //
				.themeButton(theme, "buttonNegative");

			this.initPanels(theme);
			this.initInput();
			this.initGamepad();
			this.fadeMapIn();
			for (const shown of [gui.List, gui.Info, gui.PlayButton, gui.CloseButton]) this.fadeIn(shown);
			this.event.subscribe(this.view.GetPropertyChangedSignal("AbsoluteSize"), () => this.resetView());
			task.spawn(() => {
				if (!game.IsLoaded()) game.Loaded.Wait();
				Workspace.WaitForChild("SpawnPositions", POSITIONS_TIMEOUT);
				if (this.isDestroyed()) return;

				this.initMarkers(theme);
				// the names' widths are known only once they have been drawn
				task.wait();
				if (this.isDestroyed()) return;
				this.resetView();
			});
			this.resetView();
		});
	}

	/** Fades the object and all in it from nothing to how they were drawn, or its background to `backgroundOf` */
	private fadeIn(object: GuiObject, backgroundOf?: () => number) {
		const transform = Transforms.create();
		for (const part of [object, ...object.GetDescendants()]) {
			if (part.IsA("UIStroke")) {
				const drawn = part.Transparency;
				part.Transparency = 1;
				transform.transform(part, "Transparency", drawn, FADE);
			}
			if (!part.IsA("GuiObject")) continue;

			const background = part.BackgroundTransparency;
			part.BackgroundTransparency = 1;
			const target =
				backgroundOf && part === object ? ({ run: "everyTick", func: backgroundOf } as const) : background;
			transform.transform(part, "BackgroundTransparency", target, FADE);
			if (part.IsA("TextLabel") || part.IsA("TextButton")) {
				const text = part.TextTransparency;
				part.TextTransparency = 1;
				transform.transform(part, "TextTransparency", text, FADE);
			}
		}
		transform.run(object);
	}

	/** Fades the image in once it has loaded, so a slow download does not use up the fade */
	private fadeMapIn() {
		const map = this.map;
		// the engine does not load an image at 1, and IsLoaded does not fire its changed signal (measured in Studio)
		map.ImageTransparency = 0.99;

		task.spawn(() => {
			while (!map.IsLoaded) {
				task.wait();
				if (this.isDestroyed()) return;
			}

			Transforms.create().transform(map, "ImageTransparency", 0, FADE).run(map);
		});
	}

	private initPanels(theme: Theme) {
		const { List: list, Info: info } = this.instance;
		const template = this.asTemplate(list.Template);
		for (const [key, position] of getSpawnPositions()) {
			if (!OFF_MAP.has(key)) continue;

			const button = template();
			button.Name = key;
			const refusal = this.refusalOf(position);
			button.Text = `${position.name.upper()}${refusal === undefined ? "" : " (LOCKED)"}`;
			button.Parent = list;
			this.parent(new Control(button)) //
				.themeButton(
					theme,
					this.event.addObservable(
						this.selected.fReadonlyCreateBased((s): ThemeColorKey =>
							s === key ? "buttonActive" : "buttonInactive",
						),
					),
				)
				.addButtonAction(() => {
					if (refusal === undefined) return this.selectSpawn(key);

					info.TitleLabel.Text = position.name.upper();
					info.DescriptionLabel.Text = refusal;
					info.DescriptionLabel.Visible = true;
					info.Actions.Visible = false;
				});
		}

		this.event.subscribeObservable(this.selected, () => this.showSelected(), true);

		const hints = {
			Desktop: "Right-click the map to place your own spawn",
			Touch: "Double-tap the map to place your own spawn",
			Gamepad: "Press Y for a cursor, then X to place your own spawn",
		} as const satisfies { readonly [k in InputType]: string };
		this.event.subscribeObservable(
			InputController.inputType,
			(inputType) => (list.HintLabel.Text = hints[inputType]),
			true,
		);
		this.initCustomActions(theme);
	}

	private showSelected() {
		this.describe(this.selected.get());
	}
	private describe(key: SpawnPosition) {
		const info = this.instance.Info;
		const position =
			key === CUSTOM_SPAWN ? this.customDefinition() : getSpawnPositions().find((p) => p[0] === key)?.[1];
		info.TitleLabel.Text = (position?.name ?? key).upper();
		info.DescriptionLabel.Text = position?.description ?? "";
		info.DescriptionLabel.Visible = info.DescriptionLabel.Text !== "";
		info.Actions.Visible = key === CUSTOM_SPAWN;
	}
	private selectSpawn(key: SpawnPosition) {
		this.selected.set(key);
		// picking the selected spawn again changes nothing, but the panel can be showing a refusal
		this.showSelected();
	}

	private customDefinition(): SpawnPositionDefinition | undefined {
		const custom = this.custom.get();
		return (
			custom && {
				name: custom.name === "" ? "Custom" : custom.name,
				description: "Your own spawn",
				pos: new CFrame(custom.position),
			}
		);
	}
	private initCustomActions(theme: Theme) {
		const { NameBox: nameBox, TitleLabel: title, Actions: actions } = this.instance.Info;

		this.parent(new Control(actions.RenameButton)) //
			.themeButton(theme, "buttonActive")
			.addButtonAction(() => {
				nameBox.Text = this.custom.get()?.name ?? "";
				title.Visible = false;
				nameBox.Visible = true;
				nameBox.CaptureFocus();
			});
		this.event.subscribe(nameBox.FocusLost, () => {
			nameBox.Visible = false;
			title.Visible = true;
			if (!this.custom.get()) return;

			const typed = nameBox.Text.trim();
			const cut = utf8.offset(typed, MAX_NAME_LENGTH + 1);
			this.custom.rename(cut === undefined ? typed : typed.sub(1, cut - 1));
			showName();
		});
		const showName = () => {
			const name = this.customDefinition()?.name;
			const marker = this.markers.find((m) => m.key === CUSTOM_SPAWN);
			if (name === undefined || !marker) return;

			if (this.selected.get() === CUSTOM_SPAWN) title.Text = name.upper();
			marker.label.Text = name;
			this.layoutNames();
		};
		// the server's answer to a new name, as Roblox's text filter left it
		this.event.subscribe(CustomRemotes.customSpawnNamed.invoked, showName);

		this.parent(new Control(actions.RemoveButton)) //
			.themeButton(theme, "buttonNegative")
			.addButtonAction(() => this.removeCustom());
	}
	private removeCustom() {
		const index = this.markers.findIndex((m) => m.key === CUSTOM_SPAWN);
		if (index === -1) return;

		const { dot, label } = this.markers[index];
		this.markers.remove(index);
		dot.Destroy();
		label.Destroy();
		this.custom.remove();

		if (this.selected.get() === CUSTOM_SPAWN) this.selected.set("plot");
		else this.layoutNames();
	}

	private addMarker(key: SpawnPosition, { name, pos }: SpawnPositionDefinition) {
		const position = pos?.Position ?? this.plotPosition;
		const at = onMap(position);
		if (at.X < 0 || at.X > 1 || at.Y < 0 || at.Y > 1) return;

		const dot = this.dotTemplate();
		dot.Name = key;
		dot.Position = UDim2.fromScale(at.X, at.Y);
		dot.Parent = this.map;

		const label = this.nameTemplate();
		label.Name = `${key}_name`;
		label.Position = UDim2.fromScale(at.X, at.Y);
		label.Text = name;
		label.Parent = this.map;

		// a gamepad moves its selection from dot to dot, and picks the one it is on with A
		this.event.subscribe(dot.SelectionGained, () => this.describe(key));
		this.event.subscribe(dot.SelectionLost, () => {
			if (!this.markers.any((m) => m.dot === GuiService.SelectedObject)) this.showSelected();
		});
		this.markers.push({ key, dot, label, at });
	}
	private initMarkers(theme: Theme) {
		const active = theme.get("buttonActive").get();
		const dark = theme.get("buttonNormal").get();

		for (const [key, position] of getSpawnPositions()) {
			if (!OFF_MAP.has(key)) this.addMarker(key, position);
		}
		const custom = this.customDefinition();
		if (custom) this.addMarker(CUSTOM_SPAWN, custom);

		const nameBackground = (key: SpawnPosition) => (key === this.selected.get() ? 0 : 0.2);
		this.event.subscribeObservable(
			this.selected,
			(selected) => {
				for (const { key, dot, label } of this.markers) {
					const is = key === selected;
					dot.BackgroundColor3 = is ? Colors.white : active;
					dot.UIStroke.Color = is ? active : dark;
					dot.UIStroke.Thickness = is ? 4 : 1;
					dot.ZIndex = is ? 6 : 4;
					label.BackgroundColor3 = is ? active : dark;
					label.BackgroundTransparency = nameBackground(key);
					label.ZIndex = is ? 5 : 3;
				}
				this.layoutNames();
			},
			true,
		);
		for (const { key, dot, label } of this.markers) {
			this.fadeIn(dot);
			// picking another spawn during the fade changes the background it fades to
			this.fadeIn(label, () => nameBackground(key));
		}
	}

	/** Screen pixels to one unit of offset */
	private scale() {
		return ancestry(this.instance)[0];
	}

	/** How much larger than designed the map's text has to be to stay readable */
	private textGrowth() {
		return math.max(1, MIN_LABEL_TEXT_SIZE / (this.drawn.nameText * this.scale()));
	}

	/** The part of the screen the whole map is fitted into: right of the panels, under the top buttons */
	private region() {
		const { List: list, PlayButton: play } = this.instance;
		const size = this.view.AbsoluteSize;
		const origin = this.view.AbsolutePosition;
		const edge = list.AbsolutePosition.X - origin.X;
		const left = edge * 2 + list.AbsoluteSize.X;
		const top = (play.AbsolutePosition.Y - origin.Y) * 2 + play.AbsoluteSize.Y;
		return {
			min: new Vector2(left, top),
			max: new Vector2(math.max(left + 1, size.X - edge), math.max(top + 1, size.Y - edge)),
		};
	}
	private mapSize() {
		const { min, max } = this.region();
		const pixelsPerStud = math.min((max.X - min.X) / MAP.studs.X, (max.Y - min.Y) / MAP.studs.Y);
		return MAP.studs.mul(pixelsPerStud * this.zoom);
	}

	private resetView() {
		this.zoom = 1;
		this.laidOutZoom = 0;
		const textSize = this.drawn.descriptionText * this.textGrowth();
		this.instance.Info.DescriptionLabel.TextSize = textSize;
		this.instance.List.HintLabel.TextSize = textSize;

		const { min, max } = this.region();
		this.moveTo(min.add(max).div(2));
	}

	/** Lets the map leave the region it was fitted into, up to the part that has to stay in view */
	private moveTo(center: Vector2) {
		const view = this.view.AbsoluteSize;
		if (view.X === 0 || view.Y === 0) return;

		const { min, max } = this.region();
		const size = this.mapSize();
		const along = (value: number, from: number, to: number, length: number) => {
			const kept = math.min(length, to - from) * KEPT_IN_VIEW;
			return math.clamp(value, from + kept - length / 2, to - kept + length / 2);
		};
		this.center = new Vector2(along(center.X, min.X, max.X, size.X), along(center.Y, min.Y, max.Y, size.Y));

		this.map.Position = UDim2.fromScale(this.center.X / view.X, this.center.Y / view.Y);
		this.map.Size = UDim2.fromScale(size.X / view.X, size.Y / view.Y);

		const step = math.round(math.log(this.zoom) / math.log(LAYOUT_ZOOM_STEP)) + 1;
		if (step === this.laidOutZoom) return;
		this.laidOutZoom = step;
		this.layoutNames();
	}

	/** Zooms with the point of the map under `at` staying there */
	private zoomBy(factor: number, at: Vector2) {
		const zoom = math.clamp(this.zoom * factor, 1, MAX_ZOOM);
		const change = zoom / this.zoom;
		this.zoom = zoom;
		this.moveTo(at.add(this.center.sub(at).mul(change)));
	}

	/** Puts each name beside its dot where it covers nothing; one with no room is left out until the map is zoomed in */
	private layoutNames() {
		const scale = this.scale();
		const size = this.mapSize();
		const grow = this.textGrowth();
		const dot = this.drawn.dot * grow;
		const height = this.drawn.nameHeight * grow;

		const taken: Rect2[] = this.markers.map(({ at }) => ({
			x: (at.X * size.X) / scale - dot / 2,
			y: (at.Y * size.Y) / scale - dot / 2,
			w: dot,
			h: dot,
		}));
		const selected = this.selected.get();
		const ordered = [
			...this.markers.filter((m) => m.key === selected),
			...this.markers.filter((m) => m.key !== selected),
		];

		for (const marker of ordered) {
			const { key, at, label } = marker;
			marker.dot.Size = UDim2.fromOffset(dot, dot);
			label.TextSize = this.drawn.nameText * grow;
			label.Size = UDim2.fromOffset(0, height);

			const x = (at.X * size.X) / scale;
			const y = (at.Y * size.Y) / scale;
			const w = label.TextBounds.X / scale + 12;
			const gap = dot / 2 + 5;
			const spots: readonly (readonly [number, number])[] = [
				[gap, -height / 2],
				[-gap - w, -height / 2],
				[-w / 2, gap],
				[-w / 2, -gap - height],
				[gap / 2, gap / 2],
				[-gap / 2 - w, gap / 2],
				[gap / 2, -gap / 2 - height],
				[-gap / 2 - w, -gap / 2 - height],
			];

			let best = spots[0];
			let least = math.huge;
			for (const spot of spots) {
				const rect = { x: x + spot[0], y: y + spot[1], w, h: height };
				let covered = 0;
				for (const other of taken) covered += overlap(rect, other);
				if (covered >= least) continue;

				least = covered;
				best = spot;
			}

			label.Visible = least === 0 || key === selected;
			if (!label.Visible) continue;
			label.Position = new UDim2(at.X, best[0], at.Y, best[1]);
			taken.push({ x: x + best[0], y: y + best[1], w, h: height });
		}
	}

	private markerAt(at: Vector2): Marker | undefined {
		let nearest: Marker | undefined;
		let distance = TAP_REACH;
		for (const marker of this.markers) {
			if (marker.label.Visible && isOver(marker.label, at)) return marker;

			const away = marker.dot.AbsolutePosition.add(marker.dot.AbsoluteSize.div(2)).sub(at).Magnitude;
			if (away >= distance) continue;
			nearest = marker;
			distance = away;
		}

		return nearest;
	}

	/** Moves the custom spawn to a place on the screen */
	private pick(at: Vector2) {
		if (!isOver(this.map, at) || isOver(this.instance.List, at) || isOver(this.instance.Info, at)) return;

		const onImage = at.sub(this.map.AbsolutePosition).div(this.map.AbsoluteSize);
		const position = fromMap(onImage);
		if (!this.custom.trySet(position)) {
			const label = this.instance.Info.DescriptionLabel;
			label.Text = "Too close to a plot to spawn there";
			label.Visible = true;
			return;
		}

		const marker = this.markers.find((m) => m.key === CUSTOM_SPAWN);
		if (marker) {
			marker.at = onImage;
			marker.dot.Position = UDim2.fromScale(onImage.X, onImage.Y);
			this.layoutNames();
		} else {
			this.addMarker(CUSTOM_SPAWN, this.customDefinition()!);
		}
		this.selectSpawn(CUSTOM_SPAWN);
	}

	private initGamepad() {
		const cursor = () => UserInputService.GetMouseLocation().sub(GuiService.GetGuiInset()[0]);
		const play = this.instance.PlayButton;
		const hideCursor = () => {
			if (GamepadService.GamepadCursorEnabled) GamepadService.DisableGamepadCursor();
		};
		this.onDisable(hideCursor);

		// as the button is let go: its press would go on to the Play button, which is selected here
		this.event.subscribe(UserInputService.InputEnded, ({ KeyCode }) => {
			if (KeyCode === Enum.KeyCode.ButtonY) {
				if (!GamepadService.GamepadCursorEnabled) GamepadService.EnableGamepadCursor(undefined);
				else {
					hideCursor();
					GuiService.SelectedObject = play;
				}
				return;
			}
			if (KeyCode === Enum.KeyCode.ButtonX && GamepadService.GamepadCursorEnabled) return this.pick(cursor());
			if (KeyCode !== Enum.KeyCode.ButtonA) return;

			const marker = GamepadService.GamepadCursorEnabled
				? this.markerAt(cursor())
				: this.markers.find((m) => m.dot === GuiService.SelectedObject);
			if (!marker) return;

			this.selectSpawn(marker.key);
			if (!GamepadService.GamepadCursorEnabled) GuiService.SelectedObject = play;
		});

		// the right stick moves the map, the triggers zoom it
		this.event.subscribe(RunService.PreRender, (dt) => {
			if (InputController.inputType.get() !== "Gamepad") return;

			let zoom = 0;
			let stick = Vector2.zero;
			for (const input of UserInputService.GetGamepadState(Enum.UserInputType.Gamepad1)) {
				if (input.KeyCode === Enum.KeyCode.ButtonR2) zoom += input.Position.Z;
				else if (input.KeyCode === Enum.KeyCode.ButtonL2) zoom -= input.Position.Z;
				else if (input.KeyCode === Enum.KeyCode.Thumbstick2)
					stick = new Vector2(input.Position.X, -input.Position.Y);
			}

			const size = this.view.AbsoluteSize;
			if (stick.Magnitude > STICK_DEADZONE) this.moveTo(this.center.sub(stick.mul(size.Y * STICK_SPEED * dt)));
			if (math.abs(zoom) > STICK_DEADZONE) this.zoomBy(TRIGGER_ZOOM ** (zoom * dt), size.div(2));
		});
	}
	private initInput() {
		// one finger or the mouse drags, two fingers also zoom
		const pointers = new Map<InputObject, Vector2>();
		let travelled = 0;
		let lastTap = { at: Vector2.zero, time: -math.huge };
		let rightPressedAt: Vector2 | undefined;
		const xy = (input: InputObject) => new Vector2(input.Position.X, input.Position.Y);
		const inView = (at: Vector2) => at.sub(this.view.AbsolutePosition);

		this.event.subscribe(this.view.InputBegan, (input) => {
			const kind = input.UserInputType;
			if (kind === Enum.UserInputType.MouseButton2) rightPressedAt = xy(input);
			if (kind !== Enum.UserInputType.MouseButton1 && kind !== Enum.UserInputType.Touch) return;
			if (pointers.size() >= 2) return;

			travelled = pointers.size() === 0 ? 0 : math.huge;
			pointers.set(input, xy(input));
		});
		this.event.subscribe(UserInputService.InputChanged, (input) => {
			if (input.UserInputType === Enum.UserInputType.MouseWheel) {
				this.zoomBy(WHEEL_ZOOM ** input.Position.Z, inView(xy(input)));
				return;
			}

			const pointer =
				input.UserInputType === Enum.UserInputType.MouseMovement
					? pointers.findKey((i) => i.UserInputType === Enum.UserInputType.MouseButton1)
					: input;
			const before = pointer && pointers.get(pointer);
			if (!pointer || !before) return;

			const now = xy(input);
			pointers.set(pointer, now);
			travelled += now.sub(before).Magnitude;
			if (travelled <= TAP_SLOP) return;

			const other = pointers.findValue((i) => i !== pointer);
			if (!other) {
				this.moveTo(this.center.add(now.sub(before)));
				return;
			}

			const middle = before.add(other).div(2);
			const moved = now.add(other).div(2).sub(middle);
			this.center = this.center.add(moved);
			this.zoomBy(now.sub(other).Magnitude / math.max(1, before.sub(other).Magnitude), inView(middle.add(moved)));
		});
		this.event.subscribe(UserInputService.InputEnded, (input) => {
			const at = xy(input);
			if (input.UserInputType === Enum.UserInputType.MouseButton2) {
				const clicked = rightPressedAt && at.sub(rightPressedAt).Magnitude <= TAP_SLOP;
				rightPressedAt = undefined;
				if (!clicked) return;

				if (this.markerAt(at)?.key === CUSTOM_SPAWN) this.removeCustom();
				else this.pick(at);
				return;
			}
			if (!pointers.has(input)) return;

			pointers.delete(input);
			if (pointers.size() !== 0 || travelled > TAP_SLOP) return;

			const isDouble = os.clock() - lastTap.time < DOUBLE_TAP && at.sub(lastTap.at).Magnitude < TAP_REACH;
			lastTap = { at, time: isDouble ? -math.huge : os.clock() };
			// a double tap on a spawn still means that spawn
			const marker = this.markerAt(at);
			if (marker) this.selectSpawn(marker.key);
			else if (isDouble && input.UserInputType === Enum.UserInputType.Touch) this.pick(at);
		});
	}
}
