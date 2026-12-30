# Build & Tooling

Headless checks, Studio tests, running compiled game code from the console, and the Rojo mapping.

> Extracted from `CLAUDE.md`, which keeps the tripwires and routes here for detail.

## Checks that run without Studio

`npm run check` runs eight checks: `assetcheck`, `updatelogs`, `testsave` and `unit` under Lune, then
`tripwires`, `utility-index`, `comment-history` and `text-length` under Node. `npm run publish` (`scripts/publish.js`) refuses
cheapest first, so the usual mistake surfaces in a second: an unknown option, no `PUBLISH_KEY`, no `place.rbxl`, or a
place older than `out/` (not saved in Studio since the code changed), then `placecheck` (~1s), then `npm run check`
(~10s), then the upload. Any failure blocks the publish.

### `placecheck` — what a publish would upload

`npm run publish` uploads `place.rbxl` exactly as it is on disk, which is whatever Studio last saved, not a build of
the repo. The script's own guard only refuses a place older than `out/`. `tests/placecheck.luau` (`npm run checkplace`)
opens the place and refuses it when:

- **a script differs from `out/`, or a compiled script is missing.** With Rojo disconnected, the place holds only
  what was synced by hand, so a feature switched off in the repo can still be switched on in the place.
- **a test hook is left in it:** any instance whose name starts with `zz`, or `TEST ONLY` in a script's source.
- **a Workspace property the game depends on was changed.** `tests/_workspace.luau` lists them; the unit tests hold
  `game/Services/Workspace.rbxmx` to the same list. Several, such as `UseFixedSimulation`, cannot be read by a script.

It only warns when `ServerScriptService.studioconfig` is a script. Rojo syncs `.studioconfig.json` into the edit
place, so a Studio save carries it, write token included, into `place.rbxl`. That is accepted: `ServerScriptService`
never replicates to clients, and `ExternalDatabase` reads the token only when `RunService.IsStudio()`.

When it fails on drift, save the place in Studio with Rojo connected; do not edit the place by hand.

### `testsave` — the save-compatibility gate

Four edits silently break saved player data, and nothing else notices. Three are block-side: **removing or
renaming a block id**, **removing an input or output key** (saved config and wires are keyed by name), and
**flipping an input to `connectorHidden: true`** (a wire to a hidden connector is not valid). The fourth is
player settings: **changing a config field's type**, because `Config.addDefaults` cannot reinterpret a stored
value — it overwrites with the default, discarding whatever the player chose.

Adding or removing a config *key* is deliberately not flagged. `addDefaults` fills a missing one, and an unused
one just sits in the saved table; unused keys are normal here.

Each of the four is legitimate *with* an upgrader, so the check compares against the committed baseline
`tests/save-safety.json` and fails only when something changed while the relevant version stayed put —
`BlocksSerializer.latestVersion` for blocks, the `PlayerConfigUpdater` chain for settings. The config version has
no exported constant, so it is derived by running `update({ version = 1 })` and reading where it lands.

```bash
npm run testsave              # check
npm run testsave -- --accept  # move the baseline forward
```

`--accept` is the deliberate act of recording a breaking change as handled — run it *after* adding the
serializer version, never to turn a red check green. The baseline is committed on purpose; it is the historical
record, unlike the gitignored generated definitions.

A block that stops being statically readable would otherwise look like every key vanished at once, so those are
skipped with a warning rather than reported as removals. A block *module* that stops loading contributes no ids
at all, which looks identical to a deletion — the failure message says so, and names how many modules failed.

### `unit` — headless unit tests

`tests/unit.luau`. The `*.test.ts` suites only run inside Studio, so they never run in CI or before a commit;
anything that does not need a Roblox service belongs here instead. The reason it exists is the **save-data
upgrade chain** — a fixture at the oldest serializer version (4) is pushed through `upgradeSave` and must arrive
at `latestVersion` intact, which nothing else exercised. Add cases here rather than in a `.test.ts` whenever the
subject does not need the engine.

The `signals` section pins `Signal.Fire`: a subscriber disconnected mid-fire is not skipped or repeated, and one
connected mid-fire (including one that reconnects itself) first runs on the next fire. Change `Fire` only with these
passing; the reconnect case once froze every client for 10 seconds on each input-type change.

The `luau semantics` section pins the language facts the tripwires rest on: `0` and `""` are truthy, `nil == nil`,
`NaN ~= NaN`, `2^53 + 1 == 2^53`, a dot call on a namespace method binds its first argument to `self`, and
`.as<T>()` returns the checker unchanged.

### `tripwires` — Luau tripwires the compiler accepts

`scripts/tripwires.js`, run alone with `npm run checktripwires`. Five tripwires from `CLAUDE.md` pass tsc, ESLint
and rbxtsc without a diagnostic and go wrong only at runtime, and a sixth rule keeps superseded engine API out of new
work. This finds them with the TypeScript compiler API over the program `tsconfig.json` builds, scanning `src/` except
`src/engine/transformer`, `*.d.ts` and `*.generated.ts`.

| Rule | Flags |
|---|---|
| `catch-binding-shadows-global` | a `catch` binding named after an entry in the compiler's reserved table (`table`, `string`, `error`, …). rbxtsc rejects those names for every other declaration, but a catch binding becomes the parameter of the catch function, so a call the compiler emits to that global inside the block calls the caught value. `error` is flagged only when the block contains a `throw`, including one inside a closure, because `throw` compiles to `error(...)`. Not detected: the `reduce` macro with no initial value also emits `error(...)`. |
| `luatuple-comparison` | an operand of `===`, `!==`, `==` or `!=` whose type is a `LuaTuple`. At runtime that value is a table, so the comparison is constant. |
| `luatuple-or-undefined-return` | a function whose declared or inferred return type is a union of a `LuaTuple` with `undefined` or `void`. A caller that assigns the result gets a table even when `undefined` was returned, so its `undefined` check is dead. Not flagged: a function typed as `IterableFunction` — it ends a generic `for` by returning nil, and `for ... in` never packs what it returns. |
| `as-hides-missing-key` | `{ … } as T` where `T` has a required key the literal does not declare; `satisfies` reports it. Not flagged: `as const`/`unknown`/`any`/`never`, targets that mention a type parameter, literals with a computed key TypeScript cannot name or a spread of unknown shape, keys whose type admits `undefined` (a missing key and a `nil` one read the same), methods, and `unique symbol` brands. |
| `array-macro-index` | a callback to one of `Arrays.propmacro`'s own array macros (`count`, `all`, `any`, `flatmap`, `flatmapToSet`, `flatmapToMap`, `mapToSet`, `mapToMap`, `filterToSet`, `filterToMap`, `groupBy`) that names its second parameter. Those macros pass Lua's 1-based `ipairs` index; the TypeScript signature reads as 0-based. Matched by the resolved signature's declaration (on `ReadonlyArray` in that file), so a built-in `map`/`filter`/`find`/`forEach` (0-based, `_k - 1`) and a Map or Set receiver never match. Not flagged: a second parameter named with a leading `_`. |
| `superseded-api` | a member the Creator Docs mark superseded, used on the type that declares it: `FilterType`, `FilterDescendantsInstances` and `AddToFilter` on `RaycastParams` and `OverlapParams` (use `ExcludeInstances` / `IncludeInstances`). Matched by the receiver's type, so a member of the same name on anything else never matches. The list is the `superseded` table in the script; add to it when the docs supersede another member. |

The reserved-name table (`@roblox-ts/luau-ast`'s `globals`) and the LuaTuple test (the `_nominal_LuaTuple`
symbol, as `MacroManager` resolves it) are loaded from the installed compiler, not copied.

**Every rule is tested before `src/` is scanned.** In-memory fixtures hold violating and clean cases for each rule,
and each rule must fire on exactly the marked lines. If a typings or compiler upgrade stops a rule firing, the run
exits 2 with `self-test failed: <rule>` rather than reporting a clean tree. The fixtures are never written to disk:
a `.ts` file outside `src/` breaks rbxtsc with TS6059.

Output is one `path:line:col rule message` line per hit, sorted, and exit 1; a clean run prints hits/checked per
rule and exits 0. There is no allowlist.

### `utility-index` — the file index in `UTILITY_APIS.md`

`scripts/utility-index.js`. `npm run docs:utils` regenerates the index at the bottom of
`docs/claude/UTILITY_APIS.md` from the exported signatures of the utility layer; `npm run docs:utils:check`, and
`npm run check`, fail when it no longer matches `src/` and name each signature, file or description that moved.
The one-sentence description under each file is hand-written and kept by regeneration; only its presence is
checked, so rewording or rewrapping it never fails the check.

### `comment-history` — comments that retell history

`scripts/comment-history.js`, alone with `npm run checkcomments`. Flags a comment line in `src/` that tells how the
code used to work or what a fix changed: "previously", "until now", "before this fix", "was a bug", "the old
order/gate/check/…", and "used to" when it is not "is used to …". The story belongs in the commit message; the
comment should state the rule as it stands. Only comments are read, and "no longer", "fixed" and a bare "old" are
left alone because they mostly describe current behaviour. Commented-out code and notes are not its concern. The
patterns run against in-script fixtures before `src/` is scanned, and the run exits 2 if one stops matching.

### `text-length` — player-facing texts stay under 75 characters

`scripts/text-length.js`, alone with `npm run checktext`. Fails on a text of 75 characters or more in an update log
line (the commented-out, held-back entry too), a `description`, `tooltip` or `displayName` property, or a
`setDescription()` / `setTooltipText()` call. Rich text tags are not counted, and a template's `${…}` counts as
nothing. Help pages (`addBody`) and tutorial steps are paragraphs and are not checked.

`tests/text-length.json` lists the texts that were already too long when the limit was set. A listed text passes until
it is edited, and then has to fit. `node ./scripts/text-length.js --prune` drops listed texts no longer in `src/`;
do not add to the list to turn a red check green.

### Scanner cache

Both scanners cache through `scripts/scan-cache.js`, in `node_modules/.cache/overengineered-scanners/`; `--no-cache`
ignores it. Each reads types, and a file's types come from everything it imports. So a file's key covers its own text,
every `src` file in its import closure, and the global inputs: the scanner script, the TypeScript and roblox-ts
versions, `tsconfig.json`, the lockfiles, `patch-types.js` and the `lua.d.ts` it patches, and every `src` file that can
declare globals (`.d.ts`, `declare global`, a triple-slash reference). Any global input changing rescans everything,
and reruns the tripwires self-test. `tripwires` caches hits per file and builds the program only when a file is stale;
`utility-index` caches its whole index under one key.

Timings on 642 files: `tripwires` 24–35 s cold, about 3 s with nothing changed; `utility-index` about 4 s and 1 s. A
change to a widely imported file (`Signal.ts`) still rescans nearly everything, which is correct. Import resolution
is done once per bare specifier: with `baseUrl` `src` and no `paths`, a bare import resolves the same from every file
(4,275 imports checked, 0 mismatches), since the only `node_modules` under `src` is the excluded transformer's.

### `assetcheck` — asset and block integrity

No Studio, no place file. It parses every `.rbxm`/`.rbxmx` under `game/`, resolves every registered
block id to a model, and runs each model through the block assertions. A clean run reports counts and exits 0;
warnings are summarised and listed in full with `npm run checkassets -- -f`.

**It runs the real code, not a re-implementation.** `@rbxts/lunit` is in the dependency list purely as a
*runtime compatibility shim*: `node_modules/@rbxts/lunit/scripts/lune-shim` (patched via `patch-package` for
this fork's RuntimeLib convention) lets a Lune script `require` the compiled game modules out of `out/`. So
`assetcheck` loads the actual `shared/blocks/BlockAssertions` — the same module `BlockListBuilder` runs in
Studio — instead of porting those rules into Luau and letting the two drift.

Two consequences: **`out/` must be compiled first** (the `npm run dev` watcher keeps it current), and the raw
`.rbxm` differs from the runtime model, so `assetcheck` preps each one — unparenting `WeldRegions` and
`MarkerPoints`, which weld init and `BlockCreation.MarkerPositions` do at runtime — before asserting.

Prefer these over guessing when a change touches block models, ids, or `BlockAssertions` itself.

### Reading assets: `tests/_assets.luau`

All asset reading goes through `@lune/roblox`, which sniffs binary vs XML — so `.rbxm` and `.rbxmx` take the
same `deserializeModel` call — and returns a **table of root instances**, not a single Model.

`tests/_assets.luau` owns that: `walk`, `parse`, `firstModel`, `prepModel`, `bytes`, `indexPlaceable`. Use it
rather than calling `@lune/roblox` directly, so `prepModel` (the raw→runtime normalisation) has one definition.
`driver.sh assets` uses the same module.

**`parse` caches per path and hands every caller an independent copy.** That is deliberate, not an
optimisation detail: consumers need the same file in *different states* — the block assertions require
`WeldRegions`/`MarkerPoints` stripped, while the generated model validators must see the children that strips.
Sharing one tree would couple the steps through mutation, and the coupling would stay invisible until someone
reordered them. Copying costs nothing worth counting — a clone measured 41x cheaper than a re-parse, it
serialises back to byte-identical output, and the real assertions over all 330 block models return identical
results via clone and via a fresh parse.

### Reading properties for validation — use `assets.prop`

Property reads are mostly safe: over every block asset, **42101 reads succeed**. But an `.rbxmx` stores only
*non-default* properties, and rbx-dom knows some properties without recording a default for them. Reading one
the file omitted throws `Failed to get property 'X' - missing default value`, where real Roblox would return the
default. Measured: **22 (class, property) pairs, 2082 instances, ~4.7% of attempted reads.** Mostly `Active` on
every constraint class, `WeldConstraint.Enabled` (888 instances), and legacy properties such as
`TextLabel.Transparency` and `SurfaceGui.Shape`.

**The failure is data-dependent, which is what makes it nasty**: whether a read throws depends on what that
particular file happened to save, so a check can pass on every asset you tested and throw on the next one
somebody saves in Studio.

```lua
local enabled = assets.prop(weld, "Enabled", true)   -- default only when rbx-dom has none
```

`prop` falls back **only** for that specific error. A misspelled name or wrong class still throws, so a typo
cannot quietly read as the default forever. Never wrap a property read in a bare `pcall` — that swallows both
cases and turns a typo into a silent wrong answer.

Two things this does *not* affect: the generated model validators (`t.instanceTree` matches child names to
class names and reads no properties), and anything reading a property the file does store.

### Step 6, and the 22 definitions it cannot read

Steps 1–5 only ever hand `BlockAssertions` a model, so the definition-only assertions never fired.
`checkDefinitionOrder`, `checkNoSameNamesInLogicDefinition` and `checkLowercaseAlias` need no model, so step 6
runs them per block id — which also reaches the prefab-stamped blocks that own no model file and were therefore
invisible to step 4.

**Definitions come from the real builder objects.** `tests/_definitions.luau` loads each block module through
the shim and reads `logic.definition` and `search` as the game sees them — **432 of 457** blocks. That needs no
static analysis and therefore has none of its limits: a definition composed by `Objects.deepCombine`, assembled
by a loop, or spread from a shared base is just an ordinary table.

This only became possible once the shim stood in for the DataModel. Block files transitively import
`SharedPlots`, whose module scope spin-waits until the place's `Plots` folder matches its `count` attribute;
before the shim provided one plot with a matching count, loading them hung forever.

**13 of 127 block modules still do not load** — they reach `shared/Modules`, which requires the place-resident
`vLuau`. Those 25 blocks fall back to `genBlockValidators`' static extraction, which is why both sources exist.
Where a block appears in both, the two are compared and a disagreement is a hard failure: the generator cannot be
trusted for a block it *cannot* read if it is wrong about one it can. Currently **0 mismatches**.

A definition is only read when it can be read exactly. **Referring to a variable is fine** — the ordinary
`const definition = { … }` / `logic: { definition }` pattern resolves through identifiers, imports and
`as const satisfies`, which is why the large majority of blocks are covered. A definition is refused when:

| Refused when | Why |
|---|---|
| `logic.definition` is a call, e.g. `Objects.deepCombine(base, { … })` | composed at runtime; no literal to read |
| `input` or `output` contains a spread | the real key set is wider than the literal |
| the object's variable is ever an assignment target (`outputs[k] = …`) | initializer looks complete but the keys are assembled by a loop |

That last rule is why the count matters: `bigdemultiplexer` declares `const demuxBigOutputs = {}` and fills it
in a loop, so following the initializer yields an empty key set and reports a perfectly valid `outputOrder` as
invalid. **Refusing beats guessing** — a wrong key set fails a correct block.

Refused definitions are never silently dropped: the count prints on every run
(`N definitions not statically readable, not checked`) and each one is listed with its reason in the `skipped`
array of the generated JSON. If you need one covered, the fix is on the block's side — give the definition a
literal `input`/`output` — not on the generator's.

## Tests in Studio

Tests (files named `*.test.ts`) execute inside Roblox Studio via `TestFramework`, which walks `ReplicatedStorage` and the script services for `*.test` ModuleScripts. Existing tests are namespace-style — `export namespace Tests.XTests { export function name() { … } }` using `Assert` from `engine/shared/Assert`. Block-specific tests use `BlockTesting` and `BlockTestRunner` from `src/shared/blocks/testing/`.

Anything touching Roblox services or instances is Studio-only: lunit's Lune shim resolves the game's own modules but not `@rbxts/services`, so a test importing `Workspace` or creating instances cannot run headlessly.

## Running compiled game code from the console

The same shim generalises: anything in `out/` that does not import `@rbxts/services` can be loaded and called
outside Roblox. The `/run-overengineered` skill wraps this.

```bash
.claude/skills/run-overengineered/driver.sh verify     # typecheck + lint + asset integrity, no compile
.claude/skills/run-overengineered/driver.sh modules    # ~385 modules loadable this way
.claude/skills/run-overengineered/driver.sh eval '
local Objects = rbx("out/engine/shared/fixes/Objects").Objects
print(Objects.deepCombine({ b = { c = 2 } }, { b = { c = 9 } }).b.c)   --> 9
'
```

Reach for this instead of reasoning about behaviour: utility namespaces, validators, serializers and the pure
parts of block logic are all directly callable, and `eval` is also the fastest way to settle a Luau semantics
question (truthiness, `string.format`, `math.clamp` argument order, NaN comparison).

Two limits. **`verify` does not compile** — `rbxtsc -w` owns `out/` during `npm run dev`, so a second compiler
corrupts what Studio is syncing; `driver.sh build` refuses outright while the watcher is up. And a module
importing Roblox services cannot load, which rules out most `client/` code and any block that touches
`Workspace`.

Lint/format: ESLint + Prettier are configured via `.eslintrc`. Run with `npx eslint src` or via IDE; `npm run lint`
runs the whole tree with zero warnings allowed.

## Seeing what the watcher refused

While `npm run dev` is up, `rbxtsc -w` owns `out/`, and a compile error anywhere stops it emitting anything: every
file stays stale, so a test or a Studio sync runs against old code and a fix just saved looks like it failed. The
watcher reports the error only in its terminal, which a tool cannot read, so `scripts/watch-all.js` copies every
line of that terminal, timestamped, into `.dev.log` at the repo root (truncated each start). The `verify` skill
(`.claude/skills/verify/`) reads it:

| Command | What it does |
|---|---|
| `node .claude/skills/verify/scripts/wait-for-out.js` | Waits until every source has a fresher `.luau` twin, or a watcher cycle that started after the newest edit has closed (an edit that emits nothing new leaves its twin alone); fails at once on a cycle with errors, and on timeout lists the stale files and prints the watcher's last compile cycle |
| `node .claude/skills/verify/scripts/dev-errors.js` | Prints the last compile cycle from `.dev.log` (`--all` for rojo and asset output) |
| `node .claude/skills/verify/scripts/compile-check.js` | Reports the watcher's last cycle when it started after the newest edit and closed; otherwise, or with `--full`, runs the real `rbxtsc` compile into a per-process scratch directory with a throwaway Rojo project, then deletes both; safe with the watcher up |
| `node .claude/skills/verify/scripts/probe.js -e '…'` | Runs a Luau snippet against `out/` with `load("shared/…")` |
| `npm test` | Waits for the watcher's compile in flight (or builds once with no watcher), then runs `npm run check` |

`compile-check.js` checks every path it writes or removes before running: `rbxtsc` deletes every file in its
`outDir` that has no source, and an empty `outDir` once deleted the repository root (2026-11-09).

Three ways the watcher goes quiet without saying so in any file:

- **A file renamed over while it is reading it.** `sed -i` (and any tool that writes a temporary file and renames it
  over the original) makes the watcher read a file that is already gone, and it can stop. Edit in place.
- **A Luau global or reserved word as an identifier** (`next`, `pairs`, `type`, `table`, …). `tsc` accepts it; only
  `rbxtsc` refuses, so lint and `npm run typecheck` stay green while `out/` goes stale.
- **A stale copy.** Restoring a file to the exact text it last compiled after a throwaway edit can leave the watcher
  reporting the throwaway's error; change the text again, then back.

`npm run dev` also keeps Studio's "Enable Studio as MCP server" switch on for every local account
(`scripts/studio-mcp-setting.js`), and `.mcp.json` registers that server with Claude Code, alongside
`scripts/studio-mcp.js`.

## Patches to the compiler

`patches/roblox-ts+3.0.0.patch`, applied by `patch-package` on `postinstall`, fixes roblox-ts's numeric-for
optimisation (`transformForStatement.js`). It took the loop's end from the right side of the condition without
checking that the left side is the loop variable, so `for (let i = 0; i + 1 < arr.size(); i++)` compiled to
`for i = 0, #arr - 1` — one pass too many, with `arr[i + 1]` nil on it. Such loops now fall back to the general
`while` loop; `i < n`-shaped loops are optimised as before. The `-=` step had the same missing check. The bug is in
upstream roblox-ts too, and the fork's file matched npm's 3.0.0, which is why the patch carries only these lines.
A running watcher keeps the compiler it started with: restart `npm run dev` after the patch is (re)applied.

## Rojo / Project Structure

`default.project.json` maps `out/` subdirectories to Roblox services. All `$path` entries point to `out/`, not `src/`. File type mappings:

| File | Roblox instance |
|---|---|
| `*.lua` / `*.luau` | `ModuleScript` |
| `*.server.lua` | `Script` |
| `*.client.lua` | `LocalScript` |
| `init.lua` in a folder | folder becomes `ModuleScript` |

`lune run assemble` must be run once to generate `place.rbxl` before opening Studio. During development, `npm run dev` keeps the TypeScript compiler and Rojo server running together.

**`game/` flows from Studio, not into it.** The asset watcher (`scripts/lunewatch.js`) watches `place.rbxl`, and each
Studio save runs `lune run savechanges`, which writes Studio's instances out to `game/*.rbxmx`. A hand edit to an
`.rbxmx` is overwritten by the next save unless the same change is also made in the open Studio, and the open Studio
never sees it until the place is re-assembled. Rojo syncs `out/`, `include/`, the `@rbxts` packages and
`.studioconfig.json`, never `game/`.

**An `.rbxmx` must be in Lune's canonical form**: `assetcheck` requires each file to round-trip through
`roblox.serializeModel` byte for byte, and Lune numbers referents in tree order. Make structural edits with Lune
(deserialize, change, serialize), not by pasting XML; check with `npm run checkassets`.

**`npm run checkplace` compares `place.rbxl` on disk with `out/`.** Rojo keeps the open Studio current but not the file,
so it fails on every script changed since the last save: save the place, then re-run it.
