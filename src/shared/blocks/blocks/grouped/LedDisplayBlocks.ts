import { RunService } from "@rbxts/services";
import { Element } from "engine/shared/Element";
import { t } from "engine/shared/t";
import { InstanceBlockLogic as InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockBackedInputLogicValueStorage } from "shared/blockLogic/BlockLogicValueStorage";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { screenRange } from "shared/blocks/blocks/ScreenBlock";
import type { PonderScope } from "client/ponders/Ponder";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuildersWithoutIdAndDefaults, BlockLogicInfo } from "shared/blocks/Block";

function createDefinition(size: number) {
	const maxPos = size - 1;
	return {
		inputOrder: ["posx", "posy", "color", "hex", "reset", "update", "suspendDraw"],
		input: {
			posx: {
				displayName: "Position X",
				types: {
					number: {
						config: 0,
						clamp: {
							showAsSlider: true,
							min: 0,
							max: maxPos,
							step: 1,
						},
					},
				},
				configHidden: true,
			},
			posy: {
				displayName: "Position Y",
				types: {
					number: {
						config: 0,
						clamp: {
							showAsSlider: true,
							min: 0,
							max: maxPos,
							step: 1,
						},
					},
				},
				configHidden: true,
			},
			color: {
				displayName: "Color",
				types: {
					vector3: {
						config: new Vector3(0, 0, 0),
					},
					color: {
						config: new Color3(0, 0, 0),
					},
				},
				configHidden: true,
			},
			update: {
				displayName: "Update",
				types: {
					bool: {
						config: false,
					},
				},
				configHidden: true,
			},
			reset: {
				displayName: "Reset",
				types: {
					bool: {
						config: false,
					},
				},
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
			hex: {
				displayName: "Hex String",
				types: {
					string: {
						// 6 hex chars per pixel
						config: string.rep("000000", size * size),
					},
				},
				configHidden: true,
			},
		},
		output: {},
	} satisfies BlockLogicFullBothDefinitions;
}

const definition8 = createDefinition(8);
const definition16 = createDefinition(16);
type LedDisplayDefinition = typeof definition8 | typeof definition16;

// Converts a set of colors into a single buffer
function colorsToPackedBuffer(pixels: Color3[]): buffer {
	const pixelCount = pixels.size();
	const output = buffer.create(pixelCount * 2);

	for (let i = 0; i < pixelCount; i++) {
		const color = pixels[i];

		const r5 = (math.round(color.R * 255) >> 3) & 0x1f; // 3 bits
		const g6 = (math.round(color.G * 255) >> 2) & 0x3f; // 2 bits
		const b5 = (math.round(color.B * 255) >> 3) & 0x1f; // 3 bits

		const packed = (r5 << 11) | (g6 << 5) | b5;
		buffer.writeu16(output, i * 2, packed);
	}

	return output;
}

/** A pixel turned to exactly #8A8580 shows a cat instead, one time in catOdds */
const catOdds = 1000;
const catImage = "rbxassetid://72104882766716";
const isCatColor = (color: Color3) =>
	math.round(color.R * 255) === 0x8a && math.round(color.G * 255) === 0x85 && math.round(color.B * 255) === 0x80;

/** Writes an RRGGBB hex string per pixel, X first from the top left, into `pixels`; a chunk that is not hex is skipped */
function applyHex(pixels: Color3[], hex: string, size: number) {
	for (let i = 0; i < size * size; i++) {
		const packed = tonumber(hex.sub(i * 6 + 1, i * 6 + 6), 16);
		if (packed === undefined) continue;
		pixels[i] = Color3.fromRGB((packed >> 16) & 0xff, (packed >> 8) & 0xff, packed & 0xff);
	}
}

type LedDisplayModel = BlockModel & {
	readonly Screen: BasePart & {
		readonly SurfaceGui: SurfaceGui;
	};
};

/** Canvas units per pixel. */
const pixelScale = 16;
const maxSize = 16;

const updateType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<LedDisplayModel>(),
	baseColor: t.color,
	// 8 and 16 are the only two definitions; the step keeps everything between them out
	size: t.numberWithBounds(8, maxSize, 8),
	// the pixels that show the cat, picked by the sender, as the packed colors no longer tell its color from others
	cats: t.array(t.numberWithBounds(0, maxSize * maxSize - 1, 1)).orUndefined(),
	pixels: t.custom((value): value is buffer => typeIs(value, "buffer") && buffer.len(value) <= maxSize * maxSize * 2),
});
type UpdateData = t.Infer<typeof updateType>;

/** Built on each client that receives a payload, and rebuilt only when the size changes. */
type LedScreen = { readonly frames: Frame[]; readonly size: number; readonly cats: Set<number> };
const screens = new Map<LedDisplayModel, LedScreen>();

const buildScreen = (block: LedDisplayModel, size: number, baseColor: Color3) => {
	const gui = block.Screen.SurfaceGui;
	gui.CanvasSize = new Vector2(size * pixelScale, size * pixelScale);
	gui.MaxDistance = screenRange(block);
	for (const child of gui.GetChildren()) {
		child.Destroy();
	}

	const frames: Frame[] = [];
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const frame = new Instance("Frame");

			frame.BorderSizePixel = 0;
			frame.Active = false;
			frame.AutoLocalize = false;

			frame.Position = new UDim2(0, x * pixelScale, 0, y * pixelScale);
			frame.Size = new UDim2(0, pixelScale, 0, pixelScale);

			frame.BackgroundColor3 = baseColor;
			frame.Name = `x${x}y${y}`;
			frame.Parent = gui;

			frames[y * size + x] = frame;
		}
	}

	gui.Enabled = true;
	const screen: LedScreen = { frames, size, cats: new Set() };
	screens.set(block, screen);
	block.Destroying.Connect(() => screens.delete(block));

	return screen;
};

const update = ({ block, baseColor, size, pixels, cats }: UpdateData) => {
	// The one constraint the validator cannot express, since it spans two fields.
	if (buffer.len(pixels) !== size * size * 2) return;

	let screen = screens.get(block);
	if (!screen || screen.size !== size) {
		screen = buildScreen(block, size, baseColor);
	}

	const frames = screen.frames;
	for (let i = 0; i < frames.size(); i++) {
		const packed = buffer.readu16(pixels, i * 2);
		const color = Color3.fromRGB(
			math.floor((((packed >> 11) & 0x1f) * 255) / 31),
			math.floor((((packed >> 5) & 0x3f) * 255) / 63),
			math.floor(((packed & 0x1f) * 255) / 31),
		);

		if (frames[i].BackgroundColor3 !== color) {
			frames[i].BackgroundColor3 = color;
		}
	}

	for (const index of screen.cats) {
		if (cats?.includes(index)) continue;
		frames[index].ClearAllChildren();
		screen.cats.delete(index);
	}
	for (const index of cats ?? []) {
		if (screen.cats.has(index) || !frames[index]) continue;
		Element.create("ImageLabel", {
			Image: catImage,
			ScaleType: Enum.ScaleType.Crop,
			BorderSizePixel: 0,
			Size: UDim2.fromScale(1, 1),
			Parent: frames[index],
		});
		screen.cats.add(index);
	}
};

const events = {
	update: new BlockSynchronizer("leddisplay_update", updateType, update),
} as const;
export { events as ledDisplayEvents };

abstract class LedDisplayBlockLogic extends InstanceBlockLogic<LedDisplayDefinition, LedDisplayModel> {
	constructor(definition: LedDisplayDefinition, block: InstanceBlockLogicArgs, size: number) {
		super(definition, block);

		const suspendInputCache = this.initializeInputCache("suspendDraw");
		const baseColor = this.definition.input.color.types.color.config;

		// Temporary local buffer
		const renderBuffer = table.create(size * size, baseColor);
		let syncPending = false;
		let suspended = false;
		/** Pixels drawn since the screen last showed the buffer */
		const unsent = new Set<number>();
		const cats = new Set<number>();
		const rollCat = (index: number, before: Color3) => {
			const color = renderBuffer[index];
			if (color === before) return;

			cats.delete(index);
			if (isCatColor(color) && math.random(1, catOdds) === 1) cats.add(index);
		};

		// Always the whole state: a synchronizer keeps one payload per block and replays that to joining
		// players, so a send carrying only the pixels would leave them without a size to build a screen from.
		const send = (pixels: Color3[]) =>
			events.update.send({
				block: this.instance,
				baseColor,
				size,
				pixels: colorsToPackedBuffer(pixels),
				cats: pixels === renderBuffer && !cats.isEmpty() ? [...cats] : undefined,
			});
		const sendAll = () => {
			syncPending = false;
			unsent.clear();
			send(renderBuffer);
		};
		// The first payload is what builds the screen, so there is no separate prepare step to order against.
		this.onEnable(sendAll);

		this.event.subscribe(RunService.PostSimulation, () => {
			if (!syncPending) return;
			if (suspendInputCache.tryGet() ?? false) return;

			sendAll();
		});

		this.onk(["posx", "posy", "color", "update"], ({ posx, posy, color, update }) => {
			if (!update) return;

			if (typeIs(color, "Vector3")) {
				color = Color3.fromRGB(color.X, color.Y, color.Z);
			}

			const index = math.floor(posx + posy * size);
			if (!(index >= 0 && index < size * size)) {
				this.disableAndBurn();
				return;
			}

			const before = renderBuffer[index];
			renderBuffer[index] = color;
			rollCat(index, before);
			unsent.add(index);
			syncPending = true;
		});
		// hex overrides posX and posY
		this.onk(["hex", "update"], ({ hex, update }) => {
			if (!update) return;
			// unwired hex shouldn't override posX, posY
			if (!(this.input.hex instanceof BlockBackedInputLogicValueStorage)) return;
			if (hex.size() !== size * size * 6) return;

			const before = table.clone(renderBuffer);
			applyHex(renderBuffer, hex, size);
			for (let i = 0; i < size * size; i++) {
				rollCat(i, before[i]);
				unsent.add(i);
			}
			syncPending = true;
		});

		// before suspendDraw, so a reset in the tick drawing resumes keeps what was held back
		this.onk(["reset"], ({ reset }) => {
			if (!reset) return;

			if (!suspended) {
				for (let i = 0; i < size * size; i++) renderBuffer[i] = baseColor;
				cats.clear();
				sendAll();
				return;
			}

			for (let i = 0; i < size * size; i++) {
				if (unsent.has(i)) continue;
				renderBuffer[i] = baseColor;
				cats.delete(i);
			}
			send(table.create(size * size, baseColor));
		});

		this.onk(["suspendDraw"], ({ suspendDraw }) => {
			suspended = suspendDraw;
			if (suspended) return;
			if (!syncPending) return;

			sendAll();
		});
	}
}

class LedLogic8 extends LedDisplayBlockLogic {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition8, block, 8);
	}
}

class LedLogic16 extends LedDisplayBlockLogic {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition16, block, 16);
	}
}

const ledDisplayPage = (size: number) =>
	BlockCreation.page((article) => {
		article.addPage("Drawing pixels");
		article.addHeader("One pixel at a time");
		article.addBody(
			`The display has ${size} by ${size} pixels. <b>Position X</b> and <b>Position Y</b> pick one, from 0 to ${size - 1}. X 0 is the left column and Y 0 is the top row of the picture.`,
		);
		article.addBody(
			"While <b>Update</b> is true, the pixel at X and Y takes <b>Color</b> whenever X, Y, <b>Color</b> or <b>Update</b> changes. <b>Color</b> can be a color, or a vector with red, green and blue from 0 to 255.",
		);
		article.addBody(
			`A position outside 0 to ${size - 1} is moved to the nearest edge. Every input is set through a wire.`,
		);

		article.addPage("Drawing it all at once");
		article.addHeader("Hex String, Suspend drawing and Reset");
		article.addBody(
			`While <b>Update</b> is true, a wired <b>Hex String</b> sets every pixel at once. It needs exactly ${size * size * 6} characters: 6 hex digits (RRGGBB) per pixel, row by row from the top left.`,
		);
		article.addBody(
			"While <b>Suspend drawing</b> is true, changes are held back. They are shown all at once when it turns false, even if <b>Reset</b> wiped the screen before that. When <b>Reset</b> turns true, every pixel on the screen turns black.",
		);
		article.addBody(
			"Other players see the display too, unless they set <b>Displays</b> to None in their settings. Colors are shown slightly less precisely than you set them.",
		);
	});
const ledDisplayPonder = (id: BlockId, title: string, size: number) =>
	BlockCreation.ponder((p) => {
		const baseColor = (size === 8 ? definition8 : definition16).input.color.types.color.config;
		const pixels: Color3[] = [];
		/** Shows `pixels` on the display through the same payload the logic sends */
		const draw = (s: PonderScope) =>
			update({
				block: s.model<LedDisplayModel>("display"),
				baseColor,
				size,
				pixels: colorsToPackedBuffer(pixels),
				cats: undefined,
			});
		const fill = (color: Color3) => {
			for (let i = 0; i < size * size; i++) pixels[i] = color;
		};

		// both diagonals, one pixel at a time
		const path: Vector2[] = [];
		for (let i = 0; i < size; i++) path.push(new Vector2(i, i));
		for (let i = 0; i < size; i++) path.push(new Vector2(size - 1 - i, i));
		const drawSeconds = 5;

		// a gradient, with the first pixel white so its six digits, FFFFFF, are easy to find on the display
		let hex = "";
		for (let y = 0; y < size; y++) {
			for (let x = 0; x < size; x++) {
				const r = math.floor((x * 255) / (size - 1));
				const g = math.floor((y * 255) / (size - 1));
				hex += x === 0 && y === 0 ? "FFFFFF" : string.format("%02X%02X%02X", r, g, 128);
			}
		}

		/** The Hex String laid out as the display's pixels, each cell its six digits on its own color */
		const hexMatrix = (s: PonderScope) => {
			const cell = size === 8 ? new Vector2(76, 30) : new Vector2(46, 19);
			const frame = Element.create("Frame", {
				AnchorPoint: new Vector2(1, 0.5),
				Position: new UDim2(1, -32, 0.5, 0),
				AutomaticSize: Enum.AutomaticSize.XY,
				BackgroundColor3: Color3.fromRGB(20, 20, 24),
				BackgroundTransparency: 0.15,
				Parent: s.ponder.instance.Overlay,
			});
			s.step.onDestroy(() => frame.Destroy());
			Element.create("UIPadding", {
				PaddingTop: new UDim(0, 8),
				PaddingBottom: new UDim(0, 8),
				PaddingLeft: new UDim(0, 8),
				PaddingRight: new UDim(0, 8),
				Parent: frame,
			});
			Element.create("UIListLayout", {
				Padding: new UDim(0, 6),
				SortOrder: Enum.SortOrder.LayoutOrder,
				Parent: frame,
			});
			Element.create("TextLabel", {
				AutomaticSize: Enum.AutomaticSize.XY,
				BackgroundTransparency: 1,
				Font: Enum.Font.Code,
				TextSize: 18,
				TextColor3: Color3.fromRGB(230, 230, 230),
				RichText: true,
				Text: `Hex String, ${hex.size()} characters. The first 6, <font color="#FFD84A"><b>${hex.sub(1, 6)}</b></font>, are pixel X 0, Y 0`,
				LayoutOrder: 0,
				Parent: frame,
			});

			const grid = Element.create("Frame", {
				Size: UDim2.fromOffset(size * (cell.X + 2), size * (cell.Y + 2)),
				BackgroundTransparency: 1,
				LayoutOrder: 1,
				Parent: frame,
			});
			Element.create("UIGridLayout", {
				CellSize: UDim2.fromOffset(cell.X, cell.Y),
				CellPadding: UDim2.fromOffset(2, 2),
				SortOrder: Enum.SortOrder.LayoutOrder,
				Parent: grid,
			});
			for (let i = 0; i < size * size; i++) {
				const digits = hex.sub(i * 6 + 1, i * 6 + 6);
				const color = Color3.fromHex(digits);
				const label = Element.create("TextLabel", {
					BackgroundColor3: color,
					BorderSizePixel: 0,
					Font: Enum.Font.Code,
					TextSize: size === 8 ? 17 : 12,
					TextColor3:
						color.R * 0.3 + color.G * 0.6 + color.B * 0.1 > 0.5 ? new Color3(0, 0, 0) : new Color3(1, 1, 1),
					Text: digits,
					LayoutOrder: i,
					Parent: grid,
				});
				if (i === 0)
					Element.create("UIStroke", { Color: Color3.fromRGB(255, 216, 74), Thickness: 2, Parent: label });
			}
		};

		p.setTitle(title, "Drawing pixels")
			.step(4, (s) => {
				s.placeBlock("display", id, CFrame.identity).highlightBlock(
					"display",
					`The ${title} has ${size} by ${size} pixels, all black at first`,
				);
				fill(baseColor);
				draw(s);
			})
			.step(4, (s) =>
				s
					.createMarker("x", "display", "input", "posx")
					.createMarker("y", "display", "input", "posy")
					.createMarker("color", "display", "input", "color")
					.createMarker("update", "display", "input", "update")
					.text("Every input is set through a wire"),
			)
			.step(drawSeconds + 2, (s) => {
				s.text(
					"While Update is true, the pixel at Position X and Y takes Color. X 0 is the left column, Y 0 the top row",
				);
				let elapsed = 0;
				let drawn = 0;
				let last: Vector2 | undefined;
				let lastColor = baseColor;
				s.readout("Position X", () => (last ? tostring(last.X) : "-"), true)
					.readout("Position Y", () => (last ? tostring(last.Y) : "-"), true)
					.readout(
						"Color",
						() => {
							const hexColor = lastColor.ToHex().upper();
							return `<font color="#${hexColor}">■</font> #${hexColor}`;
						},
						true,
					)
					.readout("Update", () => "true", true);
				s.loop((dt) => {
					elapsed += dt;
					const count = math.min(math.floor((elapsed / drawSeconds) * path.size()), path.size());
					if (count === drawn) return;

					for (let i = drawn; i < count; i++) {
						const at = path[i];
						last = at;
						lastColor = Color3.fromHSV(i / path.size(), 1, 1);
						pixels[at.X + at.Y * size] = lastColor;
					}
					drawn = count;
					draw(s);
				});
			})
			.step(10, (s) => {
				applyHex(pixels, hex, size);
				draw(s);
				hexMatrix(s);
				s.text(
					`A wired Hex String sets every pixel at once: 6 hex digits (RRGGBB) per pixel, row by row from the top left`,
					new Vector2(0.5, 0.12),
				);
			})
			.step(4, (s) => {
				fill(baseColor);
				draw(s);
				s.readout("Reset", () => "true", true).text("When Reset turns true, every pixel resets to #000000");
			});
	});

const ledDisplay8Page = ledDisplayPage(8);
const ledDisplay16Page = ledDisplayPage(16);

const list: BlockBuildersWithoutIdAndDefaults = {
	leddisplay: {
		displayName: "Display",
		description: "Simple 8x8 pixel display. Wonder what can you do with it..",
		page: ledDisplay8Page,
		ponder: ledDisplayPonder("leddisplay", "Display", 8),
		limitFamily: "display",
		cost: 4,
		logic: { definition: definition8, ctor: LedLogic8, events } as BlockLogicInfo,
	},
	leddisplay16: {
		displayName: "Display16",
		description: "A 16x16 pixel display, with big screen comes great lagginess.",
		page: ledDisplay16Page,
		ponder: ledDisplayPonder("leddisplay16", "Display16", 16),
		limitFamily: "display",
		cost: 4,
		logic: { definition: definition16, ctor: LedLogic16, events } as BlockLogicInfo,
	},
};
export const LedDisplayBlocks = BlockCreation.arrayFromObject(list);

type LedDisplays = typeof LedLogic8 | typeof LedLogic16;
export type { LedDisplays as LedDisplayBlockLogic };
