import { Players, RunService, Workspace } from "@rbxts/services";
import { GameMaterials, Materials } from "engine/shared/data/Materials";
import { HostedService } from "engine/shared/di/HostedService";
import { ArgsSignal } from "engine/shared/event/Signal";
import { t } from "engine/shared/t";
import { isInBlastCone } from "shared/BlastImpulse";
import { BlockManager } from "shared/building/BlockManager";
import { ImpactDestructionBounds, PlayerConfigDefinition } from "shared/config/PlayerConfig";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { Physics } from "shared/Physics";
import { RemoteEvents } from "shared/RemoteEvents";
import { CustomRemotes } from "shared/Remotes";
import { MalformedRemote } from "shared/remotes/MalformedRemote";
import { TerrainDataInfo } from "shared/TerrainDataInfo";
import { PartUtils } from "shared/utils/PartUtils";
import { TagUtils } from "shared/utils/TagUtils";
import type { BlockDamage } from "engine/shared/BlockDamageController";
import type { GameMaterial, GameMaterialId } from "engine/shared/data/Materials";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { BlastCone } from "shared/BlastImpulse";
import type { SharedPlots } from "shared/building/SharedPlots";
import type { HeatGlowEffect } from "shared/effects/HeatGlowEffect";
import type { SparksEffect } from "shared/effects/SparksEffect";
import type { SweatEffect } from "shared/effects/SweatEffect";

type health = number;

/**
 * Per-block constants, written by initHealth (blocks) or registerDamageable (limbs) and dropped together by forget.
 * Fields are optional because initHealth creates the record before computing the rest, and limbs never get impactFire.
 */
type BlockStats = {
	readonly materialProperties: PhysicalProperties;
	maxHealth?: health;
	minDamageModifier?: number;
	forcedMinDamage?: number;
	nextSparks?: number;
	impactFire?: boolean;
	impactHeatStrength?: number;
	hasHeatGlow?: boolean;
	thermalResilience?: number;
	weaponScale?: number; // times the damage a weapon does; unset, as it is
};

// Fallbacks when the owner's settings can't be read (match PlayerConfigDefinition defaults).
const profiling = RunService.IsStudio();

const cfgImpact = PlayerConfigDefinition.environment.config.physics.impactDestruction;
const DEFAULT_BLOCK_STRENGTH = cfgImpact.blockHealthModifier;
const BLAST_ENERGY_PER_PRESSURE = 8;
const DEFAULT_MIN_DAMAGE_PERCENT = cfgImpact.blockMinimalDamageThreshold;

/** Every spark goes to all players, and a rolling or grinding block touches something nearly every frame */
const Sparks = {
	minShare: 0.1, // of the damage threshold, for an impact to be seen
	interval: 0.2, // seconds between two of one block
} as const;

const damageBatchType = t.array(
	t.strictInterface({
		block: t.anyInstance.orUndefined(),
		damage: t.strictInterface({
			heatDamage: t.number,
			impactDamage: t.number,
			explosiveDamage: t.number,
			impulseHeat: t.boolean,
		}),
	}),
);
// NaN fails both comparisons and inf the upper one; a negative amount would heal past the maximum
const isDamageAmount = (amount: number) => amount >= 0 && amount < math.huge;

// stored settings are whatever the client sent; NaN slips past math.clamp, so it falls back instead
const settingInRange = (value: unknown, bounds: { readonly min: number; readonly max: number }, fallback: number) =>
	typeIs(value, "number") && value === value ? math.clamp(value, bounds.min, bounds.max) : fallback;

/** Health for each point of block strength and of the block's size */
const toughnessOf = (material: GameMaterial) => {
	const { density, elasticity, elasticityWeight } = material.physics;
	return material.strength * density * (1 - elasticity) * elasticityWeight;
};

const testYourLuck = (chance: number): boolean => math.random() < chance;

const defaultThermal = Materials.Properties.Default.thermalProperties!;

/** Heat constants are tuned per-tick at 60 Hz; `elapsed * REFERENCE_FPS` makes them frame-rate independent. */

const Impact = {
	minSpeed: 500, // stud/s
	heatConversion: 0.0005, // multiplied by impact damage as heat
} as const;

/** How tough a material is beside plastic, to this power, is how much tougher it is to a weapon; crashes see all of it */
const weaponToughnessPower = 0.5; // Metal has 17 times the health of plastic, so it lasts 4 times as long

const Fire = {
	dps: 7, // BlockHP/s
	duration: 25, // keep in sync with FireEffect.NATURAL_FADE_SEC
	batch: 25, // # sent per tick
} as const;

const Radiation = {
	heatPerSec: 5, // heat damage
	radius: 6, // studs per unit of sqrt(surface area)
	maxRadius: 24, // studs; one huge block should not sweep the map every tick
	minDistance: 0.5, // studs; floors the near field for very small sources
	emissivity: 0.02, // minimum cooling
	floor: 0.02, // fraction of thermal mass below which heat is dropped and the glow faded
	glowThreshold: 0.12, // visual update is sent when diff passes this value
} as const;

const Conduction = {
	heatPerSec: 10, // heat damage, per welded neighbour
} as const;

const Heat = {
	batch: 60, // # cooled per tick
} as const;

const Ignition = {
	impulseFrames: 300, // heat landing at once: blasts, collisions, projectile hits
	breakFrames: 15, // necessary for impact breaks
	breakHeat: 1, // heat applied at epicenter, drops off with radius
	breakRadius: 4, // specifically for impact breaks
} as const;

const radiationOverlapParams = new OverlapParams();
radiationOverlapParams.CollisionGroup = "Blocks";

/**
 * Compatibility seam for a non-block in the block damage system
 */
export interface Damageable {
	primaryPart(): BasePart | undefined;
	size(): Vector3;
	material(): GameMaterialId;
	ownerId(): number | undefined;
	id(): string | undefined;
	readonly isVital: boolean; // head/torso
	readonly isLimb: boolean; // a player's, which sweats where a block would spark
	ignitableParts(): BasePart[];
	break(queue: BasePart[]): void;
	broadcastBroken(): void;
}

/** Damageable backed by a placed block; every method delegates to the same BlockManager call it replaced. */
class BlockDamageable implements Damageable {
	readonly isVital = false;
	readonly isLimb = false;
	constructor(private readonly block: BlockModel) {}

	primaryPart(): BasePart | undefined {
		return this.block.PrimaryPart;
	}
	size(): Vector3 {
		return BlockManager.manager.scale.get(this.block) ?? Vector3.one;
	}
	material(): GameMaterialId {
		return BlockManager.manager.material.get(this.block);
	}
	ownerId(): number | undefined {
		// block -> Blocks folder -> plot model, which carries the owner id attribute.
		return this.block.Parent?.Parent?.GetAttribute("ownerid") as number | undefined;
	}
	id(): string | undefined {
		return BlockManager.manager.id.get(this.block);
	}
	ignitableParts(): BasePart[] {
		const primary = this.block.PrimaryPart;
		const parts = this.block.GetDescendants().filter((v): v is BasePart => v.IsA("BasePart") && v !== primary);
		// a simple shape is its primary part alone
		return parts.isEmpty() && primary ? [primary] : parts;
	}
	break(queue: BasePart[]): void {
		PartUtils.applyToAllDescendantsOfType("BasePart", this.block, (p) => queue.push(p));
	}
	broadcastBroken(): void {
		CustomRemotes.damageSystem.broken.send("everyone", this.block);
	}
}

/**
 * Server-authoritative block health. Clients send (batched) damage requests; the server owns HP,
 * decides breaks, drives ignition/sparks, and broadcasts breaks back (so clients can react, e.g. TNT
 * chains). HP is initialised lazily on first damage from the owner's physics settings.
 */
@injectable
export class ServerBlockDamageController extends HostedService {
	private readonly damageables = new Map<Instance, Damageable>();
	private readonly stats = new Map<Instance, BlockStats>();
	// kept apart from stats: getHealth() === undefined is how other services ask whether an instance is registered
	private readonly health = new Map<Instance, health>();

	private readonly heat = {
		amount: new Map<Instance, number>(),
		visited: new Map<Instance, number>(), // last visit, so batching can't skew cooling
		order: [] as Instance[], // iteration order for amount
		cursor: 0,
	};
	private readonly airHeat = new Map<Instance, number>(); // heat per second from the air at hypersonic speed
	private readonly lastGlowIntensity = new Map<Instance, number>(); // prevent visual replication overload
	private readonly burning = {
		state: new Map<Instance, { startTime: number; lastTime: number }>(),
		order: [] as Instance[], // iteration order for state
		cursor: 0,
	};
	private breakQueue: BasePart[] = [];
	private suppressBreakHeat = false; // true while scattering break heat (chain guard) and during heatless blasts

	// Valid for one tickBurning: nothing is reparented, moved or given a new owner during it (a burnt-out block only
	// queues its parts, and the tick runs in PreSimulation, before physics steps). `false` caches a miss.
	private readonly burnTick = {
		active: false,
		checked: new Set<Instance>(),
		conducted: new Set<Instance>(),
		blockOfPart: new Map<Instance, BlockModel | false>(),
		positions: new Map<Instance, Vector3 | false>(),
		owners: new Map<Instance, number | false>(),
	};
	private readonly pvpThisRide = new Map<number, boolean>();
	private playMode?: PlayModeController;

	readonly blockBroken = new ArgsSignal<[Instance]>();
	readonly blockBurnedOut = new ArgsSignal<[Instance]>(); // remove Burn tag if didn't get destroyed
	private readonly brokenAt = new Map<Instance, number>();

	constructor(
		@inject private readonly sparksEffect: SparksEffect,
		@inject private readonly sweatEffect: SweatEffect,
		@inject private readonly heatGlowEffect: HeatGlowEffect,
		@inject private readonly blockList: BlockList,
		@inject private readonly playerDatabase: PlayerDatabase,
		@inject private readonly plots: SharedPlots,
		@inject private readonly di: DIContainer,
	) {
		super();

		this.event.subscribe(CustomRemotes.damageSystem.damage.invoked, (player, batch) => {
			// a mismatch is a forged call: the client always sends this exact shape
			if (!t.typeCheck(batch, damageBatchType)) {
				MalformedRemote.kick(player, "block_damage");
				return;
			}

			for (const { block, damage } of batch) {
				// ignore if the block did not replicate, or an amount would break or heal it outright
				if (!block) continue;
				if (!isDamageAmount(damage.heatDamage)) continue;
				if (!isDamageAmount(damage.impactDamage)) continue;
				if (!isDamageAmount(damage.explosiveDamage)) continue;

				// a client only ever reports what happened to its own
				if (!this.isDamageable(block) || this.getOwnerIdOf(block) !== player.UserId) continue;

				this.applyDamage(block, damage, player.UserId);
			}
		});

		this.event.subscribe(RunService.PreSimulation, () => this.tick());
		this.event.subscribe(Players.PlayerRemoving, (player) => this.releasePvp(player.UserId));
	}

	private getDamageableOf(block: Instance): Damageable {
		let damageable = this.damageables.get(block);
		if (!damageable) {
			damageable = new BlockDamageable(block as BlockModel);
			// destroyed already: nothing would ever drop the entry
			if (!block.Parent) return damageable;

			this.damageables.set(block, damageable);
			block.Destroying.Once(() => this.forget(block));
		}

		return damageable;
	}

	private burnBlockOf(part: Instance): BlockModel | undefined {
		let block = this.burnTick.blockOfPart.get(part);
		if (block === undefined) {
			block = BlockManager.tryGetBlockModelByPart(part) ?? false;
			this.burnTick.blockOfPart.set(part, block);
		}

		return block === false ? undefined : block;
	}

	private burnPositionOf(block: Instance): Vector3 | undefined {
		let position = this.burnTick.positions.get(block);
		if (position === undefined) {
			position = this.getDamageableOf(block).primaryPart()?.Position ?? false;
			this.burnTick.positions.set(block, position);
		}

		return position === false ? undefined : position;
	}

	getHealth(instance: Instance): number | undefined {
		return this.health.get(instance);
	}
	/**
	 * When the block was broken, on `os.clock()`; undefined while it is still whole. Broken parts linger as
	 * debris for up to a minute, so existing in the workspace does not mean a block is still alive.
	 */
	getBrokenAt(instance: Instance): number | undefined {
		return this.brokenAt.get(instance);
	}
	getMaxHealth(instance: Instance): number | undefined {
		return this.stats.get(instance)?.maxHealth;
	}

	/**
	 * Restore HP toward maxHealth — full when `amount` is omitted
	 * @remark Broken connections are not repaired.
	 */
	heal(instance: Instance, amount?: number) {
		const max = this.stats.get(instance)?.maxHealth;
		if (max === undefined) return;
		const current = this.health.get(instance) ?? 0;
		if (current >= max) return;
		this.health.set(instance, amount === undefined ? max : math.min(current + amount, max));
	}

	/**
	 * Unlike a block there cannot be a DescendantRemoving hook
	 * The caller owns the lifecycle and must call {@link unregister}.
	 */
	registerDamageable(instance: Instance, damageable: Damageable, health: number) {
		this.damageables.set(instance, damageable);
		this.health.set(instance, health);
		const material = GameMaterials.get(damageable.material());
		const thermal = material.thermal;
		this.stats.set(instance, {
			maxHealth: health,
			materialProperties: GameMaterials.physicalProperties(material),
			minDamageModifier: DEFAULT_MIN_DAMAGE_PERCENT / 100,
			impactHeatStrength: 1,
			hasHeatGlow: false,
			thermalResilience: math.clamp(thermal?.thermalResilience ?? defaultThermal.thermalResilience!, 0, 1),
		});
	}

	unregister(instance: Instance) {
		this.forget(instance);
	}

	/** Resolve a swept part to its damageable target: a block's model, or a registered limb (itself). */
	private getTargetForPart(part: BasePart): Instance | undefined {
		const block = BlockManager.tryGetBlockModelByPart(part);
		if (block) return block;
		return this.damageables.has(part) ? part : undefined;
	}

	getIgnitionChanceOf = (block: Instance): number => {
		const matData = GameMaterials.get(this.getDamageableOf(block).material()).thermal;
		const baseChance = matData?.ignitionChance ?? defaultThermal.ignitionChance!;
		return baseChance * (1 - (matData?.thermalResilience ?? 0));
	};

	private tick() {
		if (profiling) debug.profilebegin("Heat tick");
		this.tickHeat();
		if (profiling) debug.profileend();
		if (profiling) debug.profilebegin("Burn tick");
		this.tickBurning();
		if (profiling) debug.profileend();

		if (this.breakQueue.size() > 0) {
			// Server-originated ImpactBreak reuses the existing break + replicate path.
			RemoteEvents.ImpactBreak.send(this.breakQueue);
			this.breakQueue = [];
		}
	}

	/** Accumulate heat, enrolling the block in the cooling rotation the first time it is heated. */
	private addHeat(block: Instance, amount: number) {
		const current = this.heat.amount.get(block);
		if (current === undefined) {
			this.heat.visited.set(block, time());
			this.heat.order.push(block);
		}

		this.heat.amount.set(block, (current ?? 0) + amount);
	}

	/** Heats a block without damaging it, by `perSquareStud` of its surface a second until set to 0 */
	setAirHeat(block: BlockModel, perSquareStud: number) {
		if (perSquareStud <= 0 || this.burning.state.has(block) || !block.IsDescendantOf(Workspace)) {
			this.airHeat.delete(block);
			return;
		}
		if (!this.stats.has(block) && this.initHealth(block) === undefined) return;

		this.airHeat.set(block, perSquareStud * this.getSurfaceArea(block));
		if (!this.heat.amount.has(block)) this.addHeat(block, 1e-6);
	}

	/** Makes a block that is not heated itself glow, from 0 to 1, whatever its material. `overlay` as {@link HeatGlowEffect} has it */
	setGlow(block: BlockModel, intensity: number, overlay?: boolean) {
		const last = this.lastGlowIntensity.get(block) ?? 0;
		if (intensity === last || (intensity > 0 && math.abs(intensity - last) < Radiation.glowThreshold)) return;

		const pp = block.PrimaryPart;
		if (!pp || !block.Parent) return;
		if (intensity > 0) {
			this.getDamageableOf(block); // connects forget to the block's Destroying
			this.lastGlowIntensity.set(block, intensity);
		} else {
			this.lastGlowIntensity.delete(block);
		}
		// a gun on an anchored build glows too
		const ownerId = this.getOwnerIdOf(block);
		const owner = ownerId === undefined ? undefined : Players.GetPlayerByUserId(ownerId);
		this.heatGlowEffect.sendOf(owner, { block, intensity, fadeTime: 1, anyMaterial: true, overlay });
	}

	/** Drop a block from the cooling rotation. */
	private clearHeat(block: Instance) {
		if (!this.heat.amount.delete(block)) return;

		this.heat.visited.delete(block);
		const index = this.heat.order.indexOf(block);
		if (index >= 0) this.removeHeatAt(index);
	}

	private removeHeatAt(index: number) {
		const order = this.heat.order;
		const last = order.size() - 1;
		order[index] = order[last];
		order.pop();
	}

	/** Cool a batch of heated blocks. Each one integrates over its own elapsed time, so the rate a block
	 * cools at is the same whether ten blocks are hot or a thousand. */
	private tickHeat() {
		const heat = this.heat;
		const total = heat.order.size();
		if (total === 0) return;

		const now = time();
		const batch = math.min(Heat.batch, total);
		for (let processed = 0; processed < batch; processed++) {
			if (heat.cursor >= heat.order.size()) heat.cursor = 0;
			const block = heat.order[heat.cursor];

			if (this.coolBlock(block, now)) {
				heat.amount.delete(block);
				heat.visited.delete(block);
				this.removeHeatAt(heat.cursor);
			} else {
				heat.cursor++;
			}
		}
	}

	/** Cool one block over the time since it was last visited. Returns true when it should leave the
	 * rotation: cooled out, ignited, or no longer tracked. */
	private coolBlock(block: Instance, now: number): boolean {
		const heat = this.heat.amount.get(block);
		const properties = this.stats.get(block)?.materialProperties;
		// Nothing left to drive a fade from, so restore instantly rather than orphan the client's glow.
		if (heat === undefined || heat <= 0 || !properties) {
			this.fadeGlow(block, 0);
			return true;
		}

		const frames = (now - (this.heat.visited.get(block) ?? now)) * GameDefinitions.REFERENCE_FPS;
		this.heat.visited.set(block, now);

		const matData = GameMaterials.get(this.getDamageableOf(block).material()).thermal;
		const conductivity = matData?.conductivity ?? defaultThermal.conductivity!;
		const mass = this.getThermalMass(block, properties);
		const coolCoeff = this.getCoolingRate(block, conductivity, mass);
		// Newton's Law: rate ∝ current heat — hotter blocks cool faster toward ambient (20°C). Compounded so
		// batching cannot change the total; clamped because a tiny block's coefficient can exceed 1.
		const kept = math.max(1 - coolCoeff, 0) ** frames;
		const airHeat = this.airHeat.get(block);
		// what the air gives evens out with the cooling at this much
		const settled = airHeat === undefined ? 0 : airHeat / GameDefinitions.REFERENCE_FPS / coolCoeff;
		const newHeat = settled + (heat - settled) * kept;

		// Relative to mass, so a block retires once its glow is imperceptible rather than at an absolute
		// heat that means a different brightness for every material and size.
		if (airHeat === undefined && newHeat <= mass * Radiation.floor) {
			this.fadeGlow(block, coolCoeff > 0 ? 1 / (coolCoeff * GameDefinitions.REFERENCE_FPS) : 0);
			return true;
		}

		// Ignite once heat exceeds thermal mass.
		if (newHeat >= mass && !this.isSubmerged(block)) {
			const ignitionChance = this.getIgnitionChanceOf(block);
			// Compound the per-frame chance over elapsed frames so a lag spike can't push it past certainty.
			if (testYourLuck(1 - (1 - ignitionChance) ** frames)) {
				this.fadeGlow(block);
				if (!this.burning.state.has(block)) {
					RemoteEvents.Burn.send(this.getDamageableOf(block).ignitableParts());
				}
				return true;
			}
		}

		this.heat.amount.set(block, newHeat);
		this.updateGlow(block);
		return false;
	}

	/** A block caught fire — start draining its HP. Called by SpreadingFireController. */
	markBurning(block: Instance) {
		if (this.burning.state.has(block)) return;
		// a part broken off its block has no health to burn down, the same refusal applyDamage makes
		if (!this.damageables.has(block) && !BlockManager.isBlockModel(block)) return;
		const now = time();
		this.burning.state.set(block, { startTime: now, lastTime: now });
		this.burning.order.push(block);
	}

	/** Stop a block burning (extinguished, destroyed, or gone). */
	unmarkBurning(block: Instance) {
		if (!this.burning.state.delete(block)) return;
		const index = this.burning.order.indexOf(block);
		if (index >= 0) this.removeBurningAt(index);
	}

	private removeBurningAt(index: number) {
		const order = this.burning.order;
		const last = order.size() - 1;
		order[index] = order[last];
		order.pop();
	}

	/** Drain HP from a batch of burning blocks. Damage scales by each block's elapsed time, so the
	 * per-block burn rate is constant no matter how big the fire is. */
	private tickBurning() {
		const burning = this.burning;
		const total = burning.order.size();
		if (total === 0) return;

		const burnTick = this.burnTick;
		if (burnTick.active) return;
		burnTick.blockOfPart.clear();
		burnTick.positions.clear();
		burnTick.owners.clear();
		burnTick.active = true;

		try {
			const now = time();
			const batch = math.min(Fire.batch, total);
			for (let processed = 0; processed < batch; processed++) {
				if (burning.cursor >= burning.order.size()) burning.cursor = 0;
				const block = burning.order[burning.cursor];

				if (this.burnBlock(block, now)) {
					burning.state.delete(block);
					this.removeBurningAt(burning.cursor);
					this.blockBurnedOut.Fire(block);
				} else {
					burning.cursor++;
				}
			}
		} finally {
			burnTick.active = false;
		}
	}

	/** Apply one block's accumulated fire damage. Returns true when it should stop burning. */
	private burnBlock(block: Instance, now: number): boolean {
		const state = this.burning.state.get(block);
		if (!state || !block.IsDescendantOf(Workspace)) return true;
		if (this.isSubmerged(block)) return true;
		if (now - state.startTime >= Fire.duration) return true;

		const elapsed = now - state.lastTime;
		state.lastTime = now;

		// Warm nearby blocks toward their own ignition threshold (radiative spread).
		if (profiling) debug.profilebegin("Burn radiate");
		this.radiateHeat(block, elapsed);
		if (profiling) debug.profileend();
		if (profiling) debug.profilebegin("Burn conduct");
		this.conductHeat(block, elapsed);
		if (profiling) debug.profileend();

		const hp = this.health.get(block) ?? this.initHealth(block);
		if (hp === undefined || hp <= 0) return true;

		const newHp = hp - Fire.dps * elapsed;
		this.health.set(block, newHp);
		if (newHp <= 0) {
			this.getDamageableOf(block).broadcastBroken();
			this.forceBreakBlock(block);
			return true;
		}
		return false;
	}

	/** Heat nearby non-burning blocks toward ignition; `elapsed`-scaled so batching doesn't skew the total. */
	private radiateHeat(source: Instance, elapsed: number) {
		const pp = this.getDamageableOf(source).primaryPart();
		if (!pp) return;
		const origin = pp.Position;
		// Volume, matching the volume-based ignition threshold, is what keeps chain propensity equal at every
		// block size; density is left out so a dense material is harder to chain rather than a better emitter.
		const emission = this.getVolume(source);

		// Reach scales with the source, or a fixed radius puts far more neighbours in a small block's range
		// than a standard one's — which is what let dense sheets chain.
		const extent = math.sqrt(this.getSurfaceArea(source));
		const sourceOwnerId = this.getOwnerIdOf(source);
		const radius = math.min(Radiation.radius * extent, Radiation.maxRadius);
		const nearField = math.max(extent, Radiation.minDistance);

		const checked = this.burnTick.checked;
		checked.clear();
		checked.add(source); // never radiate back into the block that is burning

		for (const part of Workspace.GetPartBoundsInRadius(origin, radius, radiationOverlapParams)) {
			const block = this.burnBlockOf(part);
			if (!block || checked.has(block)) continue;
			checked.add(block);
			// Already on fire — it's draining HP, not waiting to ignite.
			if (this.burning.state.has(block)) continue;

			const pos = this.burnPositionOf(block);
			if (!pos) continue;

			const distance = origin.sub(pos).Magnitude;
			if (distance > radius) continue;

			// Inverse-square, normalised to 1 at the emitting surface so it cannot diverge close in.
			const spread = math.max(distance, nearField);
			const falloff = (nearField * nearField) / (spread * spread);
			this.applyDamage(block, { heatDamage: Radiation.heatPerSec * elapsed * falloff * emission }, sourceOwnerId);
		}
	}

	/**
	 * Carry heat into welded neighbours, which is what makes a fire climb a structure rather than fill a
	 * sphere. Joints are read live rather than resolved once at ignition: a block that burns through severs
	 * its own through the break queue, and impact damage breaks them independently.
	 */
	private conductHeat(source: Instance, elapsed: number) {
		if (!BlockManager.isBlockModel(source)) return;

		// Volume, as in radiateHeat: the ignition threshold is volume × density, so the two cancel through a
		// uniform structure and chain propensity stays equal at every block size.
		const emission = this.getVolume(source);
		const sourceOwnerId = this.getOwnerIdOf(source);

		const conducted = this.burnTick.conducted;
		conducted.clear();
		conducted.add(source);

		for (const part of source.GetChildren()) {
			if (!part.IsA("BasePart")) continue;

			for (const joint of part.GetJoints()) {
				// AutoWeld is the only name PlotWelder gives a block-to-block weld; anything else on a block
				// part joins it to its own colbox or assembly. Disabled ones are player-severed connections.
				if (joint.Name !== "AutoWeld" || !joint.IsA("WeldConstraint") || !joint.Enabled) continue;

				const other = joint.Part0 === part ? joint.Part1 : joint.Part0;
				if (!other) continue;

				const block = this.burnBlockOf(other);
				if (!block || conducted.has(block)) continue;
				conducted.add(block);
				if (this.burning.state.has(block)) continue;

				this.applyDamage(block, { heatDamage: Conduction.heatPerSec * elapsed * emission }, sourceOwnerId);
			}
		}
	}

	private getSurfaceArea(block: Instance): number {
		const scale = this.getDamageableOf(block).size();
		return (scale.X * scale.Y + scale.Y * scale.Z + scale.Z * scale.X) / 3;
	}

	private getVolume(block: Instance): number {
		const scale = this.getDamageableOf(block).size();
		return scale.X * scale.Y * scale.Z;
	}

	/** Volume × density; bigger/denser blocks need more heat to glow / ignite. */
	private getThermalMass(block: Instance, properties: PhysicalProperties): number {
		return this.getVolume(block) * properties.Density;
	}

	/** Newton cooling coefficient (heat fraction lost per reference frame). Convection scales with air pressure; radiation provides a floor in vacuum. Divided by thermalMass so larger blocks cool slower (temperature drives loss, not raw heat). */
	private getCoolingRate(block: Instance, conductivity: number, thermalMass: number): number {
		const surfaceArea = this.getSurfaceArea(block);
		const height = Physics.LocalHeight.fromGlobal(
			this.getDamageableOf(block).primaryPart()?.Position.Y ?? GameDefinitions.HEIGHT_OFFSET,
		);
		const pressureFactor = Physics.GetAirDensityModifierOnHeight(height);
		return (surfaceArea * (conductivity * pressureFactor + Radiation.emissivity)) / thermalMass;
	}

	/** Send glow intensity on a Radiation.glowThreshold change (the client interpolates), but always saturate to full at the ignition threshold. */
	private updateGlow(block: Instance) {
		if (!this.stats.get(block)?.hasHeatGlow) return;
		const pp = this.getDamageableOf(block).primaryPart();
		const properties = this.stats.get(block)?.materialProperties;
		if (!pp || !properties) return;

		// getThermalMass is the ignition threshold, so intensity hits 1 exactly when the block can ignite.
		const intensity = math.clamp((this.heat.amount.get(block) ?? 0) / this.getThermalMass(block, properties), 0, 1);
		const last = this.lastGlowIntensity.get(block) ?? 0;
		if (intensity === last) return;
		// Throttle intermediate steps, but never let the gate swallow the final jump to full glow.
		if (intensity < 1 && math.abs(intensity - last) < Radiation.glowThreshold) return;

		this.lastGlowIntensity.set(block, intensity);
		// hasHeatGlow gates this above and is only ever set for blocks, so the target here is always a block.
		this.heatGlowEffect.send(pp, { block: block as BlockModel, intensity });
	}

	/** Fade the glow back to the original colour over `fadeTime` seconds; omit it to char the block instead. */
	private fadeGlow(block: Instance, fadeTime?: number) {
		this.lastGlowIntensity.delete(block);
		if (!this.stats.get(block)?.hasHeatGlow) return;
		const pp = this.getDamageableOf(block).primaryPart();
		if (pp) this.heatGlowEffect.send(pp, { block: block as BlockModel, intensity: 0, fadeTime });
	}

	private getOwnerIdOf(block: Instance): number | undefined {
		if (!this.burnTick.active) return this.getDamageableOf(block).ownerId();

		let ownerId = this.burnTick.owners.get(block);
		if (ownerId === undefined) {
			ownerId = this.getDamageableOf(block).ownerId() ?? false;
			this.burnTick.owners.set(block, ownerId);
		}

		return ownerId === false ? undefined : ownerId;
	}

	private getOwnerSettings(block: Instance): PlayerConfig | undefined {
		const ownerId = this.getOwnerIdOf(block);
		if (ownerId === undefined) return undefined;
		return this.playerDatabase.get(ownerId).settings as PlayerConfig | undefined;
	}

	/** Fixed for the ride, so a mid-ride change, GUI or forged remote, waits for the next one. */
	snapshotPvp(userId: number) {
		const settings = this.playerDatabase.get(userId).settings; // before isDataLoaded: get() marks an unloaded row
		this.pvpThisRide.set(userId, this.playerDatabase.isDataLoaded(userId) && (settings?.replication?.pvp ?? true));
	}

	releasePvp(userId: number) {
		this.pvpThisRide.delete(userId);
	}

	/** PvP as it stood when the player last entered ride mode; off outside ride mode. */
	isPvpEnabled(userId: number): boolean {
		return this.pvpThisRide.get(userId) ?? false;
	}

	mayHarm(attackerId: number, ownerId: number): boolean {
		if (attackerId === ownerId) return true;

		const attacker = Players.GetPlayerByUserId(attackerId);
		if (attacker && this.plots.tryGetPlotByOwnerID(ownerId)?.isBlacklisted(attacker)) return false;
		const owner = Players.GetPlayerByUserId(ownerId);
		if (owner && this.plots.tryGetPlotByOwnerID(attackerId)?.isBlacklisted(owner)) return false;

		return this.isPvpEnabled(attackerId) && this.isPvpEnabled(ownerId);
	}

	/** Owner must be in ride mode; another player's block additionally needs {@link mayHarm}. Unowned = bypass. */
	private canDamage(block: Instance, attackerId: number | undefined): boolean {
		const ownerId = this.getOwnerIdOf(block);
		if (ownerId === undefined) return true;

		// Resolved late: PlayModeController reaches back here through RideMode -> MortalityController, so
		// injecting it would close a cycle. Unresolvable means we cannot tell, and damage is allowed.
		this.playMode ??= this.di.tryResolve<PlayModeController>();
		if (this.playMode && this.playMode.getPlayerModeById(ownerId) !== "ride") return false;

		if (attackerId === undefined) return true;
		return this.mayHarm(attackerId, ownerId);
	}

	private initHealth(block: Instance): number | undefined {
		const pp = this.getDamageableOf(block).primaryPart();
		if (!pp) return undefined;

		const impact = this.getOwnerSettings(block)?.environment?.physics?.impactDestruction;
		const blockStrength = settingInRange(
			impact?.blockHealthModifier,
			ImpactDestructionBounds.blockHealthModifier,
			DEFAULT_BLOCK_STRENGTH,
		);
		const minDamageModifier =
			settingInRange(
				impact?.blockMinimalDamageThreshold,
				ImpactDestructionBounds.blockMinimalDamageThreshold,
				DEFAULT_MIN_DAMAGE_PERCENT,
			) / 100;

		const material = GameMaterials.get(this.getDamageableOf(block).material());
		const properties = GameMaterials.physicalProperties(material);
		const toughness = toughnessOf(material);
		const beside = toughness / toughnessOf(GameMaterials.get(GameMaterials.plastic));
		const stats: BlockStats = {
			materialProperties: properties,
			weaponScale: beside ** (1 - weaponToughnessPower),
		};
		this.stats.set(block, stats);

		// Smallest axis (floored at 0.7) so giant sheets aren't absurdly tough nor tiny parts fragile.
		const sizeModifier = math.max(pp.Size.findMin(), 0.7);

		let blockHealth = blockStrength * toughness * sizeModifier;

		if (pp.HasTag(TagUtils.allTags.IMPACT_STRONG)) blockHealth *= 2;

		const blockID = this.getDamageableOf(block).id();
		const physicsConfig = blockID !== undefined ? this.blockList.blocks[blockID]?.physics : undefined;
		if (physicsConfig?.impactDamageStrength !== undefined) {
			blockHealth *= physicsConfig.impactDamageStrength;
		} else {
			const randomHealthPercentMultiplier = 0.15;
			blockHealth *= 1 + (math.random(0, 100) / 100) * randomHealthPercentMultiplier * minDamageModifier;
		}

		this.health.set(block, blockHealth);
		stats.maxHealth = blockHealth;
		stats.minDamageModifier = minDamageModifier;
		stats.forcedMinDamage = blockHealth * (physicsConfig?.forcedDamageThreshold ?? 0);
		const impactFire = this.getOwnerSettings(block)?.environment?.physics?.impactFire !== false;
		stats.impactFire = impactFire;
		stats.impactHeatStrength = impactFire ? (physicsConfig?.impactHeatStrength ?? 1) : 0;
		const thermal = material.thermal;
		stats.hasHeatGlow = thermal?.heatGlow ?? defaultThermal.heatGlow!;
		stats.thermalResilience = math.clamp(thermal?.thermalResilience ?? defaultThermal.thermalResilience!, 0, 1);
		return blockHealth;
	}

	private forget(block: Instance) {
		this.health.delete(block);
		this.stats.delete(block);
		this.clearHeat(block);
		this.lastGlowIntensity.delete(block);
		this.airHeat.delete(block);
		this.damageables.delete(block);
		this.brokenAt.delete(block);
		this.unmarkBurning(block);
	}

	private isSubmerged(block: Instance): boolean {
		const pp = this.getDamageableOf(block).primaryPart();
		return pp !== undefined && pp.Position.Y <= TerrainDataInfo.waterLevel;
	}

	/**
	 * Ignite from heat that lands in one go
	 * It cools back under the threshold within a few frames, too fast to wait on the per-frame roll,
	 * so it takes a single roll weighted by `exposureFrames` instead.
	 */
	private igniteIfOverThreshold(block: Instance, exposureFrames: number) {
		if (this.isSubmerged(block)) return;
		if (this.burning.state.has(block)) return;
		const chance = this.getIgnitionChanceOf(block);
		if (chance <= 0) return;
		const properties = this.stats.get(block)?.materialProperties;
		const heat = this.heat.amount.get(block);
		if (!properties || heat === undefined) return;
		if (heat < this.getThermalMass(block, properties)) return;
		if (!testYourLuck(1 - (1 - chance) ** exposureFrames)) return;

		this.clearHeat(block);
		this.fadeGlow(block);
		RemoteEvents.Burn.send(this.getDamageableOf(block).ignitableParts());
	}

	/** Sets a block of a player in ride mode on fire, whatever heat it has */
	ignite(block: BlockModel) {
		if (!block.IsDescendantOf(Workspace) || !this.canDamage(block, undefined) || this.isSubmerged(block)) return;

		RemoteEvents.Burn.send(this.getDamageableOf(block).ignitableParts());
	}

	/** Breaks a block of a player in ride mode whatever health it has left, without heating what is round it */
	breakBlock(block: BlockModel) {
		if (!block.IsDescendantOf(Workspace) || !this.canDamage(block, undefined)) return;

		const health = this.health.get(block) ?? this.initHealth(block);
		if (health === undefined || health <= 0) return;

		this.health.set(block, 0);
		this.getDamageableOf(block).broadcastBroken();
		const prevSuppress = this.suppressBreakHeat;
		this.suppressBreakHeat = true;
		this.forceBreakBlock(block);
		this.suppressBreakHeat = prevSuppress;
	}

	private forceBreakBlock(block: Instance) {
		if ((this.health.get(block) ?? 0) <= 0) {
			this.brokenAt.set(block, os.clock());
			this.blockBroken.Fire(block);
		}

		if (!this.suppressBreakHeat) {
			const pp = this.getDamageableOf(block).primaryPart();
			if (pp) {
				this.suppressBreakHeat = true;
				this.applyRadialDamage(
					pp.Position,
					Ignition.breakRadius,
					0,
					Ignition.breakHeat,
					this.getOwnerIdOf(block),
					Ignition.breakFrames,
				);
				this.suppressBreakHeat = false;
			}
		}

		this.getDamageableOf(block).break(this.breakQueue);
	}

	/** For what the player's own shot did, as worked out by {@link ServerWeapons} */
	applyWeaponDamage(player: Player, target: Instance, damage: BlockDamage) {
		if (!this.isDamageable(target) || !this.canDamage(target, player.UserId)) return;

		if (!this.health.has(target)) this.initHealth(target);
		const scale = this.stats.get(target)?.weaponScale ?? 1;
		const { projectileDamage = 0, heatDamage = 0 } = damage;
		// what is added for a tough material only hurts it: as heat it would set metal alight that much sooner
		const added = heatDamage * math.max(scale - 1, 0);
		this.applyDamage(target, { ...damage, projectileDamage: projectileDamage * scale + added }, player.UserId);
	}

	/** applyDamage's checks, early: getOwnerIdOf registers whatever it is handed */
	private isDamageable(block: Instance): boolean {
		return block.IsDescendantOf(Workspace) && (this.damageables.has(block) || BlockManager.isBlockModel(block));
	}

	applyDamage(block: Instance, damage: BlockDamage, attackerId?: number) {
		if (!block || !block.IsDescendantOf(Workspace)) return;
		// Anything unregistered that is not a real block model is refused rather than improvised into one:
		// damageableOf would hand a character Model a BlockDamageable whose ownerId reads nothing, and an
		// undefined owner takes the canDamage bypass.
		if (!this.damageables.has(block) && !BlockManager.isBlockModel(block)) return;
		if (!this.canDamage(block, attackerId)) return;

		const { explosiveDamage = 0, projectileDamage = 0 } = damage;
		let { heatDamage = 0, impactDamage = 0 } = damage;

		// Lazy init on first damage using the owner's settings.
		let currentHealth = this.health.get(block);
		if (currentHealth === undefined) currentHealth = this.initHealth(block);
		if (currentHealth === undefined || currentHealth <= 0) return;

		let stats = this.stats.get(block);
		heatDamage *= 1 - (stats?.thermalResilience ?? 0);

		const damageable = this.getDamageableOf(block);
		const pp = damageable.primaryPart();
		if (!pp) return;

		// an impact under the threshold only throws sparks
		const threshold = math.max(currentHealth * (stats?.minDamageModifier ?? 0.05), stats?.forcedMinDamage ?? 0);
		if (impactDamage < threshold) {
			const now = time();
			if (stats && impactDamage >= threshold * Sparks.minShare && now >= (stats.nextSparks ?? 0)) {
				stats.nextSparks = now + Sparks.interval;
				(damageable.isLimb ? this.sweatEffect : this.sparksEffect).send(pp, { part: pp });
			}
			impactDamage = 0;
		}
		const crashDamage = impactDamage; // a round heats what it hits by its heatDamage alone
		impactDamage += projectileDamage;

		stats = this.stats.get(block); // re-read: the sparks send above runs other code
		const properties = stats?.materialProperties;
		const converted = crashDamage * Impact.heatConversion;
		const heatStrength = stats?.impactHeatStrength ?? 1;
		const impactHeat =
			crashDamage >= Impact.minSpeed && properties
				? (converted / math.max(0.5, properties.Density / 3.5)) * heatStrength
				: 0;

		const newHealth = currentHealth - (heatDamage + impactDamage + explosiveDamage);
		this.health.set(block, newHealth);

		const totalHeat = heatDamage + impactHeat;
		if (totalHeat > 0) {
			this.addHeat(block, totalHeat);
			this.updateGlow(block);
		}

		if (impactHeat > 0 || (damage.impulseHeat === true && heatDamage > 0)) {
			this.igniteIfOverThreshold(block, Ignition.impulseFrames);
		}

		if (newHealth <= 0) {
			this.getDamageableOf(block).broadcastBroken();
			const prevSuppress = this.suppressBreakHeat;
			if (impactDamage > 0 && this.stats.get(block)?.impactFire === false) this.suppressBreakHeat = true;
			this.forceBreakBlock(block);
			this.suppressBreakHeat = prevSuppress;
			return;
		}

		if (explosiveDamage > 0) {
			const shakeChance = math.min(explosiveDamage / currentHealth, 1) * 0.5;
			if (testYourLuck(shakeChance)) this.forceBreakBlock(block);
		}
	}

	/**
	 * Applies `explosive` damage with quadratic dropoff
	 * Optional `heat` with linear dropoff
	 */
	applyRadialDamage(
		epicenter: Vector3,
		radius: number,
		pressure: number,
		flammableHeat = 0,
		attackerId?: number,
		exposureFrames: number = Ignition.impulseFrames,
		// Blocks the caller saw in the blast that this query may not, because a client-owned block's replicated
		// position lags. Damage is still computed here, and distance is clamped to the radius, so one of these
		// can never take more than a block sitting at the very edge.
		claimed?: readonly { readonly block: Instance; readonly distance: number }[],
		// Epicenter failed plausibility: the sender stays authoritative over its own things and loses the rest.
		selfOnly = false,
		// Nearer targets soak up the blast before farther ones: one energy budget, spent nearest first by what each
		// target's HP actually loses, and everything past a target gets only what is left. By distance alone, so a
		// target shields everything farther out on any side, not only what is behind it. The budget is pressure
		// times this; undefined leaves every target its full share.
		shieldBudgetScale?: number,
		// a shaped charge: only what lies inside it is hit. A claimed block was already filtered by the sender
		cone?: BlastCone,
	) {
		if (radius <= 0) return;

		const checked = new Set<Instance>();
		const targets: Array<{ block: Instance; distance: number }> = [];

		// A caller supplying `claimed` owns the hit list outright and the query below is skipped: on a moving
		// machine the server's copies sit far enough behind that a sphere at the sender's epicenter finds
		// nothing of it at all. The count is still taken for the log, since that gap is what justifies this.
		if (!claimed) {
			for (const part of Workspace.GetPartBoundsInRadius(epicenter, radius)) {
				const block = this.getTargetForPart(part);
				if (!block || checked.has(block)) continue;
				checked.add(block);

				const pos = this.getDamageableOf(block).primaryPart()?.Position;
				if (!pos) continue;

				const offset = pos.sub(epicenter);
				const distance = offset.Magnitude;
				if (distance > radius) continue;
				if (!isInBlastCone(cone, offset)) continue;
				targets.push({ block, distance });
			}
		} else {
			// The claim owns the block list — it is measured against live positions the server lacks — but it
			// is blocks-only by construction, so characters would be immune to claimed blasts. Registered limbs
			// are swept here instead: the server's view of a character is as good as anyone's.
			const counted = new Set<Instance>();
			for (const part of Workspace.GetPartBoundsInRadius(epicenter, radius)) {
				const target = this.getTargetForPart(part);
				if (!target || counted.has(target)) continue;
				counted.add(target);

				if (BlockManager.isBlockModel(target)) continue;

				const pos = this.getDamageableOf(target).primaryPart()?.Position;
				if (!pos) continue;
				const offset = pos.sub(epicenter);
				const distance = offset.Magnitude;
				if (distance > radius) continue;
				if (!isInBlastCone(cone, offset)) continue;

				checked.add(target);
				targets.push({ block: target, distance });
			}
		}

		for (const { block, distance } of claimed ?? []) {
			if (checked.has(block)) continue;
			// same admissibility applyDamage enforces, applied early so an unknown instance never reaches it
			if (!this.damageables.has(block) && !BlockManager.isBlockModel(block)) continue;
			checked.add(block);

			// The caller's own measurement, because it is the only one taken against live positions. Bounded
			// below the radius so a claim can never be worth more than a block standing right at the centre.
			targets.push({ block, distance: math.clamp(distance, 0, radius) });
		}

		// A blast that carries no heat must not create any through its kills either — a non-flammable TNT
		// would otherwise heat the surroundings of every block it breaks via the break scatter. Restored
		// rather than cleared: the scatter itself runs through here with the flag already held.
		const prevSuppress = this.suppressBreakHeat;
		if (flammableHeat <= 0) this.suppressBreakHeat = true;

		const shielded = shieldBudgetScale !== undefined;
		const budget = pressure * BLAST_ENERGY_PER_PRESSURE * (shieldBudgetScale ?? 1);
		let energy = budget;
		if (shielded) targets.sort((a, b) => a.distance < b.distance);

		for (const { block, distance } of targets) {
			if (selfOnly && this.getDamageableOf(block).ownerId() !== attackerId) continue;
			if (shielded && energy <= 0) break;

			const falloff = 1 - distance / radius;
			// the share of the blast that reaches this target past what nearer targets absorbed
			const reaching = shielded && budget > 0 ? energy / budget : 1;
			const explosiveDamage = pressure * falloff * falloff * reaching;
			const hpBefore = shielded ? (this.health.get(block) ?? this.initHealth(block) ?? 0) : 0;
			this.applyDamage(
				block,
				{
					explosiveDamage,
					heatDamage: flammableHeat * falloff * reaching,
				},
				attackerId,
			);

			// measured rather than estimated: applyDamage scales and refuses damage, and a broken block gave all it had
			if (shielded) energy -= math.max(0, hpBefore - math.max(0, this.health.get(block) ?? 0));

			if (flammableHeat > 0) this.igniteIfOverThreshold(block, exposureFrames);
		}

		this.suppressBreakHeat = prevSuppress;
	}
}
