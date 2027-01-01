import { RunService } from "@rbxts/services";
import { Colors } from "engine/shared/Colors";
import { Element } from "engine/shared/Element";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { inferEnumLogicType } from "shared/blockLogic/BlockLogicTypes";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuildersWithoutIdAndDefaults, BlockLogicInfo } from "shared/blocks/Block";

const lampMaxRange = 60;
/** Roblox clamps a light's Range to 120 */
const spotlightMaxRange = 120;

const lampDefinitionFor = (maxRange: number) =>
	({
		input: {
			enabled: {
				displayName: "Enabled",
				tooltip: "Turns this lamp on/off",
				types: BlockConfigDefinitions.bool,
			},
			brightnessAffectsColor: {
				displayName: "Brightness affects color",
				tooltip: "Enable to make brightness affect the color of the block",
				types: {
					bool: {
						config: false,
					},
				},
			},
			brightness: {
				displayName: "Brightness",
				tooltip: "How bright the light is",
				types: {
					number: {
						clamp: {
							showAsSlider: true,
							min: 0,
							max: 100,
						},
						config: 20,
					},
				},
			},
			color: {
				displayName: "Color",
				tooltip: "The color of the light and the block",
				types: {
					color: {
						config: Colors.white,
					},
				},
			},
			lightRange: {
				displayName: "Range",
				tooltip: `How far the light reaches. 100 lights up to ${maxRange} studs away`,
				types: {
					number: {
						clamp: {
							showAsSlider: true,
							min: 0,
							max: 100,
						},
						config: 20,
					},
				},
			},
			colorMixing: {
				displayName: "Color Priority",
				tooltip: "Method of determining the resulting color of this lamp",
				types: {
					enum: inferEnumLogicType({
						config: "paint",
						elementOrder: ["config", "paint", "mixed", "mul"],
						elements: {
							config: { displayName: "Config", tooltip: "Prioritize configured color over paint color" },
							paint: { displayName: "Paint", tooltip: "Prioritize paint color over configured color" },
							mixed: { displayName: "Mixed", tooltip: "Mix configured and paint colors evenly" },
							mul: { displayName: "Multiplication", tooltip: "Multiply configured and paint colors" },
						},
					}),
				},
				connectorHidden: true,
			},
		},
		output: {},
	}) satisfies BlockLogicFullBothDefinitions;
type LampDefinition = ReturnType<typeof lampDefinitionFor>;
const definition = lampDefinitionFor(lampMaxRange);
const spotlightBase = lampDefinitionFor(spotlightMaxRange);
// off by default, so a Spotlight saved before it could be bound still only follows its config and wires
const spotlightDefinition = {
	...spotlightBase,
	input: {
		...spotlightBase.input,
		enabled: {
			...spotlightBase.input.enabled,
			types: {
				bool: {
					config: false as boolean,
					control: {
						config: { enabled: false, key: "L", reversed: false, switch: true },
						canBeReversed: true,
						canBeSwitch: true,
					},
				},
			},
		},
	},
} satisfies BlockLogicFullBothDefinitions;
export { definition as lampDefinition };

export const colorFunctions: Record<
	keyof (typeof definition)["input"]["colorMixing"]["types"]["enum"]["elements"],
	(configColor: Color3, blockColor: Color3) => Color3
> = {
	config: (configColor, _) => configColor,
	paint: (_, blockColor) => blockColor,
	mixed: (configColor, blockColor) => configColor.Lerp(blockColor, 0.5),
	mul: (configColor, blockColor) =>
		new Color3(configColor.R * blockColor.R, configColor.G * blockColor.G, configColor.B * blockColor.B),
};

type LampBlock = BlockModel & {
	GlowingPart: BasePart & {
		Light: Light;
	};
};

/** The lights of lamps this client shows as on; the Photocell adds their light to what it sees */
export const litLamps = new Set<PointLight | SpotLight>();
/** The lights already set to leave {@link litLamps} when destroyed */
const watchedLights = new Set<PointLight | SpotLight>();

// tuned at midnight in a playtest: full Brightness reads as haze over the lit ground, not as a solid wedge
export const beamFade = new NumberSequence(0.75, 1);
export const beamBrightness = 1 / 20;

// fixme: should be a Studio asset
const beamOf = (part: BasePart): Beam => {
	const existing = part.FindFirstChild("Beam") as Beam | undefined;
	if (existing) return existing;

	const from = Element.create("Attachment", { Name: "BeamFrom", Parent: part });
	const to = Element.create("Attachment", { Name: "BeamTo", Parent: part });
	return Element.create("Beam", {
		Name: "Beam",
		Attachment0: from,
		Attachment1: to,
		Segments: 1,
		Width0: part.Size.X,
		LightEmission: 1,
		LightInfluence: 0,
		Transparency: beamFade,
		Parent: part,
	});
};

/** Lit beams, to the level direction their attachments were last turned to */
const levelBeams = new Map<Beam, Vector3>();
let leveling: RBXScriptConnection | undefined;

// a beam spreads its width along its attachments' Y axis (measured in Studio), so that axis is kept level and across the beam
const levelAll = () => {
	for (const [beam, last] of levelBeams) {
		const part = beam.Parent as BasePart | undefined;
		const from = beam.Attachment0;
		const to = beam.Attachment1;
		if (!part || !from || !to) {
			stopLeveling(beam);
			continue;
		}

		const across = Vector3.zAxis.Cross(part.CFrame.VectorToObjectSpace(Vector3.yAxis));
		if (across.Magnitude < 1e-3) continue;

		const level = across.Unit;
		if (level === last) continue;

		levelBeams.set(beam, level);
		const right = level.Cross(Vector3.zAxis);
		from.CFrame = CFrame.fromMatrix(from.Position, right, level);
		to.CFrame = CFrame.fromMatrix(to.Position, right, level);
	}
};
const startLeveling = (beam: Beam) => {
	if (!levelBeams.has(beam)) levelBeams.set(beam, Vector3.zero);
	leveling ??= RunService.PreRender.Connect(levelAll);
};
const stopLeveling = (beam: Beam) => {
	levelBeams.delete(beam);
	if (levelBeams.size() !== 0) return;

	leveling?.Disconnect();
	leveling = undefined;
};

/** Draws a lit SpotLight's cone as far as its Range, as wide as its Angle; the light shines from the part's Back face */
const showBeam = (part: BasePart, light: SpotLight, color: Color3, brightness: number, range: number) => {
	const beam = beamOf(part);
	beam.Attachment1!.Position = new Vector3(0, 0, range);
	// Angle is the whole cone: 180 lights a half sphere (Creator Docs, Light sources)
	beam.Width1 = 2 * range * math.tan(math.rad(light.Angle / 2));
	beam.Color = new ColorSequence(color);
	beam.Brightness = brightness * beamBrightness;
	beam.Enabled = true;
	startLeveling(beam);
};

const update = ({ block, state, color, material, brightness, range, brightnessAffectsColor }: UpdateData) => {
	const part = block.FindFirstChild("GlowingPart") as typeof block.GlowingPart;
	if (!part) return;

	const light = part.FindFirstChild("Light") as PointLight | SpotLight | undefined;
	if (!light) return;

	if (state) {
		if (!watchedLights.has(light)) {
			watchedLights.add(light);
			light.Destroying.Once(() => {
				watchedLights.delete(light);
				litLamps.delete(light);
			});
		}
		litLamps.add(light);
		let commonColor = color;
		if (brightnessAffectsColor)
			commonColor = Colors.black.Lerp(commonColor, math.clamp(brightness / 20 + 0.2, 0, 1));

		light.Range = range;
		part.Color = commonColor;
		light.Color = commonColor;
		part.Material = material;
		light.Brightness = brightness * 10;
		if (light.IsA("SpotLight")) showBeam(part, light, commonColor, brightness, range);
		return;
	}

	const beam = part.FindFirstChild("Beam") as Beam | undefined;
	if (beam) {
		beam.Enabled = false;
		stopLeveling(beam);
	}
	litLamps.delete(light);
	part.Color = color;
	part.Material = material;
	light.Brightness = 0;
};

const updateEventType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<LampBlock>(),
	state: t.boolean,
	color: t.color,
	material: t.material,
	brightness: t.numberWithBounds(0, 100),
	range: t.numberWithBounds(0, spotlightMaxRange),
	brightnessAffectsColor: t.boolean,
});
type UpdateData = t.Infer<typeof updateEventType>;

const events = {
	update: new BlockSynchronizer("b_lamp_update", updateEventType, update),
} as const;

export type { Logic as LampBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, LampBlock> {
	constructor(definition: LampDefinition, maxRange: number, args: InstanceBlockLogicArgs) {
		super(definition, args);

		const blockColor = BlockManager.manager.color.get(args.instance).color;
		const initialColor = this.instance.GlowingPart.Color;
		const initialMaterial = this.instance.GlowingPart.Material;

		let mix: (typeof colorFunctions)[keyof typeof colorFunctions] | undefined;
		this.onkFirstInputs(["colorMixing"], ({ colorMixing }) => (mix = colorFunctions[colorMixing]));
		const keys = ["enabled", "brightness", "lightRange", "color", "brightnessAffectsColor"] as const;
		this.onk(keys, ({ enabled, brightness, lightRange, color, brightnessAffectsColor }) => {
			if (!mix) return;
			const finalColor = mix(color, blockColor);

			events.update.sendOrBurn(
				{
					block: this.instance,
					state: enabled,
					color: enabled ? finalColor : initialColor,
					material: enabled ? Enum.Material.Neon : initialMaterial,
					brightness: brightness * 0.2, // a.k.a. / 100 * 40 and 30% off
					range: (lightRange / 100) * maxRange,
					brightnessAffectsColor,
				},
				this,
			);
		});
	}
}

const lampPage = (maxRange: number) =>
	BlockCreation.page(
		(article) => {
			article.addPage("Light");
			{
				article.addHeader("Turning it on");
				article.addBody(
					"<b>Enabled</b> turns the lamp on. When it is on, the lamp glows and lights up what is around it. When it is off, it looks as it did when built.",
				);
				article.addBody(
					`<b>Brightness</b> sets how bright the light is. <b>Range</b> sets how far it reaches: 100 lights up to ${maxRange} studs away.`,
				);
			}
			article.addPage("Color");
			{
				article.addHeader("Color Priority");
				article.addBody(
					"<b>Color Priority</b> picks the lamp's color when it is on. <b>Config</b> uses <b>Color</b>. <b>Paint</b> uses the color the lamp is painted. <b>Mixed</b> blends the two evenly. <b>Multiplication</b> multiplies them channel by channel, so white keeps the other color.",
				);
				article.addBody(
					"With <b>Brightness affects color</b> on, a lower <b>Brightness</b> also makes the color darker. It goes from full color at 80 down to a fifth of it at 0.",
				);
			}
		},
		{ family: "Lamps" },
	);

//
const search = { aliases: ["moth"], partialAliases: ["light", "glow"] };
const lampLogic = (definition: LampDefinition, maxRange: number): BlockLogicInfo => ({
	definition,
	ctor: class extends Logic {
		constructor(args: InstanceBlockLogicArgs) {
			super(definition, maxRange, args);
		}
	},
	events,
});
const page = lampPage(lampMaxRange);
const logic = lampLogic(definition, lampMaxRange);
const list: BlockBuildersWithoutIdAndDefaults = {
	lamp: {
		displayName: "Lamp",
		description: "A simple lamp. Turns on and off, or doesn't.",
		weldRegionsSource: BlockCreation.WeldRegions.fAutomatic("cube"),
		limitFamily: "lamp",
		page,
		logic,
		search,
	},
	smalllamp: {
		displayName: "Small Lamp",
		description: "A simple lamp but even simpler!",
		weldRegionsSource: BlockCreation.WeldRegions.fAutomatic("cube"),
		limitFamily: "lamp",
		page,
		logic,
		search,
	},
	cylinderlamp: {
		displayName: "Cylinder Lamp",
		description: "Uranium.",
		limitFamily: "lamp",
		page,
		logic,
		search,
	},
	hollowcylinderlamp: {
		displayName: "Hollow Cylinder Lamp",
		description: "Nighty night.",
		limitFamily: "lamp",
		page,
		logic,
		search,
	},
	balllamp: {
		displayName: "Ball Lamp",
		description: "Glowy ball",
		limitFamily: "lamp",
		page,
		logic,
		search,
	},
	halfballlamp: {
		displayName: "Half Ball Lamp",
		description: "Glowy ball, but cut in half.",
		limitFamily: "lamp",
		page,
		logic,
		search,
	},
	spotlight: {
		displayName: "Spotlight",
		description: "Directional lamp.",
		limitFamily: "lamp",
		page: lampPage(spotlightMaxRange),
		logic: lampLogic(spotlightDefinition, spotlightMaxRange),
		search,
	},
};
export const LampBlocks = BlockCreation.arrayFromObject(list);
