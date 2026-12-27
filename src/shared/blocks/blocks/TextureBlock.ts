import { Colors } from "engine/shared/Colors";
import { Element } from "engine/shared/Element";
import { Instances } from "engine/shared/fixes/Instances";
import { Objects } from "engine/shared/fixes/Objects";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { AssetUtils } from "shared/utils/AssetUtils";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: ["assetid", "stretch", "transparency", "color", "singleFace"],
	input: {
		assetid: {
			displayName: "Texture ID",
			types: {
				string: { config: "8508980527", imageId: true },
				number: { config: 8508980527, imageId: true },
			},
		},
		stretch: {
			displayName: "Stretch",
			types: { bool: { config: true } },
		},
		transparency: {
			displayName: "Transparency",
			types: { number: { config: 0, clamp: { showAsSlider: true, min: 0, max: 1 } } },
		},
		color: {
			displayName: "Color",
			types: { color: { config: Colors.white } },
		},
		singleFace: {
			displayName: "Single face",
			types: { bool: { config: false } },
			connectorHidden: true,
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

const updateType = t.intersection(
	t.interface({
		block: t.instance("Model").as<BlockModel>(),
		stretch: t.boolean,
	}),
	t.partial({
		/** 0 when the entered id names no asset; absent leaves the texture as it is */
		assetId: t.union(AssetUtils.tId, t.const(0)),
		transparency: t.numberWithBounds(0, 1),
		color: t.color,
		singleFace: t.boolean,
	}),
);
type UpdateType = t.Infer<typeof updateType>;

const sentId = (value: string | number | undefined) =>
	value === undefined ? undefined : (AssetUtils.idOf(value) ?? 0);

const update = ({ block, stretch, assetId, transparency, color, singleFace }: UpdateType) => {
	const part = block.FindFirstChild("Part");
	if (!part) return;

	for (const child of part.GetChildren()) {
		if (!child.IsA(stretch ? "Texture" : "Decal")) continue;
		child.Destroy();
	}

	let cur: readonly (Texture | Decal)[] = part.GetChildren().filter((c) => c.IsA(stretch ? "Decal" : "Texture"));
	if ((singleFace === true && cur.size() !== 1) || (singleFace === false && cur.size() !== 6)) {
		for (const item of cur) {
			item.Destroy();
		}

		cur = Objects.empty;
	}

	if (cur.size() === 0) {
		const forAllFaces = <T>(func: (face: Enum.NormalId) => T): T[] =>
			singleFace
				? [func(Enum.NormalId.Front)]
				: [
						func(Enum.NormalId.Top),
						func(Enum.NormalId.Bottom),
						func(Enum.NormalId.Left),
						func(Enum.NormalId.Right),
						func(Enum.NormalId.Front),
						func(Enum.NormalId.Back),
					];

		if (stretch) {
			cur = forAllFaces((face) => Element.create("Decal", { Name: face.Name, Face: face, Parent: part }));
		} else {
			cur = forAllFaces((face) => Element.create("Texture", { Name: face.Name, Face: face, Parent: part }));
		}
	}

	type TextureDecal = Texture & Decal;
	for (const child of cur) {
		if (assetId !== undefined) {
			(child as TextureDecal).Texture = assetId === 0 ? "" : AssetUtils.uri(assetId);
		}
		if (transparency !== undefined) {
			(child as TextureDecal).Transparency = transparency;
		}
		if (color !== undefined) {
			(child as TextureDecal).Color3 = color;
		}
	}
};

const events = {
	update: new BlockSynchronizer("tb_update", updateType, update),
};

export type { Logic as TextureBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const stretchCache = this.initializeInputCache("stretch");
		const assetIdCache = this.initializeInputCache("assetid");
		const transparencyCache = this.initializeInputCache("transparency");
		const colorCache = this.initializeInputCache("color");
		const singleFaceCache = this.initializeConfigCache("singleFace");

		// BlockSynchronizer keeps only the last payload per block and replays it to joining players, so every
		// send has to carry the whole state or the missing fields come up as engine defaults on their client
		const sendAll = () =>
			events.update.send({
				block: block.instance,
				stretch: stretchCache.tryGet() ?? definition.input.stretch.types.bool.config,
				assetId: sentId(assetIdCache.tryGet()),
				transparency: transparencyCache.tryGet(),
				color: colorCache.tryGet(),
				singleFace: singleFaceCache.tryGet(),
			});

		this.onk(["stretch"], sendAll);
		this.onk(["assetid"], sendAll);
		this.onk(["transparency"], sendAll);
		this.onk(["color"], sendAll);
		this.onkFirstInputs(["singleFace"], sendAll);
	}
}

const immediate = BlockCreation.immediate(definition, (block: BlockModel, config) => {
	Instances.waitForChild(block, "Part");

	events.update.send({
		block,
		stretch: BlockCreation.defaultIfWiredUnset(config?.stretch, definition.input.stretch.types.bool.config),
		assetId: sentId(
			BlockCreation.defaultIfWiredUnset(config?.assetid, definition.input.assetid.types.string.config),
		),
		transparency: BlockCreation.defaultIfWiredUnset(
			config?.transparency,
			definition.input.transparency.types.number.config,
		),
		color: BlockCreation.defaultIfWiredUnset(config?.color, definition.input.color.types.color.config),
		singleFace: BlockCreation.defaultIfWiredUnset(
			config?.singleFace,
			definition.input.singleFace.types.bool.config,
		),
	});
});

export const TextureBlock = {
	...BlockCreation.defaults,
	id: "textureblock",
	displayName: "Texture Block",
	description: "Shows something appropriate",
	search: { partialAliases: ["decal"] },

	logic: { definition, ctor: Logic, events, immediate },
} as const satisfies BlockBuilder;
