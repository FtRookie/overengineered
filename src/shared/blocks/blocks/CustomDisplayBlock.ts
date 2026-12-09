import { AssetService, RunService } from "@rbxts/services";
import { Element } from "engine/shared/Element";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const resolutions = { r64: 64, r128: 128, r256: 256 } as const;

const definition = {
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
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type CustomDisplayModel = BlockModel & {
	Screen: BasePart;
};

/** RGBA, rows from the top: red grows to the right, green downward */
const gradient = (size: number): buffer => {
	const pixels = buffer.create(size * size * 4);
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const at = (y * size + x) * 4;
			buffer.writeu8(pixels, at, math.floor((x * 255) / (size - 1)));
			buffer.writeu8(pixels, at + 1, math.floor((y * 255) / (size - 1)));
			buffer.writeu8(pixels, at + 2, 128);
			buffer.writeu8(pixels, at + 3, 255);
		}
	}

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

			const size = resolutions[resolution as keyof typeof resolutions] ?? resolutions.r256;
			// nil once the device's editable memory budget is spent (Creator Docs, AssetService.CreateEditableImage)
			image = AssetService.CreateEditableImage({ Size: new Vector2(size, size) }) as EditableImage | undefined;
			if (!image) return;

			image.WritePixelsBuffer(Vector2.zero, image.Size, gradient(size));
			decal = Element.create("Decal", {
				Face: Enum.NormalId.Top,
				TextureContent: Content.fromObject(image),
				Parent: this.instance.Screen,
			});
		});
	}
}

export const CustomDisplayBlock = {
	...BlockCreation.defaults,
	id: "customdisplay",
	displayName: "Custom Display",
	description: "A pixel display of 64, 128 or 256 pixels square",
	search: { partialAliases: ["screen", "pixel", "image"] },

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
