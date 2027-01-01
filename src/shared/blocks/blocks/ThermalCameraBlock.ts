import { Lighting, Players, RunService, Workspace } from "@rbxts/services";
import { Component } from "engine/shared/component/Component";
import { Element } from "engine/shared/Element";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { cameraDefinition, CameraLogicBase } from "shared/blocks/blocks/CameraBlock";
import { MotorBlock } from "shared/blocks/blocks/MotorBlock";
import { Colors } from "shared/Colors";
import { heatAt, heatOf, HeatSources, lagged } from "shared/HeatSources";
import { PerspectiveService } from "shared/PerspectiveService";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { PonderScope } from "client/ponders/Ponder";
import type { PlayerInfo } from "engine/shared/PlayerInfo";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";
import type { HeatSource } from "shared/HeatSources";

const definition = {
	inputOrder: [...cameraDefinition.inputOrder, "hotColor", "heatColored"],
	input: {
		...cameraDefinition.input,
		hotColor: {
			displayName: "Hot Color",
			tooltip: "The color hot things glow in. Black on a white Tint shows them black-hot",
			types: { color: { config: Colors.white } },
		},
		heatColored: {
			displayName: "Heat Colored",
			tooltip: "Red, yellow, then white for the hottest. Overrides Tint and Hot Color",
			connectorHidden: true,
			types: { bool: { config: false } },
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

/** The world in greys, with Tint taking this share of the picture's brightness */
const worldShade = 0.6;
const worldBrightness = -0.1;
const worldContrast = 0.2;
const heatColoredWorld = Color3.fromRGB(110, 70, 170);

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

/** The grey, softened world of a thermal view, under Lighting and off until enabled */
// fixme: should be Studio assets
const createThermalLook = (name: string) => ({
	world: Element.create("ColorCorrectionEffect", {
		Enabled: false,
		Saturation: -1,
		Brightness: worldBrightness,
		Contrast: worldContrast,
		Name: `ThermalCamera_${name}`,
		Parent: Lighting,
	}),
	blur: Element.create("BlurEffect", {
		Enabled: false,
		Size: blurSize,
		Name: `ThermalCameraBlur_${name}`,
		Parent: Lighting,
	}),
});
const worldTint = (heatColored: boolean, tint: Color3): Color3 =>
	heatColored ? heatColoredWorld : tint.Lerp(Colors.black, 1 - worldShade);
// fixme: should be a Studio asset
const createHeatHighlight = (parent: Instance | undefined) =>
	Element.create("Highlight", {
		OutlineTransparency: 1,
		DepthMode: Enum.HighlightDepthMode.Occluded,
		Parent: parent,
	});
const glowTransparency = (heat: number) => 0.6 * (1 - heat);

/** Highlights one thermal view shows at most; a client renders 255 at once (Creator Docs, Highlight) */
const maxHighlights = 64;
const byHeat = (a: HeatSource, b: HeatSource) => a.heat > b.heat;

/** A pulsing IR Spotlight floods the picture while the camera is within this angle of its beam and this many studs of it */
const irBeamHalfAngle = math.rad(45);
const irBeamRange = 1024;
const irBeamMinDot = math.cos(irBeamHalfAngle);
/** A steady IR Spotlight's beam is drawn as far as its Range and fades out along the way */
const irConeSpread = math.tan(irBeamHalfAngle);
const irConeFade = new NumberSequence(0.1, 1);
const irConeBrightness = 3; // fixme: tuning value; white-hot looked dull at 1

type Cone = {
	readonly beam: Beam;
	readonly light: SpotLight;
	readonly from: Attachment;
	readonly to: Attachment;
	color?: Color3;
	range?: number;
	seen: number;
};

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
		super(definition, block, playerData, playerInfo, false);
		if (!RunService.IsClient()) return;

		const tintCache = this.initializeInputCache("tint");
		const heatColoredCache = this.initializeConfigCache("heatColored");
		const hotColorCache = this.initializeInputCache("hotColor");

		const { world, blur } = createThermalLook(`${block.instance}`);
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
			cone.light.Destroy();
			cone.from.Destroy();
			cone.to.Destroy();
			cones.delete(part);
		};
		let release: (() => void) | undefined;

		const sorted: HeatSource[] = [];
		const update = () => {
			const heatColored = heatColoredCache.tryGet() === true;
			const tint = worldTint(heatColored, tintCache.tryGet() ?? Colors.white);
			if (world.TintColor !== tint) world.TintColor = tint;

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
					highlight = createHeatHighlight(folder);
					highlights.push(highlight);
				}

				const color = heatColored ? heatColor(source.heat) : hotColor;
				if (highlight.Adornee !== source.adornee) highlight.Adornee = source.adornee;
				if (highlight.FillColor !== color) highlight.FillColor = color;
				const transparency = glowTransparency(source.heat);
				if (math.abs(highlight.FillTransparency - transparency) > 0.01)
					highlight.FillTransparency = transparency;
				if (!highlight.Enabled) highlight.Enabled = true;
			}
			for (let i = count; i < highlights.size(); i++) {
				if (highlights[i].Enabled) highlights[i].Enabled = false;
			}

			const glow = heatColored ? Colors.white : hotColor;

			// a steady IR Spotlight shows its beam; a pulsing one floods the picture instead
			frame++;
			for (const source of sources) {
				if (!source.lit || source.jamming) continue;

				let cone = cones.get(source.part);
				if (!cone) {
					// fixme: the beam and the light should be Studio assets
					const from = Element.create("Attachment", { Name: "ThermalConeFrom", Parent: source.part });
					const to = Element.create("Attachment", { Name: "ThermalConeTo", Parent: source.part });
					const beam = Element.create("Beam", {
						Attachment0: from,
						Attachment1: to,
						FaceCamera: true,
						Width0: source.part.Size.X,
						LightInfluence: 0,
						Brightness: irConeBrightness,
						Transparency: irConeFade,
						Parent: folder,
					});
					const light = Element.create("SpotLight", {
						Name: "ThermalLight",
						Face: Enum.NormalId.Back,
						Angle: math.deg(2 * irBeamHalfAngle), // fixme: assumes Angle spans the whole cone; the Creator Docs do not say
						Shadows: true,
						Parent: source.part,
					});
					cone = { beam, light, from, to, seen: frame };
					cones.set(source.part, cone);
				}
				cone.seen = frame;
				if (cone.color !== glow) {
					cone.color = glow;
					cone.beam.Color = new ColorSequence(glow);
					cone.light.Color = glow;
				}
				const range = source.range ?? 0;
				if (cone.range !== range) {
					cone.range = range;
					cone.to.Position = new Vector3(0, 0, range);
					cone.beam.Width1 = 2 * range * irConeSpread;
					cone.light.Range = range;
				}
				const brightness = (source.brightness ?? 0) * 10; // as the lamps light theirs
				if (cone.light.Brightness !== brightness) cone.light.Brightness = brightness;
			}
			for (const [part, cone] of cones) {
				if (cone.seen !== frame) removeCone(part, cone);
			}

			const camera = PerspectiveService.camera();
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
			// fixme: should be a Studio asset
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

const ponder = BlockCreation.ponder((p) => {
	/** Each hot block's heat, warming up from cold as the game's heat sources do */
	const heats = new Map<string, () => number>();
	const hot = (uid: string, full: number) => {
		let started = false;
		const sample = lagged(() => (started ? full : 0));
		sample(0);
		started = true;
		let heat = 0;
		heats.set(uid, () => heat);
		return (dt: number) => (heat = sample(dt));
	};

	/** The view through the camera, as the logic draws it: the grey world, the blur, and a glow on each hot block */
	const view = (s: PonderScope, heatColored: boolean) => {
		const camera = s.model("camera").WaitForChild("Target") as BasePart;
		const eye = s.at("camera", camera);
		s.lookThrough(() => eye, cameraDefinition.input.fov.types.number.config);

		const { world, blur } = createThermalLook("Ponder");
		world.TintColor = worldTint(heatColored, Colors.white);
		world.Enabled = true;
		blur.Enabled = true;
		s.step.onDestroy(() => {
			world.Destroy();
			blur.Destroy();
		});

		for (const [uid, heat] of heats) {
			const highlight = createHeatHighlight(s.ponder.world);
			highlight.Adornee = s.model(uid);
			s.step.onDestroy(() => highlight.Destroy());
			s.loop(() => {
				highlight.FillColor = heatColored ? heatColor(heat()) : Colors.white;
				highlight.FillTransparency = glowTransparency(heat());
			});
		}
	};

	p.setTitle("Thermal Camera", "Seeing heat")
		.step(4, (s) => {
			heats.clear();
			s.placeBlock(
				"camera",
				"thermalcamera",
				new CFrame(-7, 0, 0).mul(CFrame.Angles(0, math.pi, 0)),
			).highlightBlock("camera", "The Thermal Camera works like the Camera block, but sees heat");
		})
		.step(5, (s) => {
			s.placeBlock("motor", "motorblock", new CFrame(3, 0, -3))
				.placeBlock("fire", "block", new CFrame(4, 0, 3))
				.placeBlock("cold1", "block", new CFrame(5, 0, 0))
				.placeBlock("cold2", "block", new CFrame(5, 2, 0))
				.burn("fire")
				.text("A turning motor and a fire are hot, the plain blocks are not");

			const motor = s.model("motor");
			const pivot = s.at("motor");
			const rotor = ["Attach", "Head"].map((name) => {
				const part = motor.WaitForChild(name) as BasePart;
				return { part, placed: pivot.ToObjectSpace(s.at("motor", part)) };
			});
			const spin = 12;
			const warmMotor = hot("motor", heatAt(MotorBlock.heat, spin));
			const warmFire = hot("fire", heatOf.fire);
			let angle = 0;
			s.sceneLoop((dt) => {
				warmMotor(dt);
				warmFire(dt);
				angle += dt * spin;
				const turned = pivot.mul(CFrame.Angles(0, angle, 0));
				for (const { part, placed } of rotor) part.CFrame = turned.mul(placed);
			});
		})
		.step(8, (s) => {
			view(s, false);
			s.text("Through the camera the world turns grey and hot things glow", new Vector2(0.5, 0.2));
		})
		.step(8, (s) => {
			s.configure("camera", { heatColored: { type: "bool", config: true } });
			view(s, true);
			s.text("Heat Colored shows heat as red, then yellow, then white for the hottest", new Vector2(0.5, 0.2));
		});
});

const page = BlockCreation.page((article) => {
	article.addPage("Seeing heat");
	{
		article.addHeader("A camera that sees heat");
		article.addBody(
			"The Thermal Camera works like the Camera block, with the same settings, but shows the world in grey and makes hot things stand out.",
		);
		article.addBody(
			"Hot things are burning blocks, players, rocket and jet engines that are running, motors, servos and turntables that are turning, weapons that are firing, Synthesizers that are extruding, and IR Spotlights that are on. Engines get hotter the higher their throttle. Everything takes about 2 seconds to heat up and about 8 to cool down.",
		);
	}
	article.addPage("Colors");
	{
		article.addHeader("Tint and Hot Color");
		article.addBody(
			"<b>Tint</b> colors the grey world, and <b>Hot Color</b> is the color hot things glow in. Both are white by default.",
		);
		article.addBody(
			"A black Hot Color on a white Tint shows hot things in black. A green or red Tint with a light green or light red Hot Color looks like an older thermal sight.",
		);
		article.addBody(
			"<b>Heat Colored</b> replaces both: the world turns purple, and hot things show as red, then yellow, then white for the hottest.",
		);
		article.addBody(
			"A lit IR Spotlight shows its beam as a cone in the hot color and lights up what it points at, as far as its Range.",
		);
		article.addBody(
			"An IR Spotlight that switches on or off 8 times or more within one second works differently. When it is on screen, within 1024 studs, and points at the camera, it fills the picture with the hot color. The more directly it points at the camera, the stronger the color.",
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
	ponder,

	logic: { definition, ctor: Logic },
	mirror: {
		behaviour: "offset180",
	},
} as const satisfies BlockBuilder;
