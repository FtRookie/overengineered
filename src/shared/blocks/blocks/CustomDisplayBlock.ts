import { AssetService, RunService } from "@rbxts/services";
import { Element } from "engine/shared/Element";
import { S2CRemoteEvent } from "engine/shared/event/PERemoteEvent";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { LogControl } from "client/gui/static/LogControl";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder, BlockLogicInfo } from "shared/blocks/Block";

const resolutions = { r64: 64, r128: 128, r256: 256 } as const;

const definition = {
	inputOrder: ["resolution", "posx", "posy", "color", "update", "reset", "suspendDraw"],
	input: {
		resolution: {
			displayName: "Resolution",
			types: {
				enum: {
					config: "r256",
					elementOrder: ["r64", "r128", "r256"],
					elements: {
						r64: { displayName: "64 x 64", tooltip: "64 by 64 pixels" },
						r128: { displayName: "128 x 128", tooltip: "128 by 128 pixels" },
						r256: { displayName: "256 x 256", tooltip: "256 by 256 pixels" },
					},
				},
			},
			connectorHidden: true,
		},
		posx: {
			displayName: "Position X",
			types: { number: { config: 0 } },
			configHidden: true,
		},
		posy: {
			displayName: "Position Y",
			types: { number: { config: 0 } },
			configHidden: true,
		},
		color: {
			displayName: "Color",
			types: {
				vector3: { config: new Vector3(0, 0, 0) },
				color: { config: new Color3(0, 0, 0) },
			},
			configHidden: true,
		},
		update: {
			displayName: "Update",
			types: { bool: { config: false } },
			configHidden: true,
		},
		reset: {
			displayName: "Reset",
			types: { bool: { config: false } },
			configHidden: true,
		},
		suspendDraw: {
			displayName: "Suspend drawing",
			tooltip: "While true, drawing is held back, then appears all at once",
			types: {
				bool: {
					config: false,
				},
			},
			configHidden: true,
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

export type CustomDisplayModel = BlockModel & {
	Screen: BasePart;
};

/** Opaque black RGBA */
const blank = (size: number): buffer => {
	const pixels = buffer.create(size * size * 4);
	for (let i = 3; i < size * size * 4; i += 4) buffer.writeu8(pixels, i, 255);

	return pixels;
};

/** Undefined once the device's editable memory budget is spent (Creator Docs, AssetService.CreateEditableImage) */
const createScreen = (screen: BasePart, size: number) => {
	const image = AssetService.CreateEditableImage({ Size: new Vector2(size, size) }) as EditableImage | undefined;
	if (!image) return;

	image.WritePixelsBuffer(Vector2.zero, image.Size, blank(size));
	const decal = Element.create("Decal", {
		Face: Enum.NormalId.Top,
		TextureContent: Content.fromObject(image),
		Parent: screen,
	});
	// in the Creator Docs, missing from @rbxts/types; the default bilinear filter blurs neighbouring pixels together
	(decal as Decal & { ResampleMode: Enum.ResamplerMode }).ResampleMode = Enum.ResamplerMode.Pixelated;

	return { image, decal };
};

/** Bytes a pixel takes on the wire: red, green, blue */
const RGB = 3;
/** Bytes a changed pixel takes on the wire: its index as a u16, then red, green, blue */
const CHANGE = 5;
/** Seconds between the pictures a display sends and shows to other players */
export const CUSTOM_DISPLAY_INTERVAL = 1;

const maxSize = 256;
const drawType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<CustomDisplayModel>(),
	size: t.custom((value): value is number => value === 64 || value === 128 || value === 256),
	// Every pixel row by row from the top left when true, otherwise only the changed ones
	full: t.boolean,
	pixels: t.custom(
		(value): value is buffer => typeIs(value, "buffer") && buffer.len(value) <= maxSize * maxSize * RGB,
	),
});
export type CustomDisplayDraw = t.Infer<typeof drawType>;

/** What another player is shown, in the shape of {@link CustomDisplayDraw}; size 0 hides it and size 1 is one color */
export type CustomDisplayShown = {
	readonly block: CustomDisplayModel;
	readonly size: number;
	readonly full: boolean;
	readonly pixels: buffer;
};

const events = {
	draw: new BlockSynchronizer("customdisplay_draw", drawType),
} as const;
export { events as customDisplayEvents };
/** One message a player each interval, for every display that changed for them */
export const customDisplayShow = new S2CRemoteEvent<readonly CustomDisplayShown[]>("customdisplay_show");

/** The writes `pixels` makes to an RGBA picture of `size`; false when it does not fit */
export const writeCustomDisplayPixels = (rgba: buffer, size: number, full: boolean, pixels: buffer): boolean => {
	const length = buffer.len(pixels);
	if (full) {
		if (length !== size * size * RGB) return false;
		for (let i = 0; i < size * size; i++) {
			buffer.writeu8(rgba, i * 4, buffer.readu8(pixels, i * RGB));
			buffer.writeu8(rgba, i * 4 + 1, buffer.readu8(pixels, i * RGB + 1));
			buffer.writeu8(rgba, i * 4 + 2, buffer.readu8(pixels, i * RGB + 2));
		}

		return true;
	}

	if (length % CHANGE !== 0) return false;
	for (let at = 0; at < length; at += CHANGE) {
		const i = buffer.readu16(pixels, at);
		if (i >= size * size) return false;

		buffer.writeu8(rgba, i * 4, buffer.readu8(pixels, at + 2));
		buffer.writeu8(rgba, i * 4 + 1, buffer.readu8(pixels, at + 3));
		buffer.writeu8(rgba, i * 4 + 2, buffer.readu8(pixels, at + 4));
	}

	return true;
};

/** Another player's display as this client shows it */
type Shown = {
	readonly size: number;
	readonly color: Color3; // the Screen's own, put back when the display is hidden
	readonly rgba?: buffer;
	readonly screen?: { readonly image: EditableImage; readonly decal: Decal };
};
const shown = new Map<CustomDisplayModel, Shown>();

const hide = (block: CustomDisplayModel) => {
	const state = shown.get(block);
	if (!state) return;

	shown.delete(block);
	state.screen?.decal.Destroy();
	state.screen?.image.Destroy();
	const screen = block.FindFirstChild("Screen") as BasePart | undefined;
	if (screen) screen.Color = state.color;
};

const averageColor = (rgba: buffer, size: number): Color3 => {
	let [r, g, b] = [0, 0, 0];
	for (let i = 0; i < size * size * 4; i += 4) {
		r += buffer.readu8(rgba, i);
		g += buffer.readu8(rgba, i + 1);
		b += buffer.readu8(rgba, i + 2);
	}

	const count = size * size;
	return Color3.fromRGB(math.round(r / count), math.round(g / count), math.round(b / count));
};

const show = ({ block, size, full, pixels }: CustomDisplayShown) => {
	if (!block.Parent) return;
	if (size === 0) {
		hide(block);
		return;
	}
	// a broken display loses its parts long before its model
	if (!block.FindFirstChild("Screen")?.IsA("BasePart")) return;

	let state = shown.get(block);
	if (state && state.size !== size) {
		if (!full) return;
		hide(block);
		state = undefined;
	}

	if (!state) {
		if (!full) return;

		const screen = size > 1 ? createScreen(block.Screen, size) : undefined;
		state = { size, color: block.Screen.Color, rgba: size > 1 ? blank(size) : undefined, screen };
		shown.set(block, state);
		block.Destroying.Once(() => hide(block));
	}

	if (!state.rgba) {
		if (buffer.len(pixels) !== RGB) return;
		block.Screen.Color = Color3.fromRGB(
			buffer.readu8(pixels, 0),
			buffer.readu8(pixels, 1),
			buffer.readu8(pixels, 2),
		);
		return;
	}

	if (!writeCustomDisplayPixels(state.rgba, size, full, pixels)) return;
	if (state.screen) {
		state.screen.image.WritePixelsBuffer(Vector2.zero, state.screen.image.Size, state.rgba);
		return;
	}

	block.Screen.Color = averageColor(state.rgba, size);
};

if (RunService.IsClient()) {
	customDisplayShow.invoked.Connect((items) => {
		for (const item of items) {
			if (!(item.block as CustomDisplayModel | undefined)) continue;
			show(item);
		}
	});
}

export { Logic as CustomDisplayBlockLogic };
@injectable
class Logic extends InstanceBlockLogic<typeof definition, CustomDisplayModel> {
	constructor(block: InstanceBlockLogicArgs, @tryInject logControl?: LogControl) {
		super(definition, block);

		if (!RunService.IsClient()) return;

		let released = false;
		let screen: ReturnType<typeof createScreen> = undefined;
		let size = 0;
		const pixel = buffer.create(4);
		buffer.writeu8(pixel, 3, 255);

		// what other players are sent, kept apart from the image so they see it even when this device has no
		// editable memory left: RGB of every pixel, and the pixels changed since the last send, each listed once
		let picture: buffer | undefined;
		let flags: buffer | undefined;
		const changed: number[] = [];
		let everything = false;
		let queued = false;
		let lastSent = -math.huge;
		/** While drawing is suspended, 1 for every pixel drawn since */
		let held: buffer | undefined;
		/** Other players' screens are to be blanked while drawing is suspended */
		let wipe = false;
		const sendChanges = () => {
			queued = false;
			if (released || !picture || !flags || (held && !wipe)) return;
			lastSent = os.clock();
			wipe = false;

			if (held) {
				const pixels = buffer.create(size * size * RGB);
				events.draw.send({ block: this.instance, size, full: true, pixels });
				return;
			}

			if (everything) {
				const pixels = buffer.create(size * size * RGB);
				buffer.copy(pixels, 0, picture);
				events.draw.send({ block: this.instance, size, full: true, pixels });
			} else {
				const pixels = buffer.create(changed.size() * CHANGE);
				for (let k = 0; k < changed.size(); k++) {
					const i = changed[k];
					buffer.writeu16(pixels, k * CHANGE, i);
					buffer.copy(pixels, k * CHANGE + 2, picture, i * RGB, RGB);
					buffer.writeu8(flags, i, 0);
				}
				events.draw.send({ block: this.instance, size, full: false, pixels });
			}

			everything = false;
			table.clear(changed);
		};
		const queueSend = () => {
			if (queued || (held && !wipe)) return;
			queued = true;
			task.delay(math.max(0, lastSent + CUSTOM_DISPLAY_INTERVAL - os.clock()), sendChanges);
		};

		const release = () => {
			released = true;
			screen?.decal.Destroy();
			screen?.image.Destroy();
			screen = undefined;
		};
		this.onDisable(release);
		this.onDestroy(release);

		this.onkFirstInputs(["resolution"], ({ resolution }) => {
			if (released) return;

			size = resolutions[resolution as keyof typeof resolutions] ?? resolutions.r256;
			picture = buffer.create(size * size * RGB);
			flags = buffer.create(size * size);
			screen = createScreen(this.instance.Screen, size);
			if (!screen) logControl?.addLine("No memory left on this device to show a Custom Display");
		});

		this.onk(["posx", "posy", "color", "update"], ({ posx, posy, color, update }) => {
			if (!update || !picture || !flags) return;

			const [r, g, b] = typeIs(color, "Vector3")
				? [color.X, color.Y, color.Z]
				: [color.R * 255, color.G * 255, color.B * 255];
			buffer.writeu8(pixel, 0, math.clamp(math.round(r), 0, 255));
			buffer.writeu8(pixel, 1, math.clamp(math.round(g), 0, 255));
			buffer.writeu8(pixel, 2, math.clamp(math.round(b), 0, 255));

			const x = math.clamp(math.floor(posx), 0, size - 1);
			const y = math.clamp(math.floor(posy), 0, size - 1);
			// NaN passes the clamp
			if (!(x >= 0 && y >= 0)) return;
			const i = y * size + x;
			if (held) buffer.writeu8(held, i, 1);
			else screen?.image.WritePixelsBuffer(new Vector2(x, y), Vector2.one, pixel);

			buffer.copy(picture, i * RGB, pixel, 0, RGB);
			queueSend();
			if (everything || buffer.readu8(flags, i) === 1) return;

			changed.push(i);
			buffer.writeu8(flags, i, 1);
			// a list this long costs more to send than the whole picture
			if (changed.size() * CHANGE < size * size * RGB) return;

			everything = true;
			table.clear(changed);
			buffer.fill(flags, 0, 0);
		});

		this.onk(["reset"], ({ reset }) => {
			if (!reset || !picture || !flags) return;

			screen?.image.WritePixelsBuffer(Vector2.zero, screen.image.Size, blank(size));
			if (held) {
				// what is being held back stays; everything it was drawn over goes
				for (let i = 0; i < size * size; i++) {
					if (buffer.readu8(held, i) === 0) buffer.fill(picture, i * RGB, 0, RGB);
				}
				wipe = true;
			} else {
				buffer.fill(picture, 0, 0);
			}
			everything = true;
			table.clear(changed);
			buffer.fill(flags, 0, 0);
			queueSend();
		});

		this.onk(["suspendDraw"], ({ suspendDraw }) => {
			if (suspendDraw === (held !== undefined)) return;
			held = suspendDraw ? buffer.create(size * size) : undefined;
			if (held || !picture) return;

			if (screen) {
				const rgba = blank(size);
				writeCustomDisplayPixels(rgba, size, true, picture);
				screen.image.WritePixelsBuffer(Vector2.zero, screen.image.Size, rgba);
			}
			if (everything || changed.size() > 0) queueSend();
		});
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Drawing pixels");
	article.addHeader("One pixel at a time");
	article.addBody(
		"<b>Resolution</b> sets the size of the picture: 64, 128 or 256 pixels on each side. The screen starts black.",
	);
	article.addBody(
		"<b>Position X</b> and <b>Position Y</b> pick one pixel, counted from 0. X 0 is the left column and Y 0 is the top row. A position past the edge is moved to the nearest edge.",
	);
	article.addBody(
		"While <b>Update</b> is true, the pixel at X and Y takes <b>Color</b> whenever X, Y, Color or Update changes. Color can be a color, or a vector with red, green and blue from 0 to 255.",
	);
	article.addBody("When <b>Reset</b> turns true, every pixel on the screen turns black.");
	article.addBody(
		"While <b>Suspend drawing</b> is true, the screen keeps showing what it had. Everything drawn in the meantime appears at once when it turns false, even if <b>Reset</b> wiped the screen before that.",
	);
	article.addBody("Other players see the picture about once a second, as detailed as their Displays setting allows.");
});

export const CustomDisplayBlock = {
	...BlockCreation.defaults,
	id: "customdisplay",
	displayName: "Custom Display",
	description: "A pixel display of 64, 128 or 256 pixels square",
	search: { partialAliases: ["pixel", "image"] },
	page,
	limitFamily: "display",
	cost: 64,

	logic: { definition, ctor: Logic, events } as BlockLogicInfo,
} as const satisfies BlockBuilder;
