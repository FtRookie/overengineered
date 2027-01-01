import { RunService } from "@rbxts/services";
import { t } from "engine/shared/t";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { heatWorkAttribute } from "shared/HeatSources";
import { WeaponProjectile } from "shared/weaponProjectiles/BaseProjectileLogic";
import { WeaponModule } from "shared/weaponProjectiles/WeaponModuleSystem";
import type { WeaponOutput } from "shared/weaponProjectiles/WeaponModuleSystem";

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
/** The blocks above with a handler on their removal */
const watched = new Set<BlockModel>();

/** Each shot at a slightly different pitch. The effect is named `pitch`, which on a Sound is a number of its own */
const play = (sound: Sound) => {
	const effect = sound.FindFirstChildOfClass("PitchShiftSoundEffect");
	if (effect) effect.Octave = math.random(1000, 1200) / 1000;
	sound.Play();
};

const stop = (block: BlockModel) => {
	active.get(block)?.Disconnect();
	active.delete(block);
};

const setHeated = (block: BlockModel, heated: readonly BlockModel[]) => {
	const previous = heating.get(block);
	heating.delete(block);
	if (previous) {
		// guns joined into one module collection heat the same blocks
		const stillHeated = new Set<BlockModel>();
		for (const [, blocks] of heating) {
			for (const b of blocks) stillHeated.add(b);
		}
		for (const b of previous) {
			if (!stillHeated.has(b)) b.SetAttribute(heatWorkAttribute, 0);
		}
	}

	// the sender names the blocks, so only the weapon's own build heats
	const own = heated.filter((b) => b.Parent === block.Parent);
	if (own.isEmpty()) return;

	for (const b of own) b.SetAttribute(heatWorkAttribute, 1);
	heating.set(block, own);

	// a weapon removed while it fires, as when the ride ends with the trigger held, never sends its stop
	if (watched.has(block)) return;
	watched.add(block);
	block.Destroying.Once(() => {
		watched.delete(block);
		heating.delete(block);
		stop(block);
	});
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

	const sounds: Sound[] = [];
	for (const emitter of new Set(emitters)) {
		// the sender names the emitters, so only the weapon's own build plays, each block once
		if (emitter.Parent !== block.Parent) continue;

		const sound = emitter.FindFirstChild("Sound", true) as Sound | undefined;
		if (sound) sounds.push(sound);
	}
	if (sounds.isEmpty()) return;

	const period = math.max(interval, 0.02); // the sender names it; the fastest real gun fires every 0.075 s
	// 0 rather than time() + period, so the first round is heard on the frame the trigger goes down.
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
			nextShot = now + period;

			for (const sound of sounds) play(sound);
		}),
	);
};

export namespace WeaponFireSound {
	export const playOnce = play;

	/** How many weapons are held as firing, for the agent's `weapons` command */
	export const held = () => ({ sounding: active.size(), heating: heating.size(), watched: watched.size() });

	export const event = new BlockSynchronizer("b_weapon_fire", fireStateType, apply);

	/**
	 * Shared by every weapon that emits this sound. Must be one object: `ServerBlockLogicController` dedups its
	 * block-validity middleware by `logic.events` identity, so a per-builder literal registers the same
	 * middleware once per weapon.
	 */
	export const events = { fire: event } as const;

	/** Holds a weapon's last replicated state so the remote only goes out when it actually changes */
	export class Broadcaster {
		private outputs?: readonly WeaponOutput[]; // undefined while not firing
		private interval = 0;

		constructor(private readonly block: BlockModel) {}

		/** `outputs` is a new array only once they change ({@link WeaponModule.outputs}), as when a barrel is shot off */
		fire(interval: number, outputs: readonly WeaponOutput[]) {
			if (outputs === this.outputs && interval === this.interval) return;

			this.outputs = outputs;
			this.interval = interval;
			// interval and emitters are sent, not derived: a spectator has no module graph of anyone else's weapons
			event.send({
				block: this.block,
				firing: true,
				interval,
				emitters: outputs.map((output) => output.module.instance),
				heated: this.heated(),
			});
		}
		stop() {
			if (!this.outputs) return;

			this.outputs = undefined;
			event.send({ block: this.block, firing: false, interval: 0, emitters: [], heated: [] });
		}

		private heated(): BlockModel[] {
			const modules = WeaponModule.forBlock(this.block)?.parentCollection.modules;
			const blocks: BlockModel[] = [];
			if (modules) for (const m of modules) blocks.push(m.instance);
			return blocks;
		}
	}
}
