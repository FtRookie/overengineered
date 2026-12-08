# Performance

**Applies to anything that is not one-shot code** — per-tick, per-frame, loops, or work that repeats at all — **and
to anything required, created, loaded or preloaded at startup, including every Sound**, because that is held for the
whole session whether or not it is used. One-shot setup that holds nothing afterwards can ignore most of it. Covers
allocation, closure capture, instance-property cost, change-gated rendering, where repeated work runs, and memory
held from startup.

> Extracted from `CLAUDE.md`, which keeps the tripwires and routes here for detail.

There can be hundreds of active block instances simultaneously. Performance is a hard requirement, not a preference. Measured per-tick cost of each block-logic subscription method, and idle cost of common blocks: [BLOCK_LOGIC_PERFORMANCE.md](../BLOCK_LOGIC_PERFORMANCE.md).

- **Avoid unnecessary per-tick allocations.** They cost GC churn — a performance tradeoff to weigh, not a correctness failure. Prefer to pre-allocate arrays, params objects, and closures outside tick callbacks and reuse them; use `table.clear(arr)` to reset a pre-allocated array rather than reassigning to `[]`. The thing actually worth avoiding is *wasteful* allocation — memory allocated unconditionally every tick regardless of work done. Allocation **proportional to real work that dominates it** is an acceptable trade, not something to contort around: a frontier/priority queue whose entries are dwarfed by the instance generation they schedule, or one native `table.clone` snapshot beating a hand-written element-copy loop into a reused buffer, are both fine. Memory/GC churn is generally the cheaper currency than CPU; still, prefer a design that allocates only on change rather than unconditionally every tick.
- **Parallel arrays over nested tables.** When buffering pairs of values per iteration (e.g. segment origins and ends), use two flat pre-allocated arrays instead of an array of 2-element tuples. Each tuple is a separate Lua table allocation; flat arrays eliminate this entirely.
- **Limit loops to active range.** When only a slice of an array is active (e.g. beams 0 to `nextBeam`), loop that range rather than the full array.
- **A closure allocates per evaluation only if it captures something.** Luau emits `DUPCLOSURE` for a function with no upvalues and caches it on the prototype, so `(v) => math.clamp(v, -100, 100) / 100` written inside a tick callback is the *same* object every tick and costs nothing — verified by identity comparison. One that captures a local, a parameter, or `this` gets `NEWCLOSURE` and is freshly allocated on every evaluation. Hoist the capturing case out of the callback; leave the non-capturing case wherever it reads best.
- **`time()` over `DateTime.now()`** — `DateTime.now()` allocates a `DateTime` object on every call. `time()` (Roblox global) returns elapsed seconds as a plain number with no allocation. Always use `time()` for elapsed-time arithmetic in tick callbacks.
- **Scale per-tick rates by `dt`.** Logic in a `PostSimulation`/`Heartbeat` loop that decays or accumulates per tick (heat, cooldowns, probabilities) is frame-rate-coupled if it ignores `dt` — it speeds up/slows down with the server frame rate. Multiply rates by `dt`; if the constants were tuned per-tick at 60 Hz, normalise with `dt * 60` to keep the same feel. Pair this with sending state to clients only on a meaningful change (a step threshold), not every frame — the client interpolates between, so per-frame sends are wasted bandwidth.
- **Drop map entries once they're inert.** Per-tick loops over a `Map` (e.g. blocks still cooling) should `delete` an entry when it reaches its resting state, not leave it at `0` — otherwise every settled entry is re-scanned every frame forever. Collect keys to remove during the loop and delete them after (removing the current key mid-`pairs` is safe in Luau, but the collect-then-delete pattern is clearer).
- **Instance property access crosses the Luau↔engine boundary.** Measured in a Studio client: 0.4–1 µs per write even when the value is unchanged (`MeshId` strings and `ColorSequence`s at the top), and 0.3–0.9 µs per read, so reading a property back to compare it saves almost nothing; a pure-Luau compare is about 0.02 µs. Gate on a value kept in Luau, which is exact only if nothing else writes that property and every property the write changes as a side effect (`Position` ↔ `CFrame`, a part's rotation ↔ its attachments' `WorldOrientation`) is accounted for — `AtmosphereService.write` is the worked example, with its rules in `docs/ATMOSPHERE_ANALYSIS.md`. Don't write Instance properties (`Parent`, `Transparency`, `CFrame`) every tick when they rarely change — track the state in Luau and write only the delta. E.g. when visible parts always form a prefix `[0, n)`, store last tick's `n` and unparent only `[n, prevN)`. Initialize such trackers to the prefab's real starting state: a model's own template part starts parented, so the initial "shown" count may be 1, not 0.
- **Nothing on a per-tick path may yield.** A yield inside a block tick stalls that whole tick loop for its length, and a `debug.profilebegin`/`profileend` pair around it then warns `No active profile annotation`. `PlayerDatabase.get` is the easy one to miss: for a row it has not cached it makes a blocking HTTP request, hundreds of ms, and it sits behind innocent-looking calls such as `ServerEffect`'s per-player filter. See STUDIO_MCP.md for finding a yield with `task.defer`.
- **One shared driver, not one connection per instance.** When many components do the same per-frame work (every block-list preview spinning, every beacon reading the character and camera, every live projectile stepping), give them one module-level connection that walks a set of the active ones, computes what they share once per frame, and connects only while the set is non-empty. `CursorService` (one cached cast per frame), `BlockPreviewControl`, `Beacon` and the projectile driver in `BaseProjectileLogic` are the worked examples. Keep each instance's per-frame work in a method; join the set on enable and leave it on disable and destroy. When one instance throwing must not stop the rest, as separate connections would not, pcall each call.
- **Gate visual updates on change; render on `PreRender`.** For a block that derives visuals from per-tick state (see `LaserBlock`): keep the computation and logic outputs on the tick, move all appearance writes into a client-guarded `PreRender` subscription gated by a `needsRedraw` flag. Detect change by comparing the world-space results themselves (Vector3 `===` is exact value equality), cheapest checks first. When the render gate reads a snapshot (`lastX ||`), the tick's diff must compare `x !== lastX` rather than testing `x` directly — the toggle itself must count as a change, or the snapshot never refreshes and the gate sticks on.

## Where repeated work runs, and whether it has to

Each of these was found in a profile on 2026-12-07 and removed. Figures are script time in Studio with one player.

- **A cosmetic effect runs on each client, never on the server.** A property the server writes every frame costs the
  server's frame and is then sent to every client. The rainbow rank label cost 5.8 ms/s per titled player that way.
  The server now only tags the label, and `RankLabelController` colours it on each client from
  `Workspace.GetServerTimeNow()`, so every client still shows the same colour.
- **Per-player checks on the server are sampled, not run per frame.** Achievement progress was one per-frame handler
  per achievement per player, about 12 ms/s per player. They now subscribe to `Achievement.sampled`, fired by one
  loop every 0.2 s (`AchievementController`). A condition that holds for less than the interval can be missed: when
  that matters, detect it with an event, not a faster sample.
- **Query the world when something changed, or spread the reads over a pass.** An overlap query per weapon marker
  per frame cost 39 ms/s for 15 weapon blocks. What a marker touches changes far slower than the frame rate, so
  `WeaponModuleSystem` reads a few modules each frame and all of them once per 0.1 s pass. In build mode it moves a
  block's markers only when the block has moved since the last call.
- **A per-frame pass skips the members that cannot matter.** The supersonic sound pass tested every Sound in
  Workspace each frame: 81 on an empty plot, 58 of them on anchored parts, 10–15 ms/s. A sound on an anchored part
  cannot be supersonic, so `SoundController` looks up which part a sound sits on about every 0.5 s, at times spread
  out per sound, and does nothing more for one that is not on an unanchored part.
- **Logic nobody is near does not run.** The demo vehicle at spawn ran its block logic from server start. It now
  starts when a player comes within 120 studs (`main.server.ts`).
- **An input that cannot change is not read.** `BlockLogic` skips unwired inputs and the subscriptions made only of
  them: "Unwired inputs" in [BLOCK_LOGIC_PERFORMANCE.md](../BLOCK_LOGIC_PERFORMANCE.md).

## Memory held from startup

Measure in a playtest with `SceneAnalysisService` (`GetScriptMemoryAsync`, `GetAudioMemoryAsync`,
`GetInstanceCompositionAsync`; the `rbx-scene-analysis` skill of the Studio MCP server lists the queries). The
`Stats` memory tags count the whole Studio process and read the same on the server and the client, so they cannot
tell the two apart.

- **A module that is expensive to hold is required on first use.** A top-level `require` or `import` runs on every
  machine at startup. The Lua compiler held 27 MB on every client and server for a feature most sessions never
  touch. `Modules.vLuau` is now a function, and the first function block, Lua circuit or syntax check of a session
  pays about 0.5 s once.
- **Check which side loads an import.** One test command importing the cryptography library put about 1.2 MB of
  tables on every client. The client already had a Base64 helper that did the job.
- **Move an asset; do not clone it and leave the original.** `BlockCreation` cloned every block model into
  `BlocksModels`, and the originals stayed replicated to every client with nothing reading them: about 5,400
  instances. They are moved now, which works only because `BlockListBuilder` builds each block id once.

### Sounds

Measured in Studio on 2026-12-07; the Creator Docs say none of it.

- **A Sound in the data model holds its decoded audio whether or not it ever plays**, in `ReplicatedStorage` as
  much as in Workspace. A Sound outside the data model loads nothing. Clearing `SoundId` frees the audio at once.
  The audio is held once per asset however many Sounds use it, and is freed when the last of them goes. The effect
  and block sounds are 0.01–2.7 MB each decoded; the music tracks are about 0.13 MB each whatever their length.
  Loaded up front, every sound together was 28.2 MB on each client; it is 11.65 MB now.
- **Never preload sounds.** A `ContentProvider.PreloadAsync` over the asset tree's Sounds, which `main.client.ts`
  used to run, downloads and decodes all of them at startup.
- **Template sounds are deferred: play one only through `Sound.cloneRouted` or `Sound.load`** (`shared/Sound.ts`).
  `SoundMixer.discover` calls `Sound.defer` on every block template, on everything under `Assets.Sounds`, and on
  the `Assets.Effects` folders named in its `deferredEffects` list. A deferred sound has an empty `SoundId`, with
  the id kept in an attribute, and is silent when played directly, with no error.
  - `cloneRouted` loads the template and the sounds beside it (the other variants of the same effect), then clones.
  - `load` is for a template played in place (the achievement and donation sounds) and for a clone of a block
    template made on the client (`Ponder.placeBlock`); the clone carries the attribute.
  - A placed block needs neither: it is a clone the server made and arrives with its ids. `SoundMixer` loads the
    template when the first block of that kind appears, because a plot's blocks are made anew on every mode change
    and with no other holder the audio would load again each time.
  - A new sound under `Assets.Sounds` or in a block model is deferred without being listed anywhere. A new folder
    under `Assets.Effects` stays loaded until it is added to `deferredEffects`; add it only once every play site
    loads the sound first.
- **`IsLoaded` is false and `TimeLength` is 0 until the audio arrives**: 0.03–0.27 s after a load in Studio, longer
  on a player's first download (not measured). `Play()` before that is fine, playback starts when the audio
  arrives. A lifetime computed from `TimeLength` is not: `Debris.AddItem(sound, 0)` removes the sound before it is
  heard. Use `sound.IsLoaded ? sound.TimeLength : Sound.unloadedLifetime`, as `ImpactSoundEffect` and
  `ExplosionEffect` do, or a fixed lifetime as the sonic boom does.
- **A sound the server plays is left loaded.** The server sets `Playing` on its own copy, which replicates, and a
  client copy with an empty id has nothing to play. A clone the server makes and destroys is the only holder of its
  audio, so the client would load it again for every play. This is why the ragdoll impacts and the map's sounds
  (the fire hydrants) are not deferred; doing so needs the client to load the sound when it sees `Playing` change.
