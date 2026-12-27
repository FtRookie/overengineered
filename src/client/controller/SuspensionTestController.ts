import { CollectionService, HttpService } from "@rbxts/services";
import { DropdownList } from "client/gui/controls/DropdownList";
import { SliderControl } from "client/gui/controls/SliderControl";
import { ToggleControl } from "client/gui/controls/ToggleControl";
import { LogControl } from "client/gui/static/LogControl";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { Colors } from "engine/shared/Colors";
import { Transforms } from "engine/shared/component/Transforms";
import { HostedService } from "engine/shared/di/HostedService";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { MathUtils } from "engine/shared/fixes/MathUtils";
import { Modules } from "shared/Modules";
import { FunctionEnvironment } from "shared/utils/FunctionEnvironment";
import { ImplicitMultiplication } from "shared/utils/ImplicitMultiplication";
import type { DropdownListDefinition } from "client/gui/controls/DropdownList";
import type { SliderControlDefinition } from "client/gui/controls/SliderControl";
import type { ToggleControlDefinition } from "client/gui/controls/ToggleControl";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { TextButtonDefinition } from "engine/client/gui/Button";

/** On the folder in the map with the control panel and the bump shapes */
const testTag = "SuspensionTest";

const shapeNames = ["Cylinder", "Box", "Sawtooth", "Triangle"] as const;

type ShapeName = (typeof shapeNames)[number];

const modes = [
	["simple", "Simple"],
	["lua", "Lua functions"],
] as const;

/** One bump, and the gap after it */
type Bump = {
	readonly shape: ShapeName;
	/** Across the lane; staggered, each side has half of it */
	readonly width: number;
	readonly height: number;
	readonly length: number;
	readonly gap: number;
	readonly stagger: boolean;
};
const bumpKeys = ["shape", "width", "height", "length", "gap", "stagger"] as const satisfies readonly (keyof Bump)[];
type BumpKey = (typeof bumpKeys)[number];

type Config = Bump & {
	readonly mode: (typeof modes)[number][0];
	readonly bumps: number;
	/** What each parameter is in Lua mode: a formula of `x` or `i`, both the number of the bump from 1 */
	readonly lua: { readonly [k in BumpKey]: string };
};
type NumberKey = "width" | "height" | "length" | "gap" | "bumps";

const defaults: Config = {
	mode: "simple",
	shape: "Cylinder",
	width: 32,
	height: 1,
	length: 2,
	gap: 10,
	bumps: 10,
	stagger: false,
	lua: { shape: "Cylinder", width: "32", height: "1", length: "2", gap: "10", stagger: "false" },
};

/** Studs of concrete from the first bump on; the bumps that do not fit on it are left out */
const laneLength = 1024;
/** The concrete is 256 studs wide, and the control panel stands on its edge */
const maxWidth = 224;

const limits: { readonly [k in NumberKey]: { readonly min: number; readonly max: number; readonly step: number } } = {
	width: { min: 1, max: maxWidth, step: 1 },
	height: { min: 0.1, max: 6, step: 0.1 },
	length: { min: 1, max: 20, step: 0.1 },
	gap: { min: 0, max: 24, step: 0.1 },
	bumps: { min: 0, max: 256, step: 1 },
};
/** A growing formula is stopped only by the largest size a part can have and the lane; a bump with no height is left out */
const luaLimits = {
	width: { min: 0.5, max: maxWidth },
	height: { min: 0, max: 2048 },
	length: { min: 0.5, max: laneLength },
	gap: { min: 0, max: laneLength },
} as const;
/** Seconds all the formulas of a config may run for together, as a pasted one may never end */
const luaTimeout = 0.5;

/** In the order the panel lists them */
const rowKeys = ["mode", "shape", "width", "height", "length", "gap", "bumps", "stagger"] as const;

/** What the server lets a saved text be */
const maxJsonLength = 1000;

/** Written by hand, as JSONEncode puts the keys of a table in any order */
const encodeKeys = <T extends object>(value: T, keys: readonly (keyof T & string)[], rest: readonly string[] = []) =>
	`{${[...keys.map((key) => `"${key}":${HttpService.JSONEncode(value[key])}`), ...rest].join(",")}}`;
const encode = (config: Config): string => encodeKeys(config, rowKeys, [`"lua":${encodeKeys(config.lua, bumpKeys)}`]);

/** The config with what the text sets, or undefined when the text is not one. Numbers out of range are clamped */
const decode = (text: string, current: Config): Config | undefined => {
	if (text.size() > maxJsonLength) return undefined;

	const [success, parsed] = pcall(() => HttpService.JSONDecode(text));
	if (!success || !typeIs(parsed, "table")) return undefined;

	const sent = parsed as { readonly [k in keyof Config]?: unknown };
	if (sent.lua === undefined && rowKeys.all((key) => sent[key] === undefined)) return undefined;

	const number = (key: NumberKey): number | undefined => {
		const value = sent[key] ?? current[key];
		if (!typeIs(value, "number") || value !== value) return undefined;

		const { min, max, step } = limits[key];
		return MathUtils.clamp(value, min, max, step);
	};

	const mode = modes.find(([name]) => name === (sent.mode ?? current.mode))?.[0];
	const shape = shapeNames.find((name) => name === (sent.shape ?? current.shape));
	const width = number("width");
	const height = number("height");
	const length = number("length");
	const gap = number("gap");
	const bumps = number("bumps");
	const stagger = sent.stagger ?? current.stagger;
	if (mode === undefined || shape === undefined || !typeIs(stagger, "boolean")) return undefined;
	if (width === undefined || height === undefined || length === undefined) return undefined;
	if (gap === undefined || bumps === undefined) return undefined;

	const sentLua = sent.lua ?? {};
	if (!typeIs(sentLua, "table")) return undefined;
	const lua = { ...current.lua, ...(sentLua as Partial<Config["lua"]>) };
	if (bumpKeys.any((key) => !typeIs(lua[key], "string"))) return undefined;

	return {
		mode,
		shape,
		width,
		height,
		length,
		gap,
		bumps,
		stagger,
		lua: asObject(bumpKeys.mapToMap((key) => $tuple(key, lua[key]))),
	};
};

type Evaluated =
	{ readonly success: true; readonly bumps: readonly Bump[] } | { readonly success: false; readonly message: string };

/** A shape is its name, or its place in the list from 1 */
const toShape = (value: unknown): ShapeName | undefined =>
	typeIs(value, "number") ? shapeNames[value - 1] : shapeNames.find((name) => name === value);

const evaluateLua = ({ lua, bumps }: Config): Evaluated => {
	const env = { ...FunctionEnvironment.baseEnv, ...asObject(shapeNames.mapToMap((name) => $tuple(name, name))) };
	const vm = Modules.vLuau();

	const startedAt = os.clock();
	let fault: string | undefined;
	const strip = (message: unknown) => tostring(message).gsub("^.-:%d+: ", "")[0];
	const settings = vm.create_settings();
	settings.errorHandling = true;
	settings.callHooks.panicHook = (message) => {
		if (!tostring(message).startsWith("Fiu VM Error")) fault = strip(message);
	};
	settings.callHooks.interruptHook = () => {
		if (os.clock() - startedAt > luaTimeout) error("ran for too long", 0);
	};

	const functions = new Map<BumpKey, (x: number, i: number) => unknown>();
	for (const key of bumpKeys) {
		const forbidden = FunctionEnvironment.findForbidden(lua[key]);
		if (forbidden !== undefined) return { success: false, message: `${key}: ${forbidden} cannot be used` };

		const [formula] = lua[key].gsub("%*%*", "^");
		const code = `return function(x, i) return ${ImplicitMultiplication.expand(formula, env)}\nend`;
		const [success, result] = pcall(() => {
			const [start] = vm.luau_execute(code, env, key, settings);
			return start() as unknown as (x: number, i: number) => unknown;
		});
		if (!success) return { success: false, message: `${key}: ${fault ?? strip(result)}` };
		functions.set(key, result);
	}

	const list: Bump[] = [];
	for (let i = 1; i <= bumps; i++) {
		const values: { [k in BumpKey]?: unknown } = {};
		for (const key of bumpKeys) {
			const [success, result] = pcall(functions.get(key)!, i, i);
			if (!success) return { success: false, message: `${key} of bump ${i}: ${fault ?? strip(result)}` };
			values[key] = result;
		}

		const shape = toShape(values.shape);
		if (shape === undefined) {
			return { success: false, message: `shape of bump ${i} is not ${shapeNames.join(", ")} or 1 to 4` };
		}
		if (!typeIs(values.stagger, "boolean")) {
			return { success: false, message: `stagger of bump ${i} is not true or false` };
		}
		for (const key of ["width", "height", "length", "gap"] as const) {
			const value = values[key];
			if (typeIs(value, "number") && value === value) continue;
			return { success: false, message: `${key} of bump ${i} is not a number` };
		}

		const number = (key: keyof typeof luaLimits) =>
			math.clamp(values[key] as number, luaLimits[key].min, luaLimits[key].max);
		list.push({
			shape,
			width: number("width"),
			height: number("height"),
			length: number("length"),
			gap: number("gap"),
			stagger: values.stagger,
		});
	}

	return { success: true, bumps: list };
};

const evaluate = (config: Config): Evaluated => {
	if (config.mode === "lua") return evaluateLua(config);

	const { shape, width, height, length, gap, stagger } = config;
	const bump: Bump = { shape, width, height, length, gap, stagger };
	return { success: true, bumps: new Array<Bump>(config.bumps, bump) };
};

/** Lays the bumps out along the lane: the shapes' folder gives what to copy, and its first shape where to start */
const createBumps = (test: Instance, shapes: Instance) => {
	const first = shapes.WaitForChild(shapeNames[0]) as BasePart;
	// the middle of the lane on the ground, at the first bump; +Z leads away from the panel
	const start = first.CFrame.mul(new CFrame(0, -first.Size.Y / 2, 0));

	let placed: { readonly shape: ShapeName; readonly part: BasePart }[] = [];

	return (bumps: readonly Bump[]) => {
		const previous = placed;
		placed = [];

		const place = (shape: ShapeName, size: Vector3, x: number, z: number) => {
			const existing = previous[placed.size()];
			const reused = existing?.shape === shape ? existing.part : undefined;
			const part = reused ?? (shapes.WaitForChild(shape) as BasePart).Clone();
			part.Size = size;
			part.CFrame = start.mul(new CFrame(x, size.Y / 2, z));
			placed.push({ shape, part });
			if (reused) return;

			existing?.part.Destroy();
			part.Name = "Bump";
			part.Parent = test;
		};

		let front = bumps.isEmpty() ? 0 : -bumps[0].length / 2;
		for (const { shape, width, height, length, gap, stagger } of bumps) {
			const pitch = length + gap;
			const z = front + length / 2;
			front += pitch;
			if (z + length / 2 + (stagger ? pitch / 2 : 0) > laneLength) break;
			if (height <= 0) continue;

			if (stagger) {
				const size = new Vector3(width / 2, height, length);
				place(shape, size, -width / 4, z);
				place(shape, size, width / 4, z + pitch / 2);
			} else {
				place(shape, new Vector3(width, height, length), 0, z);
			}
		}

		for (let i = placed.size(); i < previous.size(); i++) previous[i].part.Destroy();
	};
};

type Row<T> = GuiObject & {
	readonly TextLabel: TextLabel;
	readonly Frame: GuiObject & T;
};
type PanelDefinition = GuiObject & {
	readonly Slider: Row<{ readonly Control: SliderControlDefinition; readonly ManualControl: TextBox }>;
	readonly Enum: Row<{ readonly Control: DropdownListDefinition }>;
	readonly Toggle: Row<{ readonly Control: ToggleControlDefinition }>;
	readonly Number: GuiObject;
	readonly Function: Row<{ readonly TextBox: TextBox }>;
	readonly Json: GuiObject & { readonly TextBox: TextBox; readonly Apply: TextButtonDefinition };
};
type PanelPart = BasePart & {
	readonly SurfaceGui: SurfaceGui & { readonly ScrollingFrame: PanelDefinition };
};

/** Where the mouse points on the panel's front, in the pixels of its SurfaceGui */
const pointerOn = (panel: PanelPart, surface: SurfaceGui) => (): Vector2 => {
	const ray = Interface.mouse.UnitRay;
	const origin = panel.CFrame.PointToObjectSpace(ray.Origin);
	const direction = panel.CFrame.VectorToObjectSpace(ray.Direction);
	const hit = origin.add(direction.mul((-panel.Size.Z / 2 - origin.Z) / direction.Z));

	return new Vector2(panel.Size.X / 2 - hit.X, panel.Size.Y / 2 - hit.Y).mul(surface.PixelsPerStud);
};

/** Puts a config in use, or returns why it cannot be */
type Apply = (config: Config) => string | undefined;

class SuspensionTestPanel extends Control<PanelDefinition> {
	constructor(
		gui: PanelDefinition,
		private readonly config: ObservableValue<Config>,
		private readonly apply: Apply,
		pointer: () => Vector2,
	) {
		super(gui);

		const sliderTemplate = this.asTemplate(gui.Slider);
		const enumTemplate = this.asTemplate(gui.Enum);
		const toggleTemplate = this.asTemplate(gui.Toggle);
		const functionTemplate = this.asTemplate(gui.Function);
		gui.Number.Visible = false;

		const addRow = <T extends Row<unknown>>(row: T, key: (typeof rowKeys)[number], mode?: Config["mode"]) => {
			row.Name = key;
			// from 1, as `parent` takes 0 for not set
			row.LayoutOrder = rowKeys.indexOf(key) + 1;
			row.TextLabel.Text = key.sub(1, 1).upper() + key.sub(2);
			row.Parent = gui;
			this.parent(new Control(row));
			if (mode) this.event.subscribeObservable(config, (value) => (row.Visible = value.mode === mode), true);
			return row.Frame as T["Frame"];
		};
		const change = (part: Partial<Config>) => this.tryApply({ ...config.get(), ...part });

		const modeList = this.parent(new DropdownList<Config["mode"]>(addRow(enumTemplate(), "mode").Control));
		for (const [mode, name] of modes) modeList.addItem(mode, name);
		this.event.subscribeObservable(config, ({ mode }) => modeList.selectedItem.set(mode), true);
		this.event.subscribe(modeList.submitted, (mode) => {
			if (!change({ mode })) modeList.selectedItem.set(config.get().mode);
		});

		const shapeList = this.parent(new DropdownList<ShapeName>(addRow(enumTemplate(), "shape", "simple").Control));
		for (const name of shapeNames) shapeList.addItem(name);
		this.event.subscribeObservable(config, ({ shape }) => shapeList.selectedItem.set(shape), true);
		this.event.subscribe(shapeList.submitted, (shape) => change({ shape }));

		for (const key of ["width", "height", "length", "gap", "bumps"] as const) {
			const frame = addRow(sliderTemplate(), key, key === "bumps" ? undefined : "simple");
			const slider = this.parent(
				new SliderControl(frame.Control, { ...limits[key], pointer }, { TextBox: frame.ManualControl }),
			);
			this.event.subscribeObservable(config, (value) => slider.value.set(value[key]), true);
			this.event.subscribe(slider.submitted, (value) => {
				if (!change({ [key]: value })) slider.value.set(config.get()[key]);
			});
		}

		const staggerToggle = this.parent(new ToggleControl(addRow(toggleTemplate(), "stagger", "simple").Control));
		this.event.subscribeObservable(config, ({ stagger }) => staggerToggle.value.set(stagger), true);
		this.event.subscribe(staggerToggle.submitted, (stagger) => change({ stagger }));

		for (const key of bumpKeys) {
			const box = addRow(functionTemplate(), key, "lua").TextBox;
			this.event.subscribeObservable(config, ({ lua }) => (box.Text = lua[key]), true);
			this.event.subscribe(box.FocusLost, () => {
				const { lua } = config.get();
				const formula = box.Text.trim();
				if (formula === "") {
					box.Text = lua[key];
					return;
				}
				if (formula === lua[key]) return;
				if (!change({ lua: { ...lua, [key]: formula } })) this.flash(box);
			});
		}

		this.initJson(gui.Json);
	}

	private tryApply(config: Config): boolean {
		const message = this.apply(config);
		if (message !== undefined) LogControl.instance.addLine(message, Colors.red);
		return message === undefined;
	}

	private flash(box: TextBox) {
		Transforms.create().flashColor(box, Colors.red).run(box);
	}

	private initJson(gui: PanelDefinition["Json"]) {
		const config = this.config;
		gui.LayoutOrder = rowKeys.size() + 1;
		const box = gui.TextBox;

		const show = () => (box.Text = encode(config.get()));
		this.event.subscribeObservable(config, show, true);

		this.event.subscribe(box.Focused, () => {
			// the click that focuses the box moves its cursor after this
			task.delay(0.1, () => {
				if (!box.IsFocused()) return;
				box.CursorPosition = box.Text.size() + 1;
				box.SelectionStart = 1;
			});
		});
		this.event.subscribe(box.FocusLost, () => {
			if (box.Text.trim() === "") show();
		});

		this.parent(new Control(gui.Apply)).addButtonAction(() => {
			const applied = decode(box.Text, config.get());
			if (!applied || !this.tryApply(applied)) {
				this.flash(box);
				return;
			}

			show();
		});
	}
}

/** The map's suspension test: bumps set up from the panel beside them, each player's own and unknown to the server */
@injectable
export class SuspensionTestController extends HostedService {
	constructor(@inject playerData: PlayerDataStorage) {
		super();

		// the folder comes back tagged each time the player loads that part of the map again
		const built = new Set<Instance>();
		const add = (test: Instance) => {
			if (built.has(test)) return;
			built.add(test);

			const panel = test.WaitForChild("ControlPanel") as PanelPart;
			const shapes = test.WaitForChild("Shapes");
			const layOut = createBumps(test, shapes);
			shapes.Parent = undefined;

			const config = new ObservableValue(defaults);
			const apply: Apply = (value) => {
				if (encode(value).size() > maxJsonLength) return `The config is over ${maxJsonLength} characters`;

				const evaluated = evaluate(value);
				if (!evaluated.success) return evaluated.message;

				layOut(evaluated.bumps);
				config.set(value);
			};

			const saved = decode(playerData.config.get().environment.suspensionTest, defaults);
			if (!saved || apply(saved) !== undefined) apply(defaults);
			this.event.subscribeObservable(config, (value) =>
				playerData.sendPlayerConfig({ environment: { suspensionTest: encode(value) } }),
			);

			const surface = panel.SurfaceGui;
			const gui = surface.ScrollingFrame;
			// a TextBox takes typing only from under PlayerGui
			surface.ResetOnSpawn = false;
			surface.Adornee = panel;
			surface.Parent = Interface.getPlayerGui();
			this.parent(new SuspensionTestPanel(gui, config, apply, pointerOn(panel, surface)));
		};

		this.event.subscribeRegistration(() => {
			for (const test of CollectionService.GetTagged(testTag)) add(test);
			return CollectionService.GetInstanceAddedSignal(testTag).Connect(add);
		});
	}
}
