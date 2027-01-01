import { Element } from "engine/shared/Element";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { ParticleEffect } from "shared/effects/ParticleEffect";
import { SoundEffect } from "shared/effects/SoundEffect";
import { RemoteEvents } from "shared/RemoteEvents";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

/** How long the smoke shows, and so how long fire stays suppressed inside the radius. */
export const SMOKE_SECONDS = 2;

const definition = {
	input: {
		extinguish: {
			displayName: "Extinguish",
			types: {
				bool: {
					config: false,
					control: {
						config: {
							enabled: true,
							key: "V",
							switch: false,
							reversed: false,
						},
						canBeSwitch: false,
						canBeReversed: false,
					},
				},
			},
		},
		radius: {
			displayName: "Radius",
			types: {
				number: {
					config: 20,
					clamp: {
						showAsSlider: true,
						min: 1,
						max: 35,
					},
				},
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type BombModel = BlockModel & {
	readonly Body: BasePart & {
		SmokeSound: Sound;
		ParticleEmitter: ParticleEmitter;
	};
	readonly Cap: MeshPart;
	readonly Charge: BasePart;
};

/** How much bigger than as modelled the smoke shows: the default radius gives the modelled size */
const smokeScale = (radius: number) => radius / definition.input.radius.types.number.config;

/** Server-only: pops the cap and shows the smoke. False if this bomb already went off */
export const popExtinguisherCap = (model: BlockModel, part: BasePart, radius: number): boolean => {
	const block = model as BombModel;
	if (!block.FindFirstChild("Charge")) return false;

	const force = math.sqrt(radius) * block.Cap.Mass * 50;
	block.Charge.Destroy();
	block.Cap.CanCollide = false;
	block.Cap.CanQuery = false;
	block.Cap.SetNetworkOwner(undefined); // undefined = server
	block.Cap.ApplyImpulse(block.Cap.GetPivot().UpVector.mul(force));

	SoundEffect.instance?.send(part, { sound: block.Body.SmokeSound, isPlaying: true, volume: 1 });

	const particle = block.Body.ParticleEmitter;
	ParticleEffect.instance?.send(part, {
		particle,
		isEnabled: true,
		scale: smokeScale(radius),
		duration: SMOKE_SECONDS,
	});

	return true;
};

export type { Logic as ExtinguisherBombBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, BombModel> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const inst = this.instance;
		const pp = inst.PrimaryPart;
		if (!pp) return;

		const radius = this.initializeInputCache("radius");

		this.on(({ extinguish }) => {
			if (!extinguish) return;

			RemoteEvents.Extinguish.send({
				part: pp,
				radius: radius.get(),
			});

			this.disable();
		});
	}
}

const ponder = BlockCreation.ponder((p) => {
	const radius = 10;
	const burning = ["near1", "near2", "far"];

	p.setTitle("Extinguisher Bomb", "Putting out fire")
		.step(4, (s) => {
			s.placeBlock("near1", "block", new CFrame(-4, 0, -3))
				.placeBlock("near2", "block", new CFrame(4, 0, 3))
				.placeBlock("far", "block", new CFrame(13, 0, -2));
			for (const uid of burning) s.burn(uid);
			s.text("Three blocks are on fire");
		})
		.step(4, (s) =>
			s
				.placeBlock("bomb", "extinguisherbomb", CFrame.identity, {
					radius: { type: "number", config: radius },
				})
				.highlightBlock("bomb", "The Extinguisher Bomb puts out fire around it"),
		)
		.step(4, (s) => {
			const area = Element.create("Part", {
				Shape: Enum.PartType.Ball,
				Size: Vector3.one.mul(radius * 2),
				Position: s.at("bomb").Position,
				Anchored: true,
				CanCollide: false,
				CanQuery: false,
				CanTouch: false,
				CastShadow: false,
				Material: Enum.Material.SmoothPlastic,
				Color: Color3.fromRGB(150, 200, 255),
				Transparency: 0.85,
				Parent: s.ponder.world,
			});
			s.ponder.scene.onDestroy(() => area.Destroy());
			s.text(`Radius sets how far it reaches, up to ${definition.input.radius.types.number.clamp.max} studs`);
		})
		.step(6, (s) => {
			s.text("Press its key, V by default: it goes off once, and fire within the radius goes out");

			const bomb = s.model<BombModel>("bomb");
			const cap = bomb.Cap;
			const capFrom = s.at("bomb", cap);
			bomb.Charge.Destroy();
			s.ponder.runner.tween(s.step, 1, (alpha) => {
				cap.CFrame = capFrom.add(new Vector3(0, 8 * alpha, 0)).mul(CFrame.Angles(alpha * 3, 0, alpha * 2));
				cap.Transparency = alpha;
			});

			const smoke = bomb.Body.ParticleEmitter;
			const scale = smokeScale(radius);
			smoke.Size = new NumberSequence(
				smoke.Size.Keypoints.map((k) => new NumberSequenceKeypoint(k.Time, k.Value * scale, k.Envelope)),
			);
			smoke.Enabled = true;
			let elapsed = 0;
			s.loop((dt) => {
				elapsed += dt;
				if (elapsed >= SMOKE_SECONDS) smoke.Enabled = false;
			});

			// as the server's overlap query: a block goes out once any of its bounds is within the radius
			const center = s.at("bomb").Position;
			for (const uid of burning) {
				const offset = s.at(uid).Position.sub(center);
				const outside = new Vector3(
					math.max(math.abs(offset.X) - 1, 0),
					math.max(math.abs(offset.Y) - 1, 0),
					math.max(math.abs(offset.Z) - 1, 0),
				);
				if (outside.Magnitude <= radius) s.putOut(uid);
			}
		})
		.step(5, (s) =>
			s.highlightBlock(
				"far",
				`Fire outside the radius keeps burning. Inside it, fire cannot start again for ${SMOKE_SECONDS} seconds`,
			),
		);
});

export const ExtinguisherBombBlock = {
	...BlockCreation.defaults,
	id: "extinguisherbomb",
	displayName: "Extinguisher Bomb",
	description: "Extinguishes fire on nearby blocks within the configured radius.",
	search: { partialAliases: ["fire"] },
	limit: 100,

	logic: { definition, ctor: Logic },
	ponder,
} as const satisfies BlockBuilder;
