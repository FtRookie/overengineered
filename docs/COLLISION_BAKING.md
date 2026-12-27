# Baking map collision

How to build invisible collision for roads and terrain that matches the visible surface and does not kick wheels.
Worked out in Studio on 2026-12-23 and 2026-12-24. Heights are in studs.

## The two problems

1. **Kicks at joints.** A wheel kicks where one collision part ends and the next begins, even when the surfaces are
   flush. Roblox smooths the joints between convex pieces inside one part, but not the joints between parts.
2. **Collision that does not match the ground.** `PreciseConvexDecomposition` of one large solid bridges its dips. On the
   old terrain tiles 18.6% of sampled points were more than 0.3 off, nearly all of them too high, by 1 to 2 studs on
   flat ground. Smaller tiles reduce the error but add joints.

## The technique: one closed block per face, many blocks per part

Give every face of the surface its own closed convex block inside a single mesh, then use
`PreciseConvexDecomposition`. There is nothing concave left to bridge, so the result is exact: worst error 0.004 over
7,200 samples on six terrain tiles, from flat ground to 900 studs of relief.

- A block is the face on top, a copy of it below as the floor, and walls between them. Neighbouring blocks share walls.
  Keep those inner walls: without them the decomposition strayed by up to 3.8.
- Terrain: drop the floor to 10 under the lowest point of the tile, so nothing fast falls through.
- Make parts as large as the limits allow, except beside mountain roads (below), for fewer joints: 2,048 studs on every axis, height and floor included, and
  20,000 triangles.
- Join neighbouring coplanar triangles into convex polygons first (within 0.03). This nearly halves the blocks.
- Cost: about 0.6 KB of physics memory per block, measured in Studio. An old 500-stud tile cost about 3.7 KB.

### What breaks a block

- **A zero-area triangle.** A polygon with extra points along a straight edge can produce one when it is split into
  triangles, and the whole block is then missing from the collision: an invisible hole. Remove points that lie on the
  line **in 3D** (not only seen from above, or cliffs are damaged) and start the triangles from a corner that gives none.
- **Slivers under about half a stud wide.** Widen them within their own plane.
- **Faces that point down** (overhangs, tunnel ceilings). A block under a tunnel roof fills the tunnel. Skip those tiles.

## Mountain ground is cut into smaller parts

Large parts are slow to touch on steep ground. Measured on 2026-12-27 with a 472-part car driving up the Turnpike: with
2,000-stud ground parts a physics step took 10 to 23 ms at seven spots, with peaks of 64. With small ones it took 7 to 17,
with peaks of 29. On gentle ground, and for the road parts, the size made no difference.

- The 58 ground parts along the Turnpike, Touge, Summit and Gallery roads are therefore cut into 1,836 (`_a<n>` names):
  up to about 62,500 square studs of real surface near a road and 250,000 further away. Cut by surface, not by footprint:
  a cliff has up to 22 times more surface than its footprint.
- Only regroup the existing blocks. The surface then stays the same and there are no new edges.
- Leave the older `_fix` and `_gap` parts and the `Tunable` ones whole. Their blocks are not clean and cutting opened holes.
- **Any regrouping can lose blocks without an error**, mostly in parts of over 100 blocks. Check the middle of every top
  triangle after publishing, not a sample. Take a lost block out into its own part with `Hull` collision, which is exact for
  one convex block, and check again: the published part can lose a block that the local one kept.

## Roads: dipped, overlapping ends

Joints between parts cannot be avoided completely, so hide the end walls:

- Run each part's end on for 40 studs under its neighbour, along the neighbour's own cross-sections, sinking 1 stud over
  that length.
- The angle is what matters. Sinking 1 or 2 studs over only 8 brought the kicks back.
- Finer segments and a lip on every segment were both worse. Tire elasticity makes little difference.
- Measured with a stiff four-wheel car at 120 studs/s, hard kicks (over 3 studs/s) per 1,000 frames: old pieces 123, long
  pieces with dipped ends 25, a perfectly flat road 27.

## Wide paved areas (port, race track)

These are not ribbons, so there are no ends to dip. Merge whole existing pieces, unchanged, into parts up to 2,000 studs.
**Merging can damage single pieces** by up to 5 studs. Compare every piece with its source, leave the damaged ones as
their own parts, rebuild, and repeat until nothing is worse than before.

The race track joints use the dip from the road section: clip the source faces to the 40 studs past the cut, and lower
each vertex by its distance past the cut divided by 40. Before making a block, remove points that lie on a straight line,
start the triangle fan where its thinnest triangle is widest, and widen slivers under 0.5 studs. Otherwise the block is
lost and leaves a hole.

## Publishing from Studio

- Build with `EditableMesh`, centre the vertices on the bounding box, create the part with
  `AssetService:CreateMeshPartAsync`, publish with `AssetService:CreatePlatformContentAsync`, then load it back with
  `InsertService:LoadAsset`. It needs no turn, unlike an uploaded GLB.
- Place new parts beside the old ones with `CanCollide` off, check them, then swap in one step.
- Copy `CollisionGroup`, `CustomPhysicalProperties`, attributes, tags and `Locked` from the part being replaced. Keep the
  `TerrainCollider_` name prefix: snow grip and foliage find ground colliders by it.

## Merged visible props (fences, barriers)

- Keep each visible piece to about 220 studs. Roblox appears to pick the detail level from the distance to the centre
  of the piece, so next to the end of a 1,000-stud fence the 0.2-stud posts were drawn as stray triangles. `Precise`
  render fidelity did not help. Pieces of 16 panels looked like the single panels at every distance checked.
- Check a baked piece by screenshot from its **ends** and from 150 to 300 studs away, not only near its middle. Ray and
  triangle checks read the full mesh and cannot see this.
- Solid boxes (shipping containers) need `Precise`. With `Automatic`, one colour of the merged containers was drawn as
  crumpled wedges from 100 studs away. A few hundred thousand triangles in total are cheap enough for this.
- The invisible collision parts can stay long. Use one box per container stack, not one per container.
- Keep every `EditableMesh` until `CreatePlatformContentAsync` has returned.
- An OBJ from Studio needs `1 - v` for the texture coordinates.

## Checking

- Compare with the **source triangles**, not with the old collision and not with rays against the visible terrain. The
  visible meshes use `Default` collision, so rays against them are wrong wherever the ground is not flat.
- First confirm that the source still matches the visible meshes, by reading their vertices. The map is edited in Studio.
- Sample just inside tile borders as well as at random. Missing blocks were found only there.
- Where visible surfaces overlap, as the race track asphalt does, compare with the topmost one.
- Start every ray in open space. A ray that starts inside a part ignores that part, which looks like a miss when many
  props are merged.
- Include steep faces. A filter on near-flat faces hid a 2-stud step on a ramp.
- Look for steps where a new tile meets an old one that was left in place.
- Snap props to the ground's triangles, or to the rebuilt `TerrainCollider` parts, which match them. Never use rays against
  the visible terrain: on 2026-12-24 that left a fence up to 11 studs in the air.
- After any change near the railway, run `tunnels/clr.luau` and the loaded freight car test.

## Scripts

In `local/modeller-import/` (not in git): `bumps/` for roads and paved areas, `terrain-collision/` for terrain, `track/` for
the race track, `props/merge/` for merged props.
