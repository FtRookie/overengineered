import { RunService, UserInputService, Workspace } from "@rbxts/services";
import { LoadingController } from "client/controller/LoadingController";
import { Control } from "engine/client/gui/Control";
import { InputController } from "engine/client/InputController";
import { Keys } from "engine/shared/fixes/Keys";
import type { ClientMachine, KeyedInput } from "client/blocks/ClientMachine";

type RowDefinition = GuiObject & {
	readonly Key: TextLabel;
	readonly KeyImage: ImageLabel;
	readonly Label: TextLabel;
};
type BoxDefinition = GuiObject & {
	readonly Title: TextLabel;
	readonly Row: RowDefinition;
};
export type RideKeyHintsDefinition = GuiObject & {
	readonly Line: GuiObject;
	readonly Dot: GuiObject;
	readonly Box: BoxDefinition;
	readonly More: TextLabel;
};

type Row = { readonly keys: readonly string[]; readonly text: string };
type Group = {
	readonly title: string;
	readonly rows: readonly Row[];
	readonly part: BasePart;
	count: number;
};
type Hint = {
	readonly part: BasePart;
	readonly box: GuiObject;
	readonly line: GuiObject;
	readonly dot: GuiObject;
	anchor: Vector2;
	visible: boolean;
	side: -1 | 1;
	// centre of the box in screen px; undefined until it is first placed
	position?: Vector2;
};
type Fade = {
	readonly instance: Instance;
	readonly property: string;
	readonly shown: number;
};

const minSeconds = 5;
const fadeSeconds = 0.3;
// the boxes swap sides and order only this often, so that parts nearly level on screen do not trade places every frame
const arrangeSeconds = 1;
const gap = 8;
const maxKeysInRow = 4;
const maxRows = 5;

/** The keys as the player's device has them; all of them when it has none, or on touch, where each is a button */
const keysForDevice = (keys: readonly string[], inputType: InputType): readonly string[] => {
	if (inputType === "Touch") return keys;

	const own = keys.filter((k) => Keys.isKeyGamepad(k) === (inputType === "Gamepad"));
	return own.isEmpty() ? keys : own;
};

const groupInputs = (inputs: readonly KeyedInput[], inputType: InputType): Group[] => {
	const byBlock = new Map<BlockModel, KeyedInput[]>();
	for (const input of inputs) {
		byBlock.getOrSet(input.instance, () => []).push(input);
	}

	const groups = new Map<string, Group>();
	for (const [instance, blockInputs] of byBlock) {
		const part = instance.PrimaryPart;
		if (!part) continue;

		const rows = blockInputs
			.map((i): Row => ({ text: i.input, keys: keysForDevice(i.keys, inputType) }))
			.sort((a, b) => a.text < b.text);
		const title = blockInputs[0].block;
		const id = `${title}\n${rows.map((r) => `${r.text}:${r.keys.join(",")}`).join("\n")}`;
		groups.getOrSet(id, () => ({ title, rows, part, count: 0 })).count++;
	}

	return groups
		.map((_, g) => g)
		.sort((a, b) => {
			if (a.rows.size() !== b.rows.size()) return a.rows.size() > b.rows.size();
			if (a.count !== b.count) return a.count > b.count;
			return a.title < b.title;
		});
};

/** Boxes naming the keys of the machine, each with a line to its block, until the first key after a few seconds */
export class RideKeyHints extends Control<RideKeyHintsDefinition> {
	private readonly hints: Hint[] = [];
	private readonly fades: Fade[] = [];
	private readonly bounds: {
		readonly left: number;
		readonly right: number;
		readonly top: number;
		readonly bottom: number;
	};
	private readonly total: number;
	private unseen = -1;
	private pressed = false;
	private shownFor = 0;
	private arrangedAt = -math.huge;
	private alpha = 0;
	private writtenAlpha = -1;

	constructor(
		gui: RideKeyHintsDefinition,
		private readonly machine: ClientMachine,
	) {
		super(gui);

		const inputType = InputController.inputType.get();
		const small = inputType === "Touch" || Workspace.CurrentCamera!.ViewportSize.Y < 600;
		// clear of the telemetry, the top bar and, on touch, the buttons under the thumbs
		this.bounds = { left: 0.16, right: 0.9, top: 0.17, bottom: small ? 0.68 : 0.8 };

		const groups = groupInputs(machine.keyedInputs, inputType);
		const limit = small ? 4 : 8;
		for (let i = 0; i < math.min(groups.size(), limit); i++) {
			this.hints.push(this.createHint(groups[i]));
		}

		this.total = groups.size();

		gui.Line.Destroy();
		gui.Dot.Destroy();
		gui.Box.Destroy();
		this.collectFades();
		this.writeAlpha();

		const keys = new Set(machine.keyedInputs.flatmap((i) => [...i.keys]));
		this.event.subscribe(UserInputService.InputBegan, (input) => {
			if (!keys.has(input.KeyCode.Name) || UserInputService.GetFocusedTextBox()) return;
			this.notifyPressed();
		});
		this.event.subscribe(RunService.PreRender, (dt) => this.update(dt));
	}

	/** For the on-screen buttons, which are not input of a key */
	notifyPressed() {
		if (this.machine.occupiedByLocalPlayer.get()) this.pressed = true;
	}

	private createHint(group: Group): Hint {
		const box = this.gui.Box.Clone();
		const rowTemplate = box.Row;
		box.Title.Text = group.count > 1 ? `${group.title} x${group.count}` : group.title;

		for (let i = 0; i < math.min(group.rows.size(), maxRows); i++) {
			const { keys, text } = group.rows[i];
			const row = rowTemplate.Clone();
			row.LayoutOrder = i + 1;
			row.Label.Text = text;

			for (let k = 0; k < math.min(keys.size(), maxKeysInRow); k++) {
				const key = keys[k];
				if (Keys.isKeyGamepad(key)) {
					const image = row.KeyImage.Clone();
					image.Image = UserInputService.GetImageForKeyCode(key);
					image.LayoutOrder = k;
					image.Parent = row;
				} else {
					const label = row.Key.Clone();
					label.Text = Keys.isKey(key) ? Keys.toReadable(key) : key;
					label.LayoutOrder = k;
					label.Parent = row;
				}
			}
			row.Key.Destroy();
			row.KeyImage.Destroy();
			row.Parent = box;
		}
		rowTemplate.Destroy();

		const line = this.gui.Line.Clone();
		const dot = this.gui.Dot.Clone();
		for (const instance of [box, line, dot]) {
			instance.Visible = false;
			instance.Parent = this.gui;
		}

		return { part: group.part, box, line, dot, anchor: Vector2.zero, visible: false, side: 1 };
	}

	private collectFades() {
		const add = (instance: Instance, property: string) =>
			this.fades.push({ instance, property, shown: instance[property as never] as number });

		for (const instance of this.gui.GetDescendants()) {
			if (instance.IsA("UIStroke")) add(instance, "Transparency");
			if (!instance.IsA("GuiObject")) continue;

			if (instance.BackgroundTransparency < 1) add(instance, "BackgroundTransparency");
			if (instance.IsA("ImageLabel")) add(instance, "ImageTransparency");
			if (instance.IsA("TextLabel")) {
				add(instance, "TextTransparency");
				if (instance.TextStrokeTransparency < 1) add(instance, "TextStrokeTransparency");
			}
		}
	}
	private writeAlpha() {
		if (this.alpha === this.writtenAlpha) return;
		this.writtenAlpha = this.alpha;
		for (const { instance, property, shown } of this.fades) {
			instance[property as never] = (1 - (1 - shown) * this.alpha) as never;
		}
	}

	private update(dt: number) {
		const showing = this.machine.occupiedByLocalPlayer.get() && LoadingController.isNotLoading.get();
		this.gui.Visible = showing;
		if (!showing) return;

		this.shownFor += dt;
		const leaving = this.pressed && this.shownFor >= minSeconds;
		this.alpha = math.clamp(this.alpha + (leaving ? -dt : dt) / fadeSeconds, 0, 1);
		this.writeAlpha();
		if (leaving && this.alpha === 0) {
			this.destroy();
			return;
		}

		this.layout(dt);
	}

	private layout(dt: number) {
		const camera = Workspace.CurrentCamera!;
		const origin = this.gui.AbsolutePosition;
		const screen = this.gui.AbsoluteSize;
		if (screen.X === 0 || screen.Y === 0) return;

		let [minX, maxX] = [math.huge, -math.huge];
		let unseen = this.total;
		for (const hint of this.hints) {
			const [point, onScreen] = camera.WorldToScreenPoint(hint.part.Position);
			hint.visible = onScreen && hint.part.IsDescendantOf(Workspace);
			if (!hint.visible) continue;

			unseen--;
			hint.anchor = new Vector2(point.X, point.Y).sub(origin);
			minX = math.min(minX, hint.anchor.X);
			maxX = math.max(maxX, hint.anchor.X);
		}

		if (unseen !== this.unseen) {
			this.unseen = unseen;
			this.gui.More.Visible = unseen > 0;
			this.gui.More.Text = `+${unseen} more`;
		}

		if (this.shownFor - this.arrangedAt >= arrangeSeconds) {
			this.arrangedAt = this.shownFor;
			this.hints.sort((a, b) => a.anchor.X < b.anchor.X);
			const half = math.ceil(this.hints.size() / 2);
			for (let i = 0; i < this.hints.size(); i++) this.hints[i].side = i < half ? -1 : 1;
			this.hints.sort((a, b) => a.anchor.Y < b.anchor.Y);
		}

		const reach = screen.X * 0.08;
		const follow = 1 - math.exp(-12 * dt);
		for (const side of [-1, 1] as const) {
			let height = -gap;
			let middle = 0;
			let count = 0;
			for (const hint of this.hints) {
				if (hint.side !== side || !hint.visible) continue;
				height += hint.box.AbsoluteSize.Y + gap;
				middle += hint.anchor.Y;
				count++;
			}
			if (count === 0) continue;

			const top = screen.Y * this.bounds.top;
			let y = math.clamp(middle / count - height / 2, top, math.max(screen.Y * this.bounds.bottom - height, top));
			for (const hint of this.hints) {
				if (hint.side !== side || !hint.visible) continue;

				const size = hint.box.AbsoluteSize;
				const edge = side < 0 ? minX - reach : maxX + reach;
				const x = math.clamp(
					edge + (side * size.X) / 2,
					screen.X * this.bounds.left + size.X / 2,
					screen.X * this.bounds.right - size.X / 2,
				);
				const target = new Vector2(x, y + size.Y / 2);
				hint.position = hint.position?.Lerp(target, follow) ?? target;
				y += size.Y + gap;
			}
		}

		for (const hint of this.hints) {
			const { box, line, dot, anchor, position, visible } = hint;
			box.Visible = line.Visible = dot.Visible = visible;
			if (!visible || !position) continue;

			const toScale = (at: Vector2) => UDim2.fromScale(at.X / screen.X, at.Y / screen.Y);
			const halfWidth = box.AbsoluteSize.X / 2;
			const from = new Vector2(position.X + (anchor.X < position.X ? -halfWidth : halfWidth), position.Y);
			const delta = anchor.sub(from);

			box.Position = toScale(position);
			dot.Position = toScale(anchor);
			line.Position = toScale(from.Lerp(anchor, 0.5));
			line.Size = new UDim2(delta.Magnitude / screen.X, 0, 0, line.Size.Y.Offset);
			line.Rotation = math.deg(math.atan2(delta.Y, delta.X));
		}
	}
}
