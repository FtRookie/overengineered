import { Colors } from "shared/Colors";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { GameEnvironment } from "shared/data/GameEnvironment";
import { GetUnloadables } from "shared/MapLoadingConfigurator";

declare global {
	type DayCycleConfiguration = {
		readonly automatic: boolean;
		readonly manual: number;
	};
	type BeaconsConfiguration = {
		readonly plot: boolean;
		readonly players: boolean;
		readonly fromCamera: boolean;
	};
	/** Which readouts ride mode shows under the speedometer */
	type TelemetryConfiguration = {
		readonly altitude: boolean;
		readonly gravity: boolean;
		readonly position: boolean;
		readonly time: boolean;
	};
	type CameraConfiguration = {
		readonly improved: boolean;
		readonly strictFollow: boolean;
		readonly playerCentered: boolean;
		readonly fov: number;
		readonly zoomFov: number;
		/** Camera turning keeps its speed on screen at any Field of View: unchanged at {@link fov}, slower when zoomed in */
		readonly fovSensitivity: boolean;
	};
	type GraphicsConfiguration = {
		readonly localShadows: boolean;
		readonly othersShadows: boolean;
		readonly propShadows: boolean;
		readonly othersEffects: boolean;
		readonly logicEffects: boolean;
		/** Seconds a Lua Circuit's code may run in one logic tick */
		readonly luaTimeout: number;
		readonly vaporCones: boolean;
		readonly worldShadows: boolean;
		/** Multiple of the place's own strength, 0 for none */
		readonly sunRays: number;
		/** Multiple of the place's own strength, 0 for none */
		readonly bloom: number;
		readonly sunGlare: boolean;
		readonly colorCorrection: boolean;
		readonly menuBlur: boolean;
		readonly exhaust: boolean;
		readonly fire: boolean;
		readonly explosions: boolean;
		readonly sparks: boolean;
		readonly heatGlow: boolean;
		readonly weaponPulse: boolean;
		readonly airportLights: boolean;
		readonly plotLights: boolean;
		readonly asteroids: boolean;
		readonly aurora: boolean;
		readonly halo: boolean;
		readonly rainbow: boolean;
		readonly milkyWay: boolean;
		readonly haze: boolean;
		readonly camera: CameraConfiguration;
	};
	type SearchBehaviourConfiguration = {
		readonly onSubmit: boolean;
		readonly delay: number;
		readonly resetOnSearch: boolean;
	};
	type VisualsSelectionBox = {
		readonly borderColor: Color3;
		readonly borderTransparency: number;
		readonly borderThickness: number;
		readonly surfaceColor: Color3;
		readonly surfaceTransparency: number;
	};
	type WireSelectionConfig = {
		readonly markerTransparency: number;
		readonly markerSizeMultiplier: number;
		readonly wireTransparency: number;
		readonly wireThicknessMultiplier: number;
		readonly weldedColor: Color4;
		readonly unweldedColor: Color4;
	};
	type LogicDebugColorConfig = {
		readonly fontSize: number;
		readonly textStroke: Color4;
		readonly boldText: boolean;
		readonly AVAILATER: Color4;
		readonly GARBAGE: Color4;
		readonly DISABLED: Color4;
		readonly nan: Color4;
		readonly true: Color4;
		readonly false: Color4;
		readonly numberZero: Color4;
		readonly numberPositive: Color4;
		readonly numberNegative: Color4;
		readonly colorAsColor: boolean;
	};
	type IdeColorConfig = {
		readonly background: Color4;
		readonly iden: Color4;
		readonly keyword: Color4;
		readonly builtin: Color4;
		readonly field: Color4;
		readonly method: Color4;
		readonly string: Color4;
		readonly number: Color4;
		readonly comment: Color4;
		readonly operator: Color4;
		readonly unknown: Color4;
	};
	type EditHandlesConfig = {
		readonly transparency: number;
		readonly x: Color4;
		readonly y: Color4;
		readonly z: Color4;
	};
	type PolygonToolVisualsConfig = {
		readonly pointSize: number;
		readonly point: Color4;
		readonly handleTransparency: number;
		readonly fillTransparency: number;
		/** Whether wireframe mode shows the points and edges alone */
		readonly wireframeHidesShapes: boolean;
	};
	type VisualsConfiguration = {
		readonly selection: VisualsSelectionBox;
		readonly multiSelection: VisualsSelectionBox;
		readonly editHandles: EditHandlesConfig;
		readonly polygon: PolygonToolVisualsConfig;
		readonly wires: WireSelectionConfig;
		readonly logicDebug: LogicDebugColorConfig;
		readonly ide: IdeColorConfig;
		readonly race: {
			/** Outlines the marker the run goes to next */
			readonly highlightCheckpoint: boolean;
		};
	};
	type UnitsConfiguration = {
		readonly targetSpeed: number;
		readonly speed: "Studs/s" | "m/s" | "km/h" | "MPH" | "Mach";
		readonly altitude: "Studs" | "Meters" | "Kilometers" | "Feet";
		readonly position: "Studs" | "Meters" | "Kilometers" | "Miles";
		readonly gravity: "Studs/s²" | "Meters/s²";
	};
	type MapUnloadConfiguration = {
		[k in string]: boolean;
	};
	type TerrainConfiguration = {
		readonly kind: "Classic" | "Triangle" | "Flat" | "Water" | "Lava" | "Void";
		readonly generator: "Default" | "Realistic";
		readonly resolution: number;
		readonly foliage: boolean;
		/** How far the map's trees load as full models; "giga" loads all of them */
		readonly treeQuality: "Off" | "Low" | "Medium" | "High" | "Ultra" | "giga";
		readonly loadDistance: number;
		readonly forwardLoading: boolean;
		readonly culling: boolean;
		/** Removes far Classic terrain and voxel water, which costs as much as generating it: the removal writes air */
		readonly cullVoxels: boolean;
		readonly snowOnly: boolean;
		/** How much snow falls while {@link snowOnly} is on, as a multiple of the default; 0 stops it */
		readonly snowfall: number;
		/** Flake size, as a multiple of the default */
		readonly snowFlakeSize: number;
		/** How fast the flakes fall, as a multiple of the default */
		readonly snowFallSpeed: number;
		/** How fast the wind blows the flakes sideways, in studs per second */
		readonly snowWind: number;
		/** How thick the fog gets while snow falls, as a multiple of the default; 0 for none */
		readonly snowFog: number;
		/** Keeps the snow fog under a roof, where the flakes stop */
		readonly snowFogIndoors: boolean;
		readonly snowTint: boolean;
		/** How hard it rains; snow falls in its place while {@link snowOnly} is on */
		readonly rain: "Off" | "Mist" | "Light" | "Heavy" | "Typhoon";
		readonly override?: {
			readonly enabled: boolean;
			readonly material: Enum.Material["Name"];
			readonly color: Color4;
		};
		readonly cloud: {
			readonly auto: boolean;
			readonly density: number;
			readonly cover: number;
		};
		readonly fog: {
			/** Caps the atmosphere's fog distances at {@link visibility} */
			readonly limit: boolean;
			readonly visibility: number;
			/** Replaces the atmosphere's sky-matched fog color with {@link color} */
			readonly custom: boolean;
			readonly color: Color4;
		};
		readonly water: {
			readonly enabled: boolean;
			/** Flat see-through parts at sea level in place of terrain water */
			readonly simple: boolean;
			readonly color: Color4;
			readonly reflectance: number;
			readonly waveSize: number;
			readonly waveSpeed: number;
		};
		readonly triangleAddSandBelowSeaLevel: boolean;
	};
	type TutorialConfiguration = {
		readonly basics: boolean;
	};
	type RagdollConfiguration = {
		readonly autoFall: boolean;
		readonly triggerByKey: boolean;
		readonly triggerKey: KeyCode | undefined;
		readonly autoRecovery: boolean;
		readonly autoRecoveryByMoving: boolean;
	};
	type PhysicsConfiguration = {
		readonly customGravity: number;
		readonly airDensityMultiplier: number;
		readonly simplified_aerodynamics: boolean;
		readonly advanced_aerodynamics: boolean;
		readonly windVelocity: Vector3;
		readonly gust: {
			/** Off means no gusts at all, synced ones included */
			readonly enabled: boolean;
			/** The same drifting gusts as everyone else, instead of the two values below */
			readonly sync: boolean;
			/** Peak gust speed in studs per second; 0 for none */
			readonly strength: number;
			/** About how many gusts a minute */
			readonly frequency: number;
		};
		readonly impactFire: boolean;
		readonly impactDestruction: ImpactDestructionConfiguration;
		/** The plain blocks of one's own ride are merged into a few parts, on this client only */
		readonly mergeParts: boolean;
	};
	type MusicTrackVolume = {
		readonly assetID: string;
		readonly volume: number;
		readonly isMuted?: boolean;
	};
	type ReplicationConfiguration = {
		readonly publicSpeakers: boolean;
		readonly publicTTS: boolean;
		readonly publicParticles: boolean;
		readonly publicTracers: boolean;
		readonly publicLasers: boolean;
		readonly lasers: "Simple" | "Full";
		readonly publicParachutes: boolean;
		readonly displays: "None" | "Simple" | "Medium" | "Full";
		readonly enableProjectiles: boolean;
		readonly pvp: boolean;
	};
	type CharacterConfiguration = {
		readonly sprintSpeed: number;
		readonly jumpPower: number;
		readonly mortality: boolean;
		readonly despawnOnDeath: boolean;
		readonly breakOnDeath: boolean;
		readonly ragdoll: RagdollConfiguration;
	};
	type PlotConfiguration = {
		readonly autoLoad: boolean;
		readonly autoPlotTeleport: boolean;
		readonly autoPlotTeleportCenter: boolean;
	};
	type ImpactDestructionConfiguration = {
		readonly blockHealthModifier: number;
		readonly blockMinimalDamageThreshold: number;
		readonly enabled: boolean;
	};
	type AudioConfiguration = {
		readonly masterVolume: number;
		readonly muted: boolean;
		readonly playMode: "SHUFFLED" | "ORDERED" | "LOOPED";
		readonly volumes: readonly MusicTrackVolume[];
	};
	type KeybindsConfiguration = {
		readonly overrides: { readonly [action: string]: readonly (readonly KeyCode[])[] };
	};
	type SoundConfiguration = {
		readonly master: number;
		/** Silences every sound and the music, leaving the volumes as they are */
		readonly muted: boolean;
		readonly volumes: { readonly [address: string]: number };
		readonly dopplerScale: number;
		readonly distanceFactor: number;
		readonly supersonicScaling: boolean;
		readonly supersonicBooms: boolean;
		readonly loudWarning: boolean;
	};
	type TouchButtonPositionsConfiguration = {
		readonly [action in string]: {
			readonly xScale: number;
			readonly xOffset: number;
			readonly yScale: number;
			readonly yOffset: number;
		};
	};
	type WindowPositionsConfiguration = {
		readonly [k in string]: { readonly x: number; readonly y: number; readonly w?: number; readonly h?: number };
	};
	type GraphingConfiguration = {
		readonly sampleHidden: boolean;
		readonly pointSize: number;
		readonly segmentThickness: number;
	};
	type InterfaceConfiguration = {
		readonly graphing: GraphingConfiguration;
		readonly uiScale: number;
		readonly fpsCounter: boolean;
		readonly chatTips: boolean;
		/** The game's own chat window in place of Roblox's; only developers can turn it on */
		readonly customChat: boolean;
		readonly surveys: boolean;
		readonly nametags: boolean;
		/** How see-through blocks outside the open block group are, 1 being invisible */
		readonly groupFade: number;
		readonly windowPositions: WindowPositionsConfiguration;
		readonly touchButtonPositions: TouchButtonPositionsConfiguration;
		/** The build tools' hotbar order, by BuildingMode's tool keys; empty is the default order */
		readonly toolOrder: readonly string[];
		/**
		 * Block ids starred in the block menu. Unstarring stores false: a settings update is merged into the saved
		 * table, so it cannot remove a key, and a list would be merged index by index
		 */
		readonly favoriteBlocks: { readonly [id in BlockId]?: boolean };
		/**
		 * The place on the map picked as a spawn, in world studs; empty until one is picked. Removing it stores a flag,
		 * as a settings update cannot remove a key
		 */
		readonly customSpawn: {
			readonly x?: number;
			readonly z?: number;
			readonly name?: string;
			readonly removed?: boolean;
		};
		readonly syntaxHighlight: boolean;
		/** The code editor closes brackets and blocks and indents by itself while typing */
		readonly typingAssists: boolean;
		readonly unequipClearSelection: boolean;
		/** The Building tool paints the blocks it places; off, they keep their model's colors and materials */
		readonly buildPaint: boolean;
		/** The build tool turns blocks by the grid's rotation step instead of 90 degrees */
		readonly buildRotateByGrid: boolean;
		readonly searchBehaviour: SearchBehaviourConfiguration;
		readonly beacons: BeaconsConfiguration;
		readonly telemetry: TelemetryConfiguration;
		readonly units: UnitsConfiguration;
	};
	type EnvironmentConfiguration = {
		readonly dayCycle: DayCycleConfiguration;
		readonly mapUnload: MapUnloadConfiguration;
		readonly terrain: TerrainConfiguration;
		readonly physics: PhysicsConfiguration;
		/** The suspension test's bumps as the JSON its panel shows; empty for the defaults */
		readonly suspensionTest: string;
	};

	namespace PlayerConfigTypes {
		export type Bool = ConfigType<"bool", boolean>;
		export type Key = ConfigType<"key", KeyCode>;
		export type Number = ConfigType<"number", number>;
		export type Color = ConfigType<"color", Color3>;
		export type Dropdown<T extends string = string> = ConfigType<"dropdown", T> & {
			readonly items: readonly T[];
		};
		export type ClampedNumber = ConfigType<"clampedNumber", number> & {
			readonly min: number;
			readonly max: number;
			readonly step: number;
		};
		export type Graphics = ConfigType<"graphics", GraphicsConfiguration>;
		export type Visuals = ConfigType<"visuals", VisualsConfiguration>;
		export type Tutorial = ConfigType<"tutorial", TutorialConfiguration>;
		export type Environment = ConfigType<"environment", EnvironmentConfiguration>;
		export type Replication = ConfigType<"replication", ReplicationConfiguration>;
		export type Character = ConfigType<"character", CharacterConfiguration>;
		export type Plot = ConfigType<"plot", PlotConfiguration>;
		export type Audio = ConfigType<"audio", AudioConfiguration>;
		export type Sound = ConfigType<"sound", SoundConfiguration>;
		export type Interface = ConfigType<"interface", InterfaceConfiguration>;
		export type Keybinds = ConfigType<"keybinds", KeybindsConfiguration>;

		export interface Types {
			readonly bool: Bool;
			readonly number: Number;
			readonly color: Color;
			readonly key: Key;
			readonly dropdown: Dropdown;
			readonly clampedNumber: ClampedNumber;
			readonly graphics: Graphics;
			readonly visuals: Visuals;
			readonly tutorial: Tutorial;
			readonly environment: Environment;
			readonly replication: Replication;
			readonly character: Character;
			readonly plot: Plot;
			readonly audio: Audio;
			readonly sound: Sound;
			readonly keybinds: Keybinds;
			readonly interface: Interface;
		}

		export type Definitions = ConfigTypesToDefinition<keyof Types, Types>;
	}

	type PlayerConfig = ConfigDefinitionsToConfig<keyof PlayerConfigDefinition, PlayerConfigDefinition>;
	type OePlayerData = {
		readonly lastLaunchedVersion?: number;
		readonly lastJoin?: number;
		readonly lastSeenLog?: string;
		/** The id of the last update cutscene the player was shown */
		readonly lastSeenCutscene?: string;
		readonly rulesAccepted?: boolean;
		readonly warnings?: number;
		/** The update log header (as `lastSeenLog`) of the update the survey last asked about, answered or closed */
		readonly survey?: string;
		/** The place version the player last answered the survey on; written only by the server, which allows one */
		readonly surveyedVersion?: number;
	};

	type PlayerConfigDefinition = typeof PlayerConfigDefinition;
}

/** Slider ranges of the impact destruction settings; the server clamps stored values to the same ranges */
export const ImpactDestructionBounds = {
	blockHealthModifier: { min: 100, max: 4000 },
	blockMinimalDamageThreshold: { min: 0, max: 100 },
} as const;

export const PlayerConfigDefinition = {
	replication: {
		type: "replication",
		config: {
			publicSpeakers: true as boolean,
			publicTTS: true as boolean,
			publicParticles: true as boolean,
			publicTracers: true as boolean,
			publicLasers: true as boolean,
			lasers: "Full" as "Simple" | "Full",
			publicParachutes: true as boolean,
			displays: "Medium" as "None" | "Simple" | "Medium" | "Full",
			enableProjectiles: true as boolean,
			pvp: true as boolean,
		},
	},
	character: {
		type: "character",
		config: {
			sprintSpeed: 100 as number,
			jumpPower: 50 as number,
			mortality: false as boolean,
			despawnOnDeath: true as boolean,
			breakOnDeath: false as boolean,
			ragdoll: {
				autoFall: true as boolean,
				triggerByKey: false as boolean,
				triggerKey: "X" as KeyCode | undefined,
				autoRecovery: true as boolean,
				autoRecoveryByMoving: true as boolean,
			},
		},
	},
	plot: {
		type: "plot",
		config: {
			autoLoad: true as boolean,
			autoPlotTeleport: true as boolean,
			autoPlotTeleportCenter: false as boolean,
		},
	},
	audio: {
		type: "audio",
		config: {
			masterVolume: 50 as number,
			muted: false as boolean,
			playMode: "SHUFFLED",
			volumes: [],
		} as AudioConfiguration,
	},
	sound: {
		type: "sound",
		config: {
			master: 100 as number,
			muted: false as boolean,
			volumes: {},
			dopplerScale: 1 as number,
			distanceFactor: GameDefinitions.METERS_TO_STUDS as number,
			supersonicScaling: true as boolean,
			supersonicBooms: true as boolean,
			loudWarning: true as boolean,
		} as SoundConfiguration,
	},
	keybinds: {
		type: "keybinds",
		config: { overrides: {} } as KeybindsConfiguration,
	},
	interface: {
		type: "interface",
		config: {
			uiScale: 1 as number,
			// on by default: the counter was unconditional before this became a setting
			fpsCounter: true as boolean,
			chatTips: true as boolean,
			customChat: false as boolean,
			surveys: true as boolean,
			nametags: true as boolean,
			groupFade: 0.8 as number,
			windowPositions: {} as WindowPositionsConfiguration,
			touchButtonPositions: {} as TouchButtonPositionsConfiguration,
			toolOrder: [] as readonly string[],
			favoriteBlocks: {} as InterfaceConfiguration["favoriteBlocks"],
			customSpawn: {} as InterfaceConfiguration["customSpawn"],
			syntaxHighlight: true as boolean,
			typingAssists: true as boolean,
			unequipClearSelection: false as boolean,
			buildPaint: true as boolean,
			buildRotateByGrid: false,
			searchBehaviour: {
				onSubmit: false as boolean,
				delay: 0 as number,
				resetOnSearch: true as boolean,
			},
			beacons: {
				plot: true as boolean,
				players: true as boolean,
				fromCamera: false as boolean,
			},
			telemetry: {
				altitude: true as boolean,
				gravity: true as boolean,
				position: true as boolean,
				time: true as boolean,
			},
			units: {
				targetSpeed: 800 as number,
				speed: "Studs/s" as UnitsConfiguration["speed"],
				altitude: "Studs" as UnitsConfiguration["altitude"],
				position: "Studs" as UnitsConfiguration["position"],
				gravity: "Studs/s²" as UnitsConfiguration["gravity"],
			},
			graphing: {
				sampleHidden: true as boolean,
				pointSize: 3 as number,
				segmentThickness: 2 as number,
			},
		},
	},
	graphics: {
		type: "graphics",
		config: {
			localShadows: true as boolean,
			othersShadows: true as boolean,
			propShadows: false as boolean,
			othersEffects: true as boolean,
			logicEffects: true as boolean,
			luaTimeout: 1 as number,
			vaporCones: true as boolean,
			worldShadows: true as boolean,
			sunRays: 1 as number,
			bloom: 1 as number,
			sunGlare: true as boolean,
			colorCorrection: true as boolean,
			menuBlur: true as boolean,
			exhaust: true as boolean,
			fire: true as boolean,
			explosions: true as boolean,
			sparks: true as boolean,
			heatGlow: true as boolean,
			weaponPulse: true as boolean,
			airportLights: true as boolean,
			plotLights: true as boolean,
			asteroids: true as boolean,
			aurora: true as boolean,
			halo: true as boolean,
			rainbow: true as boolean,
			milkyWay: true as boolean,
			haze: true as boolean,
			camera: {
				improved: true as boolean,
				strictFollow: false as boolean,
				playerCentered: true as boolean,
				fov: 70 as number,
				zoomFov: 20 as number,
				fovSensitivity: false as boolean,
			},
		},
	},
	environment: {
		type: "environment",
		config: {
			dayCycle: {
				automatic: false as boolean,
				manual: 6.5 as number,
			},
			physics: {
				customGravity: GameEnvironment.EarthGravity,
				airDensityMultiplier: 1 as number,
				advanced_aerodynamics: false as boolean,
				simplified_aerodynamics: true as boolean,
				windVelocity: Vector3.zero,
				gust: {
					enabled: false as boolean,
					sync: false as boolean,
					strength: 0 as number,
					frequency: 6 as number,
				},
				impactFire: true as boolean,
				impactDestruction: {
					enabled: true as boolean,
					blockHealthModifier: 2000 as number,
					blockMinimalDamageThreshold: 15 as number, // in percents
				},
				mergeParts: false as boolean,
			},
			suspensionTest: "" as string,
			mapUnload: asObject(GetUnloadables().mapToMap((e) => $tuple(e.Name, true))), // i3ym
			terrain: {
				kind: "Classic" as TerrainConfiguration["kind"],
				generator: "Default" as TerrainConfiguration["generator"],
				resolution: 8 as number,
				foliage: true as boolean,
				treeQuality: "Medium" as TerrainConfiguration["treeQuality"],
				loadDistance: 16 as number,
				forwardLoading: false as boolean,
				culling: true as boolean,
				cullVoxels: false as boolean,
				snowOnly: true as boolean,
				snowfall: 1 as number,
				snowFlakeSize: 1 as number,
				snowFallSpeed: 1 as number,
				snowWind: 0 as number,
				snowFog: 0.5 as number,
				snowFogIndoors: false as boolean,
				snowTint: true as boolean,
				rain: "Off" as TerrainConfiguration["rain"],
				triangleAddSandBelowSeaLevel: false as boolean,
				override: {
					enabled: false as boolean,
					color: { color: new Color3(1, 1, 1), alpha: 1 },
					material: Enum.Material.Plastic.Name,
				},
				cloud: {
					auto: true,
					density: 0.5,
					cover: 0.5,
				},
				fog: {
					limit: false as boolean,
					visibility: 2000,
					custom: false as boolean,
					color: { color: Color3.fromRGB(192, 192, 192), alpha: 1 },
				},
				water: {
					enabled: true as boolean,
					simple: true as boolean,
					color: { color: new Color3(0.078431375, 0.54901963, 0.6), alpha: 0.1 },
					reflectance: 0.5 as number,
					waveSize: 0.15 as number,
					waveSpeed: 20 as number,
				},
			},
		},
	},
	tutorial: {
		type: "tutorial",
		config: {
			basics: false as boolean,
		},
	},
	visuals: {
		type: "visuals",
		config: {
			selection: {
				borderColor: Color3.fromRGB(13, 105, 172),
				borderTransparency: 0.5,
				borderThickness: 0.025,
				surfaceColor: Color3.fromRGB(13, 105, 172),
				surfaceTransparency: 1,
			},
			multiSelection: {
				borderColor: Color3.fromRGB(0, 127, 255),
				borderTransparency: 0,
				borderThickness: 0.05,
				surfaceColor: Color3.fromRGB(0, 127, 255),
				surfaceTransparency: 1,
			},
			// the EditHandles asset's own handle colors
			editHandles: {
				transparency: 0,
				x: { color: new Color3(1, 0.486, 0.486), alpha: 1 },
				y: { color: new Color3(0.663, 1, 0.675), alpha: 1 },
				z: { color: new Color3(0.502, 0.8, 1), alpha: 1 },
			},
			polygon: {
				pointSize: 0.25,
				point: { color: Colors.blue, alpha: 0.6 },
				handleTransparency: 0,
				fillTransparency: 0.4,
				wireframeHidesShapes: true,
			},
			wires: {
				wireTransparency: 0.6,
				markerSizeMultiplier: 1,
				markerTransparency: 0.6,
				wireThicknessMultiplier: 1,
				weldedColor: { color: Colors.white, alpha: 1 },
				unweldedColor: { color: Colors.red, alpha: 1 },
			},
			logicDebug: {
				fontSize: 14,
				textStroke: { color: Colors.white, alpha: 0 },
				boldText: true,
				AVAILATER: { color: Colors.yellow, alpha: 1 },
				GARBAGE: { color: Color3.fromHex("#964A00"), alpha: 1 },
				DISABLED: { color: Colors.red, alpha: 1 },
				nan: { color: Colors.red, alpha: 1 },
				true: { color: new Color3(0.3, 0.6, 1), alpha: 1 },
				false: { color: new Color3(0.1, 0.2, 0.65), alpha: 1 },
				numberZero: { color: Color3.fromHex("#222222"), alpha: 1 },
				numberPositive: { color: new Color3(0.5, 1, 0.5), alpha: 1 },
				numberNegative: { color: new Color3(1, 0.5, 0.5), alpha: 1 },
				colorAsColor: true,
			},
			ide: {
				background: { color: Color3.fromHex("#0d1117"), alpha: 1 },
				iden: { color: Color3.fromHex("#c9d1d9"), alpha: 1 },
				keyword: { color: Color3.fromHex("#f85149"), alpha: 1 },
				builtin: { color: Color3.fromHex("#58a6ff"), alpha: 1 },
				field: { color: Color3.fromHex("#79c0ff"), alpha: 1 },
				method: { color: Color3.fromHex("#dcdcaa"), alpha: 1 },
				string: { color: Color3.fromHex("#a5d6ff"), alpha: 1 },
				number: { color: Color3.fromHex("#58a6ff"), alpha: 1 },
				comment: { color: Color3.fromHex("#8b949e"), alpha: 1 },
				operator: { color: Color3.fromHex("#c9d1d9"), alpha: 1 },
				unknown: { color: Color3.fromHex("#ff0000"), alpha: 1 },
			},
			race: {
				highlightCheckpoint: true as boolean,
			},
		},
	},
} as const satisfies ConfigTypesToDefinition<keyof PlayerConfigTypes.Types, PlayerConfigTypes.Types>;
