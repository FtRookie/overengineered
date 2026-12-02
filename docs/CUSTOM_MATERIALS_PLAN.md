# Custom Materials — Plan

> Status: steps 1 to 4 done (uncommitted). Carbon Fiber is id 100001. A placeholder look is drawn client-side by
> `MaterialLookRenderer` (colour image only: scripts cannot set a Texture's normal or roughness map, which needs the
> PluginOrOpenCloud capability; a PBR look needs Studio-made Texture templates cloned at runtime). Background on today's system: [MATERIALS.md](MATERIALS.md).
> First custom material: **Carbon Fiber**.

## Goal

A material is a game-defined entry that owns **every** gameplay property a block's material decides: physics, health,
heat, sound and engine behaviour. It is an **in-place swap**: everywhere a block's material is `Enum.Material`
today, it becomes `GameMaterial`. Roblox's enum is left as one field of an entry (the engine material the part is set
to). No `MaterialVariant` anywhere.

**Appearance is out of scope.** A custom material looks like its engine material. The look can be added later as
an optional field without touching saves; the Studio findings on drawing one are in [Appendix: appearance](#appendix-appearance).

## Design

### 1. Registry: one table for every material

`GameMaterials` (in `src/engine/shared/data/Materials.ts`, replacing `Materials.Properties`):

```ts
type GameMaterial = {
	readonly id: number;                 // save identity: Enum.Material.Value for built-ins, 100001+ for custom
	readonly displayName: string;
	readonly engine: Enum.Material;      // what part.Material is set to
	readonly thumbnail: string;          // picker tile; a custom entry reuses its engine material's for now
	readonly defaultColor: Color3;
	readonly physics: { density; friction; elasticity; frictionWeight; elasticityWeight; acousticAbsorption };
	readonly strength: number;           // multiplier on health, replaces deriving it from density
	readonly engineMultiplier?: number;  // rocket/RCS/gravi engines, today Density / 2
	readonly thermal: { heatGlow; neonGlow; conductivity; ignitionChance; thermalResilience };
	readonly sound: "Metal" | "Glass" | "Wood" | "WoodPlanks" | "Default";
	readonly transparency?: number;      // Glass's 0.3
};
```

- Every built-in material becomes an entry **generated** from `Enum.Material` plus today's overrides, so all existing
  behaviour is reproduced from one table. Its `id` is its `Enum.Material.Value`, the number saves already hold.
- Custom entries are written by hand, numbered from 100001. Roblox's 45 materials use values up to 2311 (read in
  Studio, 2026-12-02), so the ranges cannot meet. **An id is save data**: never renumbered or removed.

**What Roblox's docs fix for the physics fields** (Creator Docs: *Materials*, *Roblox units*, `PhysicalProperties`):

- Density is real g/cm³: water is 1 RMU/stud³, and Roblox recommends keeping its standard units. So a real-world
  density goes in as is (Carbon Fiber 1.6).
- The engine clamps density to 0.0001–100, friction to 0–2, elasticity to 0–1, and both weights to 0–100. The
  registry should keep its values inside those ranges so the stored number is the one the engine uses.
- A part's own `CustomPhysicalProperties` outranks every material setting, so setting it per part (as
  `SharedBuilding.paint` already does) is the supported way to give any part a material's physics.
- `PhysicalProperties` has a sixth field, `AcousticAbsorption` (0–1, reverb under acoustic simulation). The paint code
  uses the five-argument constructor; the registry carries the sixth so a material can set it.
- Roblox's own route to custom materials is `MaterialVariant` with physics set in the Material Manager. This plan does
  not use it: a variant must extend a built-in material.

### 2. Every consumer reads the registry

Today several systems derive gameplay from the *engine's* defaults, not from `Materials.Properties`:

| Consumer | Today | After |
|---|---|---|
| Part physics | `Materials.Properties` overrides, else `new PhysicalProperties(material)` (`SharedBuilding.paint`) | `entry.physics` |
| Block health | `Density × (1 − Elasticity) × ElasticityWeight` (`ServerBlockDamageController:742`) | the same × `entry.strength` |
| Heat | `Materials.Properties[name].thermalProperties` (damage controller, `HeatGlowEffect`) | `entry.thermal` |
| Engine power | `new PhysicalProperties(material).Density / 2` (Rocket, RCS, Gravi engines) | `entry.engineMultiplier ?? density / 2` |
| Wing, servo, ballast density | `new PhysicalProperties(…)` (`WingsBlocks:104`, `ServoMotorBlocks:299`, `BallastBlock:66`) | `entry.physics` |
| Impact sound | `part.Material.Name` (`ImpactSoundEffect:34`) | the block's entry `sound` |
| Pickable list | `Enum.Material` minus Water/Air (`BuildingManager`) | registry entries |

For built-ins these give the same numbers as now; that step ships first and on its own, and is checked by reading each
value before and after.

### 3. Identity in code, remotes and saves

- The type `Enum.Material` in the ~20 building, paint and GUI sites becomes `GameMaterialId` (the number), and code
  looks up the entry with `GameMaterials.get(id)` where it needs one. Part-level reads (a part tagged
  `STATIC_MATERIAL`, impact sounds) map `part.Material` with `GameMaterials.of`. Terrain code keeps
  `Enum.Material`; it is not block material.
- Remotes (`paintBlocks`, place) carry the id; `PlacementValidation` checks it is a registry key.
- **Save: no format change.** `mat` stays one number, now the `GameMaterial` id; the block model's `material`
  attribute likewise. Every existing save and attribute already holds a valid id, so there is no new serializer
  version and no migration. Only `EnumMaterialSerializer` changes: it looks the number up in the registry instead of
  `Enum.Material`, and Plastic stays the default that is left out of saves.
- **Downgrade window:** a server still on the previous version finds no material for 100001, loads the block as
  Plastic, and would save it back as Plastic. The publish restart closes that window; the first custom material
  should ship with a restart.
- Load-test on a real pre-change save before any merge, checking every block's material survives a load and save
  unchanged.

### 4. Picker and tools

- `MaterialChooser` tiles come from the registry, with the display name telling a custom entry apart from its
  engine material.
- The pipette reads the block's `material` attribute, not `part.Material`.
- `ConfigControlMaterial`, the paint/build/edit/polygon tools and `ClientBuilding`'s undo record carry the id.
- The "use every material" achievement keeps counting built-ins only, so it is not changed by adding materials.

## Carbon Fiber — the first entry

| Field | Proposed | Why |
|---|---|---|
| engine | SmoothPlastic | what it looks like for now; dark grey as its default colour |
| density | 1.6 | real CFRP ≈ 1.55–1.6 g/cm³; Roblox densities are real g/cm³ for Metal (7.85, steel), Foil (2.70, aluminium), Glass and Concrete (2.4) |
| strength | 9.6 | block health is density × (1 − elasticity) × elasticity weight × strength (`ServerBlockDamageController`): 1.6 × 0.5 × 9.6 ≈ 7.7, 1.3× Metal (7.85 × 0.75 ≈ 5.9). The earlier 6.5 assumed health was density alone and gave 0.88× Metal |
| friction / elasticity | 0.3 / 0.5, weights 1 / 1, acoustic absorption 0.3 | Plastic's, read in Studio: the surface is epoxy, which handles like plastic |
| thermal resilience | 0.7 | highly heat resistant: highest of any real material in the table (stone 0.5, Cardboard 0.6, Default 0.3, metals negative); ForceField's 1 is the only higher value |
| ignition chance | 1 / 20000 per tick | close to Glass (1 / 30000); metals are 1 / 1200, stone 1 / 300, Plastic 1 / 200 |
| conductivity | 0.04 | between Plastic (0.01) and Metal (0.08): carbon conducts heat far better than plastic, far worse than metal |
| heat glow / neon glow | off / off | |
| sound | Default, Plastic's group | Plastic has no group of its own, so it plays the Default set, which is the Metal impact sounds (`ImpactSoundEffect:16`) |

## Order of work

1. **Registry, built-ins only.** Every consumer reads it; numbers checked unchanged. No save or remote change.
2. **Identity swap.** `Enum.Material` → `GameMaterial` in code, remotes, validation and the serializer lookup;
   load-tested on a real save.
3. **Carbon Fiber entry**, picker and pipette.
4. Studio pass: place, paint, scale, ride, damage, heat and reload Carbon Fiber; reload an old save.

Custom materials are always free.

## Open questions

1. The heat numbers are a first pass: tune them by burning a Carbon Fiber block beside Plastic and Metal in Studio.

## Appendix: appearance

Not part of this work. What the Studio tests (2026-12-02) settled, for when it is:

| Finding | Evidence |
|---|---|
| A `MaterialVariant` must extend a built-in material | its `BaseMaterial`; rejected for that reason |
| `SurfaceAppearance` works on MeshParts only, and most of its properties cannot be set by scripts | Creator Docs; the basic Block is a `Part` |
| A `Texture` per face draws an uploaded image on any part, Part or MeshPart | Block, Ball and cylinder connectors in Studio |
| `Texture.ColorMap` alone draws nothing; it renders once a `NormalMap` or `RoughnessMap` is also set | Docs: a normal/roughness/metalness/emissive map "makes the Decal a PBR surface" |
| A PBR `Texture` (colour + normal + roughness) shows relief and highlights on a plain `Part` | carbon-fibre weave test |
| `Texture.Color3` tints the image; the part's own colour is hidden under an opaque image | orange test cube |
| Curved MeshParts get each face's image projected flat, stretched along the curve | Ball, cylinder connectors |
| `Model:ScaleTo` multiplies `StudsPerTile`; the game's own scaler does not use it | 8 → 32 at scale 4 |

Six textures per part make a 3000-block build 18,000+ instances, so a client-side renderer watching the `material`
attribute would beat creating them on the server and replicating them. Uploaded test assets: carbon-fibre colour
`75006028148736`, normal `120895620248758`, roughness `109334047290654`.
