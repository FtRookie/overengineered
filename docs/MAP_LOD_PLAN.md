# NEW MAP: visibility regions and LOD (plan)

Status: plan only. Nothing has been built.

## Goal

Most players spend most of their time at their plot, and from there much of the map can never be seen. Cut client
memory, physics and object count by:

1. not loading what cannot be seen from where the camera is (hand-authored regions), and
2. loading a simplified version of what can be seen but is far away (distance LOD).

## Constraints

- **StreamingEnabled is on in place.rbxl (2026-12-23; NEW MAP 2026-12-18).** It broke the game before because the client waits for
  map content that had not streamed in. Everything the client waits for, or reads once, is a Persistent model: the
  base (`Map.Permanent.Base`), `Atmosphere`, every plot (Models, not Folders), every unloadable (Models;
  `Map.Unloadables` carries a `count` attribute that `MapLoadingConfigurator` waits for) and the `TrackSwitch`
  models, `IslandMesh`, `Triggers`, `SpawnPositions` and each runway's `ILS`. They arrive whole, but up to 4 s after
  `game.Loaded`. In place.rbxl some unloadables are Folders whose parts stream; hiding one still works. `StreamingIntegrityMode` is Disabled so play never pauses. Measured under the A06, quality 1, 4G presets:
  client instances 362k → 87k, load 6.7 s → 1.7 s, frame at the plot about 20 → 16.5 ms.
- **Clients never receive the triangle terrain.** They get the baked chunks; SLIM and a larger streaming radius keep
  the distance visible. Not built yet.
- **Trees are stored, not grown on the client.** `FoliageGrove.bake()` (Studio command bar) grows every region against
  the full map and stores each region's trees on it (16 bytes a tree). Re-run it after changing the map or a region.
- **Instance writes are serial.** Parallel Luau cannot create, parent or edit instances in the parallel phase.
  `AssetService:CreateEditableMeshAsync`, `CreateMeshPartAsync` and `MeshPart:ApplyMesh` are Unsafe. Parallel only
  helps with computation.
- **Unloading must be budgeted per frame.** `docs/TERRAIN_OPTIMIZATION.md` records a 418 ms freeze from destroying
  chunks synchronously.
- **MeshPart.RenderFidelity Automatic** (Highest under 250 studs, Medium 250–500, Lowest 500+) does nothing for
  2-triangle wedges.

## Current cost (counted live, 2026-12-17)

| Group | Parts | Collide on |
|---|---|---|
| Triangle terrain | 67,214 wedge MeshParts | all |
| Ring road | 17,912 | 13,393 |
| Mountain road | 9,031 | 5,608 |
| Gallery road | 6,208 | 3,662 |
| Everything else | about 4,500 | |
| **Total** | **104,835** | |

`docs/TERRAIN_OPTIMIZATION.md` attributes triangle terrain cost to object count, from culling (about 57%) and physics
(about 30%), not to geometry.

## Design

### 1. Authority split

- **Server:** keeps the full-detail map as parts (outside replicated containers, e.g. ServerStorage, plus whatever
  server physics needs in Workspace). Collisions for server-owned physics stay exact.
- **Client:** receives a table of baked mesh asset ids, not parts, and builds only what the rules below allow. Collision near the
  player comes from the full-detail tier, which is always loaded around the camera.

Open question: what the server itself needs in Workspace (server-owned vehicles, NPCs). Measure before deciding
whether the server also unloads by region around players.

### 2. Baked chunk meshes

The map is baked into meshes in a **2048-stud grid**. The current extent (about x -12,000..10,100, z -3,700..21,000) is
about 11 × 12 chunks, of which roughly 100–130 have content.

- **Per chunk:** one uploaded mesh asset per LOD tier (section 5). The client receives only a small table of
  (chunk, tier, region) → mesh asset id and creates MeshParts from it, so the map itself never replicates as parts.
- **Split by region inside a chunk.** A 2048 chunk is too coarse to hide whole: one chunk can hold both sides of a
  ridge. The bake cuts each chunk's mesh along the visibility region boundaries (section 3), so each chunk is one mesh
  per (region, tier), and a hidden region drops only its own pieces.
- **To verify before baking:** the per-mesh triangle and size limits for uploaded meshes. A full-detail 2048 chunk may
  exceed them and need splitting further. Also the collision fidelity and cost of one large terrain MeshPart, and
  whether a MeshPart created on the client loads its mesh only on demand.
- **Roads and props:** a per-chunk list of (asset reference, CFrame, size, colour) entries, so the client clones from a
  small set of templates. Roads may also be baked into the terrain mesh at the Mid and Far tiers.

### 3. Hand-authored visibility regions (physically impossible lines of sight)

Authored in Studio as invisible, non-colliding, non-queryable box parts:

- **Viewer zones** (`Map.Visibility.Zones`): where the camera may be. Each zone carries a `Hides` attribute listing the
  content regions that cannot be seen from it. The hide list lives on the zone, not in a central table.
- **Content regions** (`Map.Visibility.Regions`): named volumes. A chunk belongs to every region whose volume it
  touches, and it is hidden only when all of them are hidden.
- **Ceiling:** the top of a zone box is its ceiling. Above it, nothing is hidden, because planes from the airport can
  see the whole map.
- **Runtime:** use the **camera** position, not the character, because zooming out sees over ridges. Hide the union
  of the `Hides` lists of the zones containing the camera. Outside every zone, hide nothing. Use a small margin
  (hysteresis) when leaving a zone so that standing on its edge doesn't make content flicker in and out.

First draft of regions, to be adjusted by hand:

- Plots zone: hides the east face of the mountain and the far side of the summit (the red area in the screenshot).
- Port/Town, Airport and the gallery road, each with the faces their ridges block.

### 4. Line-of-sight checker (run in Studio after every terrain edit)

For every zone and hidden region pair:

- Sample eye points through the zone volume, up to the ceiling and the maximum camera distance.
- Sample target points on the region's terrain, road and prop surfaces.
- Raycast against the full-detail map. Report every clear line of sight with its position, so the region can be
  shrunk or the ridge raised.

This is the heavy computation. It can run on an Actor pool (the `TerrainChunkRenderer` pattern of 16 Actors with a
semaphore) and must be batched, capped and memory-checked like any long loop.

### 5. Distance LOD for what is visible but far

Each chunk has tiers, chosen by the distance from the camera to the chunk's bounding box:

| Tier | Distance (to tune) | Terrain | Roads and props |
|---|---|---|---|
| Near | the camera's chunk and its 8 neighbours | full baked mesh, collision on | full models |
| Mid | 2–3 chunks away | decimated baked mesh, no collision or query | simplified models or merged proxy parts |
| Far | beyond | heavily decimated baked mesh | single proxy part (box or silhouette) per cluster, or nothing if smaller than a few pixels |

With 2048 chunks, the tier is chosen per chunk by ring distance from the camera's chunk rather than by a fine distance.
Near must include the neighbours, because the camera can stand on a chunk edge.

**Collision follows simulation, not the camera.** In ride mode the server hands the player's client network ownership
of every part of their machine (`RideMode.ts` → `ServerPartUtils.switchDescendantsNetworkOwner`). Disconnect and
propellant blocks do the same for pieces they release. That client simulates those parts wherever they are. If a
player sets something down and flies away, it sits on a chunk that client has dropped to Mid or Far, or hidden
entirely, and it falls through the map. So a chunk is loaded at Near tier (collision and query on) on a client when
either of these holds:

- it is in the camera's Near ring, or
- it is within a margin of any assembly this client simulates: the assembly roots of the player's own plot blocks,
  including released pieces still under the plot.

A chunk kept only for simulation does not need to render. It can be a collision-only copy (Transparency 1, CastShadow
off), so it costs physics but not drawing, and it ignores the region hide lists. The margin also covers client-side
raycasts by the player's machine, such as sensors and lasers. Use the longest sensor range in the game, so a machine
parked by a hidden region still sees the terrain there.

Other players' parts and parts owned by the server need no collision on this client. Their owners simulate them, and
the server keeps the full map.

- **Simplified meshes are baked offline** with the chunk meshes (Blender Decimate, as part of the export, shrinkwrap
  and refine pass). Chunk borders must match across tiers to avoid cracks. Either lock the boundary vertices during
  decimation, or add a short vertical skirt around each chunk.
- **Props:** a per-template proxy (e.g. a single coloured box for a building, or a cylinder for a tank) is authored
  once and reused.
- **Hysteresis between tiers:** switch up at distance d and back down at about 1.1 × d.
- **Runtime building:** `AssetService:CreateMeshPartAsync` from the baked asset ids (yields, serial), or cloning a
  pre-made MeshPart template per (chunk, region, tier) kept out of replication.

### 6. Runtime loop (client)

1. Every few frames, read the camera position: find the zone (hide set) and each chunk's distance tier. This is cheap
   and serial; Parallel Luau is only worth it if profiling says otherwise.
2. Diff against the loaded state to get a queue of (chunk, tier) changes, nearest first.
3. Apply a few changes per frame within a time budget. Load the new tier before removing the old one, so no gap shows.
4. Parallel Luau has little to do at runtime with baked meshes; it stays for the offline line-of-sight checker.

### 7. Editing the map after the bake

The map keeps changing: terrain fixes, roads, the railway, regions moved by hand. Baked meshes are build output, never
the thing that gets edited.

- **One source of truth per phase.**
  - Until the Blender pass: the editable Studio map (triangle terrain, road and prop parts), kept in the place under a
    `MapSource` folder that does not replicate to clients. All edits, by hand or over MCP, happen there.
  - After the Blender pass: the Blender file becomes the source for terrain. Studio edits to terrain then go back
    into Blender, or are made there, so the two never diverge. Roads and props stay Studio parts.
- **Editing view.** A Studio-only toggle shows `MapSource` in Workspace and hides the baked meshes, or the reverse,
  so edits are made against the real geometry and the bake can be previewed.
- **Rebake only what changed.** Store a hash of each chunk's source contents with its baked asset ids. After an edit,
  the bake re-cuts, decimates and uploads only chunks whose hash changed, and updates the id table. An edit that
  touches a region boundary dirties every chunk the boundary crosses.
- **Re-check after every edit.** Run the line-of-sight checker for every region the dirty chunks belong to, because
  raising or lowering terrain can open or close a line of sight. A region pair that starts leaking blocks the publish
  until the region or the terrain is fixed.
- **Publish gate.** Before a publish, fail if any chunk's source hash differs from its baked hash, or the checker has
  not run since the last edit. A stale bake would ship terrain that no longer matches the server's collision copy.
- **Server collision copy.** The server's full map comes from the same source as the bake, so the server and the
  clients cannot disagree about where the ground is.

## Steps

0. **Measure.** Client memory per 1,000 wedge parts and per 1,000 road parts. Use MicroProfiler (rbx-perf-profiling)
   and scene analysis at the plots. Raycast to find what fraction of the map is visible from the plot area. Shows the
   expected saving. Verify the mesh upload limits for a 2048 chunk.
1. Author the first draft of the zones and regions; build the line-of-sight checker; fix every reported leak. Regions
   come before the bake, because the bake cuts chunks along them.
2. Bake: 2048 chunks, cut by region, three tiers each; upload; write the (chunk, region, tier) → asset id table and
   the source hash per chunk. Move the editable map into `MapSource` and add the editing-view toggle.
3. Client loader with the budgeted queue, terrain only. Measure again.
4. Roads and props: chunk lists, proxies, same loader.
5. Server side: decide what the server keeps in Workspace.

## Risks

- **Pop-in** when a region is wrongly marked hidden. The checker is the guard; run it after every terrain change.
- **Cracks** between chunks at different tiers.
- **Client collision** where a client simulates parts but isn't looking. Covered by the simulation rule in
  section 5; the margin and how often own-assembly positions are scanned are to be tuned. A missed piece falls through.
- **Memory:** the saving is estimated, not measured, until step 0 is done.
- **Re-baking:** moving a region boundary re-cuts every chunk it crosses, so settle the regions before the final bake.
