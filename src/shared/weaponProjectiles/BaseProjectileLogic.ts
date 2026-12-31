import { Players, RunService, Workspace } from "@rbxts/services";
import { BlockDamageController } from "engine/shared/BlockDamageController";
import { InstanceComponent } from "engine/shared/component/InstanceComponent";
import { BlockManager } from "shared/building/BlockManager";
import { ReplicatedAssets } from "shared/ReplicatedAssets";
import { ProjectileHitboxes } from "shared/weaponProjectiles/ProjectileHitboxes";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { BlockDamage } from "engine/shared/BlockDamageController";

/** Muzzle speed cap for every projectile, studs/s. The server bounds a shell's claimed impact by the same number. */
export const MAX_PROJECTILE_SPEED = 3000;

export type ModifierValue = {
	isRelative?: boolean;
	value: number;
};

export type ProjectileModifier = Partial<
	Record<Exclude<keyof BlockDamage, "projectileDamage">, ModifierValue> & {
		speedModifier: ModifierValue; //<-- velocity modifier
		lifetimeModifier: ModifierValue; //<--- time modifier
	}
>;

/**
 * Apply an ordered list of modifiers to `base` for one stat (Balatro-style):
 *   isRelative === true  -> value *= mv.value
 *   isRelative === false -> value += mv.value
 * Order matters — `+5` then `×2` is `(base + 5) * 2`, not `(base + 5*2)`.
 */
export function applyModifiers(
	base: number,
	modifiers: readonly ProjectileModifier[],
	key: keyof ProjectileModifier,
): number {
	let value = base;
	for (const m of modifiers) {
		const mv = m[key];
		if (!mv) continue;
		value = mv.isRelative ? value * mv.value : value + mv.value;
	}
	return value;
}

export type BaseWeaponProjectile = {
	Projectile: BasePart;
} & Model;

const CANNON_SHELL = ReplicatedAssets.waitForAsset<BaseWeaponProjectile>("WeaponProjectiles", "ShellProjectile");
const PLASMA_BALL = ReplicatedAssets.waitForAsset<BaseWeaponProjectile>("WeaponProjectiles", "PlasmaProjectile");
const BULLET = ReplicatedAssets.waitForAsset<BaseWeaponProjectile>("WeaponProjectiles", "BulletProjectile");
const LASER = ReplicatedAssets.waitForAsset<BaseWeaponProjectile>("WeaponProjectiles", "LaserProjectile");

const projectileFolder = Workspace.FindFirstChild("Projectiles") ?? new Instance("Folder");
projectileFolder.Name = "Projectiles";
projectileFolder.Parent = Workspace;

// Shared params for the continuous-collision sweep: ignore all projectiles (incl. the caster) and every
// cosmetic hitbox, so a shot passes through an accessory to the body behind it instead of stopping dead.
const projectileRaycastParams = new RaycastParams();

const refreshProjectileFilter = () => {
	projectileRaycastParams.ExcludeInstances = [projectileFolder, ...ProjectileHitboxes.all()];
};
refreshProjectileFilter();
ProjectileHitboxes.changed.Connect(refreshProjectileFilter);
ProjectileHitboxes.initialize();

export type DamageType = "KINETIC" | "EXPLOSIVE" | "ENERGY";

// from operators-ts RicochetRules: a ricochet keeps 70% of the speed and leaves at half the angle it struck at
const ricochetRules = {
	speedKept: 0.7,
	departureShare: 0.5,
	maxRicochets: 3,
	stepOff: 0.05,
} as const;

/**
 * Live projectiles in the order they started, stepped by one shared connection instead of one each. Each step is
 * pcall'd so one failing projectile does not stop the rest, as separate connections would not; one spawned during
 * a step waits for the next frame, as a connection made mid-fire would.
 */
const stepping: WeaponProjectile[] = [];
let stepConnection: RBXScriptConnection | undefined;

const stepAll = (dt: number) => {
	const count = stepping.size();
	for (let i = 0; i < count; i++) {
		const projectile = stepping[i];
		if (!projectile.stepping) continue;

		const [ok, err] = pcall(stepProjectile, projectile, dt);
		if (!ok) task.spawn(error, err, 0);
	}

	let kept = 0;
	for (let i = 0; i < stepping.size(); i++) {
		const projectile = stepping[i];
		if (!projectile.stepping) {
			projectile.listed = false;
			continue;
		}
		stepping[kept++] = projectile;
	}
	for (let i = stepping.size() - 1; i >= kept; i--) stepping.remove(i);

	if (kept !== 0) return;
	stepConnection?.Disconnect();
	stepConnection = undefined;
};
const stepProjectile = (projectile: WeaponProjectile, dt: number) => projectile.step(dt);

const startStepping = (projectile: WeaponProjectile) => {
	projectile.stepping = true;
	if (projectile.listed) return;

	projectile.listed = true;
	stepping.push(projectile);
	stepConnection ??= RunService.PostSimulation.Connect(stepAll);
};

export class WeaponProjectile extends InstanceComponent<BasePart> {
	static playerData?: PlayerDataStorage;
	/**
	 * Who fired, taken from the plot the emitting block sits on.
	 *
	 * Derived rather than sent, and it decides which client applies the damage: an owner in the payload could
	 * be named by any client, but the plot's `ownerid` cannot be forged from a remote.
	 */
	static resolveOwner(originPart: BasePart): Player | undefined {
		const block = originPart.FindFirstAncestorWhichIsA("Model");
		const ownerId = block?.Parent?.Parent?.GetAttribute("ownerid") as number | undefined;

		return ownerId === undefined ? undefined : Players.GetPlayerByUserId(ownerId);
	}

	/**
	 * Whether this client shows a given owner's projectiles at all. Weapon fire sound rides it too, so a
	 * player not shown someone's shots is not made to listen to them either.
	 */
	static shouldSpawnFor(ownerId: number | undefined): boolean {
		const localPlayer = Players.LocalPlayer;
		if (!localPlayer || ownerId === undefined || ownerId === localPlayer.UserId) return true;

		return WeaponProjectile.playerData?.config.get().replication.enableProjectiles ?? true;
	}

	rawModifiers: ProjectileModifier[] = [];
	originalLifetime: number | undefined;
	modifiedLifetime: number | undefined;
	currentLifetime: number = 0;
	modifiedVelocity: Vector3;

	protected continuousCollision = false;
	protected ignoredRoot?: Instance;
	/** A part of the firing block, and where it was at the last sweep */
	private firer?: { readonly part: BasePart; at: Vector3 };
	/** A surface struck at a shallower angle than this, in degrees from the surface, is glanced off; undefined never */
	protected glanceBelowDegrees?: number;
	private ricochetsLeft: number = ricochetRules.maxRicochets;
	private glancedOff?: BasePart;
	private hasHit = false;
	private lastPosition: Vector3;

	readonly projectilePart: BasePart;
	readonly originalProjectileModel;
	static readonly SHELL_PROJECTILE: BaseWeaponProjectile = CANNON_SHELL;
	static readonly PLASMA_PROJECTILE: BaseWeaponProjectile = PLASMA_BALL;
	static readonly LASER_PROJECTILE: BaseWeaponProjectile = LASER;
	static readonly BULLET_PROJECTILE: BaseWeaponProjectile = BULLET;

	constructor(
		public startPosition: Vector3,
		readonly projectileType: DamageType,
		originalProjectileModel: BaseWeaponProjectile,
		public baseVelocity: Vector3,
		public baseDamage: number,
		readonly baseModifiers: readonly ProjectileModifier[],
		readonly owner: Player,
		lifetime?: number, // seconds
		public color?: Color3,
		platformVelocity: Vector3 = Vector3.zero,
	) {
		const pmodel: BaseWeaponProjectile = originalProjectileModel.Clone();
		const newModel = pmodel.Projectile;
		newModel.Position = startPosition;
		newModel.CanCollide = false;
		newModel.CanTouch = true;
		newModel.Massless = true;
		// newModel.CollisionGroup = "Projectile";
		// newModel.EnableFluidForces = false;
		newModel.AssemblyLinearVelocity = baseVelocity;
		// ELONgate the projectile to avoid clipping
		super(newModel);
		this.projectilePart = newModel;
		this.lastPosition = startPosition;
		this.originalProjectileModel = pmodel;
		this.modifiedVelocity = baseVelocity;
		this.originalLifetime = this.modifiedLifetime = lifetime;
		this.projectilePart.PivotTo(CFrame.lookAlong(this.projectilePart.Position, baseVelocity));
		pmodel.Parent = projectileFolder;

		this.event.subscribe(this.projectilePart.Touched, (part) => {
			// still overlapping the surface it just left
			if (part === this.glancedOff) return;

			const surface = this.glanceBelowDegrees !== undefined ? this.surfaceAlongPath() : undefined;
			if (surface && this.canHit(surface.Instance)) {
				this.tryHit(surface.Instance, surface.Position, surface.Normal);
				return;
			}
			// the body still sliding along the wall it glanced off, touching the next block over
			if (this.glancedOff) return;

			this.tryHit(part, this.projectilePart?.Position ?? part.Position);
		});
		this.onEnable(() => startStepping(this));
		this.onDisable(() => (this.stepping = false));
		this.onDestroy(() => (this.stepping = false));

		this.onDestroy(() => pmodel.Destroy());

		this.enable();
		recalculateEffects(this);

		// Modifier-scaled firing speed along the aim direction, plus the platform's own velocity (full inheritance).
		const speedMag = math.min(
			applyModifiers(baseVelocity.Magnitude, this.allModifiers(), "speedModifier"),
			MAX_PROJECTILE_SPEED,
		);
		const fired = baseVelocity.Magnitude > 0 ? baseVelocity.Unit.mul(speedMag) : Vector3.zero;
		newModel.AssemblyLinearVelocity = fired.add(platformVelocity);
	}

	/** `muzzle` is where the shot leaves it, behind the start position: the first sweep covers the way in between */
	protected setFiringBlock(block: Instance | undefined, muzzle: Vector3) {
		this.lastPosition = muzzle;
		this.ignoredRoot = block;
		const part = block?.IsA("Model") ? block.PrimaryPart : block?.IsA("BasePart") ? block : undefined;
		this.firer = part && { part, at: part.Position };
	}

	/** Whether the shared driver should step this projectile; cleared on disable and destroy */
	stepping = false;
	/** Whether this projectile is in the shared driver's list, which drops it on the next pass once not stepping */
	listed = false;

	step(dt: number) {
		if (this.continuousCollision) {
			this.sweepCollision();
			if (this.isDestroyed()) return;
		}

		const percentage = this.modifiedLifetime === undefined ? 0 : this.currentLifetime / this.modifiedLifetime;
		const reversePercentage = 1 - percentage;
		if (percentage >= 1) return this.destroy();
		this.onTick(dt, percentage, reversePercentage);
	}

	/**
	 * Whether a part is a legitimate target, minus the once-only latch. Split from `tryHit` so a continuous
	 * weapon — a laser re-hits the same part every tick by design — applies the same guards without the latch
	 * that would stop it after one frame.
	 */
	protected canHit(part: BasePart): boolean {
		// The casts already filter these out; this covers the Touched path, which has no filter.
		if (ProjectileHitboxes.isIgnored(part)) return false;
		if (this.ignoredRoot !== undefined && part.IsDescendantOf(this.ignoredRoot)) return false;
		// fixme: intended as a projectile-vs-projectile filter, but the CollisionGroup assignment above is
		// commented out, so this relies on the prefab setting it to "Projectile". If it does not, this filters
		// out every Default-group part.
		if (part.CollisionGroup === this.projectilePart.CollisionGroup) return false;

		return true;
	}

	/** Funnel every collision source (Touched + path sweep) through one guarded entry so a projectile
	 * registers a single hit. */
	private tryHit(part: BasePart, point: Vector3, normal?: Vector3) {
		if (this.hasHit) return;
		if (!this.canHit(part)) return;
		if (normal && this.tryRicochet(part, point, normal)) return;

		this.hasHit = true;
		this.onHit(part, point);
	}

	/**
	 * The first surface along the path since last frame; Touched carries no normal. Not the touched part's own
	 * surface: a ray against that part alone enters it through a face its neighbour covers, like the seam between
	 * two blocks of a wall, which reads as a square hit.
	 */
	private surfaceAlongPath(): RaycastResult | undefined {
		const from = this.lastPosition;
		const reach = this.projectilePart.Position.sub(from).add(
			this.projectilePart.AssemblyLinearVelocity.Unit.mul(this.projectilePart.Size.Magnitude),
		);

		return Workspace.Raycast(from, reach, projectileRaycastParams);
	}

	private tryRicochet(part: BasePart, point: Vector3, normal: Vector3): boolean {
		const critical = this.glanceBelowDegrees;
		if (critical === undefined || this.ricochetsLeft <= 0) return false;

		const velocity = this.projectilePart.AssemblyLinearVelocity;
		if (velocity.Magnitude <= 0) return false;

		const facing = normal.Dot(velocity) < 0 ? normal : normal.mul(-1);
		const strike = math.deg(math.asin(math.clamp(math.abs(velocity.Unit.Dot(facing)), 0, 1)));
		if (strike >= critical) return false;

		const along = velocity.sub(facing.mul(velocity.Dot(facing)));
		if (along.Magnitude <= 0) return false;

		const departure = math.rad(strike * ricochetRules.departureShare);
		const direction = along.Unit.mul(math.cos(departure)).add(facing.mul(math.sin(departure)));
		const outgoing = direction.mul(velocity.Magnitude * ricochetRules.speedKept);
		const position = point.add(facing.mul(ricochetRules.stepOff));

		this.ricochetsLeft--;
		this.glancedOff = part;
		this.lastPosition = position;
		this.projectilePart.PivotTo(CFrame.lookAlong(position, outgoing));
		this.projectilePart.AssemblyLinearVelocity = outgoing;
		return true;
	}

	/** Raycast the segment travelled since last frame so a fast projectile can't skip past thin
	 * geometry between physics steps. */
	private sweepCollision() {
		if (this.hasHit) return;

		const from = this.lastPosition;
		const to = this.projectilePart.Position;
		this.lastPosition = to;

		const firer = this.firer;
		let firerMoved: Vector3 | undefined;
		if (firer) {
			const now = firer.part.Position;
			firerMoved = now.sub(firer.at);
			firer.at = now;
		}

		const delta = to.sub(from);
		if (delta.Magnitude < 0.01) return;

		let result = Workspace.Raycast(from, delta, projectileRaycastParams);
		// The firer moves on during the step into the path it just fired along, so a hit on it is real only if the
		// projectile reached it in the firer's own frame
		if (result && firer && firerMoved && result.Instance.AssemblyRootPart === firer.part.AssemblyRootPart) {
			// fixme: translation only; a turning firer's own parts are still swept in the world frame
			const relativeFrom = from.add(firerMoved);
			result = Workspace.Raycast(relativeFrom, to.sub(relativeFrom), projectileRaycastParams);
		}
		if (result) this.tryHit(result.Instance, result.Position, result.Normal);
	}

	allModifiers(): ProjectileModifier[] {
		return [...this.baseModifiers, ...this.rawModifiers];
	}

	addModifier(...modifiers: ProjectileModifier[]) {
		for (const mod of modifiers) this.rawModifiers.push(mod);
	}

	protected tickDamageScale = 1;
	protected impulseHeat = true;

	onHit(part: BasePart, point: Vector3, destroyOnHit = false): void {
		// Only the firing client deals damage (see `owner`) — the projectile exists on every client.
		if (!part.Anchored && !RunService.IsServer() && Players.LocalPlayer === this.owner) {
			applyDamageToPart(part, this.baseDamage, this.allModifiers(), this.tickDamageScale, this.impulseHeat);
		}
		if (destroyOnHit) this.destroy();
	}

	onTick(dt: number, percentage: number, reversePercentage: number): void {
		if (this.isDestroyed()) return;
		this.currentLifetime += dt;
		/* :thinking:
		this.projectilePart.CFrame = this.projectilePart.CFrame.add(
			this.modifiedVelocity.mul(new Vector3(dt, dt, dt)),
		);*/
	}
}

function recalculateEffects(projectile: WeaponProjectile) {
	if (projectile.originalLifetime !== undefined) {
		projectile.modifiedLifetime = applyModifiers(
			projectile.originalLifetime,
			projectile.allModifiers(),
			"lifetimeModifier",
		);
	}
}

// fixme: damage is composed on the client and the server applies it as sent — no cap, no server-side
// validation. Weapons are the only block family with no ServerBlockLogic (fourteen others validate
// client-originated events in serverBlockLogicRegistry). Pending a design decision; the whole family moves
// together.
function applyDamageToPart(
	part: BasePart,
	baseDamage: number,
	modifiers: readonly ProjectileModifier[],
	tickScale: number,
	impulseHeat: boolean,
) {
	const controller = BlockDamageController.instance;
	if (!controller) return;

	// mirrors the server's targetForPart: anything not in a block stands for itself, so a character limb reaches its
	// own Damageable rather than the whole character
	const target = BlockManager.tryGetBlockModelByPart(part) ?? part;

	controller.applyDamage(target, {
		projectileDamage: applyModifiers(baseDamage, modifiers, "impactDamage"),
		heatDamage: applyModifiers(0, modifiers, "heatDamage") * tickScale,
		impulseHeat,
		explosiveDamage: applyModifiers(0, modifiers, "explosiveDamage") * tickScale,
	});
}

/*
	To fire something, you need:
	1. something to load ammo in
	- magazine
	- accumulator (laser, plasma)
	- gas tank (plasma)
	- rocket battery

	2. something to fire loaded
	3. something to modify fired
	
	kinetic: 
		magazine -> some loader (?) -> barrel -> nozzle -> world -> some sparks in the hit spots
		- different calibers?
	rocket:
		???
	
	bomb:
		built by player -> installed into holder -> released on command

	laser:
		acumulator -> emitter -> some lenses -> focal lens nozzle -> world -> light source until stopped firing

	plasma:
		??? -> emitter (?) -> accelerator magnet (?) -> nozzle -> world -> flash of colored light on hit
		- Strength depends on distance traveled from the emitter 
*/
