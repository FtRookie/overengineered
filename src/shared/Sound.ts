import { GameEnvironment } from "shared/data/GameEnvironment";

const deferredId = "deferredSoundId";

export namespace Sound {
	export function getWorldVolume(height: number) {
		return math.clamp(
			1 - (height / GameEnvironment.ZeroAirHeight) * (1 - GameEnvironment.MinSoundValue),
			GameEnvironment.MinSoundValue,
			1,
		);
	}

	/**
	 * How long to keep a played clone whose audio has not loaded yet: its `TimeLength` reads 0 until then. Longer
	 * than every effect sound at its slowest playback.
	 */
	export const unloadedLifetime = 10;

	/**
	 * Unloads the audio of every sound under `root` until {@link load} is called on the sound or on a clone of it.
	 * A sound in the data model holds its audio in memory whether or not it ever plays, and clearing `SoundId`
	 * releases it (measured in Studio; the docs say neither). A deferred sound played without `load` is silent, so
	 * this is only for sounds whose every play site goes through `load` or {@link cloneRouted}.
	 */
	export function defer(root: Instance) {
		for (const sound of root.GetDescendants()) {
			if (!sound.IsA("Sound") || sound.SoundId === "") continue;

			sound.SetAttribute(deferredId, sound.SoundId);
			sound.SoundId = "";
		}
	}

	/**
	 * Gives a deferred sound its audio back, for good. The audio starts loading here: a `Play()` right after is
	 * heard once it has arrived (0.12 s in Studio), and `TimeLength` reads 0 until then.
	 */
	export function load(sound: Sound) {
		const id = sound.GetAttribute(deferredId) as string | undefined;
		if (id === undefined) return;

		sound.SoundId = id;
		sound.SetAttribute(deferredId, undefined);
	}

	/**
	 * Clones an asset the way effects spawn them, but carries the SoundGroup across. Clone() drops a
	 * SoundGroup that points outside the template (which the mixer set on it), so a bare clone escapes the
	 * volume sliders. Use this at every runtime sound-spawn site instead of a plain Clone(). A no-op
	 * passthrough for non-sounds, so a mixed folder (particles + lights + sound) can route through it too.
	 *
	 * Loads a deferred template first, along with the sounds beside it: those are the other variants of the same
	 * effect, so only the first play of the folder is late.
	 */
	export function cloneRouted<T extends Instance>(template: T): T {
		if (template.IsA("Sound") && template.GetAttribute(deferredId) !== undefined) {
			load(template);
			for (const variant of template.Parent?.GetChildren() ?? []) {
				if (variant.IsA("Sound")) load(variant);
			}
		}

		const clone = template.Clone();
		if (clone.IsA("Sound") && template.IsA("Sound")) {
			clone.SoundGroup = template.SoundGroup;
		}

		return clone;
	}
}
