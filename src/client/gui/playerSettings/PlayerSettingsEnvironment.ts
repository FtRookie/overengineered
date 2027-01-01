import { ConfigControlList } from "client/gui/configControls/ConfigControlsList";
import { ConfirmPopup } from "client/gui/popup/ConfirmPopup";
import { LOAD_DISTANCE_WARN } from "client/terrain/TerrainController";
import { GameMaterials } from "engine/shared/data/Materials";
import { Observables } from "engine/shared/event/Observables";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { Objects } from "engine/shared/fixes/Objects";
import { PlayerConfigDefinition } from "shared/config/PlayerConfig";
import { GetDescription, GetUnloadables } from "shared/MapLoadingConfigurator";
import type {
	ConfigControlListDefinition,
	ConfigControlTemplateList,
} from "client/gui/configControls/ConfigControlsList";
import type { PopupController } from "client/gui/PopupController";

const LOAD_DISTANCE_MAX = 256;

/** The terrain settings a preset sets; performance ones such as load distance and resolution are left alone */
type TerrainLook = Pick<
	TerrainConfiguration,
	| "kind"
	| "generator"
	| "foliage"
	| "snowOnly"
	| "snowfall"
	| "snowFlakeSize"
	| "snowFallSpeed"
	| "snowWind"
	| "snowFog"
	| "rain"
	| "triangleAddSandBelowSeaLevel"
	| "override"
	| "cloud"
	| "fog"
	| "water"
>;
const defaultLook = ((t): TerrainLook => ({
	kind: t.kind,
	generator: t.generator,
	foliage: t.foliage,
	snowOnly: t.snowOnly,
	snowfall: t.snowfall,
	snowFlakeSize: t.snowFlakeSize,
	snowFallSpeed: t.snowFallSpeed,
	snowWind: t.snowWind,
	snowFog: t.snowFog,
	rain: t.rain,
	triangleAddSandBelowSeaLevel: t.triangleAddSandBelowSeaLevel,
	override: t.override,
	cloud: t.cloud,
	fog: t.fog,
	water: t.water,
}))(PlayerConfigDefinition.environment.config.terrain);

type PresetId = "default" | "clear" | "overcast" | "foggy" | "blizzard" | "ocean" | "lava";
/** Every preset sets the whole look, so choosing one never leaves part of another behind */
const environmentPresets: readonly (readonly [PresetId, { name: string; description: string; look: TerrainLook }])[] = [
	["default", { name: "Default", description: "The game's own look", look: defaultLook }],
	[
		"clear",
		{
			name: "Clear",
			description: "No snow and a nearly empty sky",
			look: { ...defaultLook, snowOnly: false, cloud: { auto: false, density: 0.3, cover: 0.15 } },
		},
	],
	[
		"overcast",
		{
			name: "Overcast",
			description: "No snow, a grey sky and a distant haze",
			look: {
				...defaultLook,
				snowOnly: false,
				cloud: { auto: false, density: 0.8, cover: 0.9 },
				fog: { ...defaultLook.fog, limit: true, visibility: 3000 },
			},
		},
	],
	[
		"foggy",
		{
			name: "Foggy",
			description: "No snow and thick grey fog",
			look: {
				...defaultLook,
				snowOnly: false,
				cloud: { auto: false, density: 0.6, cover: 0.7 },
				fog: {
					limit: true,
					visibility: 400,
					custom: true,
					color: { color: Color3.fromRGB(200, 205, 210), alpha: 1 },
				},
			},
		},
	],
	[
		"blizzard",
		{
			name: "Blizzard",
			description: "Heavy snow blown sideways by a strong wind",
			look: {
				...defaultLook,
				snowOnly: true,
				snowfall: 10,
				snowFlakeSize: 3.5,
				snowFallSpeed: 4,
				snowWind: 30,
				snowFog: 1,
				cloud: { auto: false, density: 0.9, cover: 1 },
			},
		},
	],
	[
		"ocean",
		{
			name: "Ocean",
			description: "Water everywhere",
			look: { ...defaultLook, kind: "Water", snowOnly: false },
		},
	],
	[
		"lava",
		{
			name: "Lava",
			description: "Lava everywhere",
			look: { ...defaultLook, kind: "Lava", snowOnly: false },
		},
	],
];

export class PlayerSettingsEnvironment extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList, value: ObservableValue<PlayerConfig>) {
		super(gui);

		this.addCategory("Presets");
		{
			const presets = this.addDropdown<PresetId | "custom">("Preset", [
				...environmentPresets,
				["custom", { name: "Custom", description: "Your own settings, which match no preset" }],
			])
				.setDescription("Sets the terrain, snow, clouds, fog and water at once")
				.submittedMulti((id) => {
					const look = environmentPresets.find(([key]) => key === id)?.[1].look;
					if (!look) {
						task.defer(showMatch); // the dropdown shows the chosen item once this returns
						return;
					}

					const config = value.get();
					value.set({
						...config,
						environment: {
							...config.environment,
							// the definition infers alpha as the literal 1, which a preset's colors are not
							terrain: {
								...config.environment.terrain,
								...look,
							} as PlayerConfig["environment"]["terrain"],
						},
					});
				});

			const showMatch = () => {
				const { terrain } = value.get().environment;
				const match = environmentPresets.find(([, { look }]) =>
					Objects.objectDeepEqualsExisting(terrain, look),
				);
				presets.setValues({ _: match?.[0] ?? "custom" });
			};
			this.event.subscribeObservable(
				this.event.addObservable(value.fReadonlyCreateBased((c) => c.environment.terrain)),
				showMatch,
				true,
			);
		}

		this.addCategory("Day cycle");
		{
			this.addToggle("Automatic") //
				.setDescription("Automatic time, synced with all players. 20 minutes per in-game day.")
				.initToObjectPart(value, ["environment", "dayCycle", "automatic"]);

			const manual = this.addSlider("Manual", { min: 0, max: 24, inputStep: 0.1 }) //
				.setDescription("Manual time, hours.")
				.initToObjectPart(value, ["environment", "dayCycle", "manual"], "value");

			this.event
				.addObservable(value.fReadonlyCreateBased((c) => c.environment.dayCycle))
				.subscribe(({ automatic }) => manual.setVisibleAndEnabled(!automatic), true);
		}

		this.addCategory("Terrain");
		{
			this.addSwitch("Type", [
				["Classic", { description: "Default Roblox terrain" }],
				["Triangle", { description: "Custom triangle part terrain" }],
				["Flat", { description: "Flat terrain" }],
				["Water", { description: "Water only terrain" }],
				["Lava", { description: "Flat terrain with lava" }],
				["Void", { description: "EMPTY NOTHINGNESS" }],
			]) //
				.initToObjectPart(value, ["environment", "terrain", "kind"]);

			const terrainShape = this.addSwitch("Shape", [
				["Default", { description: "The original terrain" }],
				["Realistic", { description: "Continents, coastlines and mountain ranges" }],
			]) //
				.initToObjectPart(value, ["environment", "terrain", "generator"]);

			const configLoadDistance = this.event.addObservable(
				Observables.createObservableFromObjectProperty<number>(value, [
					"environment",
					"terrain",
					"loadDistance",
				]),
			);
			const localLoadDistance = new ObservableValue<number>(configLoadDistance.get());
			const loadDistance = this.addSlider("Load distance", { min: 1, max: LOAD_DISTANCE_MAX, step: 1 }) //
				.initToObservable(localLoadDistance, "value");

			this.$onInjectAuto((popupController: PopupController) => {
				let confirmOpen = false;
				this.event.subscribeObservable(configLoadDistance, (v) => localLoadDistance.set(v));
				this.event.subscribeObservable(localLoadDistance, (v) => {
					if (v === configLoadDistance.get()) return;
					if (v <= LOAD_DISTANCE_WARN) {
						configLoadDistance.set(v);
						return;
					}
					if (confirmOpen) return;
					confirmOpen = true;
					popupController.showPopup(
						new ConfirmPopup(
							"Very high load distance",
							"This can severely hurt performance and may crash lower-end devices. Apply anyway?",
							() => {
								confirmOpen = false;
								configLoadDistance.set(localLoadDistance.get());
							},
							() => {
								confirmOpen = false;
								localLoadDistance.set(configLoadDistance.get());
							},
						),
					);
				});
			});

			const forwardLoading = this.addToggle("Forward loading") //
				.setDescription("Load terrain only in the direction you are looking")
				.initToObjectPart(value, ["environment", "terrain", "forwardLoading"]);
			const cullTerrain = this.addToggle("Cull distant terrain") //
				.setDescription("Unload far triangle chunks: less memory, but less smooth")
				.initToObjectPart(value, ["environment", "terrain", "culling"]);
			const cullVoxels = this.addToggle("Unload terrain behind you") //
				.setDescription("Remove far voxel terrain and water: less memory, more lag while moving")
				.initToObjectPart(value, ["environment", "terrain", "cullVoxels"]);

			const triangleResolution = this.addSlider("Resolution", { min: 1, max: 16, step: 1 }) //
				.initToObjectPart(value, ["environment", "terrain", "resolution"]);
			const triangleSandBelowSeaLevel = this.addToggle("Sand below sea level") //
				.initToObjectPart(value, ["environment", "terrain", "triangleAddSandBelowSeaLevel"]);

			const classicFoliage = this.addToggle("Foliage") //
				.initToObjectPart(value, ["environment", "terrain", "foliage"]);

			// snow and rain never fall together: turning one on turns the other off
			const setTerrain = (part: Partial<PlayerConfig["environment"]["terrain"]>) => {
				const config = value.get();
				value.set({
					...config,
					environment: { ...config.environment, terrain: { ...config.environment.terrain, ...part } },
				});
			};
			const terrainSnowOnly = this.addToggle("Snow") //
				.initToObjectPart(value, ["environment", "terrain", "snowOnly"])
				.submittedMulti((snow) => {
					if (snow) setTerrain({ rain: "Off" });
				});
			const terrainSnowfall = this.addSlider("Snowfall", { min: 0, max: 10, inputStep: 0.1 }) //
				.setDescription("How much snow falls. 1 is the default, 0 stops it.")
				.initToObjectPart(value, ["environment", "terrain", "snowfall"]);
			const snowSliders = [
				this.addSlider("Flake size", { min: 0.2, max: 4, inputStep: 0.1 }) //
					.setDescription("1 is the default.")
					.initToObjectPart(value, ["environment", "terrain", "snowFlakeSize"]),
				this.addSlider("Fall speed", { min: 0.2, max: 4, inputStep: 0.1 }) //
					.setDescription("How fast the flakes fall. 1 is the default.")
					.initToObjectPart(value, ["environment", "terrain", "snowFallSpeed"]),
				this.addSlider("Wind", { min: 0, max: 30, inputStep: 1 }) //
					.setDescription("How fast the wind blows the flakes sideways, in studs per second.")
					.initToObjectPart(value, ["environment", "terrain", "snowWind"]),
				this.addSlider("Snow fog", { min: 0, max: 3, inputStep: 0.1 }) //
					.setDescription("How thick the fog gets while it snows. 1 is the default, 0 is none.")
					.initToObjectPart(value, ["environment", "terrain", "snowFog"]),
				this.addToggle("Snow fog indoors") //
					.setDescription("Keep the snow fog under a roof, where the snow stops falling.")
					.initToObjectPart(value, ["environment", "terrain", "snowFogIndoors"]),
				this.addToggle("Snow tint") //
					.setDescription("A cooler, paler picture while Snow is on.")
					.initToObjectPart(value, ["environment", "terrain", "snowTint"]),
			];
			this.addSwitch("Rain", [
				["Off", { description: "No rain" }],
				["Mist", { description: "Fine drizzle in a thick, low fog" }],
				["Light", { description: "A light shower" }],
				["Heavy", { description: "A downpour under a dark sky" }],
				["Typhoon", { description: "Rain driven sideways by a storm wind" }],
			]) //
				.initToObjectPart(value, ["environment", "terrain", "rain"])
				.submittedMulti((rain) => {
					if (rain !== undefined && rain !== "Off") setTerrain({ snowOnly: false });
				});

			const dfterrain = PlayerConfigDefinition.environment.config.terrain;
			const terrain = this.event.addObservable(value.fReadonlyCreateBased((c) => c.environment.terrain));

			const overrideCategory = this.addCategory("Material override");
			const terrainOverride = this.addToggle("Override material") //
				.initToObjectPart(value, ["environment", "terrain", "override", "enabled"]);
			const terrainOverrideMaterial = this.addMaterial("Material", GameMaterials.plastic) //
				.initToObservable(
					this.event
						.addObservable(
							Observables.createObservableFromObjectProperty<string>(value, [
								"environment",
								"terrain",
								"override",
								"material",
							]),
						)
						.fCreateBased(
							(c) => GameMaterials.of(Enum.Material[c as never] as Enum.Material),
							(c) => GameMaterials.get(c).engine.Name,
						),
				);
			const terrainOverrideColor = this.addColor("Color", dfterrain.override.color, false) //
				.initToObjectPart(value, ["environment", "terrain", "override", "color"]);

			this.addCategory("Clouds");
			{
				this.addToggle("Sync") //
					.setDescription("Synchronize clouds with other clients")
					.initToObjectPart(value, ["environment", "terrain", "cloud", "auto"]);
				const cloudDensity = this.addSlider("Density", { min: 0, max: 1, inputStep: 0.01 }) //
					.setDescription("Thickness of the clouds")
					.initToObjectPart(value, ["environment", "terrain", "cloud", "density"], "value");
				const cloudCover = this.addSlider("Cover", { min: 0, max: 1, inputStep: 0.01 }) //
					.setDescription("How much of the sky is covered")
					.initToObjectPart(value, ["environment", "terrain", "cloud", "cover"], "value");

				this.event.subscribeObservable(
					terrain,
					({ cloud }) => {
						cloudDensity.setVisibleAndEnabled(!cloud.auto);
						cloudCover.setVisibleAndEnabled(!cloud.auto);
					},
					true,
				);
			}

			this.addCategory("Fog");
			{
				this.addToggle("Fog") //
					.setDescription("Add a fog that limits your view range")
					.initToObjectPart(value, ["environment", "terrain", "fog", "limit"], "value");
				const fogVisibility = this.addSlider("Visibility", { min: 50, max: 10000, inputStep: 10 }) //
					.setDescription("Distance you can see before fog hides it, studs")
					.initToObjectPart(value, ["environment", "terrain", "fog", "visibility"], "value");
				const fogCustom = this.addToggle("Custom fog color") //
					.setDescription("Use your own fog color instead of one matching the sky")
					.initToObjectPart(value, ["environment", "terrain", "fog", "custom"], "value");
				const fogColor = this.addColor("Fog color", dfterrain.fog.color, false) //
					.initToObjectPart(value, ["environment", "terrain", "fog", "color"]);

				this.event.subscribeObservable(
					terrain,
					({ fog }) => {
						fogVisibility.setVisibleAndEnabled(fog.limit);
						fogCustom.setVisibleAndEnabled(fog.limit);
						fogColor.setVisibleAndEnabled(fog.limit && fog.custom);
					},
					true,
				);
			}

			this.addCategory("Water");
			{
				const triangleWater = this.addToggle("Enabled") //
					.initToObjectPart(value, ["environment", "terrain", "water", "enabled"]);
				const simpleWater = this.addToggle("Simple Water") //
					.setDescription("Water made of parts instead of Terrain water")
					.initToObjectPart(value, ["environment", "terrain", "water", "simple"]);
				const terrainWaterColor = this.addColor("Color", dfterrain.water.color, true) //
					.setDescription("Alpha controls water opacity")
					.initToObjectPart(value, ["environment", "terrain", "water", "color"]);
				this.addSlider("Reflectance", { min: 0, max: 1, inputStep: 0.01 }) //
					.setDescription("How reflective the water surface is")
					.initToObjectPart(value, ["environment", "terrain", "water", "reflectance"], "value");
				this.addSlider("Wave Size", { min: 0, max: 1, inputStep: 0.01 }) //
					.setDescription("Height of the waves")
					.initToObjectPart(value, ["environment", "terrain", "water", "waveSize"], "value");
				this.addSlider("Wave Speed", { min: 0, max: 100, inputStep: 1 }) //
					.setDescription("How fast the waves move")
					.initToObjectPart(value, ["environment", "terrain", "water", "waveSpeed"], "value");

				this.event.subscribeObservable(
					terrain,
					({ kind, water }) => {
						triangleWater.setVisibleAndEnabled(kind === "Triangle");
						simpleWater.setVisibleAndEnabled(
							(kind === "Triangle" && water.enabled) || kind === "Classic" || kind === "Water",
						);
						terrainWaterColor.setVisibleAndEnabled(kind !== "Flat");
					},
					true,
				);
			}

			this.event.subscribeObservable(
				terrain,
				({ kind, snowOnly, override, water }) => {
					const isTriangle = kind === "Triangle";
					const isFlat = kind === "Flat";
					loadDistance.setVisibleAndEnabled(kind !== "Void");
					forwardLoading.setVisibleAndEnabled(kind !== "Void");
					cullTerrain.setVisibleAndEnabled(isTriangle);
					cullVoxels.setVisibleAndEnabled(
						kind === "Classic" || (!water.simple && (kind === "Water" || (isTriangle && water.enabled))),
					);
					terrainShape.setVisibleAndEnabled(isTriangle || kind === "Classic");

					triangleResolution.setVisibleAndEnabled(isTriangle);
					triangleSandBelowSeaLevel.setVisibleAndEnabled(isTriangle && !snowOnly);

					classicFoliage.setVisibleAndEnabled(kind === "Classic");

					const snowAllowed = kind !== "Water" && kind !== "Lava" && kind !== "Void" && !override.enabled;
					terrainSnowOnly.setVisibleAndEnabled(snowAllowed);
					terrainSnowfall.setVisibleAndEnabled(snowAllowed && snowOnly);
					for (const slider of snowSliders) slider.setVisibleAndEnabled(snowAllowed && snowOnly);

					overrideCategory.setVisibleAndEnabled(isTriangle || isFlat);
					terrainOverride.setVisibleAndEnabled(isTriangle || isFlat);
					terrainOverrideMaterial.setVisibleAndEnabled((isTriangle || isFlat) && override.enabled);
					terrainOverrideColor.setVisibleAndEnabled((isTriangle || isFlat) && override.enabled);
				},
				true,
			);

			this.addCategory("Map Elements");
			{
				const unloadables = GetUnloadables();
				const allHidden = (mapUnload: MapUnloadConfiguration) => unloadables.all((e) => !mapUnload[e.Name]);

				const toggleAll = this.addButton("Toggle All", () => {
					const config = value.get();
					const shown = allHidden(config.environment.mapUnload);
					value.set({
						...config,
						environment: {
							...config.environment,
							mapUnload: asObject(unloadables.mapToMap((e) => $tuple(e.Name, shown))),
						},
					});
				}).setDescription("Show all toggleable map objects. Turn off on lower end devices");

				this.event.subscribeObservable(
					this.event.addObservable(value.fReadonlyCreateBased((c) => c.environment.mapUnload)),
					(mapUnload) => toggleAll.button.setButtonText(allHidden(mapUnload) ? "Enable" : "Disable"),
					true,
				);

				const toggles = unloadables.map((unloadable) =>
					this.addToggle(unloadable.Name)
						.initToObjectPart(value, ["environment", "mapUnload", unloadable.Name], "value")
						.setDescription(GetDescription(unloadable)),
				);

				const configTreeQuality = this.event.addObservable(
					Observables.createObservableFromObjectProperty<TerrainConfiguration["treeQuality"]>(value, [
						"environment",
						"terrain",
						"treeQuality",
					]),
				);
				const localTreeQuality = new ObservableValue(configTreeQuality.get());
				this.addSwitch<TerrainConfiguration["treeQuality"]>("Tree quality", [
					["Off", { description: "No trees at all" }],
					["Low", { description: "Full trees out to half the usual distance" }],
					["Medium", { description: "Full trees out to the usual distance" }],
					["High", { description: "Full trees out to twice the usual distance" }],
					["Ultra", { description: "Full trees out to four times the usual distance" }],
					["giga", { description: "your device implodes" }],
				])
					.setDescription("How far trees are drawn in full; past that they are plain boxes")
					.initToObservable(localTreeQuality, "value");

				this.$onInjectAuto((popupController: PopupController) => {
					let confirmOpen = false;
					this.event.subscribeObservable(configTreeQuality, (v) => localTreeQuality.set(v));
					this.event.subscribeObservable(localTreeQuality, (v) => {
						if (v === configTreeQuality.get()) return;
						if (v !== "giga" && v !== "Ultra") {
							configTreeQuality.set(v);
							return;
						}
						if (confirmOpen) return;
						confirmOpen = true;
						popupController.showPopup(
							new ConfirmPopup(
								v,
								"This loads thousands of full trees at once. It uses a lot of memory, can severely hurt performance and may crash lower-end devices. Apply anyway?",
								() => {
									confirmOpen = false;
									configTreeQuality.set(localTreeQuality.get());
								},
								() => {
									confirmOpen = false;
									localTreeQuality.set(configTreeQuality.get());
								},
							),
						);
					});
				});
			}
		}
	}
}
