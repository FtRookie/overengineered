import { RunService } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { ArgsSignal } from "engine/shared/event/Signal";
import { BlastImpulse } from "shared/BlastImpulse";
import { CustomRemotes } from "shared/Remotes";

/* 
                0   0
                |   |
            ____|___|____
         0  |~ ~ ~ ~ ~ ~|   0
         |  |           |   |
      ___|__|___________|___|__
      |/\/\/\/\/\/\/\/\/\/\/\/|
  0   |       H a p p y       |   0
  |   |/\/\/\/\/\/\/\/\/\/\/\/|   |
 _|___|_______________________|___|__
|/\/\/\/\/\/\/\/\/\/\/\/\/\/\/\/\/\/|
|                                   |
|      B i r t h d a y @i3ym !      |
| ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ |
|___________________________________|

18.11.2025
- @samlovebutter
*/

export type BlockDamage = Partial<{
	heatDamage: number;
	// A collision; one under the block's damage threshold does nothing
	impactDamage: number;
	// What a projectile's hit does, whatever the threshold
	projectileDamage: number;
	explosiveDamage: number;
	impulseHeat: boolean;
}>;

/** What a client may ask for, for its own blocks and character. A projectile's hit goes by {@link WeaponHit} */
export type ClientBlockDamage = Omit<BlockDamage, "projectileDamage">;

export type WeaponHit = {
	// The muzzle of the player's own build it was fired from
	readonly originPart: BasePart;
	readonly target: Instance;
	// How long the projectile flew, or how long a beam burned the target
	readonly seconds: number;
};

/** Handles Client side damage requests
 *
 * Damage is accumulated per block and flushed once per frame
 * @client
 */
@injectable
export class BlockDamageController extends HostedService {
	static instance?: BlockDamageController;

	readonly blockBroken = new ArgsSignal<[BlockModel]>();

	private pendingDamage = new Map<Instance, Required<ClientBlockDamage>>();
	private pendingHits: WeaponHit[] = [];

	constructor() {
		super();
		BlockDamageController.instance = this;
		this.event.subscribe(CustomRemotes.damageSystem.broken.invoked, (block) => {
			BlastImpulse.pushBroken(block);
			this.blockBroken.Fire(block);
		});
		this.event.subscribe(RunService.PostSimulation, () => this.flush());

		// Explosions started by someone else. Whoever set one off pushes their own blocks directly and is left
		// out of the broadcast, so this only ever moves blocks this client owns.
		this.event.subscribe(CustomRemotes.physics.blast.invoked, ({ epicenter, radius, pressure, cone }) =>
			BlastImpulse.apply(epicenter, radius, pressure, true, false, cone),
		);
		this.event.subscribe(CustomRemotes.physics.push.invoked, ({ block, impulse }) => {
			// nil here if the shot destroyed it
			if (block) BlastImpulse.push(block as BlockModel, impulse);
		});
	}

	/** Accumulated and sent to the server next frame. Does nothing to what is not the player's own */
	applyDamage(block: Instance, damage: ClientBlockDamage) {
		const acc = this.pendingDamage.getOrSet(block, () => ({
			heatDamage: 0,
			impactDamage: 0,
			explosiveDamage: 0,
			impulseHeat: false,
		}));
		acc.heatDamage += damage.heatDamage ?? 0;
		acc.impulseHeat ||= damage.impulseHeat ?? false;
		acc.impactDamage += damage.impactDamage ?? 0;
		acc.explosiveDamage += damage.explosiveDamage ?? 0;
	}

	/** Sent to the server next frame, which works out the damage */
	reportHit(originPart: BasePart, target: Instance, seconds: number) {
		this.pendingHits.push({ originPart, target, seconds });
	}

	private flush() {
		if (!this.pendingHits.isEmpty()) {
			CustomRemotes.damageSystem.hit.send(this.pendingHits);
			this.pendingHits = [];
		}
		if (this.pendingDamage.size() === 0) return;

		const batch = this.pendingDamage.map((block, damage) => ({ block, damage }));
		this.pendingDamage = new Map();

		CustomRemotes.damageSystem.damage.send(batch);
	}
}
