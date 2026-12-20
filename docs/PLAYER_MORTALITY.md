# Player Mortality — Unifying Characters into the Block Damage/Fire System

> Player characters are "made of blocks": each rig limb is a pseudo-block in the server damage/fire
> pipeline and `Humanoid.Health` follows the limbs. Built in phases 0–5 (commits 7bae27c38 to ccf251d28); the
> open items are at the bottom.
>
> Core files: `src/server/ServerBlockDamageController.ts` (`Damageable`), `src/server/MortalityController.ts`,
> `src/server/SpreadingFireController.ts`. The toggle is `character.mortality` in `PlayerConfig`.

---

## Why

Player fire today is a **separate, bespoke system** in `SpreadingFireController` (a per-character
timer, `ignitePlayer`/`extinguishPlayer`, a proximity ignite loop). It has repeatedly broken —
fire that never goes out, players igniting each other forever ("HBM Virus"), corpses igniting the
living — because the per-character timer is refreshed every tick and a player's own burning limbs
are ignition sources.

The **block** system already has a correct, finite fire lifecycle: idempotent ignition
(`markBurning` never refreshes), a fixed burn duration, radiative spread, and a terminal state
(HP→0 break, or burnout with the tag cleared). Rather than keep patching the player path to
re-derive that, route characters **through the block system**. Characters currently take **no
damage at all** (they're effectively invincible); doing this also introduces opt-in **mortality**
as a gameplay feature.

## Decisions (locked)

| Topic | Decision |
|---|---|
| Model | Each **rig limb** is a per-limb pseudo-block (not the character Model as one block). |
| Owner | `owner = Players.GetPlayerFromCharacter(limb)?.UserId`. **No reparenting** — nothing uses `Workspace:FindFirstChild(playerName)`, and reparenting risks `Player.Character`/StarterCharacter/camera/streaming assumptions. |
| Health source of truth | **Part-HP is authoritative.** `Humanoid.MaxHealth = Σ limb maxHP`, `Humanoid.Health = Σ limb currentHP` (direct correlation). |
| Death | Driven by `Humanoid.Health → 0`, so the existing `Humanoid.Died` → respawn/ragdoll path is reused, not reinvented. |
| Vital parts | `Head` and `HumanoidRootPart` are `isVital`: their break sets `Humanoid.Health = 0` (blowing a head off kills). Non-vital limbs → dismember. |
| Dismemberment | Non-vital limb HP→0 routes through the **ragdoll path** (unweld + ragdoll), **not** `ImpactBreak` debris. Server-authoritative; the client always follows. |
| Excluded parts | Accessory `Handle`s, accessory/tool parts never register (invisible placement parts must never ignite). |
| Fire visual on limbs | Particle + char-black paint, but **skip `charAndRelease`'s anchor/"release"** — releasing a rig part would break the Motor6D assembly. |
| `forget` trigger | `PlayerWatcher` character-removing/died — **not** `DescendantRemoving` (which fires on every tool/accessory change and would wipe state mid-burn). |
| Regen | Replace Roblox's default `Health` regen (a single value) with a **per-limb** heal applied to each limb's part-HP. |
| Toggle | A player is mortal iff `mortality || pvp`, read from **PlayerConfig** (already sent to the server). PvP forces mortality so a PvP attacker can't be immortal; a non-PvP player opts into survival explicitly. |

## The seam (soundness)

No `character as BlockModel` cast. The fire/damage core operates on a small **`Damageable`**
descriptor resolved per-instance:

```
Damageable {
  parts: the BasePart(s) this covers      // block: welded parts; limb: itself
  position, size                          // block: PrimaryPart / manager.scale; limb: self / .Size
  thermalProfile                          // block: material's; limb: a fixed "flesh" profile
  ownerId?                                // block: plot ownerid; limb: GetPlayerFromCharacter
  isVital                                 // block: false; limb: Head || HumanoidRootPart
  onBreak()                               // block: ImpactBreak; limb: ragdoll/dismember (or death if vital)
}
```

Blocks get an adapter reproducing today's behavior exactly; character limbs get the limb adapter.
This contains what would otherwise be ~15 scattered `if (isCharacter)` branches, and is where the
**toggle gate**, **Handle exclusion**, and **vital-part rule** all live.

## Open items

- **Regen replacement** — written, untested in Studio: `MortalityController` adds an empty `Health` Script to
  `StarterCharacterScripts` (Roblox's documented way to turn its regen off), heals each living limb 1% a second and
  writes `Humanoid.Health` only on change.
- **Vital-part edge cases** — Roblox also kills a Humanoid on neck/`RequiresNeck` loss; confirm the
  `isVital` set (Head, HumanoidRootPart) matches Roblox's hardcoded death triggers so the HP model and
  Roblox never disagree on "is this player dead".
- **Toggle read timing** — limbs are armed at ride start and on respawn in ride, so a mid-ride toggle of
  `mortality` or PvP takes effect only on the next ride. Unconfirmed whether that is intended.
