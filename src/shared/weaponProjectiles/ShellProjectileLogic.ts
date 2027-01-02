import { Players } from "@rbxts/services";
import { BlastImpulse } from "shared/BlastImpulse";
import { WeaponConfig } from "shared/blocks/blocks/Weaponry/WeaponConfig";
import { BlockManager } from "shared/building/BlockManager";
import { EffectBase } from "shared/effects/EffectBase";
import { RemoteEvents } from "shared/RemoteEvents";
import { projectileLifetimes, WeaponProjectile } from "shared/weaponProjectiles/BaseProjectileLogic";
import { WeaponCrack } from "shared/weaponProjectiles/WeaponCrack";
import { WeaponFireSound } from "shared/weaponProjectiles/WeaponFireSound";
import { WeaponHeat } from "shared/weaponProjectiles/WeaponHeat";
import { WeaponVisuals } from "shared/weaponProjectiles/WeaponVisuals";
import type { EffectCreator } from "shared/effects/EffectBase";
import type { ProjectileModifier } from "shared/weaponProjectiles/BaseProjectileLogic";

/** Used only when the emitting block declares no blast of its own — a bare breech. */
const FALLBACK_BLAST = { radius: 8, pressure: 1200 } as const;

type Blast = { readonly radius: number; readonly pressure: number };

const strongest = { radius: 0, pressure: 0 };
for (const [, blast] of pairs(WeaponConfig.cannonBlast)) {
	strongest.radius = math.max(strongest.radius, blast.radius);
	strongest.pressure = math.max(strongest.pressure, blast.pressure);
}

// NaN slips past math.clamp, so it falls back instead
const clampPart = (value: unknown, max: number, fallback: number) =>
	typeIs(value, "number") && value === value ? math.clamp(value, 0, max) : fallback;

/** A blast whose size a client chose: cut down to the strongest real calibre */
const clampBlast = (blast: unknown, fallback: Blast): Blast => {
	if (!typeIs(blast, "table")) return fallback;

	const { radius, pressure } = blast as { readonly radius?: unknown; readonly pressure?: unknown };
	return {
		radius: clampPart(radius, strongest.radius, fallback.radius),
		pressure: clampPart(pressure, strongest.pressure, fallback.pressure),
	};
};

export class ShellProjectile extends WeaponProjectile {
	// muzzle / baseVelocity / firingBlock / platformVelocity are all derived from the marker
	// in the spawn handler — see below.
	constructor(
		originPart: BasePart,
		baseVelocity: Vector3,
		modifiers: readonly ProjectileModifier[],
		owner: Player,
		platformVelocity: Vector3,
		firingBlock: Instance | undefined,
		private readonly blast: Blast,
		caliber: number,
	) {
		const muzzle = originPart.Position;
		super(
			originPart,
			muzzle.add(baseVelocity.Unit),
			"EXPLOSIVE",
			WeaponProjectile.SHELL_PROJECTILE,
			baseVelocity,
			modifiers,
			owner,
			projectileLifetimes.shell,
			undefined,
			platformVelocity,
		);
		// Cannon shells move fast — sweep the path so they can't tunnel through walls.
		this.continuousCollision = true;
		this.setFiringBlock(firingBlock, muzzle);
		// operators-ts RicochetAngles: 10-16° across its solid materials
		this.glanceBelowDegrees = 12;
		this.caliber = caliber;
		WeaponVisuals.enlarge(this.originalProjectileModel, caliber);
	}

	onHit(part: BasePart, point: Vector3): void {
		const startedWithSize = this.projectilePart.Size;
		this.projectilePart.AssemblyLinearVelocity = Vector3.zero;
		this.projectilePart.Anchored = true;
		this.projectilePart.CanCollide = false;
		this.projectilePart.CanTouch = false;
		this.disable();
		this.projectilePart.Position = this.projectilePart.CFrame.PointToWorldSpace(
			new Vector3(0, startedWithSize.Y / 2, 0),
		);

		// The projectile is spawned on every client (C2C broadcast); only the firing client
		// asks the server to detonate, so the explosion happens exactly once. The server applies
		// the radial damage (covering the directly-hit block too) plus the physics/visual blast.
		if (Players.LocalPlayer === this.owner) {
			// same as TNT: the server leaves the sender out of the blast broadcast, so its own blocks move only
			// if it pushes them here
			BlastImpulse.apply(point, this.blast.radius, this.blast.pressure);

			const target = part.Anchored ? undefined : (BlockManager.tryGetBlockModelByPart(part) ?? part);
			RemoteEvents.ExplodeAt.send({ position: point, target });
		}

		this.destroy();
	}
}
type SpawnArgs = {
	readonly originPart: BasePart;
	readonly spread?: Vector2; // as WeaponHeat has it
	readonly modifiers: readonly ProjectileModifier[];
	/** Comes from the emitting block, so calibre decides the blast rather than one shared constant. */
	readonly blast?: Blast;
	readonly caliber?: number;
};

/** See BulletProjectileSpawner — same reasoning, same server-side filtering. */
@injectable
export class ShellProjectileSpawner extends EffectBase<SpawnArgs> {
	static instance?: ShellProjectileSpawner;

	constructor(@inject creator: EffectCreator) {
		super(creator, "shell_spawn", "RemoteEvent");
		ShellProjectileSpawner.instance = this;
	}

	override justRun({ originPart, spread, modifiers, blast, caliber: sent }: SpawnArgs): void {
		const owner = WeaponProjectile.resolveOwner(originPart);
		if (!owner || !WeaponProjectile.shouldSpawnFor(owner.UserId)) return;
		WeaponFireSound.shot(originPart);
		const caliber = WeaponCrack.caliberOf(sent);
		WeaponCrack.muzzle(originPart.Position, caliber);
		WeaponVisuals.muzzle(originPart, caliber);

		// derive geometry from the marker (owner-exact; other clients use the replicated marker)
		const direction = WeaponHeat.directionOf(originPart.GetPivot(), spread);
		const firingBlock = originPart.FindFirstAncestorWhichIsA("Model");
		const platformVelocity = firingBlock?.PrimaryPart?.AssemblyLinearVelocity ?? Vector3.zero;
		new ShellProjectile(
			originPart,
			direction,
			modifiers,
			owner,
			platformVelocity,
			firingBlock,
			clampBlast(blast, FALLBACK_BLAST),
			caliber,
		);
	}
}
