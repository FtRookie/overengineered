import { RunService, StarterPlayer } from "@rbxts/services";
import { GameMaterials } from "engine/shared/data/Materials";
import { HostedService } from "engine/shared/di/HostedService";
import { CharacterJoints } from "shared/SharedRagdoll";
import type { GameMaterialId } from "engine/shared/data/Materials";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { Damageable, ServerBlockDamageController } from "server/ServerBlockDamageController";
import type { SharedPlots } from "shared/building/SharedPlots";

// Placeholder flesh profile
const FLESH_MATERIAL = GameMaterials.plastic;
const LIMB_HEALTH = 100;
/** Overkill past this tears the limb off outright rather than leaving it dangling on its socket. */
const DETACH_OVERKILL = LIMB_HEALTH * 5;
/** Roblox's own regen rate, 1% of MaxHealth a second, which the empty Health script below switches off. */
const LIMB_REGEN_PER_SECOND = LIMB_HEALTH * 0.01;
/** Blocks of a dead player's build broken each frame: every one is a remote to every player */
const BREAKS_PER_FRAME = 50;

/** A character limb as a Damageable: damage pipeline treats it exactly like a block. */
class LimbDamageable implements Damageable {
	readonly isLimb = true;

	constructor(
		private readonly limb: BasePart,
		readonly isVital: boolean,
		private readonly ownerUserId: number,
		private readonly damage: ServerBlockDamageController,
	) {}

	// Matches Block for BlockManager API calls
	primaryPart(): BasePart | undefined {
		return this.limb;
	}
	size(): Vector3 {
		return this.limb.Size;
	}
	material(): GameMaterialId {
		return FLESH_MATERIAL;
	}
	ownerId(): number | undefined {
		return this.ownerUserId;
	}
	id(): string | undefined {
		return undefined;
	}
	ignitableParts(): BasePart[] {
		return [this.limb];
	}
	break(): void {
		// Dismember: disable the joint attaching this limb to its parent so it dangles from that joint's
		// BallSocketConstraint (CharacterJoints.socketOf). The "Dismembered" flag keeps
		// RagdollModule.toggleJoints from re-attaching it when the character later ragdolls/recovers.
		const character = this.limb.Parent;
		if (!character?.IsA("Model")) return;

		// Health already carries the overkill as a negative when break runs. A burn-down or an explosive
		// shake-break lands just under zero (or above it), so only a genuinely oversized hit detaches.
		const detach = -(this.damage.getHealth(this.limb) ?? 0) >= DETACH_OVERKILL;

		for (const joint of CharacterJoints.all(character)) {
			if (CharacterJoints.limbOf(joint) !== this.limb) continue;

			joint.SetAttribute("Dismembered", true);
			joint.Enabled = false;

			if (detach) {
				const socket = CharacterJoints.socketOf(character, joint);
				if (socket) socket.Enabled = false;
			}
			return;
		}
	}
	broadcastBroken(): void {
		// Death is driven by the health bridge (it zeroes Humanoid.Health when a vital limb dies).
	}
}

/** Restore **dismembered** limbs to their normal state, does not fix destroyed limbs */
function reattachLimbs(character: Model) {
	for (const joint of CharacterJoints.all(character)) {
		if (joint.GetAttribute("Dismembered") !== true) continue;
		joint.SetAttribute("Dismembered", undefined);
		joint.Enabled = true;

		const socket = CharacterJoints.socketOf(character, joint);
		if (socket) socket.Enabled = true;
	}
}

type MortalEntry = {
	readonly humanoid: Humanoid;
	readonly limbs: readonly {
		readonly part: BasePart;
		readonly vital: boolean;
		readonly joint?: CharacterJoints.LimbJoint;
	}[];
	dead: boolean;
	/** The value last written, since Health reads back as a float and would never equal the sum it was set from */
	health: number;
};

@injectable
export class MortalityController extends HostedService {
	private readonly mortals = new Map<Model, MortalEntry>();

	constructor(
		@inject private readonly damage: ServerBlockDamageController,
		@inject private readonly playerDatabase: PlayerDatabase,
		@inject private readonly plots: SharedPlots,
	) {
		super();

		// an empty Script named Health in StarterCharacterScripts replaces Roblox's default regeneration
		if (!StarterPlayer.StarterCharacterScripts.FindFirstChild("Health")) {
			const health = new Instance("Script");
			health.Name = "Health";
			health.Parent = StarterPlayer.StarterCharacterScripts;
		}

		this.event.subscribe(RunService.PostSimulation, (dt) => this.bridge(dt));
	}

	private isMortal(userId: number): boolean {
		const mortality = this.playerDatabase.get(userId).settings?.character?.mortality ?? false;
		return mortality || this.damage.isPvpEnabled(userId);
	}

	/** Register a player's character to take damage */
	arm(player: Player) {
		const character = player.Character;
		if (!character || this.mortals.has(character)) return;
		if (!this.isMortal(player.UserId)) return;

		const humanoid = character.FindFirstChildOfClass("Humanoid");
		if (!humanoid) return;

		const joints = CharacterJoints.all(character);
		const limbs: { part: BasePart; vital: boolean; joint?: CharacterJoints.LimbJoint }[] = [];
		for (const child of character.GetChildren()) {
			if (!child.IsA("BasePart")) continue;
			const vital = child.Name === "Head" || child === character.PrimaryPart;
			this.damage.registerDamageable(
				child,
				new LimbDamageable(child, vital, player.UserId, this.damage),
				LIMB_HEALTH,
			);
			limbs.push({ part: child, vital, joint: joints.find((joint) => CharacterJoints.limbOf(joint) === child) });
		}
		if (limbs.size() === 0) return;

		humanoid.MaxHealth = limbs.size() * LIMB_HEALTH;
		humanoid.Health = humanoid.MaxHealth;
		const entry: MortalEntry = { humanoid, limbs, dead: false, health: humanoid.Health };
		this.mortals.set(character, entry);
		// a write above 0 after death brings the character back, so a death from outside limb damage, like a smite, would not stick
		humanoid.Died.Once(() => (entry.dead = true));

		player.CharacterRemoving.Once((removing) => {
			if (removing === character) this.forget(character);
		});
	}

	/** Removes a player's mortality from their character */
	disarm(player: Player) {
		const character = player.Character;
		if (!character) return;

		const entry = this.mortals.get(character);
		if (!entry) return;

		reattachLimbs(character);
		for (const { part } of entry.limbs) this.damage.unregister(part);
		this.mortals.delete(character);

		entry.humanoid.Health = entry.humanoid.MaxHealth;
	}

	/** Breaks every block of the build of a player who died in ride mode, if they have that turned on; yields */
	breakBuild(player: Player) {
		if (!(this.playerDatabase.get(player.UserId).settings?.character?.breakOnDeath ?? false)) return;

		const blocks = this.plots.tryGetPlotByOwnerID(player.UserId)?.getBlocks() ?? [];
		blocks.forEach((block, i) => {
			if (i > 0 && i % BREAKS_PER_FRAME === 0) task.wait();
			this.damage.breakBlock(block);
		});
	}

	private forget(character: Model) {
		const entry = this.mortals.get(character);
		if (!entry) return;

		// fixme: deliberate — a burning player stays alight through death/despawn (a burning corpse). To put
		// the fire out on despawn instead, extinguish each limb here first:
		// for (const { part } of entry.limbs) SpreadingFireController.instance?.extinguish(part);
		for (const { part } of entry.limbs) this.damage.unregister(part);
		this.mortals.delete(character);
	}

	/** Reattach dismembered limbs and restore full limb health */
	restore(player: Player) {
		const character = player.Character;
		if (!character) return;

		const entry = this.mortals.get(character);
		if (!entry) {
			// Non-mortal characters take no damage; this is only a parity full-heal.
			const humanoid = character.FindFirstChildOfClass("Humanoid");
			if (humanoid) humanoid.Health = humanoid.MaxHealth;
			return;
		}

		for (const { part } of entry.limbs) this.damage.heal(part);
		reattachLimbs(character);
	}

	private bridge(dt: number) {
		for (const [, entry] of this.mortals) {
			if (entry.dead) continue;

			let sum = 0;
			let vitalDead = false;
			for (const { part, vital, joint } of entry.limbs) {
				// a shake-break can leave a dismembered limb above zero, so only an attached one heals
				if (joint?.GetAttribute("Dismembered") !== true && (this.damage.getHealth(part) ?? 0) > 0) {
					this.damage.heal(part, LIMB_REGEN_PER_SECOND * dt);
				}

				const hp = this.damage.getHealth(part) ?? 0;
				sum += hp;
				if (vital && hp <= 0) vitalDead = true;
			}

			const health = vitalDead ? 0 : sum;
			if (health === entry.health) continue;

			entry.health = health;
			entry.humanoid.Health = health;
		}
	}
}
