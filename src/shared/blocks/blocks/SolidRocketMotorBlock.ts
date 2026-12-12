import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import { Colors } from "shared/Colors";
import { Sound } from "shared/Sound";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";
import type { ParticleEffect } from "shared/effects/ParticleEffect";
import type { SoundEffect } from "shared/effects/SoundEffect";

/** The Rocket Engine's force per 8 cubic studs, given here by a 2x2 cross-section */
const baseForce = 30_000;
/** Seconds a 2-stud-long motor burns at Surface Area 1 */
const baseBurnTime = 5;

const definition = {
	inputOrder: ["ignite", "surfaceArea", "flameColor"],
	outputOrder: ["burning", "fuel"],
	input: {
		ignite: {
			displayName: "Ignite",
			types: {
				bool: {
					config: false,
					control: {
						config: {
							enabled: true,
							key: "F",
							switch: false,
							reversed: false,
						},
						canBeSwitch: false,
						canBeReversed: false,
					},
				},
			},
		},
		surfaceArea: {
			displayName: "Surface Area",
			tooltip: "How much of the grain burns at once: more pushes harder for a shorter time, with the same fuel",
			connectorHidden: true,
			types: {
				number: {
					config: 1,
					clamp: {
						showAsSlider: true,
						min: 0.25,
						max: 4,
						step: 0.05,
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
		burning: {
			displayName: "Burning",
			types: ["bool"],
		},
		fuel: {
			displayName: "Fuel",
			unit: "Percentage",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

type MotorModel = BlockModel & {
	readonly ColBox: Part;
	readonly EffectEmitter: Part & {
		readonly Fire: ParticleEmitter;
	};
	readonly Engine: Part & {
		readonly VectorForce: VectorForce;
		readonly Sound: Sound;
	};
};

export type { Logic as SolidRocketMotorBlockLogic };
@injectable
class Logic extends InstanceBlockLogic<typeof definition, MotorModel> {
	private readonly maxSoundVolume = 0.5;
	private readonly plumeAcceleration = 120;
	/** Seconds between relayed updates that only turn the plume or change its volume; each one goes to every other player */
	private readonly relayInterval = 0.1;

	constructor(
		block: InstanceBlockLogicArgs,
		@inject private readonly soundEffect: SoundEffect,
		@inject private readonly particleEffect: ParticleEffect,
	) {
		super(definition, block);

		const size = this.instance.ColBox.Size;
		const emitter = this.instance.EffectEmitter.Fire;
		const engine = this.instance.Engine;
		const loudness = math.sqrt((size.X * size.Y * size.Z) / 8);

		const assetLifetime = emitter.Lifetime;
		let lifetime = assetLifetime;

		let surfaceArea = 1;
		let state: "unlit" | "burning" | "spent" = "unlit";
		let fuel = 1;
		let force = 0;
		let burnTime = 0;
		let sentAcceleration: Vector3 | undefined;
		let sentVolume = 0;
		let sentAt = 0;

		this.output.burning.set("bool", false);
		this.output.fuel.set("number", 100);

		const plume = () => this.instance.GetPivot().UpVector.mul(-this.plumeAcceleration);
		const volume = () => Sound.getWorldVolume(this.instance.GetPivot().Y) * this.maxSoundVolume * loudness;

		const send = (burning: boolean) => {
			const acceleration = plume();
			const vol = burning ? volume() : 0;
			sentAcceleration = acceleration;
			sentVolume = vol;
			sentAt = os.clock();

			emitter.Acceleration = acceleration;
			emitter.Enabled = burning;
			engine.Sound.Volume = vol;
			engine.Sound.Playing = burning;

			this.particleEffect.send(this.instance.PrimaryPart!, {
				particle: emitter,
				isEnabled: burning,
				acceleration,
				lifetime,
			});
			this.soundEffect.send(this.instance.PrimaryPart!, {
				sound: engine.Sound,
				isPlaying: burning,
				volume: vol,
			});
		};

		const extinguish = () => {
			engine.VectorForce.Force = Vector3.zero;
			send(false);
		};

		this.onkFirstInputs(["surfaceArea"], ({ surfaceArea: area }) => (surfaceArea = area));

		this.onk(["flameColor"], ({ flameColor }) => {
			emitter.Color = new ColorSequence([
				new ColorSequenceKeypoint(0, flameColor),
				new ColorSequenceKeypoint(0.0868, flameColor.Lerp(Colors.black, 0.0868)),
				new ColorSequenceKeypoint(1, Colors.black),
			]);

			this.particleEffect.send(this.instance.PrimaryPart!, {
				particle: emitter,
				colorSequence: emitter.Color,
			});
		});

		this.onk(["ignite"], ({ ignite }) => {
			if (!ignite || state !== "unlit") return;

			// thrust follows the cross-section, burn time the length, so the fuel follows the volume
			force = baseForce * ((size.X * size.Z) / 4) * surfaceArea;
			burnTime = (baseBurnTime * (size.Y / 2)) / surfaceArea;
			state = "burning";

			engine.VectorForce.Force = new Vector3(0, force, 0);
			this.output.burning.set("bool", true);
			send(true);
		});

		this.onTicc(({ dt }) => {
			if (state !== "burning") return;

			fuel = math.max(0, fuel - dt / burnTime);
			this.output.fuel.set("number", fuel * 100);

			if (fuel <= 0) {
				state = "spent";
				this.output.burning.set("bool", false);
				extinguish();
				return;
			}

			if (os.clock() - sentAt < this.relayInterval) return;
			if (
				(sentAcceleration ?? Vector3.zero).sub(plume()).Magnitude <= 1 &&
				math.abs(sentVolume - volume()) <= 0.005
			)
				return;

			send(true);
		});

		this.onEnable(() => {
			const scale = math.sqrt(BlockManager.manager.scale.get(this.instance)?.findMin() ?? 1);
			emitter.Size = new NumberSequence(
				emitter.Size.Keypoints.map((k) => new NumberSequenceKeypoint(k.Time, k.Value * scale, k.Envelope)),
			);
			lifetime = new NumberRange(assetLifetime.Min * scale, assetLifetime.Max * scale);
			emitter.Lifetime = lifetime;

			this.particleEffect.send(this.instance.PrimaryPart!, {
				particle: emitter,
				isEnabled: false,
				acceleration: emitter.Acceleration,
				scale,
				lifetime,
			});
		});

		this.onDisable(() => {
			if (this.isDestroying() || state !== "burning") return;
			extinguish();
		});
	}
}

const ponder = BlockCreation.ponder((p) => {
	p.setTitle("Solid Rocket Motor", "One burn, then it is spent")
		.step(5, (s) =>
			s
				.placeBlock("motor", "solidrocketmotor", CFrame.identity)
				.highlightBlock("motor", "It pushes toward its top, and the flame comes out of its bottom"),
		)
		.step(6, (s) =>
			s.text(
				"Ignite, F by default, lights it once. It then burns at full thrust until the fuel runs out, and nothing can stop it",
			),
		)
		.step(6, (s) =>
			s.text(
				"Scaled wider it pushes harder, scaled longer it burns longer. A 2x2x2 motor pushes like a Rocket Engine of its size for 5 seconds",
			),
		)
		.step(6, (s) =>
			s.text(
				"Surface Area is how much of the fuel burns at once: 2 pushes twice as hard for half as long, with the same fuel",
			),
		);
});

export const SolidRocketMotorBlock = {
	...BlockCreation.defaults,
	id: "solidrocketmotor",
	displayName: "Solid Rocket Motor",
	description:
		"Burns once at full thrust until its fuel runs out. Wider pushes harder, longer burns longer; Surface Area trades burn time for thrust.",
	search: { partialAliases: ["srb", "booster", "solid"] },
	limitFamily: "engine",
	limit: 50,
	heat: { kind: "rocket", generation: 1, max: 1 },

	logic: { definition, ctor: Logic },
	ponder,
} as const satisfies BlockBuilder;
