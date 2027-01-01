# Driving a live Studio (MCP and computer use)

Read this before testing anything in a running Studio: a playtest, a Server & Clients session, or the GUI. For
anything pure, the headless path in [BUILD_AND_TOOLING.md](BUILD_AND_TOOLING.md) is faster and needs no Studio.

## Setup

- **Studio side, once per window:** Assistant > Manage MCP Servers > "Enable Studio as MCP server". In a Server &
  Clients session every window is its own Studio process and must have it on.
- **Agent side:** the `Roblox_Studio` server is registered at local scope (`claude mcp add --scope local Roblox_Studio
  -- cmd.exe /c "cd /d %LOCALAPPDATA%\Roblox && .\mcp.bat"`). Its tools load only when a session starts, so a session
  that registered it, or one where they did not load, uses `scripts/studio-mcp.js` instead — it talks to the same
  `StudioMCP.exe`. Registering with `add-json` from Git Bash fails ("Invalid input"); use PowerShell and `mcp add`.

## `scripts/studio-mcp.js`

```bash
node scripts/studio-mcp.js studios                     # every window and what it is: edit / server <players> / client <player>
node scripts/studio-mcp.js luau server  < probe.luau   # Luau from stdin or a file; every return value printed, one per line
node scripts/studio-mcp.js luau client:Player1 file.luau
node scripts/studio-mcp.js console server               # console output of that window
node scripts/studio-mcp.js play [--placeholder] | stop [target]  # solo playtest in the edit window, as an agent session
node scripts/studio-mcp.js pull <target> Workspace.Model local/map/Model.rbxm  # an instance of a window, to a model file
node scripts/studio-mcp.js agent <command> ['<json>']   # the game's server half (below)
node scripts/studio-mcp.js client <command> ['<json>'] [client target]  # its client half
node scripts/studio-mcp.js plan <plan.json> [--out results.json]
node scripts/studio-mcp.js tool <name> '<json>' [target]
```

- Targets are roles, not ids: `edit`, `edit:<window name>`, `server`, `client`, `client:<PlayerName>`. Window ids
  change with every playtest and every Studio restart, so never reuse one from an earlier run. With two edit windows
  open, `edit` is ambiguous: name the window (`play edit:newmap.rbxl`). A named window is that window while it plays
  too, so the same target works for `stop`, `agent` and `client`.
- **A map in progress stays local.** `lune run newmap <window id>` pulls the window the map is built in into
  `newmap.rbxl` and serializes it into `local/map/` (ignored), as `place.rbxl` is into `game/`; open it and
  `play edit:newmap.rbxl`. A map's place alone does not load
  the game: it waits on `Plots`, `Obstacles.Spawn.VehiclePlot`, `Map.Permanent.Base`, `Map.Unloadables`, `Triggers`,
  `Atmosphere` and `Assets` in Workspace and the models in ReplicatedStorage, which only `place.rbxl` holds.
- `play --placeholder` runs the solo playtest on placeholder saves: no real save is loaded and nothing is written
  upstream. It refuses a published place, and stops the playtest if the game's server does not confirm the switch.
  Test accounts of `servers start` never have real saves, so it takes no such flag.
- A solo playtest is one window that answers as edit, server and client at once.
- `luau` packs every return value into JSON (a raw `execute_luau` returns only the first); Instances and datatypes come
  back through `tostring`, arrays as lists. A Luau error prints `ERROR: <message>` and exits 1.
- Keep scripts in files in the scratchpad and fill parameters with `sed` (`%UUID%` → value) rather than escaping Luau
  into shell strings.
- Don't run operators-ts's own `studio-mcp.js` against this place: this repo's script is the one that matches its
  agent halves.

## Agent sessions: the game's own commands

Modelled on operators-ts. `AgentMode` (`src/shared/debug/AgentMode.ts`) is `RunService.IsStudio()`: every Studio
session, the owner's own playtests included, registers the commands below, and a live server never does. They only
answer when called. What would run on its own, the server's remote-traffic and stats sampling and the output log
behind `log` and `traffic`, starts only in `AgentRecording`: a session `play` started. `play` stamps `AgentSession`
with `os.time()` on the edit copy of Workspace just before the playtest starts and `stop` removes it; a stamp counts
while under two minutes old. `lune/structure.json` strips the attribute on save so it never reaches `game/`. In a
playtest started any other way, `log` answers that nothing was recorded and `traffic` refuses.

In every Studio session the game registers two halves that run named commands in the game's own VM, with its real
services. Each is a sandboxed folder holding a `BindableFunction` `Call` (`src/shared/debug/AgentCalls.ts`): the
console's thread lacks some capabilities and may only invoke what sits in a sandboxed container. Reach for them before
writing a temporary `zz` LocalScript.

| Half | Where | Commands |
|---|---|---|
| server, `AgentCommands` (`src/server/test/`) | `ServerStorage.AgentCommands` | `state` (players, modes, block counts), `config {uuid, player?}` (the server's copy), `slots [player]`, `mode {mode, player?}`, `placeUnchecked {id, at:[[x,y,z]...], scale?:[x,y,z], config?, customData?, player?}` (places as a slot load does, without the place remote's checks: a stand-in for a grandfathered save over today's limits, or with `customData` for a block an upgrader marked), `loadSlot {index, player?}` (through the load remote's own handler), `loadOtherSlot {userId, index, player?}` (another player's slot onto this plot, through the controller's private `forceLoadSlot`; returns the configs, which only reach a ride through the client's `configure`), `slotInfo {userId, index, id?, offset?, limit?}` (any player's slot read straight from the external database and placed nowhere: version, a count per block id, the saved data of blocks with `id`), `blockStats` (every block in ride mode: id, material id and name, health, and the chance per tick to catch fire; health is computed on a block's first hit, so the command computes it for untouched blocks through the damage controller's private `initHealth`), `buildScene {offset, limit, player?}` (what `/builds` uploads for the plot, through `CommandController`'s own `collectBuilds`, paged by box: render it with the bot's `BuildRender.ts`), `savedScene {userId, limit?}` (what `savedBuilds` uploads for any player: their Last exit and Last run slots through `collectSaved`, each with its total and its first `limit` blocks, default 3, or the `error` that stands in for blocks), `welds {part: "blocks"|"welds", offset, limit, player?}` (paged: the plot's blocks with id and scale, or every weld PlotWelder made between two blocks), `log [filter]` |
| client, `AgentClientCommands` (`src/client/test/`) | `LocalPlayer.AgentClient` | `state`, `ride [spawn]` (what Run does, from that key of `getSpawnPositions`, the plot without one; works under touch emulation), `build`, `inputType "Desktop"` (the game's own `InputController`), `graph {samples:[[t,v] | [t]...], lines?, yMin?, yMax?}` (a graph window drawing those samples, `[t]` a gap; `yMin`/`yMax` pin the axis), `config uuid` (the owner's cache), `weapons` (the weapon module graph: what each firing block fires from with its speed and damage, what blocks its muzzles, and how many modules, beams, projectiles and firing sounds are held, for leak checks), `configure {uuid, config}` (what the config tool sends, with the given inputs merged over the block's current config; `config` decoded as `place` decodes it), `watchLogic [uuid...]` / `readLogic [count]` (the ride's inputs and outputs of those blocks after each tick that changed something), `tap {uuid, input, type, value}` (holds a value on one input of the running ride in place of its wire or config, from the next tick; tap again to change it; `vector3` as `[x,y,z]`, `color` as `[r,g,b]` 0–255), `untap [{uuid, input}]` (puts the wire back, on one input or all), `slots`, `place [{id, at:[x,y,z], yaw?, rotation?:[x,y,z], config?}]` (through the client's own place operation, which caches the placed configs as a tool does; `config` goes through `JSON.deserialize`, so a datatype is written as `JSON.serialize` writes it, e.g. a curve as `{"__type":"numberSequence","k":[[time,value,0],...]}`; `at` is studs from the plot origin, `yaw` and `rotation` degrees, `rotation` about the block's own axes after the yaw; returns the uuids in the order given), `connect [{from, output, to, input}]` (wires an output to an input through the client's own connect operation, as the wire tool does), `tutorials`, `runTutorial name`, `tutorialStatus` (the running tutorial's step, 1-based as its progress bar shows it, the step count and every text on its screen), `tutorialSkip [count]` (what Skip does, waiting for each step to end before the next; a skipped step sends its blocks, configs and wires as a player's Skip does, but the skip is not reported to the server), `tutorialSkipTo step` (skips until that step is running), `placeFinished name` (fails with the place operation's reason), `serializePlot` (the plot as TypeScript, as a tutorial recording writes it, through `BuildingDiffer.serializePlotToTsCode`), `showExport` (the Export popup with an export that only fails, for layout and focus tests), `importCurrent` (exports the plot and imports it back through `PlayerDataStorage.importPlayerSlot`), `importCode code` (a pasted code through `SaveImportController.importSlot`, popups included), `importReference {slotIndex, damageSignature?}` (a slot's reference code through the server's validation; `damageSignature` swaps the code's signature for text that is not Base64), `showCopy text` (the copy popup an export code is shown in), `showIDE code` (the Lua circuit's IDE holding `code`, with a save that goes nowhere), `showVerificationCode code` (the /verify popup with a made-up code, so none is published), `showSurvey` (the player survey toast, without the wait), `showBugReport [failing]` (the bug report, or with `true` the error report a failed config shows), `showPlayerReport` (the player report aimed at yourself, which the server refuses), `submitPlayerReport {targetId, reason, body}` (straight through the remote), `ponder blockId`, `ponderFailing` (a Ponder whose builder throws; reports what it left behind), `cutscene` (plays the update's cutscene, `client/scene/UpdateCutscene.ts`, mid-game; for what players see, set the Workspace attribute `CutscenePreview` to true in Edit and press Play, which plays it as soon as the services have started, and clear it afterwards), `showAlert text`, `showUpdateLogs`, `showQuickStart` (the basics without an index; nothing opens it in the game), `showRules` (the rules a player gets until they accept them; accepting here saves nothing), `closeTopPopup`, `rewriteSettings` (a settings write that changes nothing), `sky {sunbeams?, halo?, rainbow?, milkyWay?}` (holds those sky effects at strengths 0 to 1 whatever the sky would show; `{}` hands them back), `log [filter]` |

```bash
node scripts/studio-mcp.js play
node scripts/studio-mcp.js client ride
node scripts/studio-mcp.js agent config '{"uuid":"<block uuid>"}'
node scripts/studio-mcp.js client log '"Error"'
node scripts/studio-mcp.js stop
```

- The argument is one JSON value; a string needs its quotes inside the shell quotes. `help` lists a half's commands.
- A command that fails prints `ERROR: <reason>` and exits 1 (Run disabled, no such block, unknown command, not an agent
  session).
- A plan runs steps in one process and writes every reply to a results file: `["play", "--placeholder"?]`, `["sleep", ms]`,
  `["agent" | "client", command, arg?]`, `[mcpTool, args, target?]`, `["stop"]`. A failed step skips the rest, except a
  final `["stop"]`, which always runs.
- To add a command, add an entry to the half's command list; it receives the decoded argument, a throw becomes its
  error, and its return value comes back as JSON.

Rigging and testing a new block asset this way: "Creating a block from a new asset, over MCP" in
[BLOCKS.md](BLOCKS.md).

### Ready-made test builds

`scripts/assemblies.json` holds builds to load instead of placing blocks one by one; reach for one before writing a
scene of your own, and add a build there when a scene is worth repeating. In build mode, in a session `play` started:

```bash
node scripts/studio-mcp.js assembly                      # list them
node scripts/studio-mcp.js assembly hmg                  # place and wire it; prints role -> uuid and its try steps
node scripts/studio-mcp.js assembly hmg 0,0,-20 --run    # shifted by studs, then ride and run its try steps
```

| Build | What it is |
|---|---|
| `keylamp` | a key sensor wired to a lamp: placing, wiring and `watchLogic` in the smallest build |
| `hmg` | Heavy Machine Gun on an anchor, firing along +Z, about 6.6 rounds a second |
| `cannon` | Medium Cannon (breech, bore evacuator, barrel, muzzle) on an anchor, a shell every 8 s |
| `thermal` | a thermal camera looking at a rocket, a jet, a motor and an IR spotlight, all running |
| `car`, `plane` | the tutorials' finished builds, through `placeFinished` |

- An entry's `blocks` are `place` arguments keyed by a role name, `wires` name roles, and `try` is plan steps with
  `"{role}"` standing for that block's uuid. `--run` runs them; `expect` says what they should show.
- Every `--run` rides anew, which drops the taps of an earlier ride.
- The engines do not weld to an anchor under them; the thermal build stands them on the ground with `strength` tapped
  to 0, which keeps the flame and the heat without the push.
- A projectile is a Model under `workspace.Projectiles`; its pivot is not where it is when it appears, its first
  BasePart is.
- The Quadcopter, Radar Tracker and Train tutorials are written but have no recorded steps, so they are left out of
  the game's tutorial list (`SandboxGame.ts`) until they are recorded.

## How the console relates to the game

- **`execute_luau` runs in its own VM.** It sees instances, not module state: the DI container, a controller's maps
  and `LocalInstanceData` are out of reach. Drive the game the way a player does — fire the real remotes from a
  client — and read results from instances (`Humanoid.Health`, a `Motor6D`'s `Enabled`, attributes, a GUI control's
  `Interactable`).
- Compiled shared modules can be `require`d from a console (`ReplicatedStorage.TS.building.BlocksSerializer`); the
  console gets its own copy, so only pure functions are useful.
- **Press GUI with `ui press` / `ui open`, not the mouse.** `ui press '<query>'` runs the button's own handler
  (AgentClientCommands `press`, from a Studio-only table in `ButtonComponent`), so it works on a button that is covered
  or scrolled away and needs no click point. A button the game reads through raw `Activated`/`MouseButton1Click` (wire
  markers, toggles, key choosers) has no handler there and gets a real click instead, if it is on screen.
  `ui open 'Settings > General > Simple'` presses each step in turn, waiting up to 5 s for it to appear, as a menu
  opens a level at a time. `ui type '<query>' '<text>'` fills a text box and submits it as Enter does (`CaptureFocus`,
  then `ReleaseFocus(true)`, which fires `FocusLost` with enterPressed), so a rename handler runs.
- **Fire keybinds with `key`, not `user_keyboard_input`.** `node scripts/studio-mcp.js keys [filter]` lists every live
  keybind (action id, keys, settings path); `key '<action | path>' [seconds | down | up]` runs its handlers through
  `KeybindRegistration.simulate`, with no keyboard event, so the input type stays as it is (a Gamepad session stays
  Gamepad). A name matches the action id or the whole path (`freecam`, `'Freecam > Forward'`), then the last part of
  the path (`'Tool 6'`), then part of the path; more than one match is an error that lists them. With no hold it
  presses and releases a frame apart; `down`, then `up` in a later call, keeps it held in between. A keybind only
  is listed once whatever owns it has registered it (`Keybinds.register` is lazy); input the game reads
  straight from `UserInputService` (Shift+G hides the interface, the IDE) still needs `user_keyboard_input`.
- **Find and click on-screen GUI with `ui`, not by path or by screenshot pixels.**
  `node scripts/studio-mcp.js ui list ['<query>']` lists every visible button and text box, numbered in reading order,
  with its click point, size, text and a path that names one instance (`Wrapper[13].blacklist`). Buttons that another
  button lies over are left out; a collapsed dropdown's options lie under it. `ui mark` does the same and draws
  numbered yellow tags over them for a screenshot. `ui click <n>` clicks a mark, and `ui click '<query>'` the closest
  match. `ui unmark` removes the tags. A query is JSON, `{ text?, name?, path?, match?, class?, minSize?, maxSize?,
  all?, covered?, offscreen? }`, where text, name and path match a case-insensitive substring, `match` any of the three,
  and `all` includes labels and frames; plain text is `{ match }` (`ui press Groups`). The closest match wins: a whole
  path, text or name equal to the query before one that only contains it. Buttons inside a BillboardGui (wire markers)
  get their projected screen point.
  `ui scroll '<query>'` finds the first match even while it is scrolled out of view and centres every ScrollingFrame
  around it on it, as far as each canvas allows; the reply says whether it is now on screen and gives its click point.
  With `"to": [x, y]` in the query, the ScrollingFrame that is or holds the match gets that `CanvasPosition` instead
  (`ui scroll '{"name":"Sections","class":"ScrollingFrame","to":[0,0]}'` returns the help sidebar to the top).
  Measured, and the reason for all this:
  - **Click points are `AbsolutePosition` itself.** `user_mouse_input` clicks in that space, and
    `GetGuiObjectsAtPosition` uses it too. There is no GuiInset correction, even for an `IgnoreGuiInset` ScreenGui,
    whose top bar buttons sit at negative y (Settings at y -40). Adding the inset misses by 58 px.
  - **Screenshots are in physical pixels.** At 125% display scaling the viewport was 1179×544 and the capture
    1474×680, so a point read off a screenshot is 1.25× the click point.
  - **Paths are ambiguous.** The settings sidebar holds 16 frames named `Wrapper`, so an `instance_path` through
    one picks whichever comes first, or fails.
- **Never `require` `ReplicatedStorage.TS.Remotes` (or a module that imports it) from a client console.** Its copy
  builds every remote again, and a server-to-client function's new wrapper sets `OnClientInvoke` over the game's:
  `modes.setOnClient` then never reaches `PlayModeController`, so the server enters ride mode while the client stays
  in build mode, with no error anywhere. Measured: one such `require` in a fresh playtest, then a ride, gives server
  `ride` and client `build`. Send through an agent command, or fire the `RemoteEvent` instance directly.
- **Stop every playtest you start** (`studio-mcp.js stop`) once testing is done, and confirm `studios` shows only
  `edit`. With a write token set, a running session keeps writing to production and saves again on exit.
- **A running playtest keeps the code it started with.** Rojo syncs into the edit place, not into a running session.
  After a change, stop and start the playtest, and confirm the client has it with a source search, e.g.
  `LocalPlayer.PlayerScripts:FindFirstChild("PlayerSettingsGeneral", true).Source`.
- **A reopened Studio may not be syncing with Rojo.** Running code can still be current (it came from the place file),
  so test the sync itself: a new file under `out/` that never appears in the place means Rojo is not connected. Then
  put what a test needs into the edit place directly, with `luau edit`, while no playtest runs. Set a module's
  `Source` from its compiled `out/` file (what Rojo would write), or create a temporary `LocalScript` in
  `StarterPlayer.StarterPlayerScripts`. Keep a backup of anything you patch, and remove it all afterwards.
- **An edit-place change reaches `game/` only when Studio saves.** `.claude/skills/run-overengineered/studio-save.ps1`
  brings Studio to the front and sends Ctrl+S, so the dev watcher runs `lune run savechanges`. It takes the keyboard
  focus: use it only to finish a change the user asked for, never after temporary test patches, which a save would
  write into `place.rbxl` (and into `game/` if they sit under an asset in `lune/structure.json`).
- **To reach module state, run code in the game's own VM.** A `LocalScript` shares the client's module cache, so a
  temporary one can `require` a module and act on it (for instance, watch for an attribute a console script sets and
  apply it). Put it in gitignored `out/client/zz*.client.luau` when Rojo syncs, or in the edit place when it does not.
- **Patch for a test in the sync script, never in `src`.** Change the generated `luau edit` script (mark the change
  `TEST ONLY`), and sync the unpatched module back when done. `npm run checkplace` refuses a place that still holds
  `TEST ONLY` or a `zz*` instance, so a forgotten patch cannot be published.
- **Sync only once the watcher has compiled the edit.** `out/` reading as fresh is not enough while a cycle is still
  running: wait until the compiled file contains something from the change (`grep` for it), or the sync sends the old
  module and the test runs old code.
- **The Edit datamodel is unavailable during a playtest.** If the user started the playtest, ask before stopping it.
- **Don't run flows that rebuild the plot** (a tutorial, a slot load) while a write token is set. The exit save writes
  the result over the player's real slot.

## Driving the GUI

- **Click by `instance_path`, not coordinates.** Screenshots are scaled (about 1.35× here), and a click at a
  screenshot coordinate lands somewhere else. Siblings built from one template share a name (every help section is a
  `Wrapper`), so rename them in the running client first, from their label: `c.Name = "zz" .. label`. The `zz` prefix
  keeps it out of a published place.
- **Simulated mouse clicks don't register while the game's input type is Touch.** Navigate with the input type on
  Desktop, then switch it: a GUI that follows `InputController.inputType` re-renders in place.
- **Input sent before the client has loaded is dropped.** Wait until the GUI exists (`PlayerGui.Popups`) before pressing
  a key, or the press does nothing and the next screenshot misleads.
- **Setting the input type from the console does nothing to the game.** The console's `require` returns its own
  `InputController`. Use `studio-mcp.js client inputType`, or a temporary `LocalScript` (the `zz*` pattern above).
- **Simulated keys switch the game to Desktop** (`key` does not). `user_keyboard_input` is keyboard input, so the game's input type
  follows it, even for the `Button*` codes (which do not press the selected GUI object either). Read anything
  input-type dependent before pressing a key, or set the type back with `client inputType`. Arrow keys and Return do
  move and press the gamepad selection (`GuiService.SelectedObject`).
- **Under the device simulator, mouse clicks arrive as touch** whatever the game's input type, so clicking a top-bar
  button does nothing there. Open what a test needs with an agent command (`client showExport`) instead.
  The game's input type stays Desktop there (`MouseEnabled` is still true) until `client inputType "Touch"`.
  A click also lands left of where it is aimed: measured 47 px on the Galaxy A06 in landscape, at every UI scale,
  so `ui click` misses a small button. Read the touch's position from `UserInputService.InputBegan` and aim
  `user_mouse_input` that much to the right.
- **Only `warn`/`print` reach the log.** `$log` and `$warn` go through the game's logger, which filters them out of
  `client log`; a temporary probe uses Roblox's `warn`.

## Long loops

A heavy script can freeze the whole PC, not only Studio, because it shares memory with whatever else the user has open,
often the live game. On 2026-12-16 a playtest holding about 37,000 terrain parts, with a search over 14,400 map tiles
running in it, came just before the user's screen froze and the PC restarted. Before running any loop over many parts,
chunks, blocks or slots, in Studio or in a local script:

- **Break it up.** Run it in `task.spawn`, call `task.wait()` whenever about 10 ms have passed since the last one, and
  read the progress from a second call. A pause every few items is not enough when one item can take a second.
- **Free memory in each batch.** A pause alone frees the processor, not the memory. Destroy the instances a batch
  made, clear its tables, and return counts instead of keeping every result. Keep only what the next step needs.
- **Cap it.** Set a limit on time and on the number of instances, and a flag (`_G.stop`) that ends the loop early. A
  command that times out or is interrupted does not stop a loop already running in Studio.
- **Start small.** Run one batch, check its time and the free memory, then decide on the rest:
  `(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory`, in KB. Below about 2 GB, do not start.
- **Clean up at the end.** Stop the playtest as soon as the check is done, before moving to other work.

## Spotting a hang

A client that stops answering `execute_luau` ("Target is not reachable") is usually stuck in a loop. The console then
shows `Script timeout: exhausted allowed execution time` with the stack at the moment it was killed, e.g.
`Signal:Fire` under `ObservableValue:set`. To find which subscriber loops, call each one alone from a temporary
`LocalScript` and print its `debug.info(callback, "sl")` before calling it; the last line printed before a timeout
names it. If every subscriber returns promptly that way, the loop is in the dispatcher itself.

## Detecting a yield

- **Detecting a yield:** `task.defer` a check of a flag cleared right after the call. The deferred function only runs
  while the call is still in progress if the call yielded; comparing `time()` misses a yield that resumes in the same
  frame. This found the HTTP request behind a `debug.profileEnd() - No active profile annotation` warning (a
  `profilebegin`/`profileend` pair whose middle yielded).

## Testing a block with a configured value

A block's config is not an attribute on its model. It lives in `BlockConfigStore`, which is authoritative on the
server and, on the owner's client, a cache seeded only from the slot-load reply and the owner's own edits. A console
script can update neither copy the way the game reads it, and loading a slot to seed it writes to the database when a
write token is set. In an agent session, `studio-mcp.js client configure '{"uuid":…,"config":{"input":{"type":…,"config":…}}}'`
updates both in build mode, as the config tool does. Without one:

1. Place the block in build mode with `building_place` and no `config`.
2. Send the config as the config tool does: `building_updatecfg:InvokeServer({ plot, configs = {{ block, scfg = json }} })`.
3. Put the same JSON into the client store through a temporary `LocalScript` that requires
   `ReplicatedStorage.TS.building.BlockConfigStore` and calls `BlockConfigStore.set(block, decoded)`.
4. Ride, and read the result from instances (a weld's `C0`/`C1`, a constraint's target).

A config entry per input is `{ type, config, controlConfig? }`. Inputs with a keybind control (the servo's `angle`,
the slider's `targetPos`) have it enabled by default, with a `startValue` of its own. The fixed-value tests here sent
`controlConfig` with `enabled = false` (the rest copied from the definition); what an enabled control feeds instead of
`config` was not checked.

## Reading output

- Every Studio process writes its own `%LOCALAPPDATA%\Roblox\logs\*_Studio_*_last.log`: a solo playtest goes to the edit
  window's log, a Server & Clients session gives the server and each client a file of their own. Pick by timestamp.
- The log file is written behind the game. For something that just happened, read `studio-mcp.js console <target>`.
- `client:<PlayerName>` lookups fail now and then with several windows open; retry the same call.
- Without computer use, a client can leave with `LocalPlayer:Kick(...)` from its own console. That is not the exit
  button the user prefers, so say which one was used.

## Before pressing Play

- **Check `.studioconfig.json`'s `writetoken` is empty** (generated from `.env`'s `WRITETOKEN`). Empty means
  read-only against production; a token makes the playtest write to the live database.
- A 4xx from the external database (a route not deployed yet) only warns; a 5xx marks it down for the session.
- **A Server & Clients session** is started and driven by `studio-mcp.js servers`, with no mouse:
  `start [players] ['<settings json>'] [edit target]` returns once every player has loaded (the settings are what the
  test accounts start with, over the defaults), `add [players]`, `leave [PlayerName]`, and `end [edit target]`, which
  closes every window of the session. The edit target is `edit:place.rbxl` unless given. The server keeps running with
  no players left. It uses `StudioTestService`; `stop` does not end such a session.
- **Memory:** the server and each client take about 1–2 GB each. With little free, keep one client and
  have it `leave` and `add` again rather than opening two.

## Closed tests of save code

A temporary `out/server/zz*.server.luau` Script can build its own `SlotDatabase` on an in-memory backend and fake player
rows, with `ExternalDatabase`'s calls swapped for fakes, and reproduce a save race without touching real data. Remove the
file from `out/` once the playtest has started.

- **A fake `SlotDatabase` keeps running its drain loop forever.** Once the real `ExternalDatabase` calls are restored, it
  pushes whatever is left in its outbox to the live backend. Clear every fake's `pendingSync` before restoring, and use
  negative player ids, which no Roblox account has.
- **Swap `AdminCommands.register` for a no-op while constructing one**: a second registration of `migrate` throws.
- **Studio writes go to the live database.** For a test that loads or saves through the real remotes, pick a slot index
  far above every slot (900) and load it alone first: it must come back empty. A slot can hold a build upstream without
  being in the player's slot list (index 0 does), so "not listed" is not "empty".
- **Test a reported problem before raising it.** A code reading of GUI behaviour can be wrong (a Shift+G finding that
  `user_keyboard_input` disproved in one press); `screen_capture` and `video_capture` show what the player sees.

## Remotes worth knowing

All from a client unless noted. Per-player remotes live under `LocalPlayer.PlayerGui.Remotes`; find them by name
with `FindFirstChild(name, true)`.

| Purpose | Call |
|---|---|
| Change play mode | `ReplicatedStorage.md_set:InvokeServer({ mode = "ride" \| "build" })` |
| Report damage | `ReplicatedStorage.block_damage:FireServer({{ block = model, damage = { heatDamage, impactDamage, explosiveDamage, impulseHeat } }})` — `impulseHeat` is a boolean; any other shape kicks the sender |
| Change a setting | `player_updsettings:FireServer({ replication = { pvp = false } })` — PvP is fixed at ride start, so re-ride (build, then ride) for it to apply |
| Detonate own TNT | In ride mode, `studio-mcp.js client tap '{"uuid":…,"input":"explode","type":"bool","value":true}'`: the block's own logic, with the explosion, impact and fire effects played on the owner's client. The raw remote is `ReplicatedStorage.explode:FireServer({ part, epicenter, affected = {}, live = { radius, pressure, flammable }, at = workspace:GetServerTimeNow() })`; without `live` the payload fails its strict check and the sender is kicked |
| Spawn a shell | `ReplicatedStorage.shell_spawn_c2s:FireServer({ originPart = marker, baseDamage = 0, modifiers, blast })` |
| Claim a shell impact | `ReplicatedStorage.explode_at:FireServer({ position })` |
| Place blocks (build mode) | `building_place:InvokeServer({ plot = <plot folder>, blocks = {{ id, location, color = { color, alpha }, material }} })` |
| Load a real slot | `player_init_admin:InvokeServer(ownerUserId)` → `.remotes` → `slots_load:InvokeServer({ index = n })` |

**Watching the outcome from another client:** what reaches other players arrives as `*_s2c` remotes — `ph_blast`
(explosion push), `shell_spawn_s2c`, `bullet_spawn_s2c`, `plasma_spawn_s2c`, `laser_beam_s2c`,
`explosion_effect_s2c` (unreliable, carries `radius`). Start a listener in the watching client in the background
(`node scripts/studio-mcp.js luau client:Player2 listen.luau > out &`), act from the other client, then read `out`.
Keep a listener short: an `execute_luau` call that runs 90 s fails with "Request timeout" and reports nothing, while
14 s works. For a longer window, run several short listeners back to back.

**Locating a lost relay:** run the same counter on the server, connected to each effect's `*_c2s` `OnServerEvent`,
and on the receiving client's `*_s2c`. Nothing on the server means the sender never sent; server but not client means
a relay check or the effect filter refused. Counts that differ by one at the end are the two windows not starting
together. `b_weapon_fire_s2c` (the firing sound) is server-sent and has no `c2s` side.

## Multi-player tests

- Studio's test accounts are `Player1`, `Player2`, ... with UserIds `-1`, `-2`. In Studio their rows start fresh every
  session and are never loaded from the external database (`SandboxGame`), so settings are the definition
  defaults (PvP on), plus whatever `studio-mcp.js servers start <players> '<settings json>'` put in `.studiotest.json`. A plot may still auto-load a build from the Studio DataStore.
- Character limbs are convenient targets: damageable while their owner rides and is mortal. Limb max health is 100;
  a break leaves the `Motor6D` disabled with `Dismembered` set, a detach also disables the `<joint> Socket` in
  `ConstraintsFolder`.
- The spawn vehicle (`Workspace.Obstacles.Spawn.VehiclePlot.Blocks`) is built in every session; its blocks are unowned.
- **Blacklists cannot be tested in Studio.** `PlayerRank.isMod`/`isDev` return true under `RunService.IsStudio()`,
  and a moderator bypasses every blacklist.
- **Plots:** a plot is the `Workspace.Plots` folder whose `ownerid` attribute is the player's; place blocks relative to
  its `BuildingArea`. Plots sit around Y = -16380, so that height is not a block falling out of the map. A block
  model's name is its uuid; its type is the `id` attribute.
- **Loading a real build** through `player_init_admin` + `slots_load` runs the real loader (slot routing,
  `upgradeSave`, `deserializeFromObject`). It resolves the slot the way the game does, so it can differ from the
  external database's copy of the same index. To find a slot holding particular blocks, query the external database
  read-only (`sqlite3 "file:...?mode=ro"`, `instr(data, 'cannonbreech')` on `saves`) and load it this way.
- **Test setup from the server console** — moving a character with `Character:PivotTo`, anchoring a part — is fine
  when it is not what is being tested.
- **Fire:** a server-side burn is visible only through what clients render: a burning part holds clones of
  `ReplicatedStorage.Assets.Effects.Fire`'s children, so find the burning block from a client. A burn lasts about 25 s;
  act within that.
- **Shells:** a relayed shell's impact is accepted within `speed × elapsed × 2` of the muzzle, and the speed comes from
  its modifiers. A forged shell with no `speedModifier` has speed 1, so its `explode_at` must be within a stud or two;
  pass a real chain's `{ speedModifier = { value = 1000 } }`. A muzzle is a module's `moduleMarkers.output1`. To test
  the cooldown, fire twice from one muzzle within half its reload (heavy: 6 s).
- Another player loading a slot onto a plot mid-run replaces the blocks a test holds; re-find blocks by `id` each step.

## Computer use (desktop app only)

- Grant only Roblox Studio; everything else is masked in screenshots.
- **Tell the windows apart by labelling them:** a `ScreenGui` with a `TextLabel` per client, created through
  `luau client:<Player>`. Window titles are all "Place1". The labels go when the playtest stops.
- **Clicks on small controls miss.** A settings toggle is about 32×16 px. Read the control's state over MCP
  (`Interactable`, `AbsolutePosition`) instead of inferring it from a click that changed nothing — an unchanged
  toggle after a click proves nothing on its own.
- `Interactable = false` does not change how a settings toggle looks.
- The game's settings are behind the ≡ button in the top bar (first icon in build mode, left of the blue bar while
  riding). The square beside it opens Slots and the gear opens the spawn picker. A popup's close button sometimes
  needs a second click.
- Computer-use clicks and held keys reach the game: a held F fires a riding player's weapons. A
  `UserInputService.InputBegan` listener run from the console sees none of it, so it cannot confirm input; count the
  effects on another client instead.
- Lowering Studio's graphics quality keeps three windows responsive.
