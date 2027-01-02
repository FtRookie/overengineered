import { ContentProvider, RunService } from "@rbxts/services";
import { t } from "engine/shared/t";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { heatWorkAttribute } from "shared/HeatSources";
import { Sound as Sounds } from "shared/Sound";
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

/** The looped sounds of every firing weapon, on every client — including the shooter's. They play until it stops */
const active = new Map<BlockModel, readonly Sound[]>();
/** The blocks each firing weapon heats, to cool when it stops */
const heating = new Map<BlockModel, BlockModel[]>();
/** The blocks above with a handler on their removal */
const watched = new Set<BlockModel>();

const pitchAttribute = "pitch";
const pitchVariation = 0.05;
/** Each shot at a slightly different pitch around the one its asset has */
const play = (sound: Sound) => {
	const effect = sound.FindFirstChildOfClass("PitchShiftSoundEffect");
	if (effect) {
		let pitch = effect.GetAttribute(pitchAttribute) as number | undefined;
		if (pitch === undefined) {
			// kept, as the property is about to change; a copy of the sound takes it along
			pitch = effect.Octave;
			effect.SetAttribute(pitchAttribute, pitch);
		}
		effect.Octave = pitch * (1 + (math.random() * 2 - 1) * pitchVariation);
	}
	sound.Play();
};

const soundOf = (block: Instance) => block.FindFirstChild("Sound", true) as Sound | undefined;

/** Shots of one sound heard at once; past it the oldest is cut off */
const maxVoices = 10;
type Voices = {
	readonly list: Sound[]; // the sound and its copies, in the order they were last played
	lastShot: number;
};
/** One Sound alone starts over at every shot */
const voices = new Map<Sound, Voices>();
const voicesOf = (sound: Sound): Voices => {
	let known = voices.get(sound);
	if (!known) {
		voices.set(sound, (known = { list: [sound], lastShot: -1 }));
		sound.Destroying.Once(() => voices.delete(sound));
	}
	return known;
};
const addVoice = (sound: Sound, { list }: Voices): Sound => {
	const voice = Sounds.cloneRouted(sound);
	voice.Name = "Voice"; // the gun's own is looked up by name
	voice.Parent = sound.Parent;
	list.push(voice);
	return voice;
};

/** Makes and loads the copies that shots this many seconds apart need, as one made during a burst is heard late */
const prepare = (blocks: readonly BlockModel[], interval: number) => {
	if (!RunService.IsClient() || !(interval > 0)) return;

	for (const block of new Set(blocks)) {
		const sound = soundOf(block);
		if (!sound) continue;

		task.spawn(() => {
			// its length is unknown until then
			if (!sound.IsLoaded) ContentProvider.PreloadAsync([sound]);
			if (sound.Looped || !sound.IsDescendantOf(game)) return;

			const known = voicesOf(sound);
			const needed = math.min(math.ceil(sound.TimeLength / interval) + 1, maxVoices);
			const added: Sound[] = [];
			while (known.list.size() < needed) added.push(addVoice(sound, known));
			if (!added.isEmpty()) ContentProvider.PreloadAsync(added);
		});
	}
};

/** `keep` are the looped sounds that go on, as the weapon is only firing differently */
const stop = (block: BlockModel, keep: readonly Sound[] = []) => {
	const looped = active.get(block);
	if (!looped) return;

	active.delete(block);
	for (const sound of looped) {
		if (!keep.includes(sound)) sound.Stop();
	}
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

/** What a weapon does for as long as it fires: it heats, and its looped sounds play. The others play by {@link WeaponFireSound.shot} */
const apply = ({ block, firing, interval, emitters, heated }: FireState) => {
	if (!RunService.IsClient()) return;

	// thermal seekers read the heat, so it is not gated on the projectile setting below
	setHeated(block, firing ? heated : []);
	// a beam has no shots. NaN passes the type's bounds
	if (!firing || !(interval > 0)) return stop(block);

	// Same gate the projectiles pass: a block's owner comes off its plot, since the payload carries the
	// block rather than a Player.
	const ownerId = block.Parent?.Parent?.GetAttribute("ownerid") as number | undefined;
	if (!WeaponProjectile.shouldSpawnFor(ownerId)) return stop(block);

	// the sender names the emitters, so only the weapon's own build plays
	const own = emitters.filter((emitter) => emitter.Parent === block.Parent);
	prepare(own, interval);

	const looped = [...new Set(own)].mapFiltered((emitter) => {
		const sound = soundOf(emitter);
		return sound?.Looped ? sound : undefined;
	});
	const playing = active.get(block) ?? [];
	stop(block, looped);
	for (const sound of looped) {
		if (!playing.includes(sound)) play(sound);
	}
	active.set(block, looped);
};

export namespace WeaponFireSound {
	export const playOnce = play;

	/** Plays the sound of the block a shot leaves through, with the projectile itself so that the two stay together */
	export function shot(originPart: BasePart) {
		const block = originPart.FindFirstAncestorWhichIsA("Model");
		const sound = block && soundOf(block);
		if (!sound || sound.Looped) return;

		const known = voicesOf(sound);
		// the other muzzles of the same shot
		const now = time();
		if (now === known.lastShot) return;
		known.lastShot = now;

		const { list } = known;
		const voice = list.find((v) => !v.IsPlaying) ?? (list.size() < maxVoices ? addVoice(sound, known) : list[0]);
		list.remove(list.indexOf(voice));
		list.push(voice);
		play(voice);
	}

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
		private ready?: readonly WeaponOutput[];

		constructor(private readonly block: BlockModel) {}

		/** Has the sounds of the gun's muzzles loaded before it fires; every tick, as the muzzles can change */
		prepare(interval: number, outputs: readonly WeaponOutput[]) {
			if (outputs === this.ready) return;

			this.ready = outputs;
			prepare(
				outputs.map((output) => output.module.instance),
				interval,
			);
		}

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
