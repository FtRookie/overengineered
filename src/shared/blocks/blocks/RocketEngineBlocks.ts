import { GameMaterials } from "engine/shared/data/Materials";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import { Colors } from "shared/Colors";
import { Sound } from "shared/Sound";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuildersWithoutIdAndDefaults, BlockLogicInfo } from "shared/blocks/Block";
import type { ParticleEffect } from "shared/effects/ParticleEffect";
import type { SoundEffect } from "shared/effects/SoundEffect";

const rocketEngineLogicDefinition = {
	inputOrder: ["thrust", "strength", "flameColor"],
	input: {
		thrust: {
			displayName: "Thrust",
			unit: "Percentage",
			types: {
				number: {
					config: 0,
					clamp: {
						showAsSlider: false,
						min: 0,
						max: 100,
					},
					control: {
						config: {
							enabled: true,
							startValue: 0,
							mode: {
								type: "smooth",
								instant: {
									mode: "onRelease",
								},
								smooth: {
									speed: 20,
									mode: "stopOnRelease",
								},
							},
							keys: [
								{ key: "W", value: 100 },
								{ key: "S", value: 0 },
							],
						},
					},
				},
			},
		},
		strength: {
			displayName: "Strength",
			unit: "Percentage",
			types: {
				number: {
					config: 100,
					clamp: {
						showAsSlider: true,
						max: 100,
						min: 0,
					},
				},
			},
		},
		flameColor: {
			displayName: "Flame Color",
			types: {
				color: {
					config: Color3.fromRGB(255, 250, 185),
				},
			},
		},
	},
	output: {
		maxpower: {
			displayName: "Force",
			unit: "Rowtons",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

type RocketModel = BlockModel & {
	readonly EffectEmitter: UnionOperation & {
		readonly Fire: ParticleEmitter;
	};
	readonly Engine: Instance & {
		readonly VectorForce: VectorForce;
		readonly Sound: Sound;
	};
	readonly ColBox: Part;
};

export type { Logic as RocketBlockLogic };

@injectable
class Logic extends InstanceBlockLogic<typeof rocketEngineLogicDefinition, RocketModel> {
	// Instances
	private readonly engine;
	private readonly vectorForce;
	private readonly particleEmitter;
	private readonly sound;

	// Math
	private readonly basePower = 30_000;
	private readonly maxPower;

	// Const
	private readonly maxSoundVolume = 0.5;
	private readonly maxParticlesAcceleration = 120;
	/** Seconds between relayed updates that only turn the plume; each one goes to every other player */
	private readonly plumeTurnInterval = 0.1;

	/** Authored on the emitter, before any scaling. Everything derives from this, so a re-enable cannot compound. */
	private readonly assetLifetime;
	/** Asset lifetime after the block-size scaling. Thrust scales this, so size and throttle compose. */
	private baseLifetime;

	private cachedThrust = 0;
	// last values written to the instance, so a held throttle costs no engine crossings
	private lastForce: Vector3 | undefined;
	private lastEmitterEnabled: boolean | undefined;
	private lastLifetime: NumberRange | undefined;
	private lifetimeThrust?: number;
	private lifetimeBase?: NumberRange;
	private lifetimeForThrust?: NumberRange;
	private lastEmitterAcceleration: Vector3 | undefined;
	private sentAcceleration: Vector3 | undefined;
	private sentAt = 0;
	private lastSoundPlaying: boolean | undefined;
	private lastSoundVolume: number | undefined;
	private readonly multipler;

	constructor(
		block: InstanceBlockLogicArgs,
		@inject private readonly soundEffect: SoundEffect,
		@inject private readonly particleEffect: ParticleEffect,
	) {
		super(rocketEngineLogicDefinition, block);

		// Instances
		const colbox = this.instance.ColBox;
		this.engine = this.instance.Engine;
		this.vectorForce = this.engine.VectorForce;
		this.sound = this.engine.Sound;
		this.particleEmitter = this.instance.EffectEmitter.Fire;
		this.assetLifetime = this.particleEmitter.Lifetime;
		this.baseLifetime = this.assetLifetime;

		// Math
		let multiplier = (colbox.Size.X * colbox.Size.Y * colbox.Size.Z) / 8;
		this.multipler = multiplier;

		// The strength depends on the material
		const material = BlockManager.manager.material.get(this.instance);
		multiplier *= math.max(1, GameMaterials.get(material).physics.density / 2);

		// Max power
		this.maxPower = this.basePower * multiplier;
		this.output.maxpower.set("number", this.maxPower);

		this.onk(["flameColor"], ({ flameColor }) => {
			this.particleEmitter.Color = new ColorSequence([
				new ColorSequenceKeypoint(0, flameColor),
				new ColorSequenceKeypoint(0.0868, flameColor.Lerp(Colors.black, 0.0868)),
				new ColorSequenceKeypoint(1, Colors.black),
			]);

			this.particleEffect.send(this.instance.PrimaryPart!, {
				particle: this.particleEmitter,
				colorSequence: this.particleEmitter.Color,
			});
		});

		this.onAlwaysInputs(({ thrust, strength }) => {
			if (typeIs(thrust, "number") && thrust !== thrust) return; //nan check
			this.cachedThrust = thrust;
			this.update(thrust, strength);
		});

		this.onEnable(() => {
			const scale = math.sqrt(BlockManager.manager.scale.get(this.instance)?.findMin() ?? 1);
			this.particleEmitter.Size = new NumberSequence(
				this.particleEmitter.Size.Keypoints.map(
					(k) => new NumberSequenceKeypoint(k.Time, k.Value * scale, k.Envelope),
				),
			);
			this.baseLifetime = new NumberRange(this.assetLifetime.Min * scale, this.assetLifetime.Max * scale);
			this.particleEmitter.Lifetime = this.baseLifetime;

			this.particleEffect.send(this.instance.PrimaryPart!, {
				particle: this.particleEmitter,
				isEnabled: false,
				acceleration: this.particleEmitter.Acceleration,
				scale,
				lifetime: this.baseLifetime,
			});
		});

		this.onDisable(() => {
			if (this.isDestroying()) return;
			this.update(0, 0);
		});
	}

	private update(thrust: number, strength: number) {
		const thrustPercent = thrust / 100;
		const strengthPercent = strength / 100;

		// Force
		const newForce = new Vector3(this.maxPower * thrustPercent * strengthPercent);
		if (this.lastForce !== newForce) {
			this.lastForce = newForce;
			this.vectorForce.Force = newForce;
		}

		// Particles
		const visualize = thrustPercent !== 0;
		const pivot = this.instance.GetPivot();
		const newParticleEmitterAcceleration = pivot.RightVector.mul(this.maxParticlesAcceleration);

		// Half throttle is half the plume's life, on top of whatever the block's size already gave it.
		if (thrustPercent !== this.lifetimeThrust || this.baseLifetime !== this.lifetimeBase) {
			this.lifetimeThrust = thrustPercent;
			this.lifetimeBase = this.baseLifetime;
			this.lifetimeForThrust = new NumberRange(
				this.baseLifetime.Min * thrustPercent,
				this.baseLifetime.Max * thrustPercent,
			);
		}
		const newLifetime = this.lifetimeForThrust!;

		const now = os.clock();
		const particleEmmiterHasDifference =
			this.lastEmitterEnabled !== visualize ||
			math.abs((this.lastLifetime?.Max ?? 0) - newLifetime.Max) > 0.005 ||
			(visualize &&
				now - this.sentAt >= this.plumeTurnInterval &&
				(this.sentAcceleration ?? Vector3.zero).sub(newParticleEmitterAcceleration).Magnitude > 1);

		if (this.lastEmitterEnabled !== visualize) {
			this.lastEmitterEnabled = visualize;
			this.particleEmitter.Enabled = visualize;
		}
		if (this.lastEmitterAcceleration !== newParticleEmitterAcceleration) {
			this.lastEmitterAcceleration = newParticleEmitterAcceleration;
			this.particleEmitter.Acceleration = newParticleEmitterAcceleration;
		}
		if (this.lastLifetime !== newLifetime) {
			this.lastLifetime = newLifetime;
			this.particleEmitter.Lifetime = newLifetime;
		}

		// Sound
		const newVolume =
			Sound.getWorldVolume(pivot.Y) *
			(this.maxSoundVolume * thrustPercent * strengthPercent) *
			math.sqrt(this.multipler);

		const volumeHasDifference =
			visualize !== this.lastSoundPlaying || math.abs((this.lastSoundVolume ?? 0) - newVolume) > 0.005;

		if (this.lastSoundPlaying !== visualize) {
			this.lastSoundPlaying = visualize;
			this.sound.Playing = visualize;
		}
		if (this.lastSoundVolume !== newVolume) {
			this.lastSoundVolume = newVolume;
			this.sound.Volume = newVolume;
		}

		if (volumeHasDifference) {
			this.soundEffect.send(this.instance.PrimaryPart!, {
				sound: this.sound,
				isPlaying: visualize,
				volume: newVolume,
			});
		}
		if (particleEmmiterHasDifference) {
			this.sentAcceleration = newParticleEmitterAcceleration;
			this.sentAt = now;
			this.particleEffect.send(this.instance.PrimaryPart!, {
				particle: this.particleEmitter,
				isEnabled: visualize,
				acceleration: newParticleEmitterAcceleration,
				lifetime: newLifetime,
			});
		}
	}

	getThrust() {
		return this.cachedThrust;
	}
}

const page = BlockCreation.page(
	(article) => {
		article.addPage("Thrust");
		{
			article.addHeader("Thrust and Strength");
			article.addBody(
				"The engine pushes with its full force times <b>Thrust</b> times <b>Strength</b>, both in percent. Thrust is the throttle, and Strength scales the whole engine down.",
			);
			article.addBody("At 0 Thrust the flame and sound stop.");
			article.addBody(
				"The push does not change with speed, height or air density, so the engine works the same in space.",
			);
			article.addHeader("Force");
			article.addBody(
				"<b>Force</b> gives the engine's full force. It does not change with Thrust. Scaling the engine up raises it, and so does a material denser than 2.",
			);
			article.addBody("<b>Flame Color</b> sets the colour of the flame.");
		}
	},
	{ family: "Rocket Engines" },
);

const logic: BlockLogicInfo = { definition: rocketEngineLogicDefinition, ctor: Logic };
const heat = { kind: "rocket", generation: 1, max: 1 } as const;
const list: BlockBuildersWithoutIdAndDefaults = {
	rocketengine: {
		limitFamily: "engine",
		displayName: "Rocket Engine",
		description: "Engines your rocket into the space and onto the ground",
		page,
		heat,
		logic,
		mirror: {
			behaviour: "offset180",
		},
		limit: 50,
	},
	smallrocketengine: {
		limitFamily: "engine",
		displayName: "Small Rocket Engine",
		description: "Engines your rocket into the space and onto the ground, but smaller",
		page,
		heat,
		logic,
		mirror: {
			behaviour: "offset180",
		},
		limit: 50,
	},
};
export const RocketBlocks = BlockCreation.arrayFromObject(list);
