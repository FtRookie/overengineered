import { EffectBase } from "shared/effects/EffectBase";
import { projectileLifetimes, WeaponProjectile } from "shared/weaponProjectiles/BaseProjectileLogic";
import { WeaponCrack } from "shared/weaponProjectiles/WeaponCrack";
import { WeaponFireSound } from "shared/weaponProjectiles/WeaponFireSound";
import { WeaponHeat } from "shared/weaponProjectiles/WeaponHeat";
import { WeaponVisuals } from "shared/weaponProjectiles/WeaponVisuals";
import type { EffectCreator } from "shared/effects/EffectBase";
import type { ProjectileModifier } from "shared/weaponProjectiles/BaseProjectileLogic";

export class BulletProjectile extends WeaponProjectile {
	// muzzle / baseVelocity / firingBlock / platformVelocity are derived from the marker
	// in the spawn handler — see below.
	constructor(
		originPart: BasePart,
		baseVelocity: Vector3,
		modifiers: readonly ProjectileModifier[],
		owner: Player,
		color: Color3,
		platformVelocity: Vector3,
		firingBlock: Instance | undefined,
		caliber: number,
	) {
		const muzzle = originPart.Position;
		super(
			originPart,
			muzzle.add(baseVelocity.Unit),
			"IMPACT",
			WeaponProjectile.BULLET_PROJECTILE,
			baseVelocity,
			modifiers,
			owner,
			projectileLifetimes.bullet,
			color,
			platformVelocity,
		);
		// Bullets are fast and thin — sweep the path so they can't tunnel through walls.
		this.continuousCollision = true;
		this.setFiringBlock(firingBlock, muzzle);
		// operators-ts RicochetAngles: 10-16° across its solid materials
		this.glanceBelowDegrees = 15;
		this.caliber = caliber;
		WeaponVisuals.enlarge(this.originalProjectileModel, caliber);

		// Tint the trail off the bullet colour: colour → black, opaque → transparent.
		const trail = (this.projectilePart as BasePart & { Trail: Trail }).Trail;
		trail.Color = new ColorSequence(color, new Color3(0, 0, 0));
		trail.Transparency = new NumberSequence(0, 1);
	}

	onHit(part: BasePart, point: Vector3): void {
		const startedWithSize = this.projectilePart.Size;
		this.projectilePart.AssemblyLinearVelocity = Vector3.zero;
		this.projectilePart.Anchored = true;
		this.projectilePart.CanCollide = false;
		this.projectilePart.CanTouch = false;
		this.disable();
		// Park the nose ON the impact point. The part's own CFrame is the post-physics position, which for a
		// fast round is already past whatever it hit — and offsetting forward from there pushed it further
		// still, so the bullet visibly vanished beyond the wall. `point` is the swept hit, so use that.
		this.projectilePart.Position = point.sub(this.projectilePart.CFrame.UpVector.mul(startedWithSize.Y / 2));

		super.onHit(part, point, true);
	}
}
type SpawnArgs = {
	readonly originPart: BasePart;
	readonly spread?: Vector2; // as WeaponHeat has it
	readonly modifiers: readonly ProjectileModifier[];
	readonly color: Color3;
	readonly caliber?: number;
};

/**
 * Replicates a shot through the effect system, so the server relays it and drops it per recipient on
 * `othersEffects` and the plot blacklist — none of which the previous bespoke C2C channel did.
 */
@injectable
export class BulletProjectileSpawner extends EffectBase<SpawnArgs> {
	static instance?: BulletProjectileSpawner;

	constructor(@inject creator: EffectCreator) {
		super(creator, "bullet_spawn", "RemoteEvent");
		BulletProjectileSpawner.instance = this;
	}

	override justRun({ originPart, spread, modifiers, color, caliber: sent }: SpawnArgs): void {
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
		new BulletProjectile(originPart, direction, modifiers, owner, color, platformVelocity, firingBlock, caliber);
	}
}
