# Save Storage & Versioning

External database vs DataStore routing, and how to add a block-save or player-config version.

> Extracted from `CLAUDE.md`, which keeps the tripwires and routes here for detail.

## Save Storage

The **external database** (`src/server/database/ExternalDatabase.ts`, a Bun/SQLite backend) is the source of truth for slot blocks. The Roblox DataStore is an **outbox** (when the backend is unreachable) and a **legacy fallback** (slots not re-saved since the flip). The player row — slot list, settings, achievements — is the other way round: the DataStore is the write target, and the external db gets a coalesced mirror, because the DataStore dies with the experience and the blocks would otherwise be left with no index.

- **`savedAt`** (wall-clock ms, on the save blob) picks the winner. Absent = oldest. On a tie the DataStore wins.
- **Unreachable backend blocks loads AND automatic writes.** A stale read plus a fresh write stamps the OLD build as newest, and the flusher then destroys the real one. Manual save is allowed behind a multi-stage confirmation and goes to the outbox.
- **A player whose row could not be loaded** may play, but every write for them is refused — `lastRun` excepted, since ride→build restores from it.
- **There are two backends** (`productionUrls`: butterco, then ftrookie). Every slot save goes to both and either one taking it counts as saved; a load asks both and uses the newest `savedAt`, the last in the list winning a tie. One that was down holds older copies afterwards, so when only one answers, `SlotDatabase.readUpstream` compares its copy with the slot's `savedAt` in the slot list (`saveTime` less 15 s for a slot last saved by a version that did not record it) and treats an older one as unreachable. The next save of a slot levels both.
- **Player rows are read from the first backend** (butterco, the main one, where the bot's bans and grants count) and copied to
  ftrookie, its backup, which is read only while butterco is down or has no row. A row carries no time to compare by, and a
  player counts as new only when both say so: a new player's blank row replaces the real one.
- **The backend has no DELETE**: deletion writes an empty blob with a fresh `savedAt` as a tombstone.
- **`lastRun` (-1) never leaves the DataStore.** Quit (-2) and autosave (-3) do go external.
- **Storage caps** (`GameDefinitions.SLOT_SIZE_CAP` 3.5 MB per slot, `PLAYER_STORAGE_CAP` 5 MB per player plus the row's `storage` grant) are checked in `setBlocks` against the slot's encoded JSON length. A save that does not grow the slot it replaces always passes, which grandfathers older builds. Sizes live in `SlotMeta.size`, recorded on save and on load; an unrecorded slot counts as 0. `lastRun` is exempt; autosave, quit and test slots get the slot cap only.
- **The backend can change a player row too** (`blocks`, the per-player block limits, and `storage`, the storage grant; written by the bot, or for blocks by `ExternalDatabase.SetBlockLimit`). It holds each such change in memory as *pending* and lays it back over every `POST /player` until a push carries it. The game pulls only those keys (`PlayerDatabase.applyPendingChanges`), on join and on a `refreshPlayer` command, never the whole external row: the row has no freshness stamp, and the external copy is stale whenever a mirror failed.
- `SlotDatabase.resolveBlocks` / `setBlocks` are the only entry points; routing is derived from the index so no call site can forget it.

**Studio dev config** lives in **`.env`** (see `.env.example`). `npm install` and `npm run dev` generate `.studioconfig.json` from it — Roblox cannot read `.env`, so the values must arrive as a Rojo-synced ModuleScript. That file is generated, never edited, gitignored, and deliberately outside `src/` because it holds a token. Every key below is Studio-only; production reads `TOKEN`, `KAFKATOKEN` and `PRIVATESAVETOKEN` from `ConfigService`.

| `.env` key | effect |
|---|---|
| `WRITETOKEN` | empty = read-only. A token is a live write path to **production** — and a Studio session autosaves and snapshots on exit, so it writes without anyone pressing Save. It also lands inside anything `rojo build` produces (`lune run assemble`, the publish path, ignores JSON and is safe) |
| `DB_BASEURL` | empty = production (both backends); one address, or several separated by commas in the same order; point at `npm run dbrelay` (`scripts/dbrelay.js`) if your link cannot pull real saves |
| `KAFKA_TOKEN` | read only when `USE_KAFKA` at the top of `server/kafka/Kafka.ts` is true, which it is not in Studio by default; empty = no game events are published. With a token, point `KAFKA_BASEURL` at a local oe-bun-kafka-client, or the session's events join the production feed |
| `KAFKA_BASEURL` | empty = production (`https://www.ftrookie.com/kafka`) |
| `PRIVATESAVETOKEN` | the Ed25519 key that signs and verifies save export codes: 64 hex characters (32 bytes). Studio reads it from here; **live servers read the experience's ConfigService value `PRIVATESAVETOKEN`**, so both must hold the same key for codes to move between them. Changing it invalidates every exported code |

`KAFKA_PUBLISH_TOKEN` is not Studio config: only `npm run publish` reads it, to report each deploy to `game.publish`.

A change to `.env` reaches Studio only once `.studioconfig.json` is regenerated: `node scripts/studioconfig.js` does it
when the dev watcher has not.

## Concurrent writes

Every read-check-write of a slot spans HTTP yields, so it holds a lock (`KeyedLock`, `engine/shared/fixes/Lock.ts`):
per slot in `SlotDatabase` (saves, deletes, the drain, the load backfill, the compressor), per player around the storage
cap check, and per player around `PlayerDatabase`'s mirror push.

- **Checked writes across servers.** A write sends `ifUnchanged`, the SHA-256 (base64) of the slot's row as this server
  last read or wrote it (`SlotDatabase.upstreamHashes`); the backend refuses with `err_type: "CONFLICT"` if the row
  changed and otherwise returns the new hash. A refused write goes to the outbox and is settled at once by the drain's
  `savedAt` rule. Sent only when `/capabilities` offers `ifUnchanged`; a failed read before a first write sends a hash
  that matches nothing. The game's `hashOf` and the backend's `digest("base64")` match byte for byte (measured).
- **The backend repos.** `anywaymachines/overengineered-database-selfhost` (upstream; the conditional write is on its
  `main`) and the FtRookie fork (Zstd, chunks, the bot API), checked out beside this repo. Shared code is kept identical
  between them so a merge sees the same lines.
- **While a load, import or ride stop rebuilds the plot** (`ServerSlotRequestController.rebuild`), a manual save, a ride
  start and another load are refused, autosave skips, and the save on leaving copies the slot being loaded.
- **An import is placed only after `PlacementValidation.validatePlaceBatch`** (ids, values, `requirements`, bounds, family
  limits and grants, for the importing player), as the place remote does. Admins skip the requirements, bounds and
  limits (`PlayerRank.isAdminById`; everyone is one in Studio). A slot load
  deliberately is not checked: grandfathered saves depend on blocks over today's limits. Blocks the game no longer has
  are left out, and the reply's `removed` tells the player how many.

## Save Data & Config Versioning

### Block save data (`src/shared/building/BlocksSerializer.ts`)

Building saves are versioned. Each version is a `const vN` implementing `UpgradableBlocksSerializer<SerializedBlocks<TNew>, typeof vPrev>` with an `upgradeFrom(prev, blockList?)` method. The `current` pointer and `latestVersion` export are derived automatically from the last element of the `versions` array.

To add a new save version:
1. Define `interface SerializedBlockVN extends SerializedBlockVPrev { ... }` if the per-block schema changes (only needed when fields are added/removed/replaced).
2. Create `const vN: UpgradableBlocksSerializer<SerializedBlocks<SerializedBlockVN>, typeof vPrev>` with `version: N` and `upgradeFrom`.
3. Append `vN` to the `versions` array.

`upgradeFrom` receives the full `SerializedBlocks<TPrev>` and must return `SerializedBlocks<TNew>`. Add a second `blockList: BlockList` parameter only when live block definitions are needed (e.g. to fill in default config values or resolve wire types). No-op migrations still bump the version and return `{ version: this.version, blocks: prev.blocks }` unchanged.

### Player config (`src/server/PlayerConfigVersioning.ts`)

Player settings (camera, graphics, terrain, etc.) are versioned. Each version is a `const vN` implementing `UpdatablePlayerConfigVersion<TCurrent, TPrev>` with an `update(prev)` method.

**Adding a field needs no version.** Every load runs `Config.addDefaults(data.settings ?? {}, PlayerConfigDefinition)` (`client/PlayerDataStorage.ts`), which walks the definition and fills anything the save is missing — `config[key] ??= def.config` for scalars, `{ ...def.config, ...config[key] }` for nested tables. A new field appears with its definition default on the next load, in every old save, for free — **but only two levels deep** (`environment.physics.x`). A table nested any deeper (`environment.physics.impactDestruction`) is taken from the save whole, so a field added inside it reads `undefined` in every old save; put the field higher, or add a version. Changing a *default* needs no version either: existing saves keep the value they stored, new ones pick up the new default.

**A version is needed when an existing value has to be reinterpreted**, because `addDefaults` cannot do that:
- **Changing a field's type or shape.** `addDefaults` sees the type mismatch and overwrites with the default, silently discarding the player's setting. `v2` exists precisely for this — `beacons` went from `boolean` to a table, and its `update` carries the old value across as `{ plot: prev.beacons ?? true, players: false }`.
- **Renaming or removing a key.** The old key is left in the saved table and nothing reads it; if you need its value moved somewhere, or want the dead key gone, that is the upgrader's job.
- **Changing what a field means** while keeping its type. Nothing can detect this automatically.

To add one:
1. Define `type PlayerConfigVN = Replace<PlayerConfigVPrev, "field", NewType>` (or `& { readonly newField: T }` if a version is being added for another reason anyway).
2. Create `const vN: UpdatablePlayerConfigVersion<PlayerConfigVN, PlayerConfigVPrev>` with `version: N` and `update`.
3. Append `vN` to `versions`.

`update` receives `Partial<TPrev>` (fields may be absent in old saves) and must return `Partial<TCurrent>`. Always spread `prev` first and set `version: this.version`. Use `PlayerConfigDefinition.<field>.config` for defaults so they stay in sync with the definition source of truth.
