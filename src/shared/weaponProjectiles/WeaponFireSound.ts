import { RunService } from "@rbxts/services";
import { t } from "engine/shared/t";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { heatWorkAttribute } from "shared/HeatSources";
import { WeaponProjectile } from "shared/weaponProjectiles/BaseProjectileLogic";
import { WeaponModule } from "shared/weaponProjectiles/WeaponModuleSystem";

/** A weapon's firing sound, with the pitch effect every weapon jitters per shot. */
export type WeaponSound = Sound & { pitch: PitchShiftSoundEffect };

const fireStateType = t.interface({
	block: t.instance("Model").nominal("blockModel"),
	firing: t.boolean,
	interval: t.numberWithBounds(0, 60), // seconds between shots
	emitters: t.array(t.instance("Model").nominal("blockModel")), // blocks whose Sound should play
	heated: t.array(t.instance("Model").nominal("blockModel")), // the weapon's blocks, which give off heat while it fires
});
type FireState = t.Infer<typeof fireStateType>;

/** One timer per firing weapon, driving every client's playback — including the shooter's. */
const active = new Map<BlockModel, RBXScriptConnection>();
/** The blocks each firing weapon heats, to cool when it stops */
const heating = new Map<BlockModel, BlockModel[]>();

const setHeated = (block: BlockModel, heated: readonly BlockModel[]) => {
	const previous = heating.get(block);
	if (previous) for (const b of previous) b.SetAttribute(heatWorkAttribute, 0);
	heating.delete(block);
	// a weapon removed while it fires never sends its stop
	for (const [b] of heating) if (b.Parent === undefined) heating.delete(b);

	// the sender names the blocks, so only the weapon's own build heats
	const own = heated.filter((b) => b.Parent === block.Parent);
	if (own.isEmpty()) return;

	for (const b of own) b.SetAttribute(heatWorkAttribute, 1);
	heating.set(block, own);
};

const stop = (block: BlockModel) => {
	active.get(block)?.Disconnect();
	active.delete(block);
};

/**
 * Replays the weapon's cadence locally instead of a remote per round — at 800 rpm that would be thirteen a
 * second, per gun. The rate is fixed while the trigger is held, so a start/stop pair is all that crosses the
 * wire.
 */
const apply = ({ block, firing, interval, emitters, heated }: FireState) => {
	if (!RunService.IsClient()) return;

	// thermal seekers read the heat, so it is not gated on the projectile setting below
	setHeated(block, firing ? heated : []);
	stop(block);
	// NaN passes the type's bounds, and would play every frame
	if (!firing || !(interval > 0)) return;

	// Same gate the projectiles pass: a block's owner comes off its plot, since the payload carries the
	// block rather than a Player.
	const ownerId = block.Parent?.Parent?.GetAttribute("ownerid") as number | undefined;
	if (!WeaponProjectile.shouldSpawnFor(ownerId)) return;

	const sounds: WeaponSound[] = [];
	for (const emitter of emitters) {
		// the sender names the emitters, so only the weapon's own build plays
		if (emitter.Parent !== block.Parent) continue;

		const sound = emitter.FindFirstChild("Sound", true) as WeaponSound | undefined;
		if (sound) sounds.push(sound);
	}
	if (sounds.isEmpty()) return;

	// 0 rather than time() + interval, so the first round is heard on the frame the trigger goes down.
	let nextShot = 0;
	active.set(
		block,
		RunService.PostSimulation.Connect(() => {
			if (block.Parent === undefined) {
				stop(block);
				return;
			}

			const now = time();
			if (now < nextShot) return;
			nextShot = now + interval;

			// fixme: the same jitter is written out again in LaserEmitterBlock — one of the two should
			// move to whichever module ends up owning weapon audio.
			for (const sound of sounds) {
				sound.pitch.Octave = math.random(1000, 1200) / 10000;
				sound.Play();
			}
		}),
	);
};

export namespace WeaponFireSound {
	export const event = new BlockSynchronizer("b_weapon_fire", fireStateType, apply);

	/**
	 * Shared by every weapon that emits this sound. Must be one object: `ServerBlockLogicController` dedups its
	 * block-validity middleware by `logic.events` identity, so a per-builder literal registers the same
	 * middleware once per weapon.
	 */
	export const events = { fire: event } as const;

	/**
	 * Holds a weapon's last replicated state so the remote only goes out when it actually changes.
	 *
	 * fixme: emitter identity is not part of the comparison — losing one of two identical barrels mid-burst
	 * leaves the interval unchanged, so spectators keep hearing the lost barrel until the trigger is
	 * released. Losing the only barrel changes the rate, which does resend.
	 */
	export class Broadcaster {
		private firing = false;
		private interval = 0;

		constructor(private readonly block: BlockModel) {}

		/** `emitters` is read only when something changed, so the caller can build it lazily. */
		set(firing: boolean, interval: number, emitters: () => BlockModel[]) {
			if (firing === this.firing && interval === this.interval) return;

			this.firing = firing;
			this.interval = interval;
			// interval and emitters are sent, not derived: a spectator's copy of the module graph is only recalculated
			// for its own plot in ride mode, so it can't work the fire rate out for itself
			event.send({
				block: this.block,
				firing,
				interval,
				emitters: firing ? emitters() : [],
				heated: firing ? this.heated() : [],
			});
		}

		private heated(): BlockModel[] {
			const modules = WeaponModule.forBlock(this.block)?.parentCollection.modules;
			const blocks: BlockModel[] = [];
			if (modules) for (const m of modules) blocks.push(m.instance);
			return blocks;
		}
	}
}
