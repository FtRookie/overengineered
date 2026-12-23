# Game ↔ Bot Integration

How the Roblox game, the Discord bot, and the database backend talk to each other — the constraints that
shaped it, the contract, and the alternatives that were considered and rejected.

Companion doc: `GAME_INTEGRATION.md` at the root of the `discord-bot` repo. The theory is shared, the code
map differs.

---

## 1. The shape

Three nodes, six directed channels:

| Channel | Transport | Status |
|---|---|---|
| **Bot → Game** | Open Cloud `publishMessage` → MessagingService | ✅ built (commands) |
| **Game → Bot** | outbound HTTP → Cloudflare → nginx → Elysia | ✅ built (acknowledgements) |
| **Game → Backend** | outbound HTTP (`ExternalDatabase`) | ✅ pre-existing (saves) |
| Backend → Game | game polls, or Open Cloud | ⬜ not built |
| Bot → Backend | HTTP | ⬜ not built |
| Backend → Bot | HTTP, or bot polls | ⬜ not built |
| **Game ↔ Kafka client** | outbound HTTP to [oe-bun-kafka-client](https://github.com/samlovebutter/oe-bun-kafka-client) (`server/kafka/`) | ✅ built (events, commands, acknowledgements) |

### Kafka

The Kafka client is the only process that talks to Kafka; the game reaches it at
`https://www.ftrookie.com/kafka` (nginx strips the `/kafka` prefix and proxies to the client on loopback, the
same way it fronts the database). The token is `KAFKATOKEN` in `ConfigService`, the client's `GAME_TOKEN`;
without one the game publishes nothing and takes commands by push alone, as before Kafka existed.

- **Commands** are polled from `bot.command` every second, because the bot gives servers 3s to acknowledge.
  Kafka decides what runs while it can be reached. A pushed command is held and run only if the next poll
  fails, and dropped after 10s by local receipt time, so no clocks are compared.
- **Acknowledgements** go to `game.command_execution` right away, with `kind` and `roster`, and to
  `POST /ack/:id` as well. The bot keys acknowledgements by jobId, so one arriving both ways counts once, and a
  bot that does not read Kafka yet still gets them.
- **Game events** queue and go out every 10s in batches (`KafkaController`); the shutdown event and a last
  flush get one attempt inside `BindToClose`, which they share with the saves. Identical errors merge into
  one `game.error` event with a count.
- **Save sharing** (`SaveShareEvents`) — never the code itself: it can carry a whole
  build, and anyone holding a public one can import it. `game.save_export` carries the slot (for "Export Build",
  the slot the plot was loaded from, with `currentBuild`), the access lists and the `contentHash`.
  `game.save_import` reports every attempt, refused at validation or carried out, with the same `contentHash`,
  so an import links to its export. The lists keep only entries the import's string comparison can match, then
  only real accounts (`UserService:GetUserInfosByUserIdsAsync`, on Roblox's side); `listsChecked` is false when
  that lookup failed, e.g. past its 250 results a minute.
- **Chat** — every player message in every `TextChannel` (general, team, whispers, private servers included)
  goes to `game.chat`. `TextChannel.ShouldDeliverCallback` is the only server-side hook, so `KafkaController`
  sets it on each channel as it appears; it runs once per recipient, so a message is reported once by its
  `MessageId`, and it always returns `true`, leaving delivery unchanged. Two consequences: a channel takes one
  callback, so any other code setting it overrides this one (or is overridden); and the docs call
  `TextChatMessage.Text` filtered, while DevForum reports say the server's callback sees it unfiltered — check
  a live server before relying on either.
- **Block content** — what a player's blocks show or play to others, as typed, goes to one topic per kind:
  `game.block_content.image` (Texture block, Particle Emitter, Tracer), `.sound` (Speaker, with volume) and
  `.speech` (Text to Speech). Each block's server logic calls `KafkaController.reportBlockContent` from a server
  middleware registered ahead of its visibility checks, so a send is recorded whoever it reaches; a block's own
  default (its definition's config) is skipped. Each player, block and value is sent once per server, up to 100 of
  each kind per player; past that the server only counts them (`tallies.blockContent`).
- **Loud speakers** — the server renders no audio (`Sound.PlaybackLoudness` and `AudioAnalyzer` both read 0 there,
  measured in a Studio playtest), so the speaker's owner measures it: `SpeakerBlock` already reads
  `PlaybackLoudness` every tick, and when it holds 600 or more for a second it sends
  `CustomRemotes.telemetry.loudSpeaker` once per sound. `SpeakerServerLogic` checks the block is the sender's, takes
  the sound id and volume from what that speaker last broadcast, and reports it to `game.block_content.loud` with the
  stretch's peak and mean. `PlaybackLoudness` ignores `Volume` but includes effects (full distortion reads ~999). The threshold
  comes from 38 Creator Store sounds: bass-boosted, distorted and loud-mastered audio held 600+ for 2–8 s, while
  music, ambient, alarms and explosions never held it past 0.1 s. A modified client can skip the report.
- **`npm run publish`** reports each deploy to `game.publish` with `KAFKA_PUBLISH_TOKEN`, and the bot acts on that
  event: it posts the newest changelog entry and warns, then restarts, outdated servers.
  `npm run publish -- --no-announce` or `--no-restart` skip either part, and `--message "text"` replaces the
  in-game warning, "A new update is live!" (sent as `restartText`); any other option is refused before the
  upload. A publish outside the script is still caught by the bot polling Roblox, with both parts and the usual
  warning.
- **Server health** — `game.server_stats` every minute: players, memory, region, the last minute's physics
  rate and worst frame and physics step, the players' median and highest ping, `highLoad` (mean physics rate
  under 45 over a full minute), `databaseUp`, and `riding`, the five biggest builds in ride mode by block count.
  Also `instances` and `uptimeMinutes` (a leak grows with uptime), `kafka` (messages queued and lost since the last
  stats), `clients` (per input device: the players' frame rate, memory and graphics quality, from a sample each
  client takes for 5s a minute) and `tallies` since the last stats: `features` players opened, normal building
  `refusals` such as type limits, and `savedBuildsUsing`, how many saves contained each block id. A group of
  counts that is empty is left out, since `HttpService.JSONEncode` writes an empty table as `[]`.
  The SERVERS announce carries the ping, `highLoad` and `kind` too, for the admin server list and `/servers`.
- **Saves**: `game.slot_op` for every slot loaded or saved through the save database, with its time, size and
  error, and every save the storage check refused.
- **Sessions and kicks**: a leave in `game.join_leave` carries the session (minutes, minutes per play mode,
  `blocksPlaced`, `slotsLoaded`). Kicks the game makes itself (a young account, a failed data load, a duplicate
  join or plot, a ban in the player row) go to `game.player_kick` with source `system`.
- **Player survey**: `SurveyController` asks once per update, as the update log names it, after 20 minutes of play,
  at a quiet moment (build mode, no popup open, no tutorial running); closing it counts as asked (`data.survey`,
  the update's header, client-written like `lastSeenLog`).
  The answer is 1-5 stars and an optional comment of up to 500 characters, which the server filters for broadcast;
  the server allows one per player per version (`surveyedVersion`, server-written, marked before the filter yields).
  `game.survey` carries no user id and no server, and its time is rounded to the hour
  (`Kafka.publishAnonymous`), since a server id and exact time would match the sender's join and leave events.
- **Bug reports** (`BugReportPopup`, Settings › General › Report a Bug, and Send Report on the error report a failed
  config shows): a topic and what happened, the player's tags (`severity`: one of `Cosmetic`, `Minor`, `Severe`,
  `Game-Dead`; `modelError`: true or false), with the player's id and device, to `game.bug_report`; the envelope's
  server and time place it beside that server's `game.error` events. The error report attaches its data as `details`.
- **Player reports** (`PlayerReportPopup`, Settings › Blacklist › Report a Player): a reason and what happened about a
  player on the same server, with both ids and the reported player's current name, to `game.player_report`. Both
  kinds are rate-limited to 3 per player per 10 minutes, each kind on its own, and neither is filtered: no player
  sees them, and a filter would hide the names a report needs.
- **Purchase prompts**: `game.purchase_prompt` for every product or pass prompt that closes; the receipt in
  `game.donation` is what proves a purchase.
- **Suspicion signals** go to `game.anticheat` through `Kafka.reportSuspicion`, merged per player and rule into
  one event with a count. Nothing acts on them; they are for review. Rules: `place_refused`, `edit_refused`,
  `paint_refused` (placement validation refusals other than "Can't be placed here" and the type limit),
  `blast_epicenter`, `blast_after_break`, `rate_limited` (save export/import), `course_time` (a clean timed run within
  5s of its course's `teleportSeconds`), and `remote_burst` (one player
  making over 600 calls to one remote in 10s, counted from `RemoteTraffic.received` in `PERemoteEvent`). The
  admin-remote honeypot in `BanAdminExploiter` reports `admin_remote` there and bans.
- **From clients** (`ClientTelemetry`), within a budget of 200 reports per player a session: script errors,
  batched every 30s, as `game.error` with source `client`; features opened; and tutorial progress as
  `game.tutorial`, each step reached and how it ended. The performance sample is outside the budget, one at most
  every 30s.

The topics and their schemas live in the client's `Classes/Topics.ts`. Kicks for a malformed remote payload go
to their own topic, `game.malformed_remote`, through `MalformedRemote.kick`; `game.player_kick` holds moderation
kicks and, with source `system`, the kicks the game makes itself.

### The constraint everything follows from

**A Roblox game server has no inbound HTTP.** It can only make outbound requests, or receive via
MessagingService. Bot and Backend are both ordinary HTTP servers and can be called at any time.

So the six channels collapse into three mechanism classes:

- **Into the game** — MessagingService push, or the game polling. No other option exists.
- **Out of the game** — plain outbound HTTP. Trivial.
- **Between bot and backend** — HTTP either way.

Anything that needs to *reach* a game server is therefore either a topic broadcast or a pull. There is no
unicast: **`PublishAsync` delivers to every subscriber of a topic**, never to one chosen server.

---

## 2. Transport: Game → Bot

```
game server ──HTTPS──► Cloudflare ──HTTPS──► nginx :4434 ──HTTP──► Bun 127.0.0.1:1368
              (Full strict)   │ origin rule    │ SNI: bot.ftrookie.com     Elysia
                              │ port → 4434    │ Cloudflare origin cert
```

Layered so each control does one job:

| Layer | Role |
|---|---|
| Cloudflare (Full strict) | public TLS, DDoS, hides the origin |
| ufw (4434 ← Cloudflare ranges only) | origin unreachable except through the edge |
| nginx | TLS termination, SNI vhost routing, reverse proxy |
| Bun bound to `127.0.0.1` | never internet-facing, even if the firewall lapsed |
| `Authorization: Bearer` | proves the caller is the game |
| Elysia schema | rejects malformed payloads at the boundary |

**Ack-only by design.** The endpoint accepts acknowledgements and nothing else. If the secret leaks, the worst
outcome is a forged acknowledgement — never a triggerable action.

### The shared secret: `BOTTOKEN`

One value, held on both sides under different names, compared on every `POST /ack/:id`:

| Side | Name | Where it lives |
|---|---|---|
| Game | `BOTTOKEN` | Roblox **`ConfigService`** — read once via `getBotToken()` in `CommandController`, never in the source tree and **not** a `.env` key |
| Bot | `GAME_SHARED_SECRET` | `/etc/discord-bot.env`, root-owned `0600`, injected by systemd's `EnvironmentFile=` before it drops to the service user, so the process never needs read access to the file |

It is dedicated to this channel and deliberately **not** the Open Cloud key or the database `TOKEN`. Those are
far more powerful — Open Cloud can ban players and restart the universe — and reusing one would put a
high-privilege credential on every game server to authenticate a low-value acknowledgement. A leak of
`BOTTOKEN` buys a forged acknowledgement and nothing else.

**Failure mode if it is missing or mismatched:** commands still **execute** — players still see the restart
warning — but the game cannot report back. `acknowledge()` bails early, so the bot records a shortfall for
every command with nothing to explain it. The game logs this with a bare `warn()` rather than `$warn`,
precisely because the log macros are off by default and this would otherwise be silent.

Resolution is cached once **including a miss** (`GetConfigAsync` yields; re-dialling per acknowledgement
would stall), so provisioning it requires a server restart to take effect.

---

## 3. The contract

### Command (bot → game, `COMMAND` topic)

```jsonc
{ "id": "<uuid>", "name": "restart",  "issuedAt": 1784850639123, "args": { "ttl": 60, "text": "…" } }
{ "id": "<uuid>", "name": "announce", "issuedAt": 1784850639123, "args": { "text": "…", "display": "both", "ttl": 60 } }
{ "id": "<uuid>", "name": "say",      "issuedAt": 1784850639123, "args": { "name": "…", "text": "…" }, "targetJobId": "…" }
{ "id": "<uuid>", "name": "ping",     "issuedAt": 1784850639123 }
{ "id": "<uuid>", "name": "kick",     "issuedAt": 1784850639123, "args": { "userId": 123, "reason": "…" } }
{ "id": "<uuid>", "name": "refreshPlayer", "issuedAt": 1784850639123, "args": { "userId": 123 } }
{ "id": "<uuid>", "name": "smite",    "issuedAt": 1784850639123, "args": { "userId": 123 } }
```

- `id` — `crypto.randomUUID()`, the bot is the sole issuer, so uniqueness needs no coordination.
- `issuedAt` — **bot-stamped**, so the poll watermark never compares clocks across machines.
- `args` — **nested, not flat.** Per-command payload; each handler narrows its own.
- `targetJobId` *(optional, envelope level — a sibling of `args`)* — when set, only the server whose `JobId`
  matches acts; every other answers `Nothing`. Absent = broadcast. Any command can be scoped this way;
  dispatch applies it, so no handler needs to know.
- **Unknown `name` → `Unsupported`**, not silence. A mid-rollout server lacking a handler still answers, so
  the bot can tell "stale build" from "never delivered".

`ttl` means the same thing in both: **how long the message keeps being replayed to players who join late.**
It does *not* imply a countdown — that is a separate decision made game-side (see §6).

### Acknowledgement (game → bot, `POST /ack/<commandId>`)

```jsonc
{ "jobId": "…", "outcome": "Success", "response": "Kicked Foo", "kind": "public", "roster": ["jobId", …] }
```

Uniform for **every** command — one `outcome` plus a human-readable `response` — which is why it needs no
discriminated union while the command does. This is the **only** side with a runtime schema, because it is the
only place bytes from outside cross into the bot. `kind` is `public | private | reserved`, derived game-side.

### The `outcome` scale

Five values, ordered *executing → no-op*:

| Outcome | Means | Tier |
|---|---|---|
| `Success` | executed | engaged |
| `Refused` | reached the decision, deliberately declined (policy: staff, …) | engaged |
| `Fail` | attempted, broke — bad args, an exception, or a partial (detail in `response`) | engaged |
| `Nothing` | not applicable here — wrong server, no such player, not the target | no-op |
| `Unsupported` | no handler for this name — a stale build | no-op |

The ordinal earns its keep: the engaged tier is `≤ Fail` (this server *acted* on it), so aggregation compares
rather than enumerating names.

**A missing acknowledgement is not a value on this scale.** Whether a server answered at all is the *coverage*
axis (roster vs acks); the scale only describes what happened when it did. Folding "didn't answer" in would
put "the report was lost" and "the command was refused" in one field — the conflation the enum exists to undo.

**Aggregation is per command shape**, and the bot knows the shape because it issued it:

- **Targeted** (kick, or `targetJobId` announce): at most one server can be in the engaged tier. Any engaged
  outcome → that's the answer; else any `Unsupported` → *unconfirmed* (the actor may be a server too stale to
  check); else all `Nothing` → *absent/offline*; else nothing answered → *silent*.
- **Broadcast** (plain announce, restart): every server should engage. `Nothing` or `Refused` turning up is a
  **contract anomaly** — a broadcast has no "not applicable" and no refusal — worth flagging, not counting.

**Partial success is `Fail`** (with the done part in `response`), never a sixth value. A compound command that
can partial-fail must therefore be idempotent under re-run, since `Fail` is the retry candidate.

### Roster (`SERVERS` topic)

Each server publishes **only its own jobId**, on boot and every 45s. Receivers stamp arrival time locally and
drop entries unheard for three intervals.

- **Receiver-stamped**, so nothing depends on clocks agreeing between Roblox hosts.
- **Nobody gossips anyone else's list**, so a stale view cannot propagate — an entry survives only while its
  owner keeps asserting it.
- **Discovering a new peer queues one announce, debounced.** A server joining an N-server universe hears N
  unfamiliar jobIds in a burst; announcing per discovery would publish N times in a second.
- **A server whose COMMAND subscription failed does not announce at all** — better invisible than counted and
  unreachable, which would make the bot wait on a server that can never answer.

---

## 4. Delivery guarantees

MessagingService is explicitly best-effort. Four mechanisms compensate, in order of cost:

1. **Kafka poll** — every second the game asks the Kafka client for `bot.command` after the newest `at` it
   holds (see §1, Kafka), never further back than 10 minutes. **The first successful poll only seeds the
   watermark** — a server that just started must not execute a restart issued before it existed.
2. **Push** — ~1s; runs a command only while Kafka cannot be reached (or has no token).
3. **Catch-up poll** — every 30s, while Kafka cannot be reached or has no token, the game asks the bot's
   `GET /commands?since=<newest issuedAt it holds>`. Anything the push dropped arrives late rather than never,
   and it reads the bot's own log, so it works with Kafka down. The two polls share one watermark and seeding.
4. **Reissue** — at the half-way mark the bot compares acknowledgements against the union of reported rosters
   and re-pushes **the same envelope** once if short.

Two properties make reissue safe and useful:

- **Dedupe suppresses execution, not acknowledgement.** A repeat id re-sends the *cached* result. So a reissue
  repairs a lost acknowledgement as well as a lost command — which is the more common failure.
- **Exactly one reissue.** A wedged or departed server must never block every future command.

The watermark tracks the newest command **received**, not executed — otherwise a command deliberately ignored
(unknown name, or targeted elsewhere) would return on every poll forever.

---

## 5. Decisions, and what was rejected

| Rejected | Why |
|---|---|
| **One topic for roster + commands** | Violates separation of interests and concentrates rate-limit pressure. |
| **Ring / "check your partner" polling** | MessagingService has no unicast — a targeted ping is still a broadcast, so a ring costs **2N** publishes against **N** for plain self-announce, and needs servers to agree on ordering, which is the very roster being built. |
| **Gossiping full rosters** | One server's stale view infects everyone's map, and expiry stops working because peers keep re-asserting ghosts. Also the one place the 1 KiB cap genuinely binds. |
| **Intersection for the head count** | Breaks on *legitimate* asymmetry before any attacker: a server that started seconds ago reports `[self]`, collapsing the denominator to 1. Union is correct here — over-counting costs one wasted reissue, under-counting silently skips a live server. |
| **Registering servers from who polls** | Anyone with the token (or any malformed jobId) would mint phantom servers, each inflating the denominator forever. Existence is attested by **peers**; delivery is pulled by the server. Faking the second gets you nothing. |
| **Flat command fields** | Byte savings were ~9 bytes against 1024 — a non-argument. Nested `args` has no collision surface with envelope fields and lets the envelope be parsed without knowing any command. |
| **Shutting down a populated unreachable server** | `restartServers()` doesn't use MessagingService, so such a server is restarted anyway; killing it delivers the same harm, more often, and even when no restart is pending. Fail-closed *at startup* remains open for discussion. |
| **Publisher-stamped roster times** | Clock skew between hosts causes premature expiry or lingering ghosts. |
| **`maxItems` on the roster array** | A cliff, not a slope: crossing it makes *every* acknowledgement 422. Bounded by request **body size** instead — caps the resource without inventing a limit on how many servers you may run. |

---

## 6. Where the code lives (this repo)

| File | Role |
|---|---|
| `src/server/CommandController.ts` | `SERVERS` roster (announce, debounce, expiry), `COMMAND` subscribe with retry, the 1s Kafka poll, the push fallback and the 30s catch-up poll while Kafka is out, dispatch + dedupe + ack cache, ack to Kafka and `POST /ack` |
| `src/server/kafka/Kafka.ts` | Kafka client calls: URL and `KAFKATOKEN` (Studio: `.studioconfig.json`), the event queue and batched flush, merged error reports, `readSince` for the command poll |
| `src/server/kafka/KafkaController.ts` | The 10s flush, `server_stats` every minute with the health sample, donations, malformed-remote kicks, `ScriptContext.Error`, client errors and tutorial progress, remote bursts, chat via `ShouldDeliverCallback`, the shutdown event |
| `src/server/kafka/SaveShareEvents.ts` | `game.save_export` and `game.save_import`, called from `ServerSlotRequestController`; the access-list checks |
| `src/shared/remotes/MalformedRemote.ts` | The one "Network error at …" kick, firing `kicked` so it reaches `game.malformed_remote` |
| `src/server/AnnouncementController.ts` | Renders announcements to players, countdown text, replay to late joiners. Display only — it no longer decides anything |
| `src/shared/Remotes.ts` | `AnnouncementPayload` — `ttl` (replay window) and `countdown` (render the time remaining) |
| `src/client/gui/AdminGui.ts` | In-game admin announce: message, display, and a Duration slider feeding `ttl` |
| `src/server/SandboxGame.ts` | Service registration |

### `ttl` and `countdown` are deliberately separate

They answer different questions, and conflating them was a bug: `ttl` is *how long this stays worth
replaying*, `countdown` is *whether a countdown belongs in the text*. Were `ttl` alone to drive both, every
announcement with a replay window would tell players the servers are restarting.

Only the `restart` handler passes `countdown`. The wording it produces is restart-specific.

`countdown` never crosses the bot↔game boundary — the bot sends only `ttl`, and the game's `restart` handler
decides the rest. An admin-sent payload is also rebuilt field by field server-side rather than spread, so a
client cannot smuggle `countdown` in and fake a restart warning.

**Command handlers** live in the `handlers` table in `CommandController`. Adding one is a single entry that
narrows its own `args` and returns `{ outcome, response? }` on the five-value scale (§3). `outcomeFor` wraps
them with the targeting and unknown-name checks, so a handler only runs when the command is genuinely its own.
Nine exist:

| Handler | Behaviour |
|---|---|
| `restart` | `announceRestart(text, ttl)` — countdown rendered; at `ttl − 10` s a "Restart imminent" chat line and `autosaveAll()`. `Success`, reports players warned |
| `announce` | `announce(text, display, ttl)` — no countdown; empty text → `Fail` |
| `ping` | Does nothing; the acknowledgement *is* the payload. `Success`, reports the player count |
| `kick` | **Targeted.** `Success`/`Refused` (staff)/`Nothing` (not here). Enforces the same staff friendly-fire guard as the admin panel |
| `smite` | **Targeted.** `{ userId }`. Strikes the player's character with lightning, removes its accessories and clothing and turns its body black, seen by everyone on the server. `Success`/`Refused` (no character)/`Nothing` (not here). The game also smites a player it bans |
| `message` | **Targeted.** `{ userId, text }`. Shows the text to the player as the admin message popup, which they cannot close for 10 seconds. `Success`/`Nothing` (not here); blank text → `Fail`. The admin panel's Message sends to other servers over the `privatemessage` topic when the player is not on its own |
| `players` | Does nothing; `Success`, reports this server's player names |
| `grant` | Writes one per-player block limit to the external database (`ExternalDatabase.SetBlockLimit`), then applies it here if the player is on this server. Unknown block id or a failed write → `Fail`. The bot now writes limits to the database itself, so it no longer sends this |
| `refreshPlayer` | Broadcast after the bot writes to the database. The server holding the player applies the database's pending changes for them (`Success`); every other answers `Nothing` |
| `grantAchievement` | `{ userId, achievementId }`. The server holding the player completes that achievement for them (`Success`); every other, or one where they have not finished loading, answers `Nothing`. Unknown id → `Fail`. Not saved for later: a player who is in no server misses it. Sent by `/verify` with `VERIFIED` |

### Targeted commands: every server answers anyway

`kick` is the first command only one server can act on, and it deliberately **does not** stay silent on the
others. Silence is ambiguous — indistinguishable from a dropped delivery — so every server replies:

| Outcome | Meaning |
|---|---|
| `Success` (with its `jobId`) | held the player and kicked them — the answer to *"from where?"* |
| `Refused` | staff (`PlayerRank.isDevById`/`isModById`) — the server holding them declined |
| `Nothing` | answered, didn't have them |

All-`Nothing` therefore **proves offline**, rather than merely failing to prove online. Any `Unsupported` in
the set makes that unprovable — the player could be on a server too stale to check — so the bot reports
*unconfirmed* instead. Either way the coverage maths is untouched: N answers from N servers.

The staff guard is duplicated from `ServerPlayersController` on purpose — without it the bot would be a way
around a restriction the in-game path enforces.

Everything is skipped under `RunService.IsStudio()` — Studio must never join the production roster or answer
real commands.

---

## 7. Not built

- **Group C commands** — player-data operations (wipe, migrate, `updateMeta`). These belong on Bot → Backend
  directly; routing them through a live game server is wrong, since the player need not be online.
- **Retiring the `announcement` topic.** `/announce` from Discord is now an `announce` command, but the topic
  is still in use: the in-game admin panel (admin command `announce` → publish) uses it to fan an announcement out to
  peer servers. That is game→game traffic and does not belong on the bot's command channel — a game-minted
  command id would be unknown to the bot, so every server's acknowledgement would come back `409`.
- **A Studio branch for `BOTTOKEN`.** `getBotToken()` reads `ConfigService` only, and Studio has no value
  there — even on a published place. `ExternalDatabase` solves the same problem by splitting the two
  (Studio → `.studioconfig.json`, generated from `.env`; production → `ConfigService`); this does not.
  Currently moot, since `CommandController` returns early under `RunService.IsStudio()`, but both would have
  to change together to make the acknowledgement path testable in Studio.
- **Bot ↔ Backend**, and the logging/telemetry channel that will route through the database backend.
