import { A2SRemoteEvent } from "engine/shared/event/PERemoteEvent";
import { t } from "engine/shared/t";
import { ExplosionEffect } from "shared/effects/ExplosionEffect";
import { FireEffect } from "shared/effects/FireEffect";
import { GunJamEffect } from "shared/effects/GunJamEffect";
import { HeatGlowEffect } from "shared/effects/HeatGlowEffect";
import { ImpactSoundEffect } from "shared/effects/ImpactSoundEffect";
import { ParticleEffect } from "shared/effects/ParticleEffect";
import { SoundEffect } from "shared/effects/SoundEffect";
import { SparksEffect } from "shared/effects/SparksEffect";
import { SweatEffect } from "shared/effects/SweatEffect";
import { VaporConeEffect } from "shared/effects/VaporConeEffect";
import type { GameHostBuilder } from "engine/shared/GameHostBuilder";
import type { BlastHit } from "shared/BlastImpulse";

/**
 * Size and flammability are read off the block server-side. An input wired to logic has no value on the block, only
 * a wire, so for those alone the server takes `live`, clamped to the limits the config slider has.
 *
 * `epicenter` and `affected` come from the sender because the server sees a client-owned block through
 * replication, which lags — its own view of where the TNT was, and of what stood near it, is behind whatever
 * the player saw. Both are checked against the server's dead-reckoned snapshot before anything is damaged.
 */
export type ExplodeArgs = {
	readonly part: BasePart;
	readonly epicenter: Vector3;
	readonly affected: readonly BlastHit[];
	/** Where a shaped charge's cone points, by the sender's live orientation; ignored for a block without a cone */
	readonly direction?: Vector3;
	/** What the sender's logic holds for these inputs when it went off; used only for the ones that are wired */
	readonly live: { readonly radius: number; readonly pressure: number; readonly flammable: boolean };
	/**
	 * `Workspace:GetServerTimeNow()` when the snapshot was taken, on the clock both peers share.
	 *
	 * The server cannot work out how stale its own copy is: ReceiveAge reports when a packet arrived, not how
	 * old the state inside it was, and measured against a real machine it read 0ms while the true divergence
	 * was ~120ms. This is the sender's word, so it is bounded before use — but a bounded measurement beats an
	 * invented constant.
	 */
	readonly at: number;
};

export const explodeType = t.strictInterface({
	part: t.instance("BasePart"),
	epicenter: t.vector3,
	affected: t.array(t.strictInterface({ block: t.instance("Model"), distance: t.number })),
	direction: t.vector3.orUndefined(),
	live: t.strictInterface({ radius: t.number, pressure: t.number, flammable: t.boolean }),
	at: t.number,
});

/** Only where. Size comes from the shot the server recorded when it relayed the spawn. */
export type ExplodeAtArgs = {
	readonly target?: Instance; // what the shell struck
	readonly position: Vector3;
};

export type ExtinguishArgs = {
	readonly part: BasePart;
	readonly radius: number;
};

export namespace RemoteEvents {
	export function initializeVisualEffects(host: GameHostBuilder) {
		host.services.registerSingletonClass(SparksEffect).autoInit();
		host.services.registerSingletonClass(SweatEffect).autoInit();
		host.services.registerSingletonClass(ImpactSoundEffect).autoInit();
		host.services.registerSingletonClass(ExplosionEffect).autoInit();
		host.services.registerSingletonClass(FireEffect).autoInit();
		host.services.registerSingletonClass(HeatGlowEffect).autoInit();
		host.services.registerSingletonClass(GunJamEffect).autoInit();
		host.services.registerSingletonClass(SoundEffect).autoInit();
		host.services.registerSingletonClass(ParticleEffect).autoInit();
		host.services.registerSingletonClass(VaporConeEffect).autoInit();
	}

	export const Burn = new A2SRemoteEvent<BasePart[]>("burn");
	export const ImpactBreak = new A2SRemoteEvent<BasePart[]>("impact_break");
	export const Explode = new A2SRemoteEvent<ExplodeArgs>("explode", "RemoteEvent", explodeType as never);
	export const ExplodeAt = new A2SRemoteEvent<ExplodeAtArgs>("explode_at");
	export const Extinguish = new A2SRemoteEvent<ExtinguishArgs>("extinguish");

	// empty method just to trigger the constructors
	export function initialize() {}
}
