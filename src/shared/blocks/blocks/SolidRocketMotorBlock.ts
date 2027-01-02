import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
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
	inputOrder: ["ignite", "surfaceArea", "grain", "flameColor"],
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
			tooltip: "How much fuel burns at once: more pushes harder, for a shorter time",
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
		grain: {
			displayName: "Grain",
			tooltip: "Below 0 starts strong and fades, above 0 builds up. Same burn time",
			connectorHidden: true,
			types: {
				number: {
					config: 0,
					clamp: {
						showAsSlider: true,
						min: -1,
						max: 1,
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
	ColBox: Part;
	Body: UnionOperation;
	EffectEmitter: Part & {
		Fire: ParticleEmitter;
	};
	Engine: Part & {
		VectorForce: VectorForce;
		Sound: Sound;
	};
};

/** Fraction of the length left once the fuel is gone: the casing's top */
const spentLength = 0.05;
/** The emitter's distance above the bottom face, as a fraction of the full length */
const emitterInset = 0.025;

/**
 * Shortens the Body from its bottom so its length is the fuel left, its top staying on the ColBox's.
 * The asset's Body has RootPriority -1: only clients shorten it, so picked as the assembly's root by its size it would
 * stop being the root here and not on the server, which freezes the machine
 */
const shape = (model: MotorModel, fuel: number) => {
	const colbox = model.ColBox;
	const full = colbox.Size.Y;
	const length = full * math.max(fuel, spentLength);
	const up = colbox.CFrame.UpVector;
	const top = colbox.Position.add(up.mul(full / 2));

	// the cylinder's axis is the union's X; Position, unlike CFrame, moves only this part within its welds
	const body = model.Body;
	body.Size = new Vector3(length, body.Size.Y, body.Size.Z);
	body.Position = top.sub(up.mul(length / 2));
	model.EffectEmitter.Position = top.sub(up.mul(length - full * emitterInset));
};

type FuelData = {
	readonly block: BlockModel;
	readonly fuel: number; // fraction left
};
const fuelDataType = t.interface({
	block: t.instance("Model").nominal("blockModel"),
	// not numberWithBounds, which lets NaN through
	fuel: t.custom((value): value is number => typeIs(value, "number") && value >= 0 && value <= 1),
});
const receiveFuel = ({ block, fuel }: FuelData) => {
	if (BlockManager.manager.id.get(block) !== SolidRocketMotorBlock.id) return;

	const model = block as MotorModel;
	if (!model.FindFirstChild("ColBox") || !model.FindFirstChild("Body") || !model.FindFirstChild("EffectEmitter")) {
		return;
	}

	const body = model.Body;
	if (body.AssemblyRootPart !== body) {
		shape(model, fuel);
		return;
	}

	// moving the root of an assembly its owner simulates stops it here, and the owner already sends the shortened
	// Body's own position, so the other parts move to it instead
	const colbox = model.ColBox;
	const full = colbox.Size.Y;
	const length = full * math.max(fuel, spentLength);
	const up = colbox.CFrame.UpVector;
	body.Size = new Vector3(length, body.Size.Y, body.Size.Z);
	const top = body.Position.add(up.mul(length / 2));
	colbox.Position = top.sub(up.mul(full / 2));
	model.EffectEmitter.Position = top.sub(up.mul(length - full * emitterInset));
};

export type { Logic as SolidRocketMotorBlockLogic };
@injectable
class Logic extends InstanceBlockLogic<typeof definition, MotorModel> {
	private readonly maxSoundVolume = 0.5;
	private readonly plumeAcceleration = 120;
	// seconds between relayed plume/volume-only updates; each goes to every other player
	private readonly relayInterval = 0.1;

	static readonly events = {
		fuel: new BlockSynchronizer<FuelData>("srm_fuel", fuelDataType, receiveFuel),
	} as const;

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
		let grain = 0;
		let state: "unlit" | "burning" | "spent" = "unlit";
		let elapsed = 0; // fraction of the burn time
		let force = 0;
		let burnTime = 0;
		let sentAcceleration: Vector3 | undefined;
		let sentVolume = 0;
		let sentAt = 0;
		let shapedFuel = 1;
		let sentFuel = 1;
		let sentFuelAt = 0;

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

		const shapeTo = (fuel: number) => {
			shapedFuel = fuel;
			shape(this.instance, fuel);
		};
		const sendFuel = () => {
			sentFuel = shapedFuel;
			sentFuelAt = os.clock();
			Logic.events.fuel.sendOrBurn({ block: this.instance, fuel: shapedFuel }, this);
		};

		const extinguish = () => {
			engine.VectorForce.Force = Vector3.zero;
			send(false);
		};

		this.onkFirstInputs(["surfaceArea", "grain"], (inputs) => {
			surfaceArea = inputs.surfaceArea;
			grain = inputs.grain;
		});

		// thrust runs linearly from 1 - grain/2 to 1 + grain/2 times the average, so the average and the total stay put
		const thrustFactor = () => 1 + 0.5 * grain * (2 * elapsed - 1);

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

			engine.VectorForce.Force = new Vector3(0, force * thrustFactor(), 0);
			this.output.burning.set("bool", true);
			send(true);
		});

		this.onTicc(({ dt }) => {
			if (state !== "burning") return;

			elapsed = math.min(1, elapsed + dt / burnTime);
			const burnt = elapsed + 0.5 * grain * (elapsed * elapsed - elapsed);
			const fuel = math.max(0, 1 - burnt);
			this.output.fuel.set("number", fuel * 100);

			if (grain !== 0) {
				engine.VectorForce.Force = new Vector3(0, force * thrustFactor(), 0);
			}

			if (elapsed >= 1) {
				state = "spent";
				this.output.burning.set("bool", false);
				extinguish();
				shapeTo(0);
				sendFuel();
				return;
			}

			// in steps of a hundredth: each one resizes a welded union
			if (shapedFuel - fuel >= 0.01) shapeTo(fuel);
			if (sentFuel !== shapedFuel && os.clock() - sentFuelAt >= this.relayInterval) sendFuel();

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
			this.output.burning.set("bool", false);
			extinguish();
		});
	}
}

const ponder = BlockCreation.ponder((p) => {
	p.setTitle("Solid Rocket Motor", "One burn, then it is spent")
		.step(5, (s) =>
			s
				.placeBlock("motor", "solidrocketmotor", CFrame.identity)
				.highlightBlock(
					"motor",
					"It pushes toward its top, and the flame comes out of its bottom. Only its top welds to other blocks",
				),
		)
		.step(6, (s) =>
			s.text(
				"Ignite, F by default, lights it once. It then burns until the fuel runs out, and nothing can stop it. It shortens from the bottom as it burns: what is left is the fuel",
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
		)
		.step(6, (s) =>
			s.text(
				"Grain shapes the thrust over the burn: at -1 it starts at 150% and falls to 50%, at 1 it builds from 50% to 150%",
			),
		);
});

export const SolidRocketMotorBlock = {
	...BlockCreation.defaults,
	id: "solidrocketmotor",
	displayName: "Solid Rocket Motor",
	description: "Burns once until its fuel runs out. Wider is stronger, longer lasts longer",
	search: { partialAliases: ["srb", "booster", "solid"] },
	limitFamily: "engine",
	limit: 50,
	heat: { kind: "rocket", generation: 1, max: 1 },
	physics: { breakBlast: { radius: 8, pressure: 1200 } },

	logic: { definition, ctor: Logic, events: Logic.events },
	ponder,
} as const satisfies BlockBuilder;
