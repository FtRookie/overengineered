import { AssetService, RunService } from "@rbxts/services";
import { Element } from "engine/shared/Element";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const resolutions = { r64: 64, r128: 128, r256: 256 } as const;

const definition = {
	inputOrder: ["resolution", "posx", "posy", "color", "update", "reset"],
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
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type CustomDisplayModel = BlockModel & {
	Screen: BasePart;
};

/** Opaque black RGBA */
const blank = (size: number): buffer => {
	const pixels = buffer.create(size * size * 4);
	for (let i = 3; i < size * size * 4; i += 4) buffer.writeu8(pixels, i, 255);

	return pixels;
};

export type { Logic as CustomDisplayBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, CustomDisplayModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		if (!RunService.IsClient()) return;

		let released = false;
		let image: EditableImage | undefined;
		let decal: Decal | undefined;
		let size = 0;
		const pixel = buffer.create(4);
		buffer.writeu8(pixel, 3, 255);
		const release = () => {
			released = true;
			decal?.Destroy();
			image?.Destroy();
			decal = undefined;
			image = undefined;
		};
		this.onDisable(release);
		this.onDestroy(release);

		this.onkFirstInputs(["resolution"], ({ resolution }) => {
			if (released) return;

			size = resolutions[resolution as keyof typeof resolutions] ?? resolutions.r256;
			// nil once the device's editable memory budget is spent (Creator Docs, AssetService.CreateEditableImage)
			image = AssetService.CreateEditableImage({ Size: new Vector2(size, size) }) as EditableImage | undefined;
			if (!image) return;

			image.WritePixelsBuffer(Vector2.zero, image.Size, blank(size));
			decal = Element.create("Decal", {
				Face: Enum.NormalId.Top,
				TextureContent: Content.fromObject(image),
				Parent: this.instance.Screen,
			});
			// in the Creator Docs, missing from @rbxts/types; the default bilinear filter blurs neighbouring pixels together
			(decal as Decal & { ResampleMode: Enum.ResamplerMode }).ResampleMode = Enum.ResamplerMode.Pixelated;
		});

		this.onk(["posx", "posy", "color", "update"], ({ posx, posy, color, update }) => {
			if (!update || !image) return;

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
			image.WritePixelsBuffer(new Vector2(x, y), Vector2.one, pixel);
		});

		this.onk(["reset"], ({ reset }) => {
			if (!reset || !image) return;
			image.WritePixelsBuffer(Vector2.zero, image.Size, blank(size));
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
	article.addBody("When <b>Reset</b> turns true, every pixel turns black.");
	article.addBody("Only you see what the display shows.");
});

export const CustomDisplayBlock = {
	...BlockCreation.defaults,
	id: "customdisplay",
	displayName: "Custom Display",
	description: "A pixel display of 64, 128 or 256 pixels square",
	search: { partialAliases: ["screen", "pixel", "image"] },
	page,
	limitFamily: "display",
	cost: 64,

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
