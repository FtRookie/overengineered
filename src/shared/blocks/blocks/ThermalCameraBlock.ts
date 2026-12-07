import { Lighting, Players, RunService, Workspace } from "@rbxts/services";
import { Component } from "engine/shared/component/Component";
import { Element } from "engine/shared/Element";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { cameraDefinition, CameraLogicBase } from "shared/blocks/blocks/CameraBlock";
import { Colors } from "shared/Colors";
import { HeatSources } from "shared/HeatSources";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { PlayerInfo } from "engine/shared/PlayerInfo";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";
import type { HeatSource } from "shared/HeatSources";

const definition = {
	inputOrder: [...cameraDefinition.inputOrder, "mode", "hotColor"],
	input: {
		...cameraDefinition.input,
		mode: {
			displayName: "Mode",
			types: {
				enum: {
					config: "whiteHot",
					elementOrder: ["whiteHot", "blackHot", "heatColored", "greenHot", "redHot"],
					elements: {
						whiteHot: { displayName: "White-hot", tooltip: "Hot things glow in the Hot Color on grey" },
						blackHot: { displayName: "Black-hot", tooltip: "Hot things show black on light grey" },
						heatColored: {
							displayName: "Heat-colored",
							tooltip: "Hot things go from red to yellow to white as they heat up, on purple",
						},
						greenHot: {
							displayName: "Green-hot",
							tooltip: "Bright green on dark green, as older thermal sights",
						},
						redHot: { displayName: "Red-hot", tooltip: "Bright red on dark red, as older thermal sights" },
					},
				},
			},
			connectorHidden: true,
		},
		hotColor: {
			displayName: "Hot Color",
			tooltip: "The color hot things glow in White-hot mode",
			types: { color: { config: Colors.white } },
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type ThermalMode = keyof typeof definition.input.mode.types.enum.elements;

/**
 * How each mode greys the world, saturation always -1, and the color hot things show in; without one, the Hot Color.
 * Heat-colored picks its hot color by heat instead.
 */
const worldLooks: {
	readonly [k in ThermalMode]: { brightness: number; contrast: number; tint: Color3; hot?: Color3 };
} = {
	whiteHot: { brightness: -0.1, contrast: 0.2, tint: Color3.fromRGB(150, 150, 150) },
	blackHot: { brightness: 0.15, contrast: -0.1, tint: Color3.fromRGB(235, 235, 235), hot: Colors.black },
	heatColored: { brightness: -0.15, contrast: 0.2, tint: Color3.fromRGB(110, 70, 170), hot: Colors.white },
	greenHot: {
		brightness: -0.2,
		contrast: 0.35,
		tint: Color3.fromRGB(70, 190, 80),
		hot: Color3.fromRGB(200, 255, 170),
	},
	redHot: { brightness: -0.2, contrast: 0.35, tint: Color3.fromRGB(200, 60, 50), hot: Color3.fromRGB(255, 200, 170) },
};

const heatPalette: readonly [heat: number, color: Color3][] = [
	[0, Color3.fromRGB(140, 40, 160)],
	[0.35, Color3.fromRGB(220, 40, 60)],
	[0.6, Color3.fromRGB(255, 140, 0)],
	[0.85, Color3.fromRGB(255, 230, 60)],
	[1, Colors.white],
];
const heatColor = (heat: number): Color3 => {
	for (let i = 1; i < heatPalette.size(); i++) {
		const [toHeat, to] = heatPalette[i];
		if (heat > toHeat) continue;

		const [fromHeat, from] = heatPalette[i - 1];
		return from.Lerp(to, (heat - fromHeat) / (toHeat - fromHeat));
	}
	return Colors.white;
};

/** A thermal imager's picture is softer than a camera's */
const blurSize = 8;

/** Highlights one thermal view shows at most; a client renders 255 at once (Creator Docs, Highlight) */
const maxHighlights = 64;
const byHeat = (a: HeatSource, b: HeatSource) => a.heat > b.heat;

/** A pulsing IR Spotlight floods the picture while the camera is within this angle of its beam and this many studs of it */
const irBeamHalfAngle = math.rad(45);
const irBeamRange = 1024;
const irBeamMinDot = math.cos(irBeamHalfAngle);
/** How far a steady IR Spotlight's beam is drawn, in studs; it fades out along the way */
const irConeLength = 40;
const irConeWidth = 2 * irConeLength * math.tan(irBeamHalfAngle);
const irConeFade = new NumberSequence(0.1, 1);

type Cone = { readonly beam: Beam; readonly from: Attachment; readonly to: Attachment; color?: Color3; seen: number };

/** How strongly pulsing IR Spotlights facing the camera flood its picture, from 0 to 1: fully from halfway into a beam */
const floodStrength = (camera: Camera, jammers: readonly HeatSource[]): number => {
	const eye = camera.CFrame.Position;
	let strength = 0;
	for (const source of jammers) {
		const toEye = eye.sub(source.part.Position);
		const distance = toEye.Magnitude;
		if (distance <= 0 || distance > irBeamRange) continue;

		const dot = source.part.CFrame.ZVector.Dot(toEye.div(distance));
		if (dot < irBeamMinDot) continue;

		const [, onScreen] = camera.WorldToViewportPoint(source.part.Position);
		if (!onScreen) continue;

		strength = math.max(strength, math.clamp(((dot - irBeamMinDot) / (1 - irBeamMinDot)) * 2, 0, 1));
	}
	return strength;
};

export type { Logic as ThermalCameraBlockLogic };
@injectable
class Logic extends CameraLogicBase<typeof definition> {
	constructor(
		block: InstanceBlockLogicArgs,
		@inject playerData: PlayerDataStorage,
		@inject playerInfo: PlayerInfo,
		@inject blockList: BlockList,
	) {
		super(definition, block, playerData, playerInfo);
		if (!RunService.IsClient()) return;

		const modeCache = this.initializeInputCache("mode");
		const hotColorCache = this.initializeInputCache("hotColor");

		const world = Element.create("ColorCorrectionEffect", {
			Enabled: false,
			Saturation: -1,
			Name: `ThermalCamera_${block.instance}`,
			Parent: Lighting,
		});
		const blur = Element.create("BlurEffect", {
			Enabled: false,
			Size: blurSize,
			Name: `ThermalCameraBlur_${block.instance}`,
			Parent: Lighting,
		});
		this.onDisable(() => {
			world.Destroy();
			blur.Destroy();
		});
		this.onDestroy(() => {
			world.Destroy();
			blur.Destroy();
		});

		const view = new Component();
		const highlights: Highlight[] = [];
		let folder: Folder | undefined;
		let floodGui: ScreenGui | undefined;
		let flood: Frame | undefined;
		const cones = new Map<BasePart, Cone>();
		let frame = 0;
		const removeCone = (part: BasePart, cone: Cone) => {
			cone.beam.Destroy();
			cone.from.Destroy();
			cone.to.Destroy();
			cones.delete(part);
		};
		let release: (() => void) | undefined;
		let shownMode: ThermalMode | undefined;

		const sorted: HeatSource[] = [];
		const update = () => {
			const value = modeCache.tryGet() as ThermalMode | undefined;
			const mode: ThermalMode = value !== undefined && worldLooks[value] !== undefined ? value : "whiteHot";
			if (mode !== shownMode) {
				shownMode = mode;
				const look = worldLooks[mode];
				world.Brightness = look.brightness;
				world.Contrast = look.contrast;
				world.TintColor = look.tint;
			}

			let sources = HeatSources.current();
			if (sources.size() > maxHighlights) {
				sorted.clear();
				for (const source of sources) sorted.push(source);
				sorted.sort(byHeat);
				sources = sorted;
			}

			const hotColor = hotColorCache.tryGet() ?? Colors.white;
			const count = math.min(sources.size(), maxHighlights);
			for (let i = 0; i < count; i++) {
				const source = sources[i];
				let highlight = highlights[i];
				if (!highlight) {
					highlight = Element.create("Highlight", {
						OutlineTransparency: 1,
						DepthMode: Enum.HighlightDepthMode.Occluded,
						Parent: folder,
					});
					highlights.push(highlight);
				}

				const color = mode === "heatColored" ? heatColor(source.heat) : (worldLooks[mode].hot ?? hotColor);
				if (highlight.Adornee !== source.adornee) highlight.Adornee = source.adornee;
				if (highlight.FillColor !== color) highlight.FillColor = color;
				const transparency = 0.6 * (1 - source.heat);
				if (math.abs(highlight.FillTransparency - transparency) > 0.01)
					highlight.FillTransparency = transparency;
				if (!highlight.Enabled) highlight.Enabled = true;
			}
			for (let i = count; i < highlights.size(); i++) {
				if (highlights[i].Enabled) highlights[i].Enabled = false;
			}

			const glow = worldLooks[mode].hot ?? hotColor;

			// a steady IR Spotlight shows its beam; a pulsing one floods the picture instead
			frame++;
			for (const source of sources) {
				if (!source.lit || source.jamming) continue;

				let cone = cones.get(source.part);
				if (!cone) {
					const from = Element.create("Attachment", { Name: "ThermalConeFrom", Parent: source.part });
					const to = Element.create("Attachment", {
						Name: "ThermalConeTo",
						Position: new Vector3(0, 0, irConeLength),
						Parent: source.part,
					});
					const beam = Element.create("Beam", {
						Attachment0: from,
						Attachment1: to,
						FaceCamera: true,
						Width0: source.part.Size.X,
						Width1: irConeWidth,
						LightInfluence: 0,
						Transparency: irConeFade,
						Parent: folder,
					});
					cone = { beam, from, to, seen: frame };
					cones.set(source.part, cone);
				}
				cone.seen = frame;
				if (cone.color !== glow) {
					cone.color = glow;
					cone.beam.Color = new ColorSequence(glow);
				}
			}
			for (const [part, cone] of cones) {
				if (cone.seen !== frame) removeCone(part, cone);
			}

			const camera = Workspace.CurrentCamera;
			if (!flood || !camera) return;

			const strength = floodStrength(camera, HeatSources.jamming());
			if (flood.BackgroundColor3 !== glow) flood.BackgroundColor3 = glow;
			const transparency = 1 - strength;
			if (math.abs(flood.BackgroundTransparency - transparency) > 0.01)
				flood.BackgroundTransparency = transparency;
		};

		view.onEnable(() => {
			release = HeatSources.acquire(blockList);
			folder = Element.create("Folder", { Name: "ThermalView", Parent: Workspace });
			// below the game's own interface, which stays readable
			floodGui = Element.create("ScreenGui", {
				Name: "ThermalFlood",
				IgnoreGuiInset: true,
				ResetOnSpawn: false,
				DisplayOrder: -1,
				Parent: Players.LocalPlayer.FindFirstChildOfClass("PlayerGui"),
			});
			flood = Element.create("Frame", {
				Size: UDim2.fromScale(1, 1),
				BorderSizePixel: 0,
				BackgroundTransparency: 1,
				Parent: floodGui,
			});
			shownMode = undefined;
			world.Enabled = true;
			blur.Enabled = true;
		});
		view.onDisable(() => {
			release?.();
			release = undefined;
			for (const [part, cone] of cones) removeCone(part, cone);
			folder?.Destroy();
			folder = undefined;
			floodGui?.Destroy();
			floodGui = flood = undefined;
			highlights.clear();
			if (world.Parent) world.Enabled = false;
			if (blur.Parent) blur.Enabled = false;
		});
		view.event.subscribe(RunService.PreRender, update);
		this.onDisable(() => view.disable());
		this.onDescendantDestroyed(() => view.destroy());

		this.event.subscribeObservable(this.viewing, (viewing) => view.setEnabled(viewing), true);
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Seeing heat");
	{
		article.addHeader("A camera that sees heat");
		article.addBody(
			"The Thermal Camera works like the Camera block, with the same settings, but shows the world in grey and makes hot things stand out.",
		);
		article.addBody(
			"Hot things are burning blocks, players, rocket and jet engines that are running, motors and servos that are turning, and IR Spotlights that are on. Engines get hotter the higher their throttle. Everything takes about 2 seconds to heat up and about 8 to cool down.",
		);
	}
	article.addPage("Modes");
	{
		article.addHeader("Mode");
		article.addBody("<b>White-hot</b> shows hot things glowing in the <b>Hot Color</b>, white by default.");
		article.addBody("<b>Black-hot</b> shows hot things in black on a light grey world.");
		article.addBody(
			"<b>Heat-colored</b> turns the world purple and colors hot things from red to yellow to white, hottest last.",
		);
		article.addBody(
			"<b>Green-hot</b> and <b>Red-hot</b> look like older thermal sights: the world in dark green or dark red, and hot things glowing brighter in the same color.",
		);
		article.addBody("A lit IR Spotlight shows its beam as a cone in the hot color.");
		article.addBody(
			"An IR Spotlight that is switched on and off quickly works differently. When it is on screen and points at the camera, it fills the picture with the hot color. The more directly it points at the camera, the stronger the color.",
		);
		article.addBody("Only you see the thermal view.");
	}
});

export const ThermalCameraBlock = {
	...BlockCreation.defaults,
	id: "thermalcamera",
	logicPriority: BlockCreation.priority.Output,
	displayName: "Thermal Camera",
	description: "A camera that shows hot things standing out from a grey world",
	page,

	logic: { definition, ctor: Logic },
	mirror: {
		behaviour: "offset180",
	},
} as const satisfies BlockBuilder;
