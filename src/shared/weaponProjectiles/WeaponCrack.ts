import { Workspace } from "@rbxts/services";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { Physics } from "shared/Physics";
import { ReplicatedAssets } from "shared/ReplicatedAssets";
import { Sound as Sounds } from "shared/Sound";

type Layer = "Boom" | "Snap" | "Close" | "Mid" | "Far";

/**
 * Recordings of the cracks, named for what they are and numbered, as `Close 1`. Their volumes put the peak of each, its
 * PlaybackLoudness times its volume, at 100; levels here are on that scale. With the sound of the gun itself a shot
 * stays below 600, the PlaybackLoudness past which a recording counts as too loud
 */
const recordings = ReplicatedAssets.waitForAsset<Folder>("Effects", "Crack");

const maxVoices = 24; // past it the oldest is cut off
const voices: Attachment[] = [];

// from operators-ts GunfireSounds and BallisticSoundRules, in meters
const closeWithin = 7.5;
const midWithin = 32;
const heardWithin = 150; // how far from its path a round still cracks
const referenceMiss = 10; // where a recording plays at its own volume
const mostGain = 2;
const passLevel = 170; // at `referenceMiss`
/** Studs of full volume, and studs where it is gone, from the smallest caliber to the largest */
const fullWithin = { least: 18, most: 90 } as const;
const goneAt = { least: 2500, most: 10000 } as const;
const pitchVariation = 0.04;
/** How many times slower the guns here fire than the real ones they stand for, all of which are supersonic */
const slowedBy = 1.5;
const leastCaliber = 7.62;
const mostCaliber = 152;
const shellCaliber = 40; // from here on a gun booms rather than snaps
const shareOfCaliber = (caliber: number) =>
	(math.sqrt(caliber / leastCaliber) - 1) / (math.sqrt(mostCaliber / leastCaliber) - 1);

/** Past this many meters a gun is heard as a distant one */
const nearGunWithin = 150;

const remove = (voice: Attachment) => {
	const index = voices.indexOf(voice);
	if (index !== -1) voices.remove(index);
	voice.Destroy();
};

const play = (layer: Layer, position: Vector3, level: number, speed: number, caliber: number, delaySeconds: number) => {
	const choices = recordings
		.GetChildren()
		.filter((r): r is Sound => r.IsA("Sound") && r.Name.split(" ")[0] === layer);
	if (choices.isEmpty()) return;
	const template = choices[math.random(0, choices.size() - 1)];
	const height = Physics.LocalHeight.fromGlobal(position.Y);

	const sound = Sounds.cloneRouted(template);
	const share = shareOfCaliber(caliber);
	sound.RollOffMinDistance = fullWithin.least + (fullWithin.most - fullWithin.least) * share;
	sound.RollOffMaxDistance = goneAt.least + (goneAt.most - goneAt.least) * share;
	sound.Volume *= (level / 100) * Sounds.getWorldVolume(height);
	sound.PlaybackSpeed *= speed * (1 + (math.random() * 2 - 1) * pitchVariation);

	// emitters in an Attachment play from where it is, and Terrain hosts one anywhere
	const voice = new Instance("Attachment");
	voice.Position = position;
	sound.Parent = voice;
	voice.Parent = Workspace.Terrain;
	if (voices.size() >= maxVoices) remove(voices[0]);
	voices.push(voice);

	const length = template.IsLoaded ? template.TimeLength / sound.PlaybackSpeed : Sounds.unloadedLifetime;
	task.delay(delaySeconds, () => sound.Play());
	task.delay(delaySeconds + length, () => remove(voice));
};

/** The shock waves of a shot, over the sound its gun has */
export namespace WeaponCrack {
	/** 0 to 1 from the smallest caliber to the largest. A crack grows with the width, squashed as operators-ts has it */
	export const shareOf = shareOfCaliber;

	/** A caliber that may come from another client, kept to what the guns have */
	export function caliberOf(sent: unknown): number {
		// NaN is not above 0
		return typeIs(sent, "number") && sent > 0 ? math.clamp(sent, leastCaliber, mostCaliber) : leastCaliber;
	}

	/** The blast at the muzzle */
	export function muzzle(position: Vector3, caliber: number) {
		const camera = Workspace.CurrentCamera;
		if (!camera) return;

		const meters = position.sub(camera.CFrame.Position).Magnitude * GameDefinitions.STUDS_TO_METERS;
		const near = meters < nearGunWithin;
		const share = shareOf(caliber);
		if (caliber < shellCaliber) {
			play(near ? "Snap" : "Far", position, 100 + 60 * share, 1.1 - 0.9 * share, caliber, 0);
		} else {
			play(near ? "Boom" : "Far", position, 120 + 100 * share, 0.85 - 0.4 * share, caliber, 0);
		}
	}

	/**
	 * The crack of a round that flew from `from` to `to`, if its shock wave reached the camera from there: behind the
	 * nearest point by the miss distance over tan θ, sin θ being the speed of sound over the round's.
	 * True once it has, as a round cracks once.
	 */
	export function pass(from: Vector3, to: Vector3, studsPerSecond: number, caliber: number): boolean {
		const speedOfSound = Physics.GetSpeedOfSoundOnHeight(Physics.LocalHeight.fromGlobal(from.Y));
		const speed = studsPerSecond * slowedBy;
		if (speed <= speedOfSound) return false;

		const camera = Workspace.CurrentCamera;
		const path = to.sub(from);
		const length = path.Magnitude;
		if (!camera || length <= 0) return false;

		const listener = camera.CFrame.Position;
		const direction = path.Unit;
		const offset = listener.sub(from);
		const along = offset.Dot(direction);
		const miss = offset.sub(direction.mul(along)).Magnitude;
		const sine = speedOfSound / speed;
		const at = along - (miss * math.sqrt(1 - sine * sine)) / sine;
		if (at < 0 || at > length) return false;

		const meters = miss * GameDefinitions.STUDS_TO_METERS;
		if (meters > heardWithin) return true;

		const position = from.add(direction.mul(at));
		const share = shareOf(caliber);
		// a shock wave weakens as the distance to the ¾
		const gain = math.min((referenceMiss / math.max(meters, 0.5)) ** 0.75, mostGain);
		play(
			meters < closeWithin ? "Close" : meters < midWithin ? "Mid" : "Far",
			position,
			passLevel * gain * (0.6 + share),
			1 - 0.4 * share,
			caliber,
			position.sub(listener).Magnitude / speedOfSound,
		);
		return true;
	}
}
