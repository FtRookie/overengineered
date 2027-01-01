import { ConfigControlList } from "client/gui/configControls/ConfigControlsList";
import { Objects } from "engine/shared/fixes/Objects";
import { PlayerConfigDefinition } from "shared/config/PlayerConfig";
import type {
	ConfigControlListDefinition,
	ConfigControlTemplateList,
} from "client/gui/configControls/ConfigControlsList";
import type { ObservableValue } from "engine/shared/event/ObservableValue";

type GraphicsConfig = PlayerConfig["graphics"];
/** The settings a preset sets; the camera, logic and taste ones such as menu blur are left alone */
type GraphicsLook = Pick<
	GraphicsConfig,
	| "worldShadows"
	| "localShadows"
	| "othersShadows"
	| "propShadows"
	| "lampShadows"
	| "sunRays"
	| "sunGlare"
	| "bloom"
	| "airportLights"
	| "plotLights"
	| "othersEffects"
	| "sparks"
	| "vaporCones"
	| "aurora"
	| "halo"
	| "rainbow"
	| "milkyWay"
> & { readonly treeQuality: TerrainConfiguration["treeQuality"] };

const defaultLook = ((g, t): GraphicsLook => ({
	worldShadows: g.worldShadows,
	localShadows: g.localShadows,
	othersShadows: g.othersShadows,
	propShadows: g.propShadows,
	lampShadows: g.lampShadows,
	sunRays: g.sunRays,
	sunGlare: g.sunGlare,
	bloom: g.bloom,
	airportLights: g.airportLights,
	plotLights: g.plotLights,
	othersEffects: g.othersEffects,
	sparks: g.sparks,
	vaporCones: g.vaporCones,
	aurora: g.aurora,
	halo: g.halo,
	rainbow: g.rainbow,
	milkyWay: g.milkyWay,
	treeQuality: t.treeQuality,
}))(PlayerConfigDefinition.graphics.config, PlayerConfigDefinition.environment.config.terrain);

type PresetId = "low" | "medium" | "default" | "high";
/** Every preset sets the whole look, so choosing one never leaves part of another behind */
const graphicsPresets: readonly (readonly [PresetId, { name: string; description: string; look: GraphicsLook }])[] = [
	[
		"low",
		{
			name: "Low",
			description: "No shadows, few effects and fewer trees, for phones",
			look: {
				worldShadows: false,
				localShadows: false,
				othersShadows: false,
				propShadows: false,
				lampShadows: false,
				sunRays: 0,
				sunGlare: false,
				bloom: 0,
				airportLights: false,
				plotLights: false,
				othersEffects: false,
				sparks: false,
				vaporCones: false,
				aurora: false,
				halo: false,
				rainbow: false,
				milkyWay: false,
				treeQuality: "Low",
			},
		},
	],
	[
		"medium",
		{
			name: "Medium",
			description: "Only your own build has shadows, and there are fewer trees",
			look: { ...defaultLook, othersShadows: false, lampShadows: false, treeQuality: "Low" },
		},
	],
	["default", { name: "Default", description: "The game's own look", look: defaultLook }],
	[
		"high",
		{
			name: "High",
			description: "Adds prop shadows and draws full trees twice as far",
			look: { ...defaultLook, propShadows: true, treeQuality: "High" },
		},
	],
];

export class PlayerSettingsGraphics extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList, value: ObservableValue<PlayerConfig>) {
		super(gui);

		this.addCategory("Presets");
		{
			const presets = this.addDropdown<PresetId | "custom">("Preset", [
				...graphicsPresets,
				["custom", { name: "Custom", description: "Your own settings, which match no preset" }],
			])
				.setDescription("Sets shadows, light, effects and tree quality at once")
				.submittedMulti((id) => {
					const look = graphicsPresets.find(([key]) => key === id)?.[1].look;
					if (!look) {
						task.defer(showMatch); // the dropdown shows the chosen item once this returns
						return;
					}

					const { treeQuality, ...graphics } = look;
					const config = value.get();
					value.set({
						...config,
						graphics: { ...config.graphics, ...graphics },
						environment: {
							...config.environment,
							terrain: { ...config.environment.terrain, treeQuality },
						},
					});
				});

			const showMatch = () => {
				const { graphics, environment } = value.get();
				const current = { ...graphics, treeQuality: environment.terrain.treeQuality };
				const match = graphicsPresets.find(([, { look }]) => Objects.objectDeepEqualsExisting(current, look));
				presets.setValues({ _: match?.[0] ?? "custom" });
			};
			this.event.subscribeObservable(value, showMatch, true);
		}

		this.addCategory("Shadows");
		{
			this.addToggle("World shadows") //
				.initToObjectPart(value, ["graphics", "worldShadows"])
				.setDescription("Shadows from the sun and moon. Off also hides the shadows of builds");

			this.addToggle("Local shadows") //
				.initToObjectPart(value, ["graphics", "localShadows"])
				.setDescription("Shadows of your build");

			this.addToggle("Others shadows") //
				.initToObjectPart(value, ["graphics", "othersShadows"])
				.setDescription("Shadows of other builds");

			this.addToggle("Prop shadows") //
				.initToObjectPart(value, ["graphics", "propShadows"])
				.setDescription("Shadows of buildings, lamps, barriers and signs on the map");

			this.addToggle("Lamp shadows") //
				.initToObjectPart(value, ["graphics", "lampShadows"])
				.setDescription("Shadows cast by the light of street, station and airport lamps at night");
		}

		this.addCategory("Light");
		{
			this.addSlider("Sun rays", { min: 0, max: 2, inputStep: 0.1 }) //
				.initToObjectPart(value, ["graphics", "sunRays"])
				.setDescription("Sunlight rays around trees, clouds and builds. 1 is the default, 0 is none");

			this.addToggle("Sun glare") //
				.initToObjectPart(value, ["graphics", "sunGlare"])
				.setDescription("The glow over the screen when you look toward the sun");

			this.addSlider("Bloom", { min: 0, max: 2, inputStep: 0.1 }) //
				.initToObjectPart(value, ["graphics", "bloom"])
				.setDescription("Glow around very bright things. 1 is the default, 0 is none");

			this.addToggle("Extra contrast") //
				.initToObjectPart(value, ["graphics", "colorCorrection"])
				.setDescription("A little more contrast in the whole picture");

			this.addToggle("Menu blur") //
				.initToObjectPart(value, ["graphics", "menuBlur"])
				.setDescription("Blur the world behind an open menu");

			this.addToggle("Airport lights") //
				.initToObjectPart(value, ["graphics", "airportLights"])
				.setDescription("The glow of the runway and approach lights in the dark");

			this.addToggle("Plot lights") //
				.initToObjectPart(value, ["graphics", "plotLights"])
				.setDescription("The lights around every plot");
		}

		this.addCategory("Effects");
		{
			this.addToggle("Others effects") //
				.initToObjectPart(value, ["graphics", "othersEffects"])
				.setDescription("Effects of other players (e.g. fire of the rocket engine)");

			this.addToggle("Exhaust and smoke") //
				.initToObjectPart(value, ["graphics", "exhaust"])
				.setDescription("Flames and smoke of engines, and the smoke of Extinguisher Bombs");

			this.addToggle("Fire") //
				.initToObjectPart(value, ["graphics", "fire"])
				.setDescription("Flames on burning blocks. They still burn, and you still hear them");

			this.addToggle("Explosions") //
				.initToObjectPart(value, ["graphics", "explosions"])
				.setDescription("Flash and smoke of explosions. They still do damage and make sound");

			this.addToggle("Impact sparks") //
				.initToObjectPart(value, ["graphics", "sparks"])
				.setDescription("Sparks from hits, and the sweat from a light knock");

			this.addToggle("Heat glow") //
				.initToObjectPart(value, ["graphics", "heatGlow"])
				.setDescription("Hot blocks glow orange");

			this.addToggle("Vapor and shock cones") //
				.initToObjectPart(value, ["graphics", "vaporCones"])
				.setDescription("A cloud around craft reaching Mach 1, and a shock wave past it");

			this.addToggle("Weapon pulse") //
				.initToObjectPart(value, ["graphics", "weaponPulse"])
				.setDescription("The ripple through connected weapon blocks when you place one");

			this.addToggle("Asteroids") //
				.initToObjectPart(value, ["graphics", "asteroids"])
				.setDescription("Asteroid fields in space");

			this.addToggle("Aurora") //
				.initToObjectPart(value, ["graphics", "aurora"])
				.setDescription("Northern lights on clear nights with Snow on");
		}

		this.addCategory("Sky");
		{
			this.addToggle("Sun halo") //
				.initToObjectPart(value, ["graphics", "halo"])
				.setDescription("A ring around the sun in cold or thin cloud");

			this.addToggle("Rainbow") //
				.initToObjectPart(value, ["graphics", "rainbow"])
				.setDescription("Opposite a low sun after rain");

			this.addToggle("Milky Way") //
				.initToObjectPart(value, ["graphics", "milkyWay"])
				.setDescription("On clear nights");

			this.addToggle("Distance haze") //
				.initToObjectPart(value, ["graphics", "haze"])
				.setDescription("Far land fades toward the sky by day");
		}

		this.addCategory("Logic");
		{
			this.addToggle("Logic Effects") //
				.initToObjectPart(value, ["graphics", "logicEffects"])
				.setDescription("Extra effects of blocks, like flickering lights and glowing engines");

			this.addSlider("Lua Circuit timeout", { min: 0.01, max: 10, inputStep: 0.01 }) //
				.initToObjectPart(value, ["graphics", "luaTimeout"])
				.setDescription("Seconds Lua code can run in one tick. Higher values can freeze the game");
		}
	}
}
