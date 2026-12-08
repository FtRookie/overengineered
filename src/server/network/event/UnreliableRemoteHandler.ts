import { Debris, Players, RunService, Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { t } from "engine/shared/t";
import { ServerBlockLogic } from "server/blocks/ServerBlockLogic";
import { PlacementValidation } from "server/building/PlacementValidation";
import { Kafka } from "server/kafka/Kafka";
import { ServerPartUtils } from "server/plots/ServerPartUtils";
import { blastConeOf } from "shared/BlastImpulse";
import { BlockConfig } from "shared/blockLogic/BlockConfig";
import { ExtinguisherBombBlock, popExtinguisherCap } from "shared/blocks/blocks/ExtinguisherBombBlock";
import { TNT } from "shared/blocks/blocks/grouped/TNTBlocks";
import { BlockManager } from "shared/building/BlockManager";
import { GameEnvironment } from "shared/data/GameEnvironment";
import { RemoteEvents } from "shared/RemoteEvents";
import { CustomRemotes } from "shared/Remotes";
import { MalformedRemote } from "shared/remotes/MalformedRemote";
import { PartUtils } from "shared/utils/PartUtils";
import { applyModifiers, MAX_PROJECTILE_SPEED } from "shared/weaponProjectiles/BaseProjectileLogic";
import { BulletProjectileSpawner } from "shared/weaponProjectiles/BulletProjectileLogic";
import { LaserProjectileSpawner } from "shared/weaponProjectiles/LaserProjectileLogic";
import { PlasmaProjectileSpawner } from "shared/weaponProjectiles/PlasmaProjectileLogic";
import { ShellProjectileSpawner } from "shared/weaponProjectiles/ShellProjectileLogic";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { ServerBlockDamageController } from "server/ServerBlockDamageController";
import type { ServerPlayersController } from "server/ServerPlayersController";
import type { SpreadingFireController } from "server/SpreadingFireController";
import type { BlastCone } from "shared/BlastImpulse";
import type { ExplosionEffect } from "shared/effects/ExplosionEffect";
import type { FireEffect } from "shared/effects/FireEffect";
import type { HeatGlowEffect } from "shared/effects/HeatGlowEffect";
import type { ImpactSoundEffect } from "shared/effects/ImpactSoundEffect";
import type { ParticleEffect } from "shared/effects/ParticleEffect";
import type { SoundEffect } from "shared/effects/SoundEffect";
import type { SparksEffect } from "shared/effects/SparksEffect";
import type { VaporConeEffect } from "shared/effects/VaporConeEffect";
import type { ExplodeArgs, ExplodeAtArgs, ExtinguishArgs } from "shared/RemoteEvents";

const profiling = RunService.IsStudio();

const FLAMMABLE_EXPLOSION_HEAT = 6.0;
/** set on a detonated TNT so it can't fire twice; cleared free by ride->build regen */
const DETONATED = "detonated";

/** matches ShellProjectile's self-destruct time */
const SHELL_LIFETIME = 15;
/** generous: the sender simulates flight, a rejected legit shot is worse than a spoofed one */
const SHOT_DISTANCE_TOLERANCE = 2;
/** bounds the ledger for a player firing far faster than they detonate */
const MAX_TRACKED_SHOTS = 64;
/** fraction of a block's reload a shell from the same muzzle must wait, the rest absorbing sends bunched by lag */
const RELOAD_SLACK = 0.5;

/** block-scale jitter, before anything is scaled by the sender's speed */
const POSITION_BASE_TOLERANCE = 4;
/**
 * Replication cadence + smoothing, no measurable delay. Measured against a real machine: the sender-epicenter
 * vs server-copy offset is a flat ~92ms of travel at 693/1665/3841 studs/s alike — fixed time, not geometric —
 * while the message arrives in 14-19ms and ReceiveAge reads 0. Fitted on a 12-14ms link; `age` carries a worse one.
 */
const REPLICATION_PIPELINE = 0.08;
/** Materials.Properties sets no density for the standard TNT's material, so a placed one has the engine's */
const STANDARD_TNT_DENSITY = new PhysicalProperties(TNT.standardMaterial).Density;
/** headroom over the worst sample: acceleration across the window, and links not yet measured */
const LAG_SLACK = 1.5;
/** claimed blocks are measured against lagging positions, so the radius test needs room of its own */
const CLAIMED_RADIUS_SLACK = 1.5;
/** unbounded, this list is a cheap way to make the server damage-check forever */
const MAX_CLAIMED_BLOCKS = 256;
/** caps the sender's claimed flight time, so a forged stamp can't buy unlimited extrapolation */
const MAX_BLAST_AGE = 1;
/**
 * How long after a server break a TNT may still detonate. Chains run through this remote: the server broadcasts
 * `damageSystem.broken`, the owner answers by detonating, so a chained TNT is always already broken by the time
 * its request lands — refusing broken blocks would delete chains. One round trip is all that answer can honestly
 * take; past it the block is debris (survives 20-60s before cleanup), the window a modified client would use to
 * bank a destroyed TNT and set it off later elsewhere.
 */
const MAX_BROKEN_DETONATION_DELAY = 1;

const explodeType = t.strictInterface({
	part: t.instance("BasePart"),
	epicenter: t.vector3,
	affected: t.array(t.strictInterface({ block: t.instance("Model"), distance: t.number })),
	direction: t.vector3.orUndefined(),
	live: t.strictInterface({ radius: t.number, pressure: t.number, flammable: t.boolean }),
	at: t.number,
});
const explodeAtType = t.strictInterface({ position: t.vector3 });
const burnType = t.array(t.instance("BasePart"));
const extinguishType = t.strictInterface({ part: t.instance("BasePart"), radius: t.number });
const weaponOriginType = t.interface({ originPart: t.instance("BasePart") });
const laserBeamType = t.interface({ originPart: t.instance("BasePart"), firing: t.boolean });
const soundEffectType = t.strictInterface({ sound: t.instance("Sound"), isPlaying: t.boolean, volume: t.number });
const particleEffectType = t.strictInterface({
	particle: t.instance("ParticleEmitter"),
	isEnabled: t.boolean.orUndefined(),
	acceleration: t.vector3.orUndefined(),
	scale: t.number.orUndefined(),
	lifetime: t.type("NumberRange").orUndefined(),
	color: t.color.orUndefined(),
	colorSequence: t.type("ColorSequence").orUndefined(),
});
const vaporConeEffectType = t.strictInterface({ part: t.instance("BasePart"), intensity: t.number, spread: t.number });

const MAX_EXTINGUISH_RADIUS = ExtinguisherBombBlock.logic.definition.input.radius.types.number.clamp.max;

type ShellSpawnArgs = Parameters<ShellProjectileSpawner["justRun"]>[0];

@injectable
export class UnreliableRemoteController extends HostedService {
	constructor(
		@inject impactSoundEffect: ImpactSoundEffect,
		@inject spreadingFire: SpreadingFireController,
		@inject explosionEffect: ExplosionEffect,
		@inject sparksEffect: SparksEffect,
		@inject heatGlowEffect: HeatGlowEffect,
		@inject fireEffect: FireEffect,
		@inject soundEffect: SoundEffect,
		@inject particleEffect: ParticleEffect,
		@inject vaporConeEffect: VaporConeEffect,
		@inject playModeController: PlayModeController,
		@inject blockDamageController: ServerBlockDamageController,
		@inject private readonly playersController: ServerPlayersController,
		@inject private readonly blockList: BlockList,
		@inject private readonly playerData: PlayerDatabase,
	) {
		super();

		const serverBreakQueue: Set<BasePart> = new Set();

		const isOwnPart = (part: BasePart, player: Player) =>
			BlockManager.tryGetBlockModelByPart(part)?.Parent?.Parent?.GetAttribute("ownerid") === player.UserId;

		const impactBreakEvent = (player: Player | undefined, parts: BasePart[]) => {
			if (!player) {
				for (const part of parts) {
					serverBreakQueue.add(part);
				}
				return;
			}

			task.spawn(() => {
				const owned = parts.filter((part) => BlockManager.isActiveBlockPart(part) && isOwnPart(part, player));
				if (owned.isEmpty()) return;

				const players = this.playersController.getPlayers().filter((p) => p !== player);
				CustomRemotes.physics.normalizeRootparts.send(players, { parts: owned });

				for (const part of owned) {
					ServerPartUtils.BreakJoints(part);
				}

				impactSoundEffect.send(owned[0], { blocks: owned, index: undefined });
			});
		};

		this.event.subscribe(RunService.PostSimulation, () => {
			if (serverBreakQueue.isEmpty()) return;

			const copy = [...serverBreakQueue];
			serverBreakQueue.clear();

			task.spawn(() => {
				const toSend = new Map<Player | 0, BasePart[]>();

				if (profiling) debug.profilebegin("Break queue drain");
				for (const block of copy) {
					impactSoundEffect.send(block, { blocks: [block], index: undefined });
					ServerPartUtils.BreakJoints(block);

					const owner =
						block.IsDescendantOf(Workspace) && block.CanSetNetworkOwnership()[0]
							? block.GetNetworkOwner()
							: undefined;
					toSend.getOrSet(owner ?? 0, () => []).push(block);
				}
				if (profiling) debug.profileend();

				const players = this.playersController.getPlayers();
				for (const [player, parts] of toSend) {
					let sendTo = players;
					if (player !== 0) sendTo = players.except([player]);

					CustomRemotes.physics.normalizeRootparts.send(sendTo, { parts });
				}
			});
		});

		const burnEvent = (player: Player | undefined, parts: readonly BasePart[]) => {
			for (const part of parts) {
				if (!BlockManager.isActiveBlockPart(part)) continue;
				// ignore if a player sent someone else's part: lava reports whatever touched it
				if (player && !isOwnPart(part, player)) continue;

				spreadingFire.burn(part);
			}
		};

		// one explosion = radial HP damage (server-authoritative) + fire spread + the effect; the push is the clients' job
		const blastAt = (
			epicenter: Vector3,
			radius: number,
			pressure: number,
			isFlammable: boolean,
			effectHost?: BasePart,
			attacker?: Player,
			claimed?: readonly { readonly block: Instance; readonly distance: number }[],
			selfOnly = false,
			shieldBudgetScale?: number,
			cone?: BlastCone,
		) => {
			if (radius <= 0) return;

			// server owns HP; quadratic falloff. flammable also feeds heat into ignition (per-block,
			// distance-scaled, material-aware) instead of a flat per-part coin flip. attacker drives the PvP gate
			blockDamageController.applyRadialDamage(
				epicenter,
				radius,
				pressure,
				isFlammable ? FLAMMABLE_EXPLOSION_HEAT : 0,
				attacker?.UserId,
				undefined,
				claimed,
				selfOnly,
				shieldBudgetScale,
				cone,
			);

			// push is applied by whichever client owns the blocks (BlastImpulse). the attacker already pushed
			// their own before sending, so they are left out. an untrusted blast reaches no other client at all
			if (!selfOnly) {
				const others = attacker
					? this.playersController
							.getPlayers()
							.filter((p) => p !== attacker && blockDamageController.mayHarm(attacker.UserId, p.UserId))
					: this.playersController.getPlayers();
				CustomRemotes.physics.blast.send(others, { epicenter, radius, pressure, cone });
			}

			// prefer an already-replicated, network-ownable host (e.g. the TNT's own part): ServerEffect.send
			// skips anchored parts, and a fresh part can arrive nil before replication catches up. fall back to
			// a throwaway only when no usable host is given (position-only blasts from projectiles)
			if (effectHost && effectHost.CanSetNetworkOwnership()[0]) {
				// played at the epicenter: on the part, each client would draw it where its copy of the TNT is,
				// which for other players is the lagging replicated position
				explosionEffect.send(effectHost, { part: effectHost, index: undefined, radius, position: epicenter });
				return;
			}

			// throwaway host: create UNANCHORED so ServerEffect.send broadcasts it, then anchor (no physics step
			// runs between these synchronous lines) so it and its copies don't fall and drag the sound downward
			const fxPart = new Instance("Part");
			fxPart.Anchored = false;
			fxPart.CanCollide = false;
			fxPart.CanQuery = false;
			fxPart.CanTouch = false;
			fxPart.Transparency = 1;
			fxPart.Size = Vector3.one;
			fxPart.Position = epicenter;
			fxPart.Parent = Workspace;
			explosionEffect.send(fxPart, { part: fxPart, index: undefined, radius });
			fxPart.Anchored = true;
			Debris.AddItem(fxPart, 5);
		};

		// neither A2S nor C2S validates — both hand the raw payload straight to the handler — so the check is
		// here, and a mismatch is a forged call rather than a mistake
		const checked = <T>(player: Player | undefined, arg: unknown, checker: t.Type<T>, name: string): arg is T => {
			if (t.typeCheck(arg, checker)) return true;
			if (!player) return false;

			const result = t.newResult();
			t.typeCheck(arg, checker, result);
			MalformedRemote.kick(player, name, result.getText());
			$log(`Player ${player.Name} sent a malformed ${name}: ${result.getText()}`);

			return false;
		};

		// a shell flies on the sender, so the server keeps what it saw at spawn and matches a claimed impact to
		// it. consuming the entry stops one shot detonating twice
		type Shot = {
			readonly origin: Vector3;
			readonly speed: number;
			readonly radius: number;
			readonly pressure: number;
			readonly firedAt: number;
		};
		const shots = new Map<Player, Shot[]>();
		const lastShellAt = new Map<BasePart, number>();

		const takeShotFor = (player: Player, position: Vector3): Shot | undefined => {
			const owned = shots.get(player);
			if (!owned) return undefined;

			const now = os.clock();
			for (let i = 0; i < owned.size(); i++) {
				const shot = owned[i];
				const elapsed = now - shot.firedAt;
				if (elapsed > SHELL_LIFETIME) continue;
				// loose on purpose: the client simulates flight, so latency and frame rate drift the server's
				// estimate. a shell that sometimes fails to explode beats the exploit
				if (position.sub(shot.origin).Magnitude > shot.speed * elapsed * SHOT_DISTANCE_TOLERANCE) continue;

				owned.remove(i);
				return shot;
			}

			return undefined;
		};

		// TODO: detonation is not rate limited. Any fixed cap is a guess at what a legitimate chain looks
		// like, so this waits on telemetry showing real usage rather than an invented number.

		// part-based blast (TNT): validated to belong to the firing player, then consumes its block
		const explode = (
			player: Player | undefined,
			{ part, epicenter, affected, direction, live, at }: ExplodeArgs,
		) => {
			if (!ServerBlockLogic.staticIsValidBlock(part, player, playModeController)) return;
			// NaN would make both plausibility gates below compare false and trust the blast
			if (!PlacementValidation.finite(at) || !PlacementValidation.finiteVector(epicenter)) return;

			// staticIsValidBlock proves ownership, not identity, so without this any owned block detonates
			const model = BlockManager.tryGetBlockModelByPart(part);
			if (!model) return;
			const id = BlockManager.manager.id.get(model);
			const block = this.blockList.blocks[id];
			if (block?.limitFamily !== "tnt") return;

			// checked here, marked only once the blast is accepted below: a refusal must not cost the player the block
			if (model.GetAttribute(DETONATED) === true) return;

			// in the workspace is not proof of being alive: a broken block's parts linger as debris
			const brokenAt = blockDamageController.getBrokenAt(model);
			if (brokenAt !== undefined && os.clock() - brokenAt > MAX_BROKEN_DETONATION_DELAY) {
				const late = string.format("%.1f", os.clock() - brokenAt);
				print(`[blast] REFUSED: ${model.Name} broke ${late}s ago`);
				if (player) Kafka.reportSuspicion(player.UserId, "blast_after_break", `${late}s after it broke`);
				return;
			}

			// read off the block, not the payload: the client names which block, and how big only for an input wired
			// to logic, whose config holds the wire instead of a value. addDefaults fills anything the save omitted
			// from the block's own definition
			const definition = block.logic?.definition.input;
			if (!definition) return;
			const config = BlockConfig.addDefaults(BlockManager.manager.config.get(model), definition);
			const valueOf = <T>(key: "radius" | "pressure" | "flammable", sent: T): T | undefined => {
				const input = config[key];
				if (!input) return undefined;

				return input.type === "wire" ? sent : (input.config as T);
			};
			const radius = valueOf("radius", live.radius);
			const pressure = valueOf("pressure", live.pressure);
			const isFlammable = valueOf("flammable", live.flammable);
			// a stored config is only checked to be a table, so a value in it can be any type
			if (!typeIs(radius, "number") || !typeIs(pressure, "number")) return;
			// NaN fails self-compare and slips past math.clamp
			if (radius !== radius || pressure !== pressure) return;

			const clampedRadius = math.clamp(radius, 0, TNT.maxRadius);

			// the cone's shape is the server's copy of the part, the direction the sender's: a direction only aims the
			// cone, so a forged one reaches nothing a plain TNT's sphere could not, and the server's copy of a spinning
			// charge would aim late
			let cone: BlastCone | undefined;
			if (id === "shapedcharge") {
				const aim =
					direction !== undefined && direction.Magnitude > 0.5 ? direction.Unit : part.CFrame.UpVector;
				cone = blastConeOf(aim, part.Size);
			}

			// sender's epicenter, not part.Position (replicated: for a block this client simulates, the blast
			// would land where the TNT used to be). believed only as far as the held position carried forward by
			// the lag below can reach. ping is read for the log alone — a sixth of the divergence, so it gates nothing
			const ping = player ? player.GetNetworkPing() : 0;
			const velocity = part.AssemblyLinearVelocity;
			const speed = velocity.Magnitude;

			// message flight time on the shared clock. bounded because the sender chose it: negative = a clock
			// ahead of the server's, past the cap = stale or forged
			const age = math.clamp(Workspace.GetServerTimeNow() - at, 0, MAX_BLAST_AGE);
			// carried by the measured age and the pipeline the measurements exposed, not by ping
			const lag = age + part.ReceiveAge + REPLICATION_PIPELINE;
			const expected = part.Position.add(velocity.mul(lag));
			const drift = POSITION_BASE_TOLERANCE + speed * lag * LAG_SLACK;

			// printed before the gate so a refusal is visible. implied is the lag the offset actually demands,
			// what REPLICATION_PIPELINE was fitted against
			const off = epicenter.sub(expected).Magnitude;
			const raw = epicenter.sub(part.Position).Magnitude;

			// a piece the sender has just released flies before this copy moves: until replication catches up it reads
			// still at the release point, so the release says where it can be instead — anywhere along its path so far,
			// since whatever it hits stops it short. gravity is the sender's own setting thinned by height
			// (Physics.GetGravityOnHeight), so anywhere from none to all of it pulled it down. the flight is timed
			// between the two messages' arrivals, off from the sender's by how differently they travelled, so the path
			// runs on by the slack lag above allows
			const release = ServerPartUtils.getRelease(part);
			let releaseOff = math.huge;
			let releaseAllowed = 0;
			if (release && player) {
				const flight = os.clock() - release.at;
				const physics = this.playerData.get(player.UserId).settings?.environment?.physics;
				const gravity = math.max(physics?.customGravity ?? GameEnvironment.EarthGravity, 0);
				const v = release.velocity;
				const along = epicenter.sub(release.from);
				const latest = flight + (age + REPLICATION_PIPELINE) * LAG_SLACK;
				const reached = v.Magnitude > 0 ? math.clamp(along.Dot(v) / v.Dot(v), 0, latest) : 0;
				const residual = along.sub(v.mul(reached));
				const drop = math.clamp(-residual.Y, 0, 0.5 * gravity * reached * reached);
				releaseOff = residual.add(new Vector3(0, drop, 0)).Magnitude;
				releaseAllowed = POSITION_BASE_TOLERANCE + 2 * release.swing;
			}

			print(
				`[blast] ${player?.Name ?? "server"} off=${string.format("%.2f", off)} allowed=${string.format("%.2f", drift)}` +
					` raw=${string.format("%.2f", raw)} implied=${string.format("%.0f", speed > 0 ? (raw / speed) * 1000 : 0)}ms` +
					` age=${string.format("%.0f", age * 1000)}ms ping=${string.format("%.0f", ping * 1000)}ms` +
					` receiveAge=${string.format("%.0f", part.ReceiveAge * 1000)}ms speed=${string.format("%.1f", speed)}` +
					(release
						? ` release: off=${string.format("%.2f", releaseOff)} allowed=${string.format("%.2f", releaseAllowed)}` +
							` speed=${string.format("%.1f", release.velocity.Magnitude)} swing=${string.format("%.1f", release.swing)}`
						: ""),
			);

			// an implausible epicenter does not refuse the blast: the sender owns its own blocks regardless, so it
			// keeps those — what it loses is everything cross-client: damage to other players' blocks and
			// characters, and the push on other clients
			const selfOnly = !(off <= drift) && !(releaseOff <= releaseAllowed);
			if (selfOnly) {
				const measured = `off ${string.format("%.2f", off)} over ${string.format("%.2f", drift)}`;
				print(`[blast] UNTRUSTED epicenter: ${measured}, sender-only`);
				const pingMs = string.format("%.0f", ping * 1000);
				if (player)
					Kafka.reportSuspicion(player.UserId, "blast_epicenter", `${measured} studs, ping ${pingMs}ms`);
			}
			model.SetAttribute(DETONATED, true);

			// sender decides what was hit (applyRadialDamage skips its own query then). its own blocks are taken
			// at its word — the claimed distance is clamped to the radius on the damage side, so a forged
			// self-claim is at most self-harm; other players' blocks additionally have to stand near the epicenter
			// by the server's own reckoning, widened by the same drift, since those positions lag as the TNT's did
			const allowance = clampedRadius * CLAIMED_RADIUS_SLACK + drift;
			const claimed: { readonly block: Instance; readonly distance: number }[] = [];
			let refused = 0;
			for (const { block, distance } of affected) {
				if (claimed.size() >= MAX_CLAIMED_BLOCKS) break;
				if (!block.IsDescendantOf(Workspace)) continue;
				if (distance !== distance) continue; // NaN, which the damage falloff would carry into the block's health

				const own = player !== undefined && block.Parent?.Parent?.GetAttribute("ownerid") === player.UserId;
				if (!own) {
					const pos = block.PrimaryPart?.Position ?? block.GetPivot().Position;
					if (!(pos.sub(epicenter).Magnitude <= allowance)) {
						refused++;
						continue;
					}
				}

				claimed.push({ block, distance });
			}
			print(
				`[blast] claimed ${claimed.size()} of ${affected.size()} sent (${refused} refused),` +
					` radius=${clampedRadius} pressure=${pressure} flammable=${isFlammable}` +
					` allowance=${string.format("%.1f", allowance)}`,
			);

			// TNT's own part as the effect host: already replicated and network-ownable, so the visual
			// broadcasts reliably (no replication race)
			blastAt(
				epicenter,
				clampedRadius,
				math.clamp(pressure, 0, TNT.maxPressure),
				isFlammable === true,
				part,
				player,
				claimed,
				selfOnly,
				// a bigger or denser charge has more to spend before the layers around it stop it; the server's copy
				// of the part carries the block's placed scale and material, so the sender cannot inflate either
				((part.Size.X * part.Size.Y * part.Size.Z) / TNT.standardVolume) *
					(part.CurrentPhysicalProperties.Density / STANDARD_TNT_DENSITY),
				cone,
			);

			// consume the block: hide it and kill collision/query now so an invisible solid doesn't linger
			// blocking others. it hosts the effect, so it can't be destroyed yet — drop the whole model after the
			// effect window so consumed TNT doesn't pile up as ghosts (build mode rebuilds it from the save). every
			// part of the model, since a shaped charge's visible halves are not the part that was sent
			PartUtils.applyToAllDescendantsOfType("BasePart", model, (modelPart) => {
				modelPart.Transparency = 1;
				modelPart.CanCollide = false;
				modelPart.CanQuery = false;
				modelPart.CanTouch = false;
			});
			PartUtils.applyToAllDescendantsOfType("Decal", model, (decal) => decal.Destroy());
			Debris.AddItem(model, 5);
		};

		// position-based blast (projectiles): the projectile lives client-side, so the shot recorded when the
		// server relayed the spawn is the only thing that can say whether a claimed impact is real
		const explodeAt = (player: Player | undefined, { position }: ExplodeAtArgs) => {
			if (!player) return;
			if (playModeController.getPlayerMode(player) !== "ride") return;
			if (!PlacementValidation.finiteVector(position)) return;

			const shot = takeShotFor(player, position);
			if (!shot) return;

			blastAt(
				position,
				math.clamp(shot.radius, 0, 20),
				math.clamp(shot.pressure, 0, 2500),
				false,
				undefined,
				player,
			);
		};

		// every client simulates a relayed shot as fired by the origin's owner, and that owner's client applies its
		// blast and damage, so only a shot from the sender's own build in ride mode is relayed
		const isOwnRideModeShot = (player: Player, arg: unknown): arg is { readonly originPart: BasePart } =>
			t.typeCheck(arg, weaponOriginType) &&
			playModeController.getPlayerMode(player) === "ride" &&
			isOwnPart(arg.originPart, player);

		BulletProjectileSpawner.instance?.addRelayCheck(isOwnRideModeShot);
		PlasmaProjectileSpawner.instance?.addRelayCheck(isOwnRideModeShot);
		LaserProjectileSpawner.instance?.addRelayCheck((player, arg) => {
			if (!t.typeCheck(arg, laserBeamType)) return false;
			// ignore the mode for a teardown: it can only remove the sender's own beam
			if (!arg.firing) return isOwnPart(arg.originPart, player);

			return isOwnRideModeShot(player, arg);
		});

		// records what it relays. speed mirrors BaseProjectileLogic: baseVelocity is the unit direction, so the
		// fired speed is applyModifiers(1, …, "speedModifier") — derived here rather than trusted
		ShellProjectileSpawner.instance?.addRelayCheck((player, arg) => {
			if (!isOwnRideModeShot(player, arg)) return false;
			const { originPart, modifiers } = arg as ShellSpawnArgs;
			if (!ServerBlockLogic.staticIsValidBlock(originPart, player, playModeController)) return false;

			// the client names the muzzle, never its calibre
			const model = BlockManager.tryGetBlockModelByPart(originPart);
			if (!model || originPart.Parent?.Name !== "moduleMarkers" || originPart.Parent.Parent !== model) {
				return false;
			}
			const weaponConfig = this.blockList.blocks[BlockManager.manager.id.get(model)]?.weaponConfig;
			if (!weaponConfig?.blast) return false;
			if (weaponConfig.markers[originPart.Name]?.emitsProjectiles !== true) return false;

			// NaN or inf would pass the distance check in takeShotFor, which compares against it
			const rawSpeed = applyModifiers(1, modifiers, "speedModifier");
			if (!(rawSpeed > 0 && rawSpeed < math.huge)) return false;
			const speed = math.min(rawSpeed, MAX_PROJECTILE_SPEED);

			const now = os.clock();
			const { fireRate } = weaponConfig;
			const minGap = fireRate !== undefined && fireRate > 0 ? RELOAD_SLACK / fireRate : 0;
			const last = lastShellAt.get(originPart);
			if (last !== undefined && now - last < minGap) return false;
			if (last === undefined) originPart.Destroying.Once(() => lastShellAt.delete(originPart));
			lastShellAt.set(originPart, now);

			const { radius, pressure } = weaponConfig.blast;

			const owned = shots.getOrSet(player, () => []);
			if (owned.size() >= MAX_TRACKED_SHOTS) owned.remove(0);

			owned.push({ origin: originPart.Position, speed, radius, pressure, firedAt: now });
			return true;
		});
		this.event.subscribe(Players.PlayerRemoving, (player) => shots.delete(player));

		// sent only by the server, so a client's send is forged
		for (const effect of [explosionEffect, sparksEffect, impactSoundEffect, heatGlowEffect, fireEffect]) {
			effect.addRelayCheck(() => false);
		}
		// the sound or emitter sits directly in a block part, which receivers require too
		const isOwnChild = (player: Player, child: Instance) =>
			child.Parent?.IsA("BasePart") === true && isOwnPart(child.Parent, player);
		soundEffect.addRelayCheck(
			(player, arg) =>
				t.typeCheck(arg, soundEffectType) &&
				arg.volume >= 0 &&
				arg.volume <= 1 &&
				isOwnChild(player, arg.sound),
		);
		particleEffect.addRelayCheck((player, arg) => {
			if (!t.typeCheck(arg, particleEffectType) || !isOwnChild(player, arg.particle)) return false;
			if (arg.scale !== undefined && !(arg.scale >= 0 && arg.scale < math.huge)) return false;
			return arg.acceleration === undefined || PlacementValidation.finiteVector(arg.acceleration);
		});
		vaporConeEffect.addRelayCheck((player, arg) => {
			if (!t.typeCheck(arg, vaporConeEffectType)) return false;
			// a stop only removes a cone, and is sent for a part that may already be gone
			if (arg.intensity <= 0) return true;
			return (
				PlacementValidation.finite(arg.intensity) &&
				PlacementValidation.finite(arg.spread) &&
				isOwnPart(arg.part, player)
			);
		});

		const extinguish = (player: Player | undefined, { part, radius }: ExtinguishArgs) => {
			if (!ServerBlockLogic.staticIsValidBlock(part, player, playModeController)) return;

			// staticIsValidBlock proves ownership, not identity, so without this any owned block extinguishes
			const model = BlockManager.tryGetBlockModelByPart(part);
			if (!model || BlockManager.manager.id.get(model) !== ExtinguisherBombBlock.id) return;
			// NaN fails self-compare and slips past math.clamp
			if (radius !== radius) return;

			const clamped = math.clamp(radius, 0, MAX_EXTINGUISH_RADIUS);
			if (!popExtinguisherCap(model, part, clamped)) return;

			spreadingFire.extinguishCloud(player, part.Position, clamped);
		};

		this.event.subscribe(RemoteEvents.ImpactBreak.invoked, (player, arg) => {
			if (!checked(player, arg, burnType, "impact_break")) return;
			impactBreakEvent(player, [...new Set(arg)]);
		});
		this.event.subscribe(RemoteEvents.Burn.invoked, (player, arg) => {
			if (!checked(player, arg, burnType, "burn")) return;
			burnEvent(player, [...new Set(arg)]);
		});
		this.event.subscribe(RemoteEvents.Explode.invoked, (player, arg) => {
			if (!checked(player, arg, explodeType, "explode")) return;
			explode(player, arg);
		});
		this.event.subscribe(RemoteEvents.ExplodeAt.invoked, (player, arg) => {
			if (!checked(player, arg, explodeAtType, "explode_at")) return;
			explodeAt(player, arg);
		});
		this.event.subscribe(RemoteEvents.Extinguish.invoked, (player, arg) => {
			if (!checked(player, arg, extinguishType, "extinguish")) return;
			extinguish(player, arg);
		});
	}
}
