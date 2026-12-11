import { Colors } from "engine/shared/Colors";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { inferEnumLogicType } from "shared/blockLogic/BlockLogicTypes";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { ConfigSequences } from "shared/blockLogic/ConfigSequences";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { PublicEffects } from "shared/blocks/PublicEffects";
import { AssetUtils } from "shared/utils/AssetUtils";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: [
		"enabled",
		"size",
		"length",
		"transparency",
		"lightEmission",
		"color",
		"lifetime",
		"texture",
		"textureMode",
	],
	input: {
		enabled: {
			displayName: "Enabled",
			types: {
				bool: {
					config: true,
				},
			},
		},
		size: {
			displayName: "Size",
			types: {
				number: {
					config: 1,
					clamp: {
						min: 0,
						max: 10,
						showAsSlider: true,
					},
				},
			},
		},
		length: {
			displayName: "Length",
			types: {
				number: {
					config: 1,
					clamp: {
						min: 0,
						max: 10,
						showAsSlider: true,
					},
				},
			},
		},
		transparency: {
			displayName: "Transparency",
			types: {
				number: {
					config: 0,
					clamp: {
						min: 0,
						max: 1,
						showAsSlider: true,
					},
					sequence: "curve",
				},
			},
		},
		lightEmission: {
			displayName: "Light Emission",
			types: {
				number: {
					config: 0,
					clamp: {
						min: 0,
						max: 1,
						showAsSlider: true,
					},
				},
			},
		},
		color: {
			displayName: "Color",
			types: { color: { config: Colors.white, sequence: "curve" } },
		},
		lifetime: {
			displayName: "Lifetime",
			types: {
				number: {
					config: 5,
					clamp: {
						min: 0,
						max: 20,
						showAsSlider: true,
					},
				},
			},
		},
		texture: {
			displayName: "Texture",
			types: {
				string: {
					config: "6586510550",
				},
			},
			connectorHidden: true,
		},
		textureMode: {
			displayName: "Texture Mode",
			types: {
				// inferred so the input narrows to its own element keys, which is what the payload and the
				// lookup below both expect
				enum: inferEnumLogicType({
					config: "static",
					elementOrder: ["static", "stretch", "wrap"],
					elements: {
						static: {
							displayName: "Static",
							tooltip: "Texture length times beam width in size, relative velocity to world is zero",
						},
						stretch: { displayName: "Stretch", tooltip: "Stretches across the entire length of the trail" },
						wrap: {
							displayName: "Wrap",
							tooltip: "Same as static but relative velocity to block is zero",
						},
					},
				}),
			},
			connectorHidden: true,
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type TracerBlockModel = BlockModel & {
	readonly Emitter: UnionOperation & {
		readonly Trail: Trail;
		readonly Attachment0: Attachment;
		readonly Attachment1: Attachment;
	};
};

/** Attachment offset baked into the model, hoisted so it is not rebuilt on every update. */
const baseCFrame = new CFrame(0.125, 0, 0);

const updateDataType = t.intersection(
	t.interface({
		block: t.instance("Model").nominal("blockModel").as<TracerBlockModel>(),
		enabled: t.boolean,
		size: t.numberWithBounds(0, 10),
		length: t.numberWithBounds(0, 10),
		transparency: ConfigSequences.tNumber(0, 1),
		lightEmission: t.numberWithBounds(0, 1),
		lifetime: t.numberWithBounds(0, 20),
		color: ConfigSequences.tColor,
		textureMode: t.union(
			t.const("static"), //
			t.const("stretch"),
			t.const("wrap"),
		),
	}),
	t.partial({ texture: AssetUtils.tId }),
);
type UpdateData = t.Infer<typeof updateDataType>;

// fixme: a live client received an update for a tracer with no Emitter (v878 error log); which path removes it is unknown
const emitterOf = (block: TracerBlockModel) =>
	block.FindFirstChild("Emitter") as TracerBlockModel["Emitter"] | undefined;

const received = new Set<TracerBlockModel>();
PublicEffects.register("publicTracers", (shouldStop) => {
	for (const block of received) {
		if (!shouldStop(block)) continue;

		const emitter = emitterOf(block);
		if (!emitter) continue;
		emitter.Trail.Enabled = false;
		emitter.Trail.Clear();
	}
});

const update = ({
	block,
	enabled,
	size,
	length,
	transparency,
	lightEmission,
	color,
	lifetime,
	texture,
	textureMode,
}: UpdateData) => {
	if (!PublicEffects.isShown("publicTracers", block)) return;
	const emitter = emitterOf(block);
	if (!emitter) return;
	if (!received.has(block)) {
		received.add(block);
		block.Destroying.Connect(() => received.delete(block));
	}

	const trail = emitter.Trail;
	trail.Enabled = enabled;
	// a single value keeps the original fade to fully transparent; a configured sequence is used as drawn
	trail.Transparency = typeIs(transparency, "number") ? new NumberSequence(transparency, 1) : transparency;
	trail.LightEmission = lightEmission;
	trail.Color = ConfigSequences.toColorSequence(color);
	trail.Lifetime = lifetime;
	trail.Texture = texture !== undefined ? AssetUtils.uri(texture) : "";
	trail.TextureMode = Logic.textureModeLookup[textureMode];

	const attach0 = emitter.Attachment0;
	const attach1 = emitter.Attachment1;
	attach0.CFrame = baseCFrame.mul(new CFrame(0, 0, size / 2));
	attach1.CFrame = baseCFrame.mul(new CFrame(0, 0, -size / 2));
	trail.TextureLength = length;
};

export type TracerBlockLogic = typeof Logic;
export class Logic extends InstanceBlockLogic<typeof definition, TracerBlockModel> {
	// lookup record because roblox method suck
	// keyed on the payload's own union, so adding a mode to the input without adding it here will not compile
	static textureModeLookup: Record<UpdateData["textureMode"], Enum.TextureMode> = {
		static: Enum.TextureMode.Static,
		stretch: Enum.TextureMode.Stretch,
		wrap: Enum.TextureMode.Wrap,
	};

	static readonly events = {
		update: new BlockSynchronizer<UpdateData>("tracer_update", updateDataType, update),
	} as const;

	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const textureCache = this.initializeConfigCache("texture");
		const textureModeCache = this.initializeConfigCache("textureMode");

		let lastSent: UpdateData | undefined;
		this.onk(
			["enabled", "size", "length", "transparency", "lightEmission", "color", "lifetime"],
			({ enabled, size, length, transparency, lightEmission, color, lifetime }) => {
				lastSent = {
					block: this.instance,
					enabled,
					size,
					length,
					transparency,
					lightEmission,
					color,
					lifetime,
					texture: AssetUtils.idOf(textureCache.get()),
					textureMode: textureModeCache.get() as UpdateData["textureMode"],
				};
				Logic.events.update.sendOrBurn(lastSent, this);
			},
		);
		this.onDisable(() => {
			if (this.isDestroying()) return;
			if (!lastSent) return;

			// Only Enabled goes off: emission stops, and the drawn segments expire over their own
			// Lifetime instead of being wiped by a zeroed reset.
			Logic.events.update.sendOrBurn({ ...lastSent, enabled: false }, this);
		});
	}
}

export const TracerBlock = {
	...BlockCreation.defaults,
	id: "tracerblock",
	displayName: "Tracer",
	description: "Creates a trail with an optional texture",
	limit: 200,
	search: { partialAliases: ["oreo", "trail"], aliases: ["visualize", "follow"] },
	logic: { definition, ctor: Logic, events: Logic.events },
} as const satisfies BlockBuilder;
