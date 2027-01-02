import { EffectBase } from "shared/effects/EffectBase";
import { projectileLifetimes, WeaponProjectile } from "shared/weaponProjectiles/BaseProjectileLogic";
import { WeaponFireSound } from "shared/weaponProjectiles/WeaponFireSound";
import { WeaponHeat } from "shared/weaponProjectiles/WeaponHeat";
import type { EffectCreator } from "shared/effects/EffectBase";
import type { ProjectileModifier } from "shared/weaponProjectiles/BaseProjectileLogic";

/** Seconds the last particles of a puff take to burn out, as its emitter has it */
const burnOutSeconds = 0.5;

/** Seconds after which a puff no longer waits for the next one of its stream, which has ended */
const streamGapSeconds = 0.2;
const nozzleWidth = 0.5;

type FlamePart = BasePart & {
	readonly Fire: ParticleEmitter;
	readonly Beam: Beam;
	readonly Center: Attachment;
	readonly Muzzle: Attachment;
};

/** One puff of a stream of fire, which falls like a bullet does. A beam joins it to the next one, or to the muzzle until that comes */
class FlameProjectile extends WeaponProjectile {
	private static readonly newest = new Map<BasePart, FlameProjectile>();

	private readonly part = this.projectilePart as FlamePart;
	private readonly muzzle = this.part.Muzzle;
	private ahead?: FlameProjectile;
	private followed = false;

	constructor(
		originPart: BasePart,
		direction: Vector3,
		modifiers: readonly ProjectileModifier[],
		owner: Player,
		platformVelocity: Vector3,
		firingBlock: Instance | undefined,
	) {
		const muzzle = originPart.Position;
		super(
			originPart,
			muzzle.add(direction),
			"HEAT",
			WeaponProjectile.FLAME_PROJECTILE,
			direction,
			modifiers,
			owner,
			projectileLifetimes.flame,
			undefined,
			platformVelocity,
		);
		this.continuousCollision = true;
		this.setFiringBlock(firingBlock, muzzle);

		this.muzzle.Parent = originPart;
		const ahead = FlameProjectile.newest.get(originPart);
		if (ahead && ahead.currentLifetime < streamGapSeconds) {
			this.ahead = ahead;
			ahead.followed = true;
			ahead.part.Beam.Attachment1 = this.part.Center;
			ahead.part.Beam.Enabled = true;
		}
		FlameProjectile.newest.set(originPart, this);
		this.onDestroy(() => {
			this.muzzle.Destroy();
			if (FlameProjectile.newest.get(originPart) === this) FlameProjectile.newest.delete(originPart);
		});
	}

	onHit(part: BasePart, point: Vector3): void {
		this.projectilePart.Anchored = true;
		this.projectilePart.CanTouch = false;
		this.disable();
		this.projectilePart.Position = point;
		this.part.Fire.Enabled = false;
		if (!this.followed) this.part.Beam.Enabled = false;
		task.delay(burnOutSeconds, () => {
			if (!this.isDestroyed()) this.destroy();
		});

		super.onHit(part, point);
	}

	onTick(dt: number, percentage: number): void {
		super.onTick(dt, percentage);
		// it widens on the way and burns down to nothing at the end
		const width = math.min(nozzleWidth + 4 * percentage, 8 * (1 - percentage));
		this.part.Beam.Width0 = width;
		if (this.ahead && !this.ahead.isDestroyed()) this.ahead.part.Beam.Width1 = width;
		if (!this.followed && this.currentLifetime > streamGapSeconds) this.part.Beam.Enabled = false;

		// its particles go with it, so they have to burn out first
		if (percentage > 1 - burnOutSeconds / projectileLifetimes.flame) this.part.Fire.Enabled = false;
	}
}

type SpawnArgs = {
	readonly originPart: BasePart;
	readonly spread?: Vector2; // as WeaponHeat has it
	readonly modifiers: readonly ProjectileModifier[];
};

/** See BulletProjectileSpawner — same reasoning, same server-side filtering. */
@injectable
export class FlameProjectileSpawner extends EffectBase<SpawnArgs> {
	static instance?: FlameProjectileSpawner;

	constructor(@inject creator: EffectCreator) {
		super(creator, "flame_spawn", "RemoteEvent");
		FlameProjectileSpawner.instance = this;
	}

	override justRun({ originPart, spread, modifiers }: SpawnArgs): void {
		const owner = WeaponProjectile.resolveOwner(originPart);
		if (!owner || !WeaponProjectile.shouldSpawnFor(owner.UserId)) return;
		WeaponFireSound.shot(originPart);

		const direction = WeaponHeat.directionOf(originPart.GetPivot(), spread);
		const firingBlock = originPart.FindFirstAncestorWhichIsA("Model");
		const platformVelocity = firingBlock?.PrimaryPart?.AssemblyLinearVelocity ?? Vector3.zero;
		new FlameProjectile(originPart, direction, modifiers, owner, platformVelocity, firingBlock);
	}
}
