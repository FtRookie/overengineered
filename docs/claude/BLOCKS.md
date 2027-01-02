# Block System Architecture

Ids, registration, definitions, logic classes, value sentinels, and the input-subscription decision tree.

> Extracted from `CLAUDE.md`, which keeps the tripwires and routes here for detail.

The logic block system is the core of the game. Understanding it is required for most work in `src/shared/`.

## Block IDs and save data

The `id` field on a `BlockBuilder` is the stable identifier used to persist player save data. **Renaming an `id` string breaks existing saves.** Two forms:

- **Explicit `id:`** — set directly on the exported `const` in a block's own file (e.g. `id: "tpscounter"`).
- **Key-as-id** — blocks in `src/shared/blocks/blocks/grouped/BuildingBlocks.ts` use `BlockBuildersWithoutIdAndDefaults` (no explicit `id:`). `BlockCreation.arrayFromObject` converts the object's keys into the `id` for each entry. Renaming a key in that object is therefore also a breaking save-data change.

## Registering a block

The `BlockBuilder` export lives at the **bottom of the block's own file** (e.g. `LuaCircuitBlock.ts` exports `LuaCircuitBlock` at the end). Logicless blocks (no `BlockLogic`) go in `src/shared/blocks/blocks/grouped/BuildingBlocks.ts`. Once defined, the export is imported and added to the array in `src/shared/SandboxBlocks.ts` to appear in-game.

## Weapon blocks

`weaponConfig.type` decides a block's part in a gun, worked out by `WeaponModuleSystem` from what each marker in the model's
`moduleMarkers` touches:

- `CORE` fires what its `projectile` names. It reads `module.outputs`, the free muzzles its shots leave through; the array is a new one only when
  something in it changed. A core never leads into another core.
- `PROCESSOR` (barrel, muzzle, lens) passes the shot on. `allowedBlockIds` of a marker names what may follow, and the bore
  has to line up within 5°; turning about the bore is fine.
- `FILLER` (bore evacuator) passes the shot on like a processor and does nothing to it.
- `UPGRADE` (Plasma Upgrade) adds its modifier to the block it touches, from whichever of the two has the marker. It never fires.

A part that only passes the shot on needs no logic: `WeaponConfig.passing` makes its config. The parts of a gun are listed together in the
file of its firing block, whose logic gives `WeaponFiring` a function that sends off one shot. A machine gun's `ammo` input picks a modifier
from its config's `ammo`; the server reads the choice from the block's settings when the ride starts.

A marker with `emitsProjectiles` and nothing in front fires. Any block touching it closes it: in build mode muzzles are
yellow when free, green when they lead on and purple when blocked; red marks the side a shot comes in by. The client agent's `weapons` command prints the graph.

The server builds the same graph from the build as it stands when a ride starts (`ServerWeapons`, agent `weapons`). On the server and
for other players a marker stays where the ride began, so take a muzzle's place from its block's pivot (`ServerWeapons.muzzleAt`), never
from the marker part.

## Defining a block

A block is a plain object `satisfying BlockBuilder`, exported as a `const`. The `BlockCreation.defaults` spread covers model/weld/category resolution for standard cases:

```ts
export const MyBlock = {
    ...BlockCreation.defaults,
    id: "myblock",
    displayName: "My Block",
    description: "...",
    logic: { definition, ctor: Logic },
    modelSource: {
        model: BlockCreation.Model.fAutoCreated("GenericLogicBlockPrefab", "LABEL"), // or a third argument: an image id in place of the text
        category: () => BlockCreation.Categories.other,
    },
} as const satisfies BlockBuilder;
```

## Creating a block from a new asset, over MCP

The worked example is the Corner Gearbox (`gearboxcorner`, `grouped/Gearboxes.ts`). The MCP commands are in
[STUDIO_MCP.md](STUDIO_MCP.md).

**Every block, new or changed:**

- Its weld regions must be defined, as instances (a `WeldRegions` folder, **Weld regions** below) or in code
  (`weldRegionsSource`). A block with neither does not work. Give a new block a folder rather than leaving it to the
  automatic ones.
- A physical or world-interacting block is checked visually: screenshot it (`screen_capture`) and look at it before
  reporting the work as done. Only pure logic blocks skip the visual check.

**Every new block:**

- A special sensor or a "hero block" (one a player builds a machine around) needs its own custom model. When the user
  has not provided one, give it a placeholder model made of a plain Block, and say that it is a placeholder.

**Where the model comes from.** `BlockCreation` walks `Placeable` in the asset tree. A model's lowercased name is its
block id, and its folder path is its build-menu category (`Mechanics/Gearboxes/GearboxCorner.rbxmx` →
`gearboxcorner` in Mechanics › Gearboxes). A new folder is a new category with no other registration.

**Editing it.** The asset sits in the edit place at `Workspace.Assets.Placeable.<path>`. Change it with
`studio-mcp.js luau edit <script>` while no playtest runs, then save with
`.claude/skills/run-overengineered/studio-save.ps1`; the watcher's `lune run savechanges` writes the `.rbxmx`. The
script sometimes prints `could not take the focus` and saves nothing, so retry until it prints `saved:`, and confirm
the change in the file. Tags are stored base64-encoded in the file, so a text search does not find them.

**What `BlockAssertions` and `npm run checkassets` require:**

- A `ColBox` Part as `PrimaryPart`: unrotated, 2×2×2 per grid cell, Anchored, Massless, CanCollide, Transparency 1,
  CollisionGroup `ColBoxExclusive`, welded by a `WeldConstraint` to the block's fixed part.
- Every part anchored in the file (ride mode unanchors them), `EnableFluidForces` off, colliding parts in
  CollisionGroup `Blocks`, unions with `UsePartColor`, no Ball or Cylinder `Part` shapes (`UNSCALABLE` exempts one).
- Complete welds inside the model, and no repeated part names on one level.

**What scaling requires**, which no check enforces (`SharedBuilding.scale`):

- Unique names among *all* siblings, attachments and constraints included. The scaler matches each copy to the
  original by name, so a repeated name scales the first instance twice and the second not at all.
- Unrotated parts, or parts turned in steps of 90°. Sizes and attachment positions are stretched along the part's own
  axes, which only map onto the block's axes for those. An attachment's orientation is never changed.

**Moving parts.** Join them with constraints between attachments (a hinge per rotating part, as in BearingShaft), and
add a `NoCollisionConstraint` between parts of the block that touch, or they rub against each other once unanchored.
Logic that adjusts the rig when a ride starts (BearingShaft banks its hinge's starting angle; the gearbox evens out its
joints under uneven scale) goes in the block's logic constructor, since the model is rebuilt on every ride.

**Weld regions.** A `WeldRegions` folder of Parts, which `BlockWeldInitializer` moves out of the model. Where a region
overlaps a neighbouring block's region, `PlotWelder` welds that neighbour to the part named by the region's `target`
attribute (without one, the first non-ColBox part). Use patches, not whole faces:

- A moving face gets a patch the size of the moving part (Driveshaft and BearingShaft: 0.6×0.5, 0.1 thick, centred on
  the face). A neighbour that overlaps regions targeting two parts that move against each other is welded to both and
  locks the joint.
- A fixed face gets a patch inset from the edges (1.5×1.5, 0.1 thick), so it cannot meet a region on the next face
  along their shared edge.
- A block with no folder gets automatic regions from `weldRegionsSource`.
- A block whose shape comes from its settings works its regions out from the placed block with `weldRegionsOf` on
  its definition (the Shape Block's plates over a loft's two ends); `PlotWelder` builds them again when its settings
  change, and returning nothing falls back to the asset's.

**Scaling weld regions** (`PlotWelder.scaleWeldColliders`). For automatic regions (`BlockWeldInitializer` marks their
model `automatic`) and the basic shapes (Block, Half Block, and `Blocks/` Balls, Beams, Cones, Cylinders, Trusses,
Wedges), scaling up keeps each region's edges at their distance from the nearest face of the ColBox
(`keptBorderEdge`): a face plate keeps its thickness, an inset patch its border, a slab its overhang, and only the face
grows. It works per region axis that points along a block axis, so a plate tilted within its face (a wedge's slope)
keeps its thickness; a slanted axis grows only by the smallest stretch among the block axes it crosses, because a
rectangle cannot follow a face skewed by uneven scale and any more reaches outside the block. Below scale 1 everything
shrinks with the block. Every other hand-made region scales proportionally: such a patch is often sized to one part
(a wheel's hub) and, grown to the face, would weld whatever touches the rest of it. A block can keep borders along one
model axis only, with `weldBorderAxis` on its definition: the shafts set `"Z"`, so their end caps keep their thickness
and 0.06-stud overhang along the length while still scaling across it (proportionally, a cap 20× long overhung 1.2
studs and welded shafts 2 studs apart).

Saves from before v40 keep their welds: the upgrader marks every block whose scale is not 1,1,1 with
`customData.legacyWeldRegions`, and `PlotWelder` scales a marked block's regions proportionally, as before. Measured on
119 real slots (45,551 blocks, 114,257 welds): without the marker the new regions add 755 welds and drop 675; with it,
none. v45 marks scaled shafts the same way, for `weldBorderAxis`.

A region change that would alter welds in existing saves keeps the old regions too. v47 lengthened the hub regions
of six wheels to their axle faces; each asset keeps its previous regions in a `WeldRegionsV46` folder
(`Block.weldRegionsV46`), the upgrader marks those wheels in older saves with `customData.weldRegionsV46`, and
`PlotWelder` welds a marked block with the old regions.

**Tags** (`TagUtils.allTags`), set per part with `CollectionService`, never on the model:

| Tag | Effect |
|---|---|
| `STATIC_MATERIAL` | Painting leaves the part's material. For accent materials that survive a repaint: the servo's and motor's Metal connectors carry it, without `STATIC_COLOR` |
| `STATIC_COLOR` | Painting leaves the part's colour |
| `TRANSPARENT` | Material and transparency changes skip the part, except that a paint Alpha below 1 scales the part's own opacity, and the build ghost keeps its transparency. Added automatically to every part with Transparency 1 |
| `NONCOLLIDABLE` | The block collision toggle (`recollide`) leaves the part. Added automatically to every part with CanCollide off |
| `ANCHORED` | The part stays anchored when ride mode unanchors the block |
| `BUILDONLY` | The server destroys the part when a ride starts, for every player (`ServerPartUtils.destroyBuildOnly`); the plot rebuild on ride end brings it back. For build-time markers such as the Flat seat's and Control Surface's direction arrows. Weld nothing structural to such a part |
| `ImpactStrong` | Doubles block health in `ServerBlockDamageController`, read from the block's primary part |
| `ImpactProof` | The part never takes impact damage |
| `OBSTACLEPROOF` | Kill planes (`KillPlane.ts`) ignore the part, so touching one does not break its joints |
| `LAVAPROOF` | Lava does not set the part alight; it still breaks off like on any kill plane |
| `UNSCALABLE` | Exempts a Ball or Cylinder part from the scaling assertion |
| `RADARVIEW` | Marks a radar's detection volume: radar sections skip it, and the radar warning receiver counts the ones touching it |
| `Mirror_Reflective` | Lasers reflect off the part (Glass also does) |

`fireproof` is defined but nothing reads it; 9 asset parts carry a capitalised `Fireproof`, which no TypeScript reads
either.

**Definition.** A block without logic is an entry in a grouped file (the key is the id; see [Block IDs](#block-ids-and-save-data)).
A family of related blocks gets its own grouped file, a `BlockBuildersWithoutIdAndDefaults` list exported through
`BlockCreation.arrayFromObject` (`TurnTables.ts`, `Gearboxes.ts`) and spread into `SandboxBlocks.ts`. A block with an
`InstanceBlockLogic` model type needs `npm run genvalidators` so its model validator exists.

**Testing in a ride**, from the client (`studio-mcp.js luau client`) in an agent playtest:

- Place with `building_place:InvokeServer({ plot, blocks = {{ id, location, color = { color, alpha }, material,
  scale?, collidable? }} })` and ride with `studio-mcp.js client ride`. `collidable = false` lets demo parts swing
  through each other.
- The owner's client simulates the machine, so it can drive a constraint directly (set a hinge to Motor) and read
  `CurrentAngle`. `part:GetConnectedParts(false)` lists what a neighbour was welded to.
- An Anchor block (`anchorblock`) on a fixed face holds a test rig in the air.
- To film, pin the camera with `RunService:BindToRenderStep(name, Enum.RenderPriority.Last.Value + 10, …)`; the game's
  camera overrides a one-off `CurrentCamera.CFrame` every frame. Record with the MCP `video_capture` tool.
- Riding saves the plot into the "Last run" slot. Delete the test blocks with `building_delete` afterwards.

## Block logic class

Blocks that access named model children (e.g. `VehicleSeat`, `GreenLED`) must use `InstanceBlockLogic<typeof definition, TModel>` where `TModel extends BlockModel` declares those children as typed fields. Do **not** use `BlockLogic` with `block.instance?.FindFirstChild(...)` — the optional chain hides a guaranteed crash when `instance` is undefined, and the cast to a concrete type discards the type safety.

```ts
type MyModel = BlockModel & {
    SomePart: BasePart;
};
class Logic extends InstanceBlockLogic<typeof definition, MyModel> { ... }
// access: this.instance.SomePart (typed, non-optional)
```

**Do not mark those children `readonly` by default.** A block's model is regenerated on every ride exit and
its parts can be swapped, so the reference is not fixed. `readonly` is for things that genuinely never change —
UI templates and the like. Much of the block tree marks it anyway (76 declarations do, 28 do not); follow the
28. `InstanceBlockLogic` already declares `readonly instance: TBlock`, which is the part that really is fixed —
and it is why `this.instance` is typed as your model while the constructor's `args.instance` is only
`BlockModel`. Read children off `this.instance`, never off the constructor argument, and no cast is needed.

All block logic extends `BlockLogic<typeof definition>`. The entire logic is wired in the constructor — there are no lifecycle methods to override. The constructor uses protected methods to subscribe to inputs:

- `onkRecalcInputs(keys, func, elseFunc?)` — fires when another block requests this block's output, but only when all listed inputs have valid values and at least one changed.
- `initializeInputCache(key)` — returns an auto-updating `{ get, tryGet, getType, tryGetType }` for one input (fed by `onk`, i.e. every-tick-on-change). Read it inside an `onTicc`. **This is the preferred way for a side-effect block that must act every tick from its inputs** (e.g. a weapon firing while held): no `ctx`, no manual `this.input[key].get(ctx)` + sentinel handling. Use only in blocks **without** any `*Recalc*` subscription — it rides on `onk`, which can run before recalc. **For a `connectorHidden` (config-only) input, read it once with `onkFirstInputs([key], ({ key: value }) => (state = value))` into a closure `let`, not an input cache.** Such a value is set in build mode and is constant for the whole ride (the logic is re-instantiated on each ride enter), so a per-tick cache read is wasted work. Plain `onk` would deliver the first value too (first availability counts as a change against the empty input cache — both methods share the same read path in `executeFuncWithValues` and differ only in `skipIfUnchanged` and disconnection), but it stays subscribed for the rest of the ride. Since 2026-12-07 a subscription whose inputs are all unwired is skipped after its first read, which still writes one cache mark per key every tick, and reads in full again whenever one of the block's input caches is cleared — wasted work for a value that never changes again. `onkFirstInputs` fires once when the value first arrives and disconnects. Every config-read block in the repo (`FunctionBlock`, `LuaCircuitBlock`, `SuspensionBlock`, `KeySensorBlock`, …) uses it; store the value and read the closure variable each tick.
- `initializeRecalcInputCache(key)` — same shape, but fed by `onkRecalcInputs` (recalc-only). Use with `onkRecalcInputs([], ...)` when you need inputs independently of each other (e.g. AND-gate that can short-circuit on `false` without both inputs being ready). Only for blocks **with** outputs — recalc never fires for an output-less block.
- `onTicc` / `on` / `onk` — fire every tick (not on-demand); avoid for pure logic blocks.

## Handlers run in registration order, and the first tick delivers everything at once

`onTicc`, `on`, `onk`, `onkFirstInputs` and `onFirstInputs` all subscribe to the block's one `ticked` signal, and
`ArgsSignal` calls its subscribers in the order they were connected (it stores them in an array). On the first tick
every configured value arrives in that one pass, so **a handler that depends on state another handler sets must be
registered after it**, or it acts on the default for that tick. A constant input never fires `onk` again, so a
first-tick mistake stays for the whole ride.

The infinite-torque blocks are where this bit:

- **Servo:** the `cframe` setup must run before the angle handler, which picks the weld or the hinge by
  `rotationWeld.Enabled`. The speed handler must also run before the angle handler: the weld tween reads its rate
  from `HingeConstraint.AngularSpeed`, which the model leaves at 0, so an angle sent first snaps instead of turning.
  The setup sends angle 0 first on purpose, so the configured angle is then tweened to from 0 at the configured speed.
- **Slider:** the `targetPos` handler runs before the `onFirstInputs` setup creates the fake prismatic, so the setup
  has to apply the current target itself, through the same percent-to-studs conversion (`targetStuds`).
- **Motor:** the `cframe` setup is registered before the speed handler, as in the servo. In Studio, a fixed 2 rad/s
  with infinite torque turned at 2 rad/s with the setup either before or after the speed handler; why the old order
  worked was not traced. The weld only sets the angle between Base and Attach, so which side visibly turns follows the
  assembly root (see REMOTES.md on root choice).

Until `60dc390f`, `ArgsSignal.Fire` also skipped the subscriber after one that disconnected itself mid-fire, so every
handler registered right after an `onkFirstInputs`/`onFirstInputs` missed the first tick. `tests/unit.luau` pins the
fixed behaviour.

## Output values are stored, not pushed

`output.x.set(type, value)` is a plain store (`LogicValueStorageContainer.set`), with no event. Setting the same
non-table value and type that is already stored does nothing at all, so the cached result and every wired consumer's
filtered copy survive; a table is always stored again, since a block may have mutated it in place. A consumer reads
on its own tick, and `onk`/`on` compare that read against the previous one (`executeFuncWithValues`,
`inputCachePrev[k] === value.value`), so a same-value write is harmless downstream — no need to guard `set(false)`
with "was it true". `tests/unit.luau` pins the skip. The flip side: a value that changes and reverts between two
ticks (`true` then `false` from two input events in one frame) is never seen; only the last stored value is read.

## Tick order, loops and registers

Reading a wired input pulls its source: `getOutputValue` ticks and recalculates the source first, once per tick. So in
wiring without loops, every reader sees its source's value from the same tick, whatever order the runner visits blocks
in. The runner's order (`logicPriority`, then add order) matters only for loops and for channels that are not wires,
such as radio.

A loop has no source-first order. A read that re-enters a block still being computed gets that block's stored value
from the previous tick. So the loop is cut wherever it is first entered, and that used to depend on runner order,
which comes from block uuids and differed between builds of the same circuit. `LogicLoops.cutLoops` (run by
`SharedMachine` at ride start) makes the cut fixed:

- It finds every loop group (strongly connected component of the wire graph).
- Every block in a loop group whose definition says `stateful: true` (the Memory family, Counter, Delay, Edge
  Detector, Impulse Extender/Generator, Value Extender/Delta, Numerical Filter, PID, Linear Easing, Spline Lerp,
  T flip-flop, SR latch, shift registers) is a register. **A new block whose output depends on earlier ticks must
  set it**, or a loop through it is cut somewhere arbitrary. Everything else passes values through.
- Any cycle left with no register (a latch built from gates) gets one: a Fallback in it if there is one, otherwise
  the block with the lowest uuid.
- Wires inside the loop that read from a register read its start-of-tick value (`readStartOfTick`, filled by the
  runner's `snapshotOutputs` before each tick). Wires leaving the loop read the fresh value as usual.
- The runner recalculates every register after its ordered pass, so a register nothing outside the loop reads (a
  gate chosen as a cut) still runs every tick.

So stateful blocks in the same loop see each other one tick late, and the result no longer depends on order.
Two cross-wired Memories swap every tick. A NOT wired to itself still never gets a value, and NOT → Delay → Fallback →
NOT keeps its timing. On a ride's first tick a register has no previous value yet, so its loop readers see
AVAILABLELATER for that one tick.

`logicPriority` orders the runner, lower first; blocks with equal priority run in uuid order. The tiers are
`BlockCreation.priority` (Sensor 100, Default 200, Output 300). A block that sets none takes its category's tier in
`BlockListBuilder`: Sensor for the Sensor category; Output for Display and the Movement, Mechanics, Weapons and Wings
actuators; Default otherwise. A value set on the block always wins.

## AVAILABLELATER vs GARBAGE

`BlockLogicValueResults` has two sentinels:

- `availableLater` — the source block hasn't produced a value yet this recalc cycle. Also occurs with circular logic (a block wired to itself or any dependency cycle, e.g. a NOT gate feeding back into its own input) — in that case it never resolves.
- `garbage` — unconfigured value by player (e.g. unwired input); will never produce a value.

These are returned by input storage when no value is set, and propagated through `BlockBackedInputLogicValueStorage` from wired sources.

`garbage` means *will never produce a value*, so it covers more than an unwired input: a burned block, and a destroyed one (the runner calls `disableAndBurn()` on any block whose tick throws, and a block whose model was destroyed throws every tick thereafter).

## Reading block state from outside — `getDebugInfo`

`getDebugInfo` is the read-only view of a block used by `LogicVisualizer` and the graphing tool. Three properties it must keep:

- **It never forces a recalculation.** It reads `isGarbage` and the stored value directly rather than calling `getOutputValue`, which recalculates the block as a side effect. A consequence worth knowing when debugging: an output nothing pulls reads as `AVAILABLELATER`, because nothing has asked it to compute.
- **It only trusts a stored output value while the block is enabled.** `OutputLogicValueStorage` retains the last value indefinitely — nothing clears it when a block stops running — so a dead block would otherwise keep reporting a stale value as though it were live.
- **Both inputs and outputs report sentinels.** An output holding nothing emits `GARBAGE`/`AVAILABLELATER` in its `type`, the same as an input.

**Pausing a ride does not disable blocks.** It is `BlockLogicRunner.stopTicking()`, which disconnects the tick loop; `isEnabled()` stays true throughout. Anything gating on enabled state therefore keeps working while paused — which is what makes the paused visualiser readable.

## CalculatableBlockLogic

For pure computation blocks (no side effects, output is a pure function of inputs), extend `CalculatableBlockLogic` instead. It automatically calls `disableAndBurn()` and propagates GARBAGE downstream when any input goes to GARBAGE. Override `calculate()` instead of wiring up handlers. It skips the tick/recalc signals: a read of its output reads its inputs once per tick and calls `calculate()` only when an input differs from the ones its stored outputs came from, so `calculate()` must not depend on anything but its inputs (it may still burn the block on bad input, and a mux sends its lamp update when the index changes). A read does not run its tick handlers first (only the runner's pass does), so it must not use `onTicc`/`on`/`initializeInputCache`. `missingInputs` picks what an input without a value does: `propagate` (default, as above), `partial` (`calculate` gets undefined; the AND-family gates and the muxes) or `hold` (outputs keep their values; Normalized to Absolute). A block that sets outputs itself returns an empty object. `calcInvariant` in `AgentClientCommands` checks that every evaluated block holds `calculate(its inputs)`.

## elseFunc convention

`garbage` and `availableLater` are handled the same way in `elseFunc` — both mean no valid value is available, so typically just unset the output:

```ts
(result) => {
    this.output.result.unset();
},
```

## Input type definitions

Use `BlockConfigDefinitions` for standard type sets:

```ts
types: BlockConfigDefinitions.any     // bool, number, vector3, string, byte, color, sound
types: BlockConfigDefinitions.number  // number only
types: BlockConfigDefinitions.bool    // bool only
```

For output types, use a plain string array — `types: ["bool"]`, `types: ["vector3"]`, etc. Use `Objects.keys(BlockConfigDefinitions.any)` only when the output must support all types (e.g. memory/passthrough blocks).

## Input display options

`inputOrder: [...]` on the definition controls the order inputs appear in the config UI. List all input keys in the desired display order.

**It is a complete list, not a partial override — every input key must appear in it, and every entry must be a real input key.** Adding an input without extending `inputOrder` throws when the config menu is opened (`Some definition keys were not present in the order`, `BlockConfigControls.ts:1663`); leaving a stale entry behind after removing an input throws the mirror error on the next check. `npm run check` catches both before Studio — step 6 runs `BlockAssertions.checkDefinitionOrder`, which reports `invalid inputOrder` in either direction. **It cannot see a definition whose `input`/`output` is composed rather than literal** (a `deepCombine` call, a spread, or an object filled by a loop); those are listed with their reason in `tests/generated/BlockDefinitions.generated.json` and counted on every run, so check there before assuming a block is covered — see [BUILD_AND_TOOLING.md](BUILD_AND_TOOLING.md). `outputOrder` follows the same rule and the same assertion, but fails silently rather than throwing: an unlisted output simply never appears in the graph picker or `getDebugInfo`.

`connectorHidden: true` on an individual input prevents the player from wiring that input from the logic system at runtime — the value is treated as a constant set via the config panel only (e.g. `imin`/`imax` on the PID controller). Read such an input once with `onkFirstInputs([key], …)` rather than `initializeInputCache` or `onk` (see the input-subscription notes above) — it's set in build mode and constant for the ride, so any per-tick read or change-check after the first delivery is wasted; `onkFirstInputs` delivers once and disconnects. When the value is needed from an event handler or anything else that can run before the first tick, use `initializeConfigCache(key)` instead: same `get`/`tryGet` shape as an input cache, but it reads the constant straight from the input's storage with no per-tick subscription. Measured costs of every method: [BLOCK_LOGIC_PERFORMANCE.md](../BLOCK_LOGIC_PERFORMANCE.md).

`configHidden: true` hides the input from the config menu UI, reducing visual clutter for inputs that don't need to be manually configured (e.g. the 16 I/O nodes on LuaCircuit). When `configHidden: true` and `connectorHidden: false`, the connector will still appear on the block face if something is wired to it.

## Client-only handlers in block constructors

Block logic is effectively client-only at runtime, and only runs on the **owning player's client** — not on spectating clients. The server instantiates block logic solely for initialization and test plane purposes — no block in the codebase does meaningful work server-side (confirmed: zero `RunService.IsServer()` calls exist in any block file). Treat the owning client as the only real execution environment when writing block logic.

Any handler that calls a client-only API — `C2SRemoteEvent.send()`, `Players.LocalPlayer`, machine state, etc. — must be registered **after** `if (!RunService.IsClient()) return`, or guard internally with the same check. Calling a client-only API on the server throws at runtime.

## Sounds in a block model

A Sound in a block model needs no code to load: a placed block is a clone the server made, so it arrives on every
client with its `SoundId`. The client's own copy of the template is deferred (empty `SoundId`, the id in an
attribute) until a block of that kind first appears, so a clone the client makes itself is silent: build-tool
previews and tutorial targets stay that way, and `Ponder.placeBlock` calls `Sound.load` on each Sound of its clone.
Anything else that clones a template on the client and plays its sound must do the same. Never read `TimeLength`
before `IsLoaded`. The rules and the measurements behind them: "Sounds" in [PERFORMANCE.md](PERFORMANCE.md).

## Positions read on the tick come from the block itself

Measured in Studio on 2026-12-08 with the Proximity Scanner on a build moving at 100 to 2000 studs/s; the Creator
Docs say neither.

- **A loose part made to follow a block is not where the block is.** The scanner's detection sphere is unwelded and
  moved onto its block before every physics step. By the logic tick it sat up to 1.25 studs off the block at 100
  studs/s, 6 at 500 and 16 at 1000, ahead or behind, and on other passes not off at all. A check against it
  connected receivers that were out of range for single ticks.
- **A spatial query can miss a fast part.** With the sphere moved back onto the block right before the call,
  `GetPartsInPart` and `GetPartBoundsInRadius` both missed a part 1 stud away on the same rigid build about once in
  300 ticks at 500 studs/s. The same test computed from the part's `CFrame` and `Size` never missed.

For a per-tick overlap between blocks, read `PrimaryPart.Position` and the parts' `CFrame`, and do the maths:
`sphereReachesPart` in `ProximityBlocks.ts` is the worked example. Neither fault shows at rest.

## `static readonly` scope in blocks

- **`static readonly` scope in blocks** — values referenced inside `definition` must be module-level constants (definition is declared before the class). `static readonly` is for class-associated data only used within the class itself (e.g. derived constants, lookup tables). **Exception: `events`.** Blocks that have server middleware use a module-level `const events = { ... }` (e.g. Screen, Button, Speaker) — this is the established pattern. `static readonly events` appears in Particle/Tracer but those share one lineage; `const events` is the convention for middleware blocks.

## `initializeInputCache` — `get()` vs `tryGet()`

- **`initializeInputCache` — `get()` vs `tryGet()`.** The two are *identical at runtime* — both return the value or `nil`; they differ only in the declared TypeScript type, so `get()` merely claims the result is non-optional. It does not assert. Use `get()` only where `nil` is harmless (`if (!cache.get()) return`), and `tryGet() ?? fallback` everywhere the value is consumed — for arithmetic an unset cache yields `nil` and crashes the math one line later, and in a payload it silently becomes a missing field. A `get() ?? fallback` is not wrong at runtime, but the type checker believes the fallback is dead code and a later cleanup will delete it.

## Reading inputs every tick

- **Reading inputs every tick** — a side-effect block that acts every tick (weapon hold-to-fire, motor) takes one `initializeInputCache(key)` per needed input, then reads them inside `onTicc(ctx => …)` via `cache.get()` (guarded/boolean) or `cache.tryGet() ?? fallback` (arithmetic). Prefer this over reading `this.input[key].get(ctx)` directly (which returns a `garbage`/`availableLater` sentinel you must guard) and over caching one combined object via `on`. For PID-style logic that needs all inputs **plus `dt`** in lockstep, the combined `on`-cache is still fine: type it `AllInputKeysToObject<(typeof definition)["input"]> | undefined` (from `blockLogic/BlockLogic`), declare it `undefined` (no zero-filled dummy), let `on` populate it, and guard `if (inputValues === undefined) return` at the top of `onTicc`.
