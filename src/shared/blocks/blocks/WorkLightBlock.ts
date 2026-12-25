import { RunService } from "@rbxts/services";
import { Colors } from "engine/shared/Colors";
import { Element } from "engine/shared/Element";
import { Instances } from "engine/shared/fixes/Instances";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { lampDefinition, litLamps } from "shared/blocks/blocks/grouped/LampBlocks";
import { BlockManager } from "shared/building/BlockManager";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

/** Roblox clamps a light's Range to 120 */
const maxRange = 120;

const definition = {
	input: {
		...lampDefinition.input,
		lightRange: {
			...lampDefinition.input.lightRange,
			tooltip: `How far the light reaches. 100 lights up to ${maxRange} studs away`,
		},
		angle: {
			displayName: "Angle",
			tooltip: "How far the light tilts up from straight ahead, in degrees; 0 is level",
			types: {
				number: {
					clamp: { showAsSlider: true, min: -90, max: 90 },
					config: 0,
				},
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

const colorFunctions: Record<
	keyof (typeof definition)["input"]["colorMixing"]["types"]["enum"]["elements"],
	(configColor: Color3, blockColor: Color3) => Color3
> = {
	config: (configColor, _) => configColor,
	paint: (_, blockColor) => blockColor,
	mixed: (configColor, blockColor) => configColor.Lerp(blockColor, 0.5),
	mul: (configColor, blockColor) =>
		new Color3(configColor.R * blockColor.R, configColor.G * blockColor.G, configColor.B * blockColor.B),
};

type WorkLightBlock = BlockModel & {
	GlowingPart: BasePart & {
		LightAttachment: Attachment & {
			Light: SpotLight;
		};
	};
};

// tuned at midnight in a playtest: full Brightness reads as haze over the lit ground, not as a solid wedge
const beamFade = new NumberSequence(0.75, 1);
const beamBrightness = 1 / 20;

const beamOf = (part: BasePart, light: SpotLight): Beam => {
	const existing = part.FindFirstChild("Beam") as Beam | undefined;
	if (existing) return existing;

	light.Destroying.Once(() => litLamps.delete(light));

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

/** Lit beams, to the world's up in their part's space when their attachments were last turned; zero turns them again */
const levelBeams = new Map<Beam, Vector3>();
let leveling: RBXScriptConnection | undefined;

// a beam spreads its width along its attachments' Y axis (measured in Studio), so that axis is kept level and across the beam
const levelAll = () => {
	for (const [beam, last] of levelBeams) {
		const part = beam.Parent as BasePart | undefined;
		if (!part) {
			stopLeveling(beam);
			continue;
		}

		const up = part.CFrame.VectorToObjectSpace(Vector3.yAxis);
		if (up === last) continue;
		levelBeams.set(beam, up);

		const from = beam.Attachment0;
		const to = beam.Attachment1;
		if (!from || !to) {
			stopLeveling(beam);
			continue;
		}

		if (to.Position.Magnitude < 1e-3) continue;
		const along = to.Position.Unit;
		const across = along.Cross(up);
		if (across.Magnitude < 1e-3) continue;

		const level = across.Unit;
		const right = level.Cross(along);
		from.CFrame = CFrame.fromMatrix(from.Position, right, level);
		to.CFrame = CFrame.fromMatrix(to.Position, right, level);
	}
};
const startLeveling = (beam: Beam) => {
	levelBeams.set(beam, Vector3.zero);
	leveling ??= RunService.PreRender.Connect(levelAll);
};
const stopLeveling = (beam: Beam) => {
	levelBeams.delete(beam);
	if (levelBeams.size() !== 0) return;

	leveling?.Disconnect();
	leveling = undefined;
};

const update = ({ block, state, color, material, brightness, range, brightnessAffectsColor, angle }: UpdateData) => {
	const part = block.FindFirstChild("GlowingPart") as typeof block.GlowingPart | undefined;
	const holder = part?.FindFirstChild("LightAttachment") as typeof block.GlowingPart.LightAttachment | undefined;
	const light = holder?.FindFirstChild("Light") as SpotLight | undefined;
	if (!part || !holder || !light) return;

	holder.CFrame = CFrame.Angles(-math.rad(angle), 0, 0);

	if (state) {
		litLamps.add(light);
		let commonColor = color;
		if (brightnessAffectsColor)
			commonColor = Colors.black.Lerp(commonColor, math.clamp(brightness / 20 + 0.2, 0, 1));

		light.Range = range;
		part.Color = commonColor;
		light.Color = commonColor;
		part.Material = material;
		light.Brightness = brightness * 10;

		// the cone runs along the light's face, turned with the attachment, as far as its Range and as wide as its Angle
		const beam = beamOf(part, light);
		beam.Attachment1!.Position = holder.CFrame.VectorToWorldSpace(Vector3.FromNormalId(light.Face)).mul(range);
		// Angle is the whole cone: 180 lights a half sphere (Creator Docs, Light sources)
		beam.Width1 = 2 * range * math.tan(math.rad(light.Angle / 2));
		beam.Color = new ColorSequence(commonColor);
		beam.Brightness = brightness * beamBrightness;
		beam.Enabled = true;
		startLeveling(beam);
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
	block: t.instance("Model").nominal("blockModel").as<WorkLightBlock>(),
	state: t.boolean,
	color: t.color,
	material: t.material,
	brightness: t.numberWithBounds(0, 100),
	range: t.numberWithBounds(0, maxRange),
	brightnessAffectsColor: t.boolean,
	angle: t.numberWithBounds(-90, 90),
});
type UpdateData = t.Infer<typeof updateEventType>;

const events = {
	update: new BlockSynchronizer("b_worklight_update", updateEventType, update),
} as const;

export type { Logic as WorkLightBlockLogic };
@injectable
class Logic extends InstanceBlockLogic<typeof definition, WorkLightBlock> {
	constructor(args: InstanceBlockLogicArgs, @inject blockList: BlockList) {
		super(definition, args);

		const blockColor = BlockManager.manager.color.get(args.instance).color;
		// build mode lit this block, so its own part no longer has the unlit look
		const unlit = (blockList.blocks[WorkLightBlock.id]!.model as WorkLightBlock).GlowingPart;
		const initialColor = BlockManager.manager.unpainted.get(args.instance) ? unlit.Color : blockColor;
		const initialMaterial = unlit.Material;

		let mix: (typeof colorFunctions)[keyof typeof colorFunctions] | undefined;
		this.onkFirstInputs(["colorMixing"], ({ colorMixing }) => (mix = colorFunctions[colorMixing]));

		const keys = ["enabled", "brightness", "lightRange", "color", "brightnessAffectsColor", "angle"] as const;
		this.onk(keys, ({ enabled, brightness, lightRange, color, brightnessAffectsColor, angle }) => {
			if (!mix) return;
			const finalColor = mix(color, blockColor);

			events.update.sendOrBurn(
				{
					block: this.instance,
					state: enabled,
					color: enabled ? finalColor : initialColor,
					material: enabled ? Enum.Material.Neon : initialMaterial,
					brightness: brightness * 0.2, // as the lamps scale it
					range: (lightRange / 100) * maxRange,
					brightnessAffectsColor,
					angle,
				},
				this,
			);
		});
	}
}

// a work light is for building by, so in build mode it shines whatever Enabled says
const immediate = BlockCreation.immediate(definition, (block: WorkLightBlock, config) => {
	Instances.waitForChild(block, "GlowingPart", "LightAttachment", "Light");

	const input = definition.input;
	const value = BlockCreation.defaultIfWiredUnset;
	const mixing = value(config?.colorMixing, input.colorMixing.types.enum.config);
	const color = value(config?.color, input.color.types.color.config);
	const blockColor = BlockManager.manager.color.get(block).color;

	events.update.send({
		block,
		state: true,
		color: (
			colorFunctions[mixing as keyof typeof colorFunctions] ?? colorFunctions[input.colorMixing.types.enum.config]
		)(color, blockColor),
		material: Enum.Material.Neon,
		brightness: value(config?.brightness, input.brightness.types.number.config) * 0.2, // as the lamps scale it
		range: (value(config?.lightRange, input.lightRange.types.number.config) / 100) * maxRange,
		brightnessAffectsColor: value(config?.brightnessAffectsColor, input.brightnessAffectsColor.types.bool.config),
		angle: value(config?.angle, input.angle.types.number.config),
	});
});

const page = BlockCreation.page(
	(article) => {
		article.addPage("Light");
		{
			article.addHeader("Turning it on");
			article.addBody(
				"<b>Enabled</b> turns the light on. When it is on, the light glows and shines one way in a cone. When it is off, it looks as it did when built.",
			);
			article.addBody(
				`<b>Brightness</b> sets how bright the light is. <b>Range</b> sets how far it reaches: 100 lights up to ${maxRange} studs away.`,
			);
			article.addBody(
				"<b>Angle</b> tilts the light up from straight ahead, in degrees. 0 is level, 90 points straight up and -90 straight down.",
			);
		}
		article.addPage("Color");
		{
			article.addHeader("Color Priority");
			article.addBody(
				"<b>Color Priority</b> picks the light's color when it is on. <b>Config</b> uses <b>Color</b>. <b>Paint</b> uses the color the light is painted. <b>Mixed</b> blends the two evenly. <b>Multiplication</b> multiplies them channel by channel, so white keeps the other color.",
			);
			article.addBody(
				"With <b>Brightness affects color</b> on, a lower <b>Brightness</b> also makes the color darker. It goes from full color at 80 down to a fifth of it at 0.",
			);
		}
	},
	{ family: "Lamps" },
);

export const WorkLightBlock = {
	...BlockCreation.defaults,
	id: "worklight",
	displayName: "Work Light",
	description: "TEMPORARY MODEL - A lamp that shines one way, tilted by Angle.",
	weldRegionsSource: BlockCreation.WeldRegions.fAutomatic("cube"),
	limitFamily: "lamp",
	page,
	search: { aliases: ["moth"], partialAliases: ["light", "glow", "build"] },

	logic: { definition, ctor: Logic, events, immediate },
} as const satisfies BlockBuilder;
