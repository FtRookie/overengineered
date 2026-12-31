import { Players, Workspace } from "@rbxts/services";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { EffectBase } from "shared/effects/EffectBase";
import { applyModifiers, WeaponProjectile } from "shared/weaponProjectiles/BaseProjectileLogic";
import { ProjectileHitboxes } from "shared/weaponProjectiles/ProjectileHitboxes";
import type { EffectCreator } from "shared/effects/EffectBase";
import type { BaseWeaponProjectile, ProjectileModifier } from "shared/weaponProjectiles/BaseProjectileLogic";

type LaserVisualsAmountConstant = 1 | 2 | 3 | 4 | 5;
type laser = BaseWeaponProjectile & Record<`LaserProjectileVisual${LaserVisualsAmountConstant}`, BasePart>;

const projectileFolder = Workspace.FindFirstChild("Projectiles") ?? new Instance("Folder");
projectileFolder.Name = "Projectiles";
projectileFolder.Parent = Workspace;

export class LaserProjectile extends WeaponProjectile {
	static projectileMap = new Map<Instance, LaserProjectile>();
	// laser damage is pure heat; beam thickness tracks it. base laser (0.125 heat) -> width 1
	private static readonly BEAM_WIDTH_PER_HEAT = 8;
	private static readonly MAX_BEAM_WIDTH = 6;

	private detectionlessSize = this.projectilePart.Size.with(1024);
	private laserModel: BasePart[] = [];
	private readonly beamSize: Vector3;
	/** Segments visible after the last tick; undefined until the first tick writes every segment */
	private shownSegments?: number;
	private damage;
	// Per-beam params (like BaseProjectile, exclude the Projectiles folder; plus this beam's own emitter).
	// Per-instance — freed with the projectile, so the exclude list never grows for the session.
	private readonly raycastParams = new RaycastParams();

	constructor(
		private originPart: BasePart,
		baseDamage: number,
		modifiers: readonly ProjectileModifier[],
		color: Color3,
		owner: Player,
	) {
		super(
			originPart.CFrame.Position,
			"ENERGY",
			WeaponProjectile.LASER_PROJECTILE,
			originPart.CFrame.RightVector.mul(-1),
			baseDamage,
			modifiers,
			owner,
		);
		this.projectilePart.Transparency = 1;
		// it lies at the muzzle to cast from, where touching the lens around it would count as a hit
		this.projectilePart.CanTouch = false;
		this.damage = this.baseDamage;
		// fatter beam for a stronger laser
		const width = math.clamp(
			applyModifiers(0, modifiers, "heatDamage") * LaserProjectile.BEAM_WIDTH_PER_HEAT,
			1,
			LaserProjectile.MAX_BEAM_WIDTH,
		);
		this.projectilePart.Size = new Vector3(1, width, width);
		this.beamSize = this.projectilePart.Size;
		this.detectionlessSize = new Vector3(1024, width, width);
		const p = this.originalProjectileModel as laser;
		for (let i = 1; i <= 5; i++) {
			const pr = p[`LaserProjectileVisual${i as LaserVisualsAmountConstant}`];
			this.laserModel.push(pr);
			pr.Color = color;
		}
		// exclude the block the beam fires from — at speed / with a wide beam the cast starts inside it
		const originBlock = originPart.FindFirstAncestorWhichIsA("Model");
		const refreshFilter = () => {
			this.raycastParams.ExcludeInstances = [
				projectileFolder,
				originBlock ?? originPart,
				...ProjectileHitboxes.all(),
			];
		};
		refreshFilter();
		this.event.subscribe(ProjectileHitboxes.changed, refreshFilter);

		// Never let the static registry retain a dead laser.
		this.onDestroy(() => LaserProjectile.projectileMap.delete(this.originPart));
	}

	onTick(dt: number, percentage: number, reversePercentage: number): void {
		// destroyProjectile is client-sent, so a leaving owner never sends it — self-destruct when the
		// owner is gone (Parent nil once removed from Players) or the marker vanished (block broke, mode change).
		if (this.owner.Parent === undefined || !this.originPart.IsDescendantOf(Workspace)) return this.destroy();

		const pivo = this.originPart.GetPivot();
		const forwardVector = pivo.XVector.mul(-1);
		this.startPosition = pivo.Position;

		let res;
		let iter = 0;
		const length = this.laserModel.size();
		for (iter = 0; iter < length; iter++) {
			const posOffset = 1024 * iter;
			// Cast from this segment's start, not the origin — else detection dies past 1023 studs.
			this.projectilePart.PivotTo(pivo.add(forwardVector.mul(posOffset)));
			res = Workspace.Shapecast(this.projectilePart, forwardVector.mul(1023), this.raycastParams);
			this.laserModel[iter].PivotTo(this.projectilePart.CFrame);
			if (res === undefined) {
				this.laserModel[iter].Size = this.detectionlessSize;
				this.laserModel[iter].Position = forwardVector.mul(512 + posOffset).add(this.startPosition);
				continue;
			}

			this.laserModel[iter].Size = new Vector3(res.Distance, this.beamSize.Y, this.beamSize.Z);
			this.laserModel[iter].Position = forwardVector.mul(res.Distance / 2 + posOffset).add(this.startPosition);
			break;
		}

		// Hide the segments past the active range. `iter` is the segment the beam stopped on
		// (a hit), or `length` if it reached open space — in which case iter+1 is out of range and
		// nothing is hidden. The `i < length` bound already guards the array; a math.min clamp would hide the last
		// segment when firing into the void.
		const shown = math.min(iter + 1, length);
		const prevShown = this.shownSegments;
		for (let i = 0; i < length; i++) {
			const visible = i < shown;
			if (prevShown !== undefined && visible === i < prevShown) continue;
			this.laserModel[i].Transparency = visible ? 0 : 1;
		}
		this.shownSegments = shown;

		// Same guards every other projectile applies, minus tryHit's once-only latch — a beam is meant to
		// keep hitting the same part.
		if (res && Players.LocalPlayer === this.owner && this.canHit(res.Instance)) {
			this.baseDamage = this.damage * dt;
			this.tickDamageScale = dt * GameDefinitions.REFERENCE_FPS;
			this.impulseHeat = false;
			super.onHit(res.Instance, res.Position);
		}
		super.onTick(dt, percentage, reversePercentage);
	}
}

type BeamArgs = {
	readonly originPart: BasePart;
	/** false tears the beam down; the rest is unread then. */
	readonly firing: boolean;
	readonly color: Color3;
	readonly baseDamage: number;
	readonly modifiers: readonly ProjectileModifier[];
};

/**
 * See BulletProjectileSpawner. Spawn and teardown share one effect because the state is sticky — a beam
 * left up by a dropped teardown never goes away — and one channel cannot deliver them out of order.
 */
@injectable
export class LaserProjectileSpawner extends EffectBase<BeamArgs> {
	static instance?: LaserProjectileSpawner;

	constructor(@inject creator: EffectCreator) {
		super(creator, "laser_beam", "RemoteEvent");
		LaserProjectileSpawner.instance = this;
	}

	override justRun({ originPart, firing, color, baseDamage, modifiers }: BeamArgs): void {
		const existing = LaserProjectile.projectileMap.get(originPart);
		if (existing) {
			existing.destroy();
			LaserProjectile.projectileMap.delete(originPart);
		}
		if (!firing) return;

		const owner = WeaponProjectile.resolveOwner(originPart);
		if (!owner || !WeaponProjectile.shouldSpawnFor(owner.UserId)) return;

		LaserProjectile.projectileMap.set(
			originPart,
			new LaserProjectile(originPart, baseDamage, modifiers, color, owner),
		);
	}
}
