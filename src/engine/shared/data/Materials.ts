import { Workspace } from "@rbxts/services";
import { Colors } from "engine/shared/Colors";
import { Objects } from "engine/shared/fixes/Objects";

type MaterialEntry = {
	readonly id: string;
	// Physics overrides, consumed by SharedBuilding (sparse — only set where a material needs them)
	readonly Density?: number;
	readonly Elasticity?: number;
	readonly ElasticityWeight?: number;
	readonly Friction?: number;
	readonly FrictionWeight?: number;
	/** Heat system properties */
	readonly thermalProperties?: {
		/** Red-shift the block color as it heats up */
		readonly heatGlow?: boolean;
		/** Applies neon material at max heat, only used if heatGlow is true */
		readonly neonGlow?: boolean;
		/** Heat lost per second (higher = cools faster)
		- Do not use fractions.
		*/
		readonly conductivity?: number;
		/** Per-tick chance to ignite once heat exceeds thermal mass
		 * - Fractions reccomended for low probabilities
		 */
		readonly ignitionChance?: number;
		/** Resistance to heat damage -> damage * (1-this) */
		readonly thermalResilience?: number;
	};
};
type MaterialTable = { readonly Default: MaterialEntry } & {
	readonly [k in Enum.Material["Name"]]?: MaterialEntry;
};

export namespace Materials {
	const materialNames: { readonly [k in Enum.Material["Name"]]?: string } = {
		RoofShingles: "Roof Shingles",
		DiamondPlate: "Diamond Plate",
		WoodPlanks: "Wood Planks",
		CorrodedMetal: "Corroded Metal",
		Asphalt: undefined,
		Basalt: undefined,
		Cardboard: undefined,
		Rubber: undefined,
		Brick: undefined,
		Cobblestone: undefined,
		Concrete: undefined,
		Fabric: undefined,
		Glass: undefined,
		Granite: undefined,
		Grass: undefined,
		Ice: undefined,
		Marble: undefined,
		Metal: undefined,
		Pebble: undefined,
		Plastic: undefined,
		Sand: undefined,
		Slate: undefined,
		Wood: undefined,
	};
	export function getMaterialDisplayName(material: Enum.Material): string {
		return materialNames[material.Name] ?? material.Name;
	}

	export function getMaterialTexture(material: Enum.Material): string | undefined {
		return Properties[material.Name]?.id;
	}
	export function getMaterialTextureAssetId(material: Enum.Material): string {
		const m = getMaterialTexture(material);
		if (!m) return "";

		return `rbxassetid://${m}`;
	}

	export function getMaterialDefaultColor(material: Enum.Material): Color3 {
		try {
			return Workspace.Terrain!.GetMaterialColor(material);
		} catch {
			return Colors.white;
		}
	}

	// was stone generic
	const GenericWithID = (id: string): MaterialEntry => ({
		id,
		thermalProperties: {
			heatGlow: true,
			conductivity: 0.09,
			ignitionChance: 1 / 300,
			thermalResilience: 0.5,
		},
	});

	export const Properties: MaterialTable = {
		Default: {
			id: "",
			thermalProperties: {
				heatGlow: false,
				neonGlow: false,
				conductivity: 0.05,
				ignitionChance: 1 / 250,
				thermalResilience: 0.3,
			},
		},
		// Special
		...{
			ForceField: {
				id: "",
				thermalProperties: {
					conductivity: math.huge,
					ignitionChance: 0,
					thermalResilience: 1,
				},
			},
			Neon: {
				id: "",
				thermalProperties: { conductivity: 1, ignitionChance: 0 },
			},
			Glass: {
				id: "9438868521",
				thermalProperties: {
					heatGlow: true,
					conductivity: 0.05,
					ignitionChance: 1 / 30000,
					thermalResilience: 0.3, // Transparency is 0.3
				},
			},
		},
		// Organic
		...{
			Wood: {
				id: "9920625290",
				thermalProperties: {
					conductivity: 0.02,
					ignitionChance: 1 / 120,
				},
			},
			WoodPlanks: {
				id: "9920626778",
				thermalProperties: {
					conductivity: 0.02,
					ignitionChance: 1 / 100,
				},
			},
			RoofShingles: {
				id: "119722544879522",
				thermalProperties: {
					conductivity: 0.02,
					ignitionChance: 1 / 600,
				},
			},
			Cardboard: {
				id: "14108651729",
				thermalProperties: {
					conductivity: 0.001,
					ignitionChance: 1 / 40,
					thermalResilience: 0.6,
				},
			},
			Fabric: {
				id: "9920517696",
				thermalProperties: {
					conductivity: 0.03,
					ignitionChance: 1 / 40,
				},
			},
			Leather: {
				id: "14108670073",
				thermalProperties: {
					conductivity: 0.05,
					ignitionChance: 1 / 250,
				},
			},
		},
		// Polymers
		...{
			Carpet: {
				id: "14108662587",
				thermalProperties: {
					conductivity: 0.01,
					ignitionChance: 1 / 60,
				},
			},
			Rubber: {
				id: "14108673018",
				thermalProperties: {
					conductivity: 0.03,
					ignitionChance: 1 / 250,
				},
			},
			Plastic: {
				id: "",
				thermalProperties: { conductivity: 0.01, ignitionChance: 1 / 200 },
			},
			SmoothPlastic: {
				id: "",
				thermalProperties: {
					conductivity: 0.01,
					ignitionChance: 1 / 200,
				},
			},
		},
		// Metals
		...{
			Metal: {
				id: "9920574687",
				thermalProperties: {
					heatGlow: true,
					neonGlow: true,
					conductivity: 0.08,
					ignitionChance: 1 / 1200,
					thermalResilience: -0.2,
				},
			},
			DiamondPlate: {
				id: "10237720195",
				thermalProperties: {
					heatGlow: true,
					neonGlow: true,
					conductivity: 0.1,
					ignitionChance: 1 / 1500,
					thermalResilience: -0.17,
				},
			},
			CorrodedMetal: {
				id: "9920589327",
				thermalProperties: {
					heatGlow: true,
					conductivity: 0.075,
					ignitionChance: 1 / 800,
					thermalResilience: -0.1,
				},
			},
			Foil: {
				id: "9466552117",
				thermalProperties: {
					heatGlow: true,
					neonGlow: true,
					conductivity: 0.125,
					ignitionChance: 1 / 250,
					thermalResilience: -0.5,
				},
			},
		},
		// Masonry / Stone
		...{
			Asphalt: GenericWithID("9930003046"),
			Basalt: GenericWithID("9920482056"),
			Brick: GenericWithID("9920482813"),
			CeramicTiles: GenericWithID("17429425079"),
			ClayRoofTiles: GenericWithID("18147681935"),
			Cobblestone: GenericWithID("9919718991"),
			Concrete: GenericWithID("9920484153"),
			CrackedLava: Objects.deepCombine(GenericWithID("9920484943"), { thermalProperties: { ignitionChance: 0 } }),
			Granite: GenericWithID("9920550238"),
			Limestone: GenericWithID("9920561437"),
			Marble: GenericWithID("9439430596"),
			Pavement: GenericWithID("9920579943"),
			Pebble: GenericWithID("9920581082"),
			Plaster: GenericWithID("14108671255"), // Surprisingly not flammable
			Rock: GenericWithID("9920587470"),
			Salt: Objects.deepCombine(GenericWithID("9920590225"), { thermalProperties: { neonGlow: true } }),
			Sandstone: GenericWithID("9920596120"),
			Slate: GenericWithID("9920599782"),
		},
		// Earth / Terrain
		...{
			Grass: {
				id: "9920551868",
				thermalProperties: {
					conductivity: 0.01,
					ignitionChance: 1 / 300,
				},
			},
			LeafyGrass: {
				id: "9920557906",
				thermalProperties: {
					conductivity: 0.01,
					ignitionChance: 1 / 150,
				},
			},
			Ground: {
				id: "9920554482",
				thermalProperties: {
					conductivity: 0.01,
					ignitionChance: 1 / 300,
				},
			},
			Mud: {
				id: "9920578473",
				thermalProperties: {
					conductivity: 0.01,
					ignitionChance: 0,
				},
			},
			Sand: {
				id: "9920591683",
				thermalProperties: {
					heatGlow: true,
					conductivity: 0.1,
					ignitionChance: 0,
				},
			},
		},
		// Ice / Cold
		...{
			Ice: {
				id: "9920555943",
				Friction: 0.02,
				FrictionWeight: 50,
				thermalProperties: {
					conductivity: 1,
					ignitionChance: 0,
				},
			},
			Glacier: {
				id: "9920518732",
				Friction: 0.02,
				FrictionWeight: 50,
				thermalProperties: {
					conductivity: 1,
					ignitionChance: 0,
				},
			},
			Snow: {
				id: "9920620284",
				thermalProperties: {
					conductivity: 1,
					ignitionChance: 1 / 2000,
				},
			},
		},
	} as const;
}

export type MaterialThermal = NonNullable<MaterialEntry["thermalProperties"]>;
export type MaterialSound = "Metal" | "Glass" | "Wood" | "WoodPlanks" | "Default";

/** A block material's identity, in saves, attributes and remotes: `Enum.Material.Value` for a built-in material */
export type GameMaterialId = number & { readonly ___nominal: "GameMaterialId" };

/** Everything a block's material decides in gameplay */
export type GameMaterial = {
	readonly id: GameMaterialId;
	readonly displayName: string;
	/** Picker thumbnail, an `rbxassetid://` url or "" */
	readonly texture: string;
	/** What `BasePart.Material` is set to */
	readonly engine: Enum.Material;
	/** A tiled image drawn over the engine material on every face, by `MaterialLookRenderer` on each client */
	readonly look?: {
		readonly color: string;
		readonly studsPerTile: number;
	};
	readonly physics: {
		readonly density: number;
		readonly friction: number;
		readonly elasticity: number;
		readonly frictionWeight: number;
		readonly elasticityWeight: number;
	};
	/** Multiplies block health */
	readonly strength: number;
	/** As authored, without the defaults filled in: its readers fall back differently */
	readonly thermal: MaterialThermal | undefined;
	readonly sound: MaterialSound;
};

export namespace GameMaterials {
	const sounds: { readonly [k in Enum.Material["Name"]]?: MaterialSound } = {
		Metal: "Metal",
		Glass: "Glass",
		Wood: "Wood",
		WoodPlanks: "WoodPlanks",
	};

	export const plastic = Enum.Material.Plastic.Value as GameMaterialId;

	export function of(material: Enum.Material): GameMaterialId {
		return material.Value as GameMaterialId;
	}

	/**
	 * The game's own materials, numbered from 100001: Roblox's 45 materials use values up to 2311 (read 2026-12-02).
	 * An id is save data, never renumbered or removed
	 */
	const custom: readonly GameMaterial[] = [
		{
			id: 100001 as GameMaterialId,
			displayName: "Carbon Fiber",
			texture: "rbxassetid://75006028148736",
			engine: Enum.Material.SmoothPlastic,
			// placeholder weave
			look: {
				color: "rbxassetid://75006028148736",
				studsPerTile: 4,
			},
			// density is real CFRP in g/cm³, Roblox's unit; friction and bounce are Plastic's, the surface being epoxy
			physics: { density: 1.6, friction: 0.3, elasticity: 0.5, frictionWeight: 1, elasticityWeight: 1 },
			// health is density × (1 − elasticity) × strength: 1.6 × 0.5 × 9.6 ≈ 7.7, 1.3× Metal's 7.85 × 0.75
			strength: 9.6,
			thermal: {
				heatGlow: false,
				neonGlow: false,
				conductivity: 0.04,
				ignitionChance: 1 / 20000,
				thermalResilience: 0.7,
			},
			sound: "Default",
		},
	];

	// a plain id set, so the serializer can check ids where PhysicalProperties is unavailable
	const ids: ReadonlySet<number> = new Set([
		...Enum.Material.GetEnumItems().map((m) => m.Value),
		...custom.map((m) => m.id),
	]);
	export function isKnown(id: unknown): id is GameMaterialId {
		return typeIs(id, "number") && ids.has(id);
	}

	/** Roblox's materials a player can build or paint with, in `Enum.Material` order */
	export const builtInPickable: readonly GameMaterialId[] = Enum.Material.GetEnumItems()
		.except([Enum.Material.Water, Enum.Material.Air])
		.map(of);
	/** Every material a player can build or paint with: the built-in ones, then the game's own */
	export const pickable: readonly GameMaterialId[] = [...builtInPickable, ...custom.map((m) => m.id)];

	const builtIn = (material: Enum.Material): GameMaterial => {
		const own = Materials.Properties[material.Name];
		const engine = new PhysicalProperties(material);

		return {
			id: of(material),
			displayName: Materials.getMaterialDisplayName(material),
			texture: Materials.getMaterialTextureAssetId(material),
			engine: material,
			physics: {
				density: own?.Density ?? engine.Density,
				friction: own?.Friction ?? engine.Friction,
				elasticity: own?.Elasticity ?? engine.Elasticity,
				frictionWeight: own?.FrictionWeight ?? engine.FrictionWeight,
				elasticityWeight: own?.ElasticityWeight ?? engine.ElasticityWeight,
			},
			strength: 1,
			thermal: own?.thermalProperties,
			sound: sounds[material.Name] ?? "Default",
		};
	};

	// built on first use: PhysicalProperties does not exist where the module is loaded headlessly
	let byId: ReadonlyMap<number, GameMaterial> | undefined;
	function all(): ReadonlyMap<number, GameMaterial> {
		if (byId) return byId;

		const map = new Map<number, GameMaterial>();
		for (const material of Enum.Material.GetEnumItems()) {
			map.set(material.Value, builtIn(material));
		}
		for (const material of custom) {
			map.set(material.id, material);
		}

		return (byId = map);
	}

	/** An unknown id is Plastic, what a block with no material has always loaded as */
	export function get(id: GameMaterialId): GameMaterial {
		const map = all();
		return map.get(id) ?? map.get(plastic)!;
	}

	/** The material's physics as a part property, the five values `SharedBuilding.paint` has always set */
	export function physicalProperties(material: GameMaterial): PhysicalProperties {
		const p = material.physics;
		return new PhysicalProperties(p.density, p.friction, p.elasticity, p.frictionWeight, p.elasticityWeight);
	}
}
