import { RunService, SoundService } from "@rbxts/services";
import { Objects } from "engine/shared/fixes/Objects";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { SoundLogic } from "shared/blockLogic/SoundLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { PublicEffects } from "shared/blocks/PublicEffects";
import { CustomRemotes } from "shared/Remotes";
import { AssetUtils } from "shared/utils/AssetUtils";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: ["sound", "play", "volume", "loop", "screenspace"],
	outputOrder: ["isPlaying", "progress", "loudness"],
	input: {
		sound: {
			displayName: "Sound",
			types: {
				sound: {
					config: { id: "584691395" },
				},
			},
		},
		play: {
			displayName: "Play",
			types: {
				bool: { config: false },
			},
		},
		volume: {
			displayName: "Volume",
			types: {
				number: {
					config: 1,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 10,
					},
				},
			},
		},
		loop: {
			displayName: "Loop",
			tooltip: "Whether to loop the sound while Play input is true",
			types: {
				bool: { config: false },
			},
		},
		screenspace: {
			displayName: "Screenspace",
			tooltip: "Whether the audio is played in 2D or 3D, not replicated",
			types: {
				bool: { config: false },
			},
			connectorHidden: true,
		},
	},
	output: {
		isPlaying: {
			displayName: "Is playing",
			types: ["bool"],
		},
		progress: {
			displayName: "Progress",
			unit: "seconds",
			types: ["number"],
		},
		loudness: {
			displayName: "Loudness",
			unit: "Number, 0-1000",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

/**
 * PlaybackLoudness (0 to 1000, unchanged by Volume) a sound must hold for LOUD_SECONDS to be reported as loud. Measured
 * over 38 Creator Store sounds (2026-12-02): bass-boosted, distorted and loud-mastered audio held 600 or more for 2 to
 * 8 seconds; music, ambient, alarms and explosions never for more than 0.1. The threshold is a quarter below that 600
 */
const LOUD_THRESHOLD = 450;
const LOUD_SECONDS = 1;

/** PlaybackLoudness that stops a speaker's sound for the other players and blocks its id from that player for BLOCKED_SECONDS */
const BLOCKED_LOUDNESS = 800;
export const BLOCKED_SECONDS = 5 * 60;

/** Sound ids this client's own speakers went over BLOCKED_LOUDNESS with, to the os.clock() they are blocked until */
const blockedSounds = new Map<string, number>();
const isBlocked = (id: string): boolean => {
	const expiry = blockedSounds.get(id);
	if (expiry === undefined) return false;
	if (os.clock() < expiry) return true;

	blockedSounds.delete(id);
	return false;
};

const updateSound = (instance: Sound, sound: SentSound): boolean => {
	if (sound.id === undefined) {
		instance.Stop();
		instance.SoundId = "";
		return false;
	}

	if (sound.effects) {
		for (const effect of sound.effects) {
			if (!SoundLogic.typeCheck(effect)) {
				instance.SoundId = "";
				return false;
			}
		}
	}

	let restart;

	const newId = AssetUtils.uri(sound.id);
	if (instance.SoundId === newId) {
		restart = false;
	} else {
		restart = true;
		instance.SoundId = newId;
	}

	instance.PlaybackSpeed = sound.speed ?? 1;
	instance.PlaybackRegionsEnabled = sound.start !== undefined || sound.length !== undefined;
	if (instance.PlaybackRegionsEnabled) {
		instance.PlaybackRegion = new NumberRange(sound.start ?? 0, (sound.start ?? 0) + (sound.length ?? 999));
	}

	if (!sound.effects || sound.effects.size() === 0) {
		instance.ClearAllChildren();
	} else {
		const existingEffects = instance.GetChildren().toSet();

		let idx = 0;
		const seen = new Set<string>();
		for (const effect of sound.effects) {
			// the type check lets extra properties and repeats through, and every receiver builds what is listed
			const allowed = SoundLogic.effects[effect.type]?.props.properties.props as object | undefined;
			if (!allowed || seen.has(effect.type)) continue;
			seen.add(effect.type);

			let effinstance = existingEffects.find((c) => c.ClassName === effect.type) as SoundEffect | undefined;
			if (effinstance) {
				existingEffects.delete(effinstance);
			} else {
				effinstance = new Instance(effect.type);
				effinstance.Parent = instance;
			}

			for (const [k, v] of pairs(effect.properties)) {
				if (!(k in allowed)) continue;
				effinstance[k as "Priority"] = v as number;
			}

			effinstance.Priority = --idx;
		}

		for (const child of existingEffects) {
			child.Destroy();
		}
	}

	return restart;
};

/** The sound as other players receive it: the id as a number, none to stop it */
export type SentSound = Omit<BlockLogicTypes.SoundValue, "id"> & { readonly id?: number };
const tSound = t.intersection(
	t.partial({
		id: AssetUtils.tId,
		effects: t.array(t.union(...Objects.values(SoundLogic.effects))),
		speed: t.number,
		start: t.number,
		length: t.number,
	}),
) satisfies t.Type<SentSound> as t.Type<SentSound>;

const updateType = t.intersection(
	t.interface({
		block: t.instance("Model").nominal("blockModel"),
		play: t.boolean,
	}),
	t.partial({
		sound: tSound,
		progress: t.number,
		volume: t.numberWithBounds(0, 10),
		loop: t.boolean,
	}),
);
type UpdateType = t.Infer<typeof updateType>;

/**
 * A screenspace sound is moved off the block, so it can no longer be found by walking down to the part —
 * every lookup goes through here instead. The entry clears itself when the sound goes.
 */
const sounds = new Map<BlockModel, Sound>();
const getSound = (block: BlockModel): Sound => {
	const existing = sounds.get(block);
	if (existing) return existing;

	const created = new Instance("Sound");
	created.Parent = block.PrimaryPart;
	sounds.set(block, created);
	created.Destroying.Connect(() => sounds.delete(block));

	return created;
};

PublicEffects.register("publicSpeakers", (shouldStop) => {
	for (const [block, sound] of sounds) {
		if (!shouldStop(block)) continue;

		sound.Looped = false;
		sound.Stop();
	}
});

/** Set while the owner sends a blocked sound's stop, which is for the other players: the owner keeps hearing it */
let sendingStopToOthers = false;
const update = ({ block, play, sound, loop, progress, volume }: UpdateType) => {
	if (!block) return;
	if (sendingStopToOthers) return;
	if (!PublicEffects.isShown("publicSpeakers", block)) return;
	const instance = getSound(block);

	instance.Looped = (play ?? false) && (loop ?? false);
	if (volume !== undefined) {
		instance.Volume = volume;
		instance.RollOffMaxDistance = 10_000 * volume;
	}

	let restart = false;
	if (sound) restart = updateSound(instance, sound);

	if (progress !== undefined) instance.TimePosition = progress;

	if (instance.IsPlaying) {
		if (restart) {
			instance.Play();
		}
	} else {
		if (play && (sound === undefined || sound.id !== undefined)) {
			instance.Play();
		}
	}
};

const events = {
	update: new BlockSynchronizer("b_speaker_update", updateType, update),
};
events.update.getExisting = (stored): UpdateType => {
	const sound = sounds.get(stored.block);
	if (!sound) return stored;

	return {
		block: stored.block,
		sound: stored.sound,

		play: sound.Playing,
		progress: sound.TimePosition,
		volume: sound.Volume,
		loop: sound.Looped,
	};
};

export type { Logic as SpeakerBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		// through the registry so the payload handler still finds it once screenspace moves it off the block
		const soundInstance = getSound(this.instance);
		this.onDestroy(() => soundInstance.Destroy());

		soundInstance.Played.Connect(() => this.output.isPlaying.set("bool", true));
		soundInstance.Ended.Connect(() => this.output.isPlaying.set("bool", false));
		soundInstance.Stopped.Connect(() => this.output.isPlaying.set("bool", false));
		this.output.isPlaying.set("bool", false);
		this.output.progress.set("number", 0);
		this.output.loudness.set("number", 0);

		const playCache = this.initializeInputCache("play");
		const soundCache = this.initializeInputCache("sound");
		const volumeCache = this.initializeInputCache("volume");
		const loopCache = this.initializeInputCache("loop");

		// BlockSynchronizer keeps only the last payload per block and replays it to joining players, so every
		// send has to carry the whole state or the missing fields are lost for them
		const sendAll = (play: boolean) => {
			const sound = soundCache.tryGet();
			const state: UpdateType = {
				block: block.instance,
				play,
				sound: sound && { ...sound, id: AssetUtils.idOf(sound.id) },
				loop: loopCache.tryGet() ?? false,
				volume: volumeCache.tryGet() ?? 0,
			};
			if (!sound || !isBlocked(sound.id)) {
				events.update.send(state);
				return;
			}

			// a sound with no id is what stops it on every other client; play false only stops it looping
			update(state);
			sendingStopToOthers = true;
			try {
				events.update.send({ block: block.instance, play: false, sound: {}, loop: false, volume: 0 });
			} finally {
				sendingStopToOthers = false;
			}
		};

		// a sound held loud is reported once, from the owner's client: the server renders no audio, so it reads 0
		let loudSince: number | undefined;
		let loudPeak = 0;
		let loudSum = 0;
		let loudSamples = 0;
		let reportedId: string | undefined;
		this.onTicc(() => {
			const loudness = soundInstance.PlaybackLoudness;
			this.output.loudness.set("number", loudness);

			if (loudness > BLOCKED_LOUDNESS && RunService.IsClient()) {
				const id = soundCache.tryGet()?.id;
				if (id !== undefined && id.size() > 0 && !isBlocked(id)) {
					blockedSounds.set(id, os.clock() + BLOCKED_SECONDS);
					sendAll(playCache.tryGet() ?? false);
					CustomRemotes.telemetry.tooLoudSpeaker.send({ block: this.instance });
				}
			}

			if (loudness < LOUD_THRESHOLD) {
				loudSince = undefined;
				return;
			}

			const now = os.clock();
			if (loudSince === undefined) {
				loudSince = now;
				loudPeak = loudSum = loudSamples = 0;
			}
			loudPeak = math.max(loudPeak, loudness);
			loudSum += loudness;
			loudSamples++;

			const id = soundCache.tryGet()?.id;
			if (now - loudSince < LOUD_SECONDS || id === undefined || id === reportedId) return;
			if (!RunService.IsClient()) return;

			reportedId = id;
			CustomRemotes.telemetry.loudSpeaker.send({
				block: this.instance,
				peak: loudPeak,
				mean: loudSum / loudSamples,
			});
		});

		this.onk(["sound"], () => {
			// a sound picked while stopped is held until play goes high, rather than starting on its own
			if (!soundInstance.IsPlaying && !playCache.tryGet()) return;
			sendAll(true);
		});

		this.onk(["volume"], () => {
			if (!soundInstance.Playing) return;
			sendAll(true);
		});
		this.onk(["loop"], () => {
			if (!soundInstance.Playing) return;
			sendAll(true);
		});

		this.onk(["play"], ({ play }) => sendAll(play));

		// Local by design (see the input's tooltip): only this player hears the flat mix, everyone else keeps
		// the sound positioned at the block, so it is applied here rather than travelling in the payload.
		if (RunService.IsClient()) {
			this.onkFirstInputs(["screenspace"], ({ screenspace }) => {
				const parent = screenspace ? SoundService : this.instance.PrimaryPart;
				if (soundInstance.Parent === parent) return;

				// A playing sound carries its old spatialization across the move, so it has to be restarted
				// for the new parent to take effect; the seek keeps the restart inaudible.
				const resumeAt = soundInstance.IsPlaying ? soundInstance.TimePosition : undefined;
				soundInstance.Parent = parent;

				if (resumeAt !== undefined) {
					soundInstance.Play();
					soundInstance.TimePosition = resumeAt;
				}
			});
		}

		this.event.loop(0, () => {
			this.output.progress.set("number", soundInstance?.TimePosition ?? 0);
		});
	}
}

export const SpeakerBlock = {
	...BlockCreation.defaults,
	id: "speaker",
	logicPriority: BlockCreation.priority.Output,
	displayName: "Speaker",
	description: "Definitely speaks something",
	limit: 50,
	search: {
		partialAliases: ["sound", "music", "speaker", "play"],
	},

	logic: { definition, ctor: Logic, events },
} as const satisfies BlockBuilder;
