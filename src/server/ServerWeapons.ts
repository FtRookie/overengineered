import { Players, Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { ArgsSignal } from "engine/shared/event/Signal";
import { t } from "engine/shared/t";
import { BlockManager } from "shared/building/BlockManager";
import { PlayerConfigDefinition } from "shared/config/PlayerConfig";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { GameEnvironment } from "shared/data/GameEnvironment";
import { CustomRemotes } from "shared/Remotes";
import { MalformedRemote } from "shared/remotes/MalformedRemote";
import {
	applyModifiers,
	MAX_PROJECTILE_SPEED,
	projectileLifetimes,
} from "shared/weaponProjectiles/BaseProjectileLogic";
import { LASER_REACH } from "shared/weaponProjectiles/LaserProjectileLogic";
import { PLASMA_BASE_SPEED } from "shared/weaponProjectiles/PlasmaProjectileLogic";
import { gunHeatAttribute, gunJammedAttribute } from "shared/weaponProjectiles/WeaponHeat";
import { WeaponModule } from "shared/weaponProjectiles/WeaponModuleSystem";
import { impulsePerDamage } from "shared/weaponProjectiles/WeaponRecoil";
import type { BlockDamage } from "engine/shared/BlockDamageController";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { ServerBlockDamageController } from "server/ServerBlockDamageController";
import type { GunJamEffect } from "shared/effects/GunJamEffect";
import type { ProjectileKind, ProjectileModifier } from "shared/weaponProjectiles/BaseProjectileLogic";
import type { ModuleCollection, WeaponOutput } from "shared/weaponProjectiles/WeaponModuleSystem";

/** Block-scale jitter, in studs, before anything is scaled by speed */
const POSITION_TOLERANCE = 4;
/** Generous: the sender simulates the flight, and a rejected real hit is worse than a forged one */
const TRAVEL_TOLERANCE = 2;
/** Seconds a target may be ahead of the server's copy of it, over the age of that copy */
const TARGET_LAG = 0.12;
/** Seconds of a gun's fire that may arrive at once, bunched by lag, and the least number of shots that may */
const BURST = { seconds: 1, shots: 1.5 } as const;
/** Seconds of beam that may arrive at once */
const BEAM_BURST = 0.5;
/** Bounds the shots kept for one muzzle that hits nothing */
const MAX_FLYING = 256;
const PLASMA_DAMAGE = 625;

/** How the barrels of a gun heat up, 1 being as hot as they glow */
// fixme: picked, not taken from real guns
const barrelHeat = {
	// for each second between two shots, so that a gun heats as fast whatever its fire rate; a shell leaves more time
	perSecond: { bullet: 0.12, plasma: 0.12, shell: 0.05, flame: 0 },
	coolSeconds: 12, // to lose 63% of it
	glowFrom: 0.35,
	// the firing block warms up after its barrels, and glows less at its hottest
	receiver: { glowFrom: 0.75, fullAt: 1.3, most: 0.6 },
	interval: 0.25, // seconds between two looks at the hot guns
	most: 1.5,
} as const;
/** What happens to a gun that fires on though its barrels glow in full */
// fixme: picked, not tried
const overheating = {
	from: 1.1, // about 25 seconds of fire for a machine gun; no cannon fires often enough
	chance: 0.15, // each second
	// shares of the time that a barrel also bursts or catches fire; the rest of it the gun only jams
	burst: 0.15,
	fire: 0.15,
	firesAgainAt: 0.6,
} as const;
const defaultPhysics = PlayerConfigDefinition.environment.config.physics;
const PLASMA_HEAT = 0.9;

const hitsType = t.array(
	t.strictInterface({
		originPart: t.instance("BasePart").orUndefined(),
		target: t.anyInstance.orUndefined(),
		seconds: t.number,
	}),
);

/** How much of something a gun may still do, refilled as time passes */
type Allowance = { left: number; at: number };
const refill = (allowance: Allowance, perSecond: number, most: number) => {
	const now = os.clock();
	allowance.left = math.min(allowance.left + (now - allowance.at) * perSecond, most);
	allowance.at = now;
};

type Gun = {
	readonly core: WeaponModule;
	readonly kind: ProjectileKind;
	readonly shots: Allowance;
	readonly hits: Allowance;
	readonly beam: Allowance;
	heat: number; // as barrelHeat has it
	jammed: boolean;
	muzzles: number; // shares the gun's rate out: each of them fires at every shot
};
type Muzzle = {
	readonly gun: Gun;
	readonly output: WeaponOutput;
	readonly offset: CFrame; // from the block's pivot; physics leaves the marker itself where the ride began
};
type Shot = {
	readonly gun: Gun;
	readonly origin: Vector3;
	readonly speed: number;
	readonly firedAt: number;
	readonly lifetime: number;
	readonly damage?: BlockDamage; // undefined for a shell, which only explodes
	readonly fades: boolean; // the damage falls to nothing over the lifetime
	readonly blast?: NonNullable<Block["weaponConfig"]>["blast"];
};
type Rig = {
	readonly modules: Set<WeaponModule>;
	readonly guns: readonly Gun[];
	readonly offsets: ReadonlyMap<BasePart, CFrame>;
	readonly muzzles: Map<BasePart, Muzzle[]>;
	readonly flying: Map<BasePart, Shot[]>;
	readonly beams: Set<BasePart>;
	changed: boolean; // a block of it broke since the muzzles were last worked out
};

/** How far from its center a target may be hit, as the server's copy of it lags */
const slackOf = (part: BasePart, size: Vector3) =>
	POSITION_TOLERANCE + size.Magnitude / 2 + part.AssemblyLinearVelocity.Magnitude * (part.ReceiveAge + TARGET_LAG);

/** What a shot of the gun goes through after the firing block, and that gets hot */
const barrelsOf = (core: WeaponModule): WeaponModule[] => {
	const found = new Set<WeaponModule>([core]);
	const visit = (module: WeaponModule) => {
		for (const { occupiedWith } of module.getModuleMarkers()) {
			const following = occupiedWith.module;
			if (!following || found.has(following) || following.block.weaponConfig!.type === "UPGRADE") continue;

			found.add(following);
			visit(following);
		}
	};
	visit(core);

	return [...found].filter((module) => module !== core && !module.block.weaponConfig!.staysCool);
};

/**
 * Knows every player's guns from the build their ride began with. A client says where it fired from and what it hit;
 * whether it could, and how much that does, is worked out here.
 */
@injectable
export class ServerWeapons extends HostedService {
	// a hit no shot of the player's can have made; `past` is the studs past where the nearest can be
	readonly refused = new ArgsSignal<[player: Player, target: Instance, past: number]>();

	private readonly rigs = new Map<Player, Rig>();
	private readonly hot = new Set<Gun>();

	constructor(
		@inject private readonly damage: ServerBlockDamageController,
		@inject private readonly playerData: PlayerDatabase,
		@inject private readonly blockList: BlockList,
		@inject private readonly jamEffect: GunJamEffect,
		@inject private readonly di: DIContainer,
	) {
		super();

		this.event.subscribe(CustomRemotes.damageSystem.hit.invoked, (player, hits) => {
			// a mismatch is a forged call: the client always sends this exact shape
			if (!t.typeCheck(hits, hitsType)) {
				MalformedRemote.kick(player, "weapon_hit");
				return;
			}

			for (const { originPart, target, seconds } of hits) {
				// ignore if either was destroyed on the way
				if (!originPart || !target) continue;
				this.hit(player, originPart, target, seconds);
			}
		});
		this.event.subscribe(damage.blockBroken, (block) => {
			for (const [, rig] of this.rigs) {
				if (rig.changed) continue;
				rig.changed = rig.modules.any((module) => module.instance === block);
			}
		});
		this.event.subscribe(Players.PlayerRemoving, (player) => this.forget(player));
	}

	/** Reads the guns of a build, which has to still stand as it was built */
	read(player: Player, blocks: readonly BlockModel[]) {
		this.forget(player);

		const modules = new Set<WeaponModule>();
		for (const block of blocks) {
			if (!this.blockList.blocks[BlockManager.manager.id.get(block)]?.weaponConfig) continue;
			if (!block.FindFirstChild("moduleMarkers")) continue; // the module would wait for it forever

			const data = BlockManager.getBlockDataByBlockModel(block);
			modules.add(this.di.resolveForeignClass(WeaponModule, [data]));
		}
		if (modules.isEmpty()) return;

		for (const module of modules) module.update();

		const guns: Gun[] = [];
		const offsets = new Map<BasePart, CFrame>();
		for (const module of modules) {
			WeaponModule.allModules.delete(module.instance); // only `update` looks modules up

			const pivot = module.instance.GetPivot();
			for (const { markerInstance, occupiedWith } of module.getModuleMarkers()) {
				offsets.set(markerInstance, pivot.ToObjectSpace(markerInstance.CFrame));
				// what is in front of a muzzle can move away during the ride
				if (!occupiedWith.module) occupiedWith.block = undefined;
			}

			const kind = module.block.weaponConfig!.projectile;
			if (!kind) continue;
			const full = () => ({ left: math.huge, at: os.clock() });
			guns.push({
				core: module,
				kind,
				shots: full(),
				hits: full(),
				beam: full(),
				heat: 0,
				jammed: false,
				muzzles: 0,
			});
		}

		const rig: Rig = {
			modules,
			guns,
			offsets,
			muzzles: new Map(),
			flying: new Map(),
			beams: new Set(),
			changed: false,
		};
		this.findMuzzles(rig);
		this.rigs.set(player, rig);
	}
	/** The firing blocks of the player's ride */
	coresOf(player: Player): readonly WeaponModule[] {
		return this.rigs.get(player)?.guns.map((gun) => gun.core) ?? [];
	}
	forget(player: Player) {
		this.rigs.delete(player);
	}

	private findMuzzles(rig: Rig) {
		const collections = new Set<ModuleCollection>();
		for (const module of rig.modules) collections.add(module.parentCollection);
		for (const collection of collections) collection.recalc();

		rig.muzzles.clear();
		for (const gun of rig.guns) {
			gun.muzzles = 0;
			for (const output of gun.core.outputs) {
				for (const { markerInstance } of output.outputs) {
					gun.muzzles++;
					rig.muzzles
						.getOrSet(markerInstance, () => [])
						.push({ gun, output, offset: rig.offsets.get(markerInstance)! });
				}
			}
		}
	}

	/** Takes out the modules for which `isGone`, freeing the muzzles that led into them */
	private drop(rig: Rig, isGone: (module: WeaponModule) => boolean) {
		const gone = new Set(rig.modules.filter(isGone));
		if (gone.isEmpty()) return;

		for (const module of gone) {
			module.parentCollection.removeModules(module);
			rig.modules.delete(module);
		}
		for (const module of rig.modules) {
			for (const { occupiedWith } of module.getModuleMarkers()) {
				if (occupiedWith.module && gone.has(occupiedWith.module)) occupiedWith.module = undefined;
			}
		}
		this.findMuzzles(rig);
	}

	private muzzlesOf(rig: Rig, originPart: BasePart): readonly Muzzle[] {
		if (rig.changed) {
			rig.changed = false;
			this.drop(rig, ({ instance }) => {
				return this.damage.getBrokenAt(instance) !== undefined || !instance.IsDescendantOf(Workspace);
			});
		}

		const known = rig.muzzles.get(originPart);
		if (known) return known;

		// the client found nothing on this muzzle where the ride began with a block: it came off whole, or only just touched
		const module = rig.modules.find((m) => originPart.IsDescendantOf(m.instance));
		if (!module) return [];
		for (const { markerInstance, occupiedWith } of module.getModuleMarkers()) {
			const other = occupiedWith.module;
			if (markerInstance !== originPart || !other) continue;

			occupiedWith.module = undefined;
			this.findMuzzles(rig);
			const freed = rig.muzzles.get(originPart);
			occupiedWith.module = other;
			this.findMuzzles(rig);
			// kept until the muzzles are next worked out
			if (freed) rig.muzzles.set(originPart, freed);
		}
		return rig.muzzles.get(originPart) ?? [];
	}

	/** Where a muzzle is now; undefined if it is none of the player's */
	muzzleAt(player: Player, originPart: BasePart): CFrame | undefined {
		const offset = this.rigs.get(player)?.offsets.get(originPart);
		const block = offset && BlockManager.tryGetBlockModelByPart(originPart);
		return block && block.GetPivot().ToWorldSpace(offset);
	}

	/** Records a shot. Returns what the gun does to it, or undefined if the player has no such gun or it is still reloading */
	fire(player: Player, originPart: BasePart, kind: ProjectileKind): readonly ProjectileModifier[] | undefined {
		const rig = this.rigs.get(player);
		if (!rig) return undefined;

		for (const muzzle of this.muzzlesOf(rig, originPart)) {
			const { gun, output } = muzzle;
			if (gun.kind !== kind) continue;

			const { modifiers } = output;
			if (kind === "laser") {
				rig.beams.add(originPart);
				return modifiers;
			}
			if (gun.jammed || !this.spend(gun, gun.shots)) continue;

			const flying = rig.flying.getOrSet(originPart, () => []);
			const now = os.clock();
			while (flying.size() > 0 && now - flying[0].firedAt > flying[0].lifetime) flying.remove(0);
			if (flying.size() >= MAX_FLYING) flying.remove(0);
			flying.push(this.shotFrom(muzzle));
			this.heatUp(gun, kind);
			return modifiers;
		}

		return undefined;
	}
	stopBeam(player: Player, originPart: BasePart) {
		this.rigs.get(player)?.beams.delete(originPart);
	}

	/** Adds the heat of one shot, of which every muzzle reports its own */
	private heatUp(gun: Gun, kind: Exclude<ProjectileKind, "laser">) {
		const fireRate = gun.core.fireRate() ?? 0;
		if (fireRate <= 0 || barrelHeat.perSecond[kind] <= 0) return;

		gun.heat = math.min(
			gun.heat + barrelHeat.perSecond[kind] / fireRate / math.max(gun.muzzles, 1),
			barrelHeat.most,
		);
		const wasIdle = this.hot.isEmpty();
		this.hot.add(gun);
		if (!wasIdle) return;

		task.spawn(() => {
			while (!this.hot.isEmpty()) {
				const dt = task.wait(barrelHeat.interval);
				for (const gun of this.hot) this.coolDown(gun, dt);
			}
		});
	}
	private coolDown(gun: Gun, dt: number) {
		gun.heat *= math.exp(-dt / barrelHeat.coolSeconds);
		const { glowFrom, receiver } = barrelHeat;
		const glow = math.clamp((gun.heat - glowFrom) / (1 - glowFrom), 0, 1);
		for (const barrel of barrelsOf(gun.core)) this.damage.setGlow(barrel.instance, glow, true);
		const warmth = math.clamp((gun.heat - receiver.glowFrom) / (receiver.fullAt - receiver.glowFrom), 0, 1);
		this.damage.setGlow(gun.core.instance, warmth * receiver.most, true);

		const { instance } = gun.core;
		if (gun.jammed) {
			if (gun.heat < overheating.firesAgainAt) this.setJammed(gun, false);
		} else if (gun.heat >= overheating.from && math.random() < 1 - (1 - overheating.chance) ** dt) {
			this.overheat(gun);
		}
		// in steps, as each goes out to every player
		const shown = math.round(gun.heat * 20) / 20;
		if (instance.GetAttribute(gunHeatAttribute) !== shown) instance.SetAttribute(gunHeatAttribute, shown);

		// also once its ride is over and its blocks are gone
		if (gun.heat < 0.01 || !instance.IsDescendantOf(Workspace)) this.hot.delete(gun);
	}
	private setJammed(gun: Gun, jammed: boolean) {
		gun.jammed = jammed;
		gun.core.instance.SetAttribute(gunJammedAttribute, jammed ? true : undefined);
	}
	private overheat(gun: Gun) {
		this.setJammed(gun, true);

		const owner = gun.core.plot.ownerId.get();
		const part = gun.core.outputs[0]?.outputs[0]?.markerInstance ?? gun.core.instance.PrimaryPart;
		if (part && owner !== undefined) this.jamEffect.sendOf(Players.GetPlayerByUserId(owner), { part });

		const barrels = barrelsOf(gun.core);
		const victim = barrels.isEmpty() ? gun.core : barrels[math.random(0, barrels.size() - 1)];
		const physics = owner === undefined ? undefined : this.playerData.get(owner).settings?.environment?.physics;
		const roll = math.random();
		if (roll < overheating.burst) {
			const breaks = physics?.impactDestruction?.enabled ?? defaultPhysics.impactDestruction.enabled;
			if (breaks) this.damage.breakBlock(victim.instance);
		} else if (roll < overheating.burst + overheating.fire) {
			if (physics?.impactFire ?? defaultPhysics.impactFire) this.damage.ignite(victim.instance);
		}
	}

	/** Whether the gun had one more left at its rate of fire */
	private spend(gun: Gun, allowance: Allowance): boolean {
		const fireRate = gun.core.fireRate();
		if (fireRate === undefined || fireRate <= 0) return true;

		refill(allowance, fireRate * gun.muzzles, math.max(fireRate * BURST.seconds, BURST.shots) * gun.muzzles);
		if (allowance.left < 1) return false;
		allowance.left--;
		return true;
	}

	private shotFrom({ gun, output: { module, modifiers }, offset }: Muzzle): Shot {
		const kind = gun.kind as Exclude<ProjectileKind, "laser">;
		const muzzle = module.instance.GetPivot().ToWorldSpace(offset);
		const platform = module.instance.PrimaryPart?.AssemblyLinearVelocity ?? Vector3.zero;

		const baseSpeed = kind === "plasma" ? PLASMA_BASE_SPEED : 1;
		const speed = math.min(applyModifiers(baseSpeed, modifiers, "speedModifier"), MAX_PROJECTILE_SPEED);
		const impact = kind === "plasma" ? PLASMA_DAMAGE : 0;

		return {
			gun,
			origin: muzzle.Position,
			speed: speed + platform.Magnitude,
			firedAt: os.clock(),
			lifetime: applyModifiers(projectileLifetimes[kind], modifiers, "lifetimeModifier"),
			fades: kind === "plasma",
			blast: kind === "shell" ? module.block.weaponConfig!.blast : undefined,
			damage:
				kind === "shell"
					? undefined
					: {
							projectileDamage: applyModifiers(impact, modifiers, "impactDamage"),
							heatDamage: applyModifiers(kind === "plasma" ? PLASMA_HEAT : 0, modifiers, "heatDamage"),
							explosiveDamage: applyModifiers(0, modifiers, "explosiveDamage"),
							impulseHeat: true,
						},
		};
	}

	/** How many studs a place is past where the shot can be by now; 0 or less if it can be there */
	private studsPast(player: Player, shot: Shot, position: Vector3, slack: number): number {
		const age = os.clock() - shot.firedAt;
		const physics = this.playerData.get(player.UserId).settings?.environment?.physics;
		const gravity = math.max(physics?.customGravity ?? GameEnvironment.EarthGravity, 0);

		const reach = slack + shot.speed * age * TRAVEL_TOLERANCE + (gravity * age * age) / 2;
		return position.sub(shot.origin).Magnitude - reach;
	}

	/** Takes the shell that a claimed explosion is of */
	takeShell(player: Player, position: Vector3): Shot | undefined {
		const rig = this.rigs.get(player);
		if (!rig) return undefined;

		for (const [, flying] of rig.flying) {
			const index = flying.findIndex(
				(shot) =>
					shot.blast !== undefined &&
					os.clock() - shot.firedAt <= shot.lifetime &&
					this.studsPast(player, shot, position, POSITION_TOLERANCE) <= 0,
			);
			if (index !== -1) return flying.remove(index);
		}
		return undefined;
	}

	/** What a shell does to the block it struck, if that is where it exploded */
	strike(player: Player, { origin, blast }: Shot, target: Instance, position: Vector3) {
		const damage = blast?.direct ?? 0;
		const part = target.IsA("BasePart") ? target : target.IsA("Model") ? target.PrimaryPart : undefined;
		if (!part || damage <= 0) return;

		const size = target.IsA("Model") ? target.GetExtentsSize() : part.Size;
		if (position.sub(part.Position).Magnitude > slackOf(part, size)) return;

		this.deal(player, target, position.sub(origin), { projectileDamage: damage });
	}

	/** Does the damage of a hit, whose kinetic and explosive parts also push the build of the block away; heat does not */
	private deal(attacker: Player, target: Instance, along: Vector3, damage: BlockDamage) {
		this.knock(attacker, target, along, (damage.projectileDamage ?? 0) + (damage.explosiveDamage ?? 0));
		this.damage.applyWeaponDamage(attacker, target, damage);
	}
	private knock(attacker: Player, target: Instance, along: Vector3, damage: number) {
		if (damage <= 0 || along.Magnitude <= 0) return;

		const ownerId = target.Parent?.Parent?.GetAttribute("ownerid") as number | undefined;
		const owner = ownerId !== undefined ? Players.GetPlayerByUserId(ownerId) : undefined;
		if (!owner || !this.damage.mayHarm(attacker.UserId, owner.UserId)) return;

		CustomRemotes.physics.push.send(owner, { block: target, impulse: along.Unit.mul(damage * impulsePerDamage) });
	}

	private hit(player: Player, originPart: BasePart, target: Instance, seconds: number) {
		const rig = this.rigs.get(player);
		if (!rig) return;
		// NaN and inf
		if (!(seconds >= 0 && seconds < math.huge)) return;

		const part = target.IsA("BasePart") ? target : target.IsA("Model") ? target.PrimaryPart : undefined;
		if (!part) return;
		const position = target.IsA("Model") ? target.GetPivot().Position : part.Position;
		const size = target.IsA("Model") ? target.GetExtentsSize() : part.Size;
		const slack = slackOf(part, size);

		if (rig.beams.has(originPart)) {
			const muzzle = this.muzzlesOf(rig, originPart).find(({ gun }) => gun.kind === "laser");
			const at = this.muzzleAt(player, originPart);
			if (!muzzle || !at) return;
			const reach = applyModifiers(LASER_REACH, muzzle.output.modifiers, "rangeModifier");
			const past = position.sub(at.Position).Magnitude - reach - slack;
			if (past > 0) {
				this.refused.Fire(player, target, past);
				return;
			}

			const { gun, output } = muzzle;
			refill(gun.beam, gun.muzzles, BEAM_BURST * gun.muzzles);
			const burned = math.min(seconds, gun.beam.left);
			gun.beam.left -= burned;
			if (burned <= 0) return;

			const heatDamage =
				applyModifiers(0, output.modifiers, "heatDamage") * burned * GameDefinitions.REFERENCE_FPS;
			this.damage.applyWeaponDamage(player, target, { heatDamage });
			return;
		}

		const flying = rig.flying.get(originPart) ?? [];

		// the shot the client means: of those that can be there, the one in the air for as long as it says
		const now = os.clock();
		let index: number | undefined;
		let closest = math.huge;
		let nearest = math.huge;
		for (let i = 0; i < flying.size(); i++) {
			const shot = flying[i];
			const off = math.abs(now - shot.firedAt - seconds);
			if (!shot.damage || off >= closest) continue;
			const past = this.studsPast(player, shot, position, slack);
			nearest = math.min(nearest, past);
			if (past > 0) continue;
			index = i;
			closest = off;
		}
		if (index === undefined) {
			this.refused.Fire(player, target, nearest);
			return;
		}

		const shot = flying.remove(index)!;
		if (!this.spend(shot.gun, shot.gun.hits)) return;

		const left = shot.fades ? math.clamp(1 - (now - shot.firedAt) / shot.lifetime, 0, 1) : 1;
		const { projectileDamage = 0, heatDamage = 0, explosiveDamage = 0, impulseHeat } = shot.damage!;
		this.deal(player, target, position.sub(shot.origin), {
			projectileDamage: projectileDamage * left,
			heatDamage: heatDamage * left,
			explosiveDamage: explosiveDamage * left,
			impulseHeat,
		});
	}
}
