import { RunService } from "@rbxts/services";
import { Element } from "engine/shared/Element";
import { t } from "engine/shared/t";
import { CalculatableBlockLogic, InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { ConfigSequences } from "shared/blockLogic/ConfigSequences";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { PublicEffects } from "shared/blocks/PublicEffects";
import { BlockManager } from "shared/building/BlockManager";
import { Colors } from "shared/Colors";
import { AssetUtils } from "shared/utils/AssetUtils";
import type {
	AllInputKeysToObject,
	AllOutputKeysToObject,
	BlockLogicArgs,
	BlockLogicFullBothDefinitions,
	BlockLogicFullInputDef,
	InstanceBlockLogicArgs,
} from "shared/blockLogic/BlockLogic";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { BlockBuilder, LogicPreview } from "shared/blocks/Block";

const defaultParticleID = "14198353638";

export namespace ParticleEmitter {
	const definition = {
		input: {
			particle: {
				displayName: "Configured particle",
				types: {
					particle: {
						config: {
							particleID: defaultParticleID,
						},
					},
				},
				configHidden: true,
			},
			enabled: {
				displayName: "Enabled",
				types: {
					bool: {
						config: true,
					},
				},
			},
			emit: {
				// this was added
				displayName: "Emit",
				types: {
					bool: {
						config: false,
					},
				},
			},
		},
		output: {},
	} satisfies BlockLogicFullBothDefinitions;

	type ParticleEmitterBlock = BlockModel & {
		Body: BasePart & {
			ParticleEmitter: ParticleEmitter;
		};
	};

	/**
	 * The enum-valued fields arrive as the element key, not as an EnumItem — `ParticleValue` declares them as
	 * `Enum.*` but the creator block stores what its enum input produced, which is why every use below casts.
	 * Checking membership here is what keeps `Enum.X[…]` from indexing with a name that does not exist: that
	 * raises, and this handler runs on every client receiving the broadcast.
	 */
	const oneOf = <T extends string>(...names: readonly T[]) =>
		t.custom((value): value is T => typeIs(value, "string") && names.contains(value as T));

	const numberOrSequence = ConfigSequences.tNumber;

	/** The creator block's particle as other players receive it: the id as a number */
	type SentParticle = Omit<BlockLogicTypes.ParticleValue, "particleID"> & { readonly particleID?: number };
	const particleValueType = t.intersection(
		t.partial({
			particleID: AssetUtils.tId,
			flipbookLayout: oneOf("None", "Grid2x2", "Grid4x4", "Grid8x8"),
			flipbookMode: oneOf("Loop", "OneShot", "PingPong", "Random"),
			orientation: oneOf("FacingCamera", "FacingCameraWorldUp", "VelocityParallel", "VelocityPerpendicular"),
			emissionDirection: oneOf("Top", "Bottom", "Front", "Back", "Left", "Right"),
			shape: oneOf("Box", "Cylinder", "Disc", "Sphere"),
			shapeInOut: oneOf("InAndOut", "Inward", "Outward"),
			shapeStyle: oneOf("Volume", "Surface"),

			acceleration: t.vector3,
			spreadAngle: t.vector3,
			color: ConfigSequences.tColor,

			// bounds mirror the creator block's own clamps
			transparency: numberOrSequence(0, 1),
			timeScale: t.numberWithBounds(0, 1),
			lifetime: numberOrSequence(0, 20),
			velocityInheritance: t.number,
			rotationSpeed: numberOrSequence(),
			brightness: t.number,
			rotation: numberOrSequence(),
			squash: numberOrSequence(),
			speed: numberOrSequence(),
			rate: t.number,
			size: numberOrSequence(),
			drag: t.number,

			lockedToPart: t.boolean,

			flipbookFramerate: numberOrSequence(0, 30),
			flipbookStartRandom: t.boolean,
			lightEmission: t.numberWithBounds(0, 1),
			lightInfluence: t.numberWithBounds(0, 1),
			zOffset: t.number,
			shapePartial: t.numberWithBounds(0, 1),
			windAffectsDrag: t.boolean,
		}),
	) as unknown as t.Type<SentParticle>;

	type UpdateData = t.Infer<typeof updateDataType>;
	const updateDataType = t.interface({
		block: t.instance("Model").nominal("blockModel").as<ParticleEmitterBlock>(),
		properties: particleValueType,
		enabled: t.boolean,
		/** Whether `properties` moved, so a bare toggle costs one property write instead of the whole sweep. */
		propertiesChanged: t.boolean,
	});

	type EmitData = t.Infer<typeof emitDataType>;
	const emitDataType = t.interface({
		block: t.instance("Model").nominal("blockModel").as<ParticleEmitterBlock>(),
		/** Monotonic. A joining player is replayed the latest value and adopts it without emitting. */
		count: t.number,
	});

	/** Blocks whose properties this client has applied at least once. */
	const applied = new Set<ParticleEmitterBlock>();

	/** Missing once the block has broken: the debris timer destroys its parts */
	const emitterOf = (block: ParticleEmitterBlock) =>
		block.FindFirstChild("Body")?.FindFirstChild("ParticleEmitter") as ParticleEmitter | undefined;

	const updateParametersFunc = ({ properties, block, enabled, propertiesChanged }: UpdateData) => {
		if (!PublicEffects.isShown("publicParticles", block)) return;
		const emitter = emitterOf(block);
		if (!emitter) return;
		emitter.Enabled = enabled;

		// A replayed payload carries whatever flag its last send had, so a joining player whose first payload
		// was a bare toggle still applies once.
		if (!propertiesChanged && applied.has(block)) return;
		if (!applied.has(block)) {
			applied.add(block);
			block.Destroying.Connect(() => applied.delete(block));
		}

		emitter.Texture = properties.particleID !== undefined ? AssetUtils.uri(properties.particleID) : "";
		if (properties.rate !== undefined) emitter.Rate = properties.rate;
		if (properties.flipbookLayout !== undefined)
			emitter.FlipbookLayout = Enum.ParticleFlipbookLayout[properties.flipbookLayout as never];
		if (properties.flipbookMode !== undefined)
			emitter.FlipbookMode = Enum.ParticleFlipbookMode[properties.flipbookMode as never];
		if (properties.flipbookFramerate !== undefined)
			emitter.FlipbookFramerate = ConfigSequences.toNumberRange(properties.flipbookFramerate);
		if (properties.flipbookStartRandom !== undefined) emitter.FlipbookStartRandom = properties.flipbookStartRandom;
		if (properties.lightEmission !== undefined) emitter.LightEmission = properties.lightEmission;
		if (properties.lightInfluence !== undefined) emitter.LightInfluence = properties.lightInfluence;
		if (properties.zOffset !== undefined) emitter.ZOffset = properties.zOffset;
		if (properties.shapePartial !== undefined) emitter.ShapePartial = properties.shapePartial;
		if (properties.windAffectsDrag !== undefined) emitter.WindAffectsDrag = properties.windAffectsDrag;
		if (properties.speed !== undefined) emitter.Speed = ConfigSequences.toNumberRange(properties.speed);
		if (properties.acceleration !== undefined) emitter.Acceleration = properties.acceleration;
		if (properties.color !== undefined) emitter.Color = ConfigSequences.toColorSequence(properties.color);
		if (properties.lifetime !== undefined) {
			const lifetime = properties.lifetime;
			emitter.Lifetime = typeIs(lifetime, "number")
				? new NumberRange(lifetime * 0.95, lifetime * 1.05)
				: ConfigSequences.toNumberRange(lifetime);
		}
		if (properties.rotation !== undefined) emitter.Rotation = ConfigSequences.toNumberRange(properties.rotation);
		if (properties.rotationSpeed !== undefined)
			emitter.RotSpeed = ConfigSequences.toNumberRange(properties.rotationSpeed);
		if (properties.squash !== undefined) emitter.Squash = ConfigSequences.toNumberSequence(properties.squash);
		if (properties.transparency !== undefined)
			emitter.Transparency = ConfigSequences.toNumberSequence(properties.transparency);
		if (properties.spreadAngle !== undefined)
			emitter.SpreadAngle = new Vector2(properties.spreadAngle.X, properties.spreadAngle.Y);
		if (properties.velocityInheritance !== undefined) emitter.VelocityInheritance = properties.velocityInheritance;
		if (properties.lockedToPart !== undefined) emitter.LockedToPart = properties.lockedToPart;
		if (properties.orientation !== undefined)
			emitter.Orientation = Enum.ParticleOrientation[properties.orientation as never];
		if (properties.brightness !== undefined) emitter.Brightness = properties.brightness;
		if (properties.timeScale !== undefined) emitter.TimeScale = properties.timeScale;
		if (properties.size !== undefined) emitter.Size = ConfigSequences.toNumberSequence(properties.size);
		if (properties.drag !== undefined) emitter.Drag = properties.drag;

		if (properties.emissionDirection !== undefined)
			emitter.EmissionDirection = Enum.NormalId[properties.emissionDirection as never];
		if (properties.shape !== undefined) emitter.Shape = Enum.ParticleEmitterShape[properties.shape as never];
		if (properties.shapeInOut !== undefined)
			emitter.ShapeInOut = Enum.ParticleEmitterShapeInOut[properties.shapeInOut as never];
		if (properties.shapeStyle !== undefined)
			emitter.ShapeStyle = Enum.ParticleEmitterShapeStyle[properties.shapeStyle as never];
	};

	/** Last count seen per block, so a replayed payload is adopted rather than fired. */
	const emitted = new Map<ParticleEmitterBlock, number>();

	const emitState = ({ block, count }: EmitData) => {
		if (!PublicEffects.isShown("publicParticles", block)) return;
		const previous = emitted.get(block);
		if (previous === undefined) {
			// first payload for this block on this client: a joining player is caught up, not made to emit
			emitted.set(block, count);
			block.Destroying.Connect(() => emitted.delete(block));
			return;
		}

		emitted.set(block, count);
		if (count <= previous) return;

		emitterOf(block)?.Emit(count - previous);
	};

	const stopParticles = (block: ParticleEmitterBlock) => {
		const emitter = emitterOf(block);
		if (!emitter) return;

		emitter.Enabled = false;
		emitter.Clear();
	};
	PublicEffects.register("publicParticles", (shouldStop) => {
		for (const block of applied) {
			if (shouldStop(block)) stopParticles(block);
		}
		for (const [block] of emitted) {
			if (shouldStop(block)) stopParticles(block);
		}
	});

	const events = {
		updateParameters: new BlockSynchronizer<UpdateData>("particle_update", updateDataType, updateParametersFunc),
		emit: new BlockSynchronizer<EmitData>("particle_emit", emitDataType, emitState),
	} as const;

	export class Logic extends InstanceBlockLogic<typeof definition, ParticleEmitterBlock> {
		static readonly events = events;

		constructor(block: InstanceBlockLogicArgs) {
			super(definition, block);

			const emitNode = this.initializeInputCache("emit");
			const particleNode = this.initializeInputCache("particle");
			let count = 0;

			this.event.subscribe(RunService.PostSimulation, () => {
				if (!updateNextTick) return;
				updateNextTick = false;
				if (emitNode.tryGet() ?? false) events.emit.send({ block: this.instance, count: ++count });
			});

			let updateNextTick = false;
			this.onTicc(() => (updateNextTick = true));

			// One payload: a synchronizer replays only its last one per block, so a joining player would
			// otherwise get whichever of the two arrived most recently and default the other.
			const sendState = (enabled: boolean, particle: BlockLogicTypes.ParticleValue, propertiesChanged: boolean) =>
				events.updateParameters.sendOrBurn(
					{
						block: this.instance,
						properties: { ...particle, particleID: AssetUtils.idOf(particle.particleID) },
						enabled,
						propertiesChanged,
					},
					this,
				);

			this.onk(["enabled", "particle"], ({ enabled, particle, particleChanged }) =>
				sendState(enabled, particle, particleChanged),
			);

			this.onDisable(() => {
				if (this.isDestroying()) return;

				const particle = particleNode.tryGet();
				if (particle) sendState(false, particle, false);
			});
		}
	}

	const ponder = BlockCreation.ponder((p) =>
		p
			.setTitle("Particle Emitter", "Emitting particles")
			.step(4, (s) =>
				s
					.placeBlock("bpe0", "particleemitter", new CFrame(4, 0, 0))
					.highlightBlock("bpe0", "The Particle Emitter sends out particles"),
			)
			.step(4, (s) =>
				s
					.placeBlock("bpc0", "particlecreator", new CFrame(-4, 0, 0))
					.highlightBlock("bpc0", "A Particle Creator decides what they look like"),
			)
			.step(2, (s) =>
				s
					.createMarker("mi0", "bpe0", "input", "particle")
					.createMarker("mo0", "bpc0", "output", "output")
					.highlightBlock("bpe0", "Wire the Creator into the Emitter's Particle input"),
			)
			.step(4, (s) =>
				s
					.connectMarkers("mo0", "mi0")
					.highlightBlock("bpe0", "Now the Emitter sends out the Creator's particles")
					.text("Connected", new Vector3(0, 1.5, 0)),
			),
	);

	export const Block = {
		...BlockCreation.defaults,
		id: "particleemitter",
		logicPriority: BlockCreation.priority.Output,
		displayName: "Particle Emitter",
		description: `Spawns various prepared particles.`,

		limit: 20,

		logic: { definition, ctor: Logic, events },
		ponder,
	} as const satisfies BlockBuilder;
}

namespace ParticleCreator {
	const cnum = (config: number) => ({ number: { config } });
	const cnumrange = (config: number, min: number, max: number) => ({
		number: {
			config,
			clamp: {
				min,
				max,
				step: 0.01,
				showAsSlider: true,
			},
		},
	});
	/** Range inputs feed the emitter's NumberRange properties, curve inputs its NumberSequence ones */
	const cseq = (config: number, sequence: BlockLogicTypes.ConfigSequenceShape) => ({ number: { config, sequence } });
	const defaultNum = cnum(0);
	const defaultBool = { bool: { config: false } };
	const defaultVec = { vector3: { config: Vector3.zero } };
	const defaultNumRange = cnumrange(0, 0, 1);

	const stringIdType = {
		string: {
			config: defaultParticleID,
			imageId: true,
		},
	};

	const inpCreate = <T extends BlockLogicFullInputDef["types"]>(
		displayName: string,
		description: string,
		types: T,
	) => ({
		displayName,
		description,
		types,
	});

	const inpCreateEnum = <T extends BlockLogicFullInputDef["types"]>(
		displayName: string,
		description: string,
		types: T,
	) => ({ ...inpCreate(displayName, description, types), connectorHidden: true });

	const enumOptionGenerate = (base: string, options: string[]) => {
		const res: Record<string, { displayName: string }> = {};
		for (const v of options) res[v] = { displayName: `${base} ${v}` };
		return res;
	};

	/** Everything but the flipbook, which the Particle Flipbook block adds */
	type CreatorParticle = Omit<BlockLogicTypes.ParticleValue, keyof BlockLogicTypes.ParticleFlipbookValue>;

	const definition = {
		inputOrder: [
			"particleID",
			"color",
			"size",
			"speed",
			"rate",
			"lifetime",
			"rotation",
			"rotationSpeed",
			"transparency",
			"orientation",
			"squash",
			"acceleration",
			"spreadAngle",
			"velocityInheritance",
			"brightness",
			"lightEmission",
			"lightInfluence",
			"zOffset",
			"drag",
			"windAffectsDrag",
			"timeScale",
			"lockedToPart",
			"emissionDirection",
			"shape",
			"shapeInOut",
			"shapeStyle",
			"shapePartial",
		] as const satisfies (keyof CreatorParticle)[],
		input: {
			particleID: inpCreate("Particle", "ID of the particle.", stringIdType),
			rotation: inpCreate("Rotation", "The rotation. Speaks for itself", cseq(0, "range")),
			rotationSpeed: inpCreate("Rotation Speed", "How fast your particles will rotate", cseq(0, "range")),
			transparency: inpCreate("Transparency", "It's like opaque-ness but the other way around", {
				number: { ...defaultNumRange.number, sequence: "curve" as const },
			}),
			color: inpCreate("Color", "The color of the spawned particles", {
				color: { config: Colors.white, sequence: "curve" as const },
			}),
			squash: inpCreate("Squash", "How squashed will the particles be", cseq(0, "curve")),
			lifetime: inpCreate("Lifetime", "How long will your particle exist until despawning", cseq(5, "range")),
			acceleration: inpCreate("Acceleration", "The acceleration of the spawned partice", defaultVec),
			speed: inpCreate("Particle Speed", "The speed. Ka-Chau.", cseq(2, "range")),
			rate: inpCreate("Spawn Rate", "How often the particles will spawn", cnum(5)),
			brightness: inpCreate("Brightness", "How bright the particle's texture is", cnum(1)),
			lightEmission: {
				displayName: "Light Emission",
				tooltip: "0 covers the colors behind, 1 brightens them, for fire and sparks",
				types: cnumrange(0, 0, 1),
			},
			lightInfluence: {
				displayName: "Light Influence",
				tooltip: "How much the world's lighting darkens or tints the particles: 0 ignores it",
				types: cnumrange(0.5, 0, 1),
			},
			zOffset: {
				displayName: "Z Offset",
				tooltip: "Draws particles this many studs closer to the camera, without moving them",
				types: defaultNum,
			},
			size: inpCreate("Size", "The size of the partice", cseq(1, "curve")),
			drag: inpCreate("Drag", "How fast the particle will decelerate", defaultNum),
			windAffectsDrag: {
				displayName: "Wind Affects Drag",
				tooltip: "Particles with Drag drift with the world's wind, where the map has one",
				types: defaultBool,
			},
			velocityInheritance: inpCreate("Velocity Inheritance", "", defaultNum),
			timeScale: inpCreate("Time Scale", "The speed of animation of the particle.", cnumrange(1, 0, 1)),
			spreadAngle: inpCreate(
				"Spread Angle",
				"The direction particles will spread. Z-axis isn't used.",
				defaultVec,
			),
			lockedToPart: inpCreate(
				"Locked To Part",
				"Determines if the particle gets affected by the spawner's movement",
				defaultBool,
			),
			orientation: inpCreateEnum("Orientation", "Which way the paricle will be facing", {
				enum: {
					config: "FacingCamera",
					elements: {
						FacingCamera: { displayName: "Facing Camera" },
						FacingCameraWorldUp: { displayName: "Facing Camera World Up" },
						VelocityParallel: { displayName: "Velocity Parallel" },
						VelocityPerpendicular: { displayName: "Velocity Perpendicular" },
					},
					elementOrder: ["FacingCamera", "FacingCameraWorldUp", "VelocityParallel", "VelocityPerpendicular"],
				},
			}),
			emissionDirection: inpCreateEnum("Emission Direction", "Which way the paricle will be facing", {
				enum: {
					config: "Top",
					elements: enumOptionGenerate("Emissions facing", [
						"Top",
						"Bottom",
						"Front",
						"Back",
						"Left",
						"Right",
					]),
					elementOrder: ["Top", "Bottom", "Front", "Back", "Left", "Right"],
				},
			}),
			shape: inpCreateEnum("Emission Shape", "Kinda hard to explain. Check it out yourself.", {
				enum: {
					config: "Box",
					elements: enumOptionGenerate("Shape -", ["Box", "Cylinder", "Disc", "Sphere"]),
					elementOrder: ["Box", "Cylinder", "Disc", "Sphere"],
				},
			}),
			shapeInOut: inpCreateEnum(
				"Shape In/Out",
				"Determines if the particle will be emitted inwards or outwards",
				{
					enum: {
						config: "Outward",
						elements: enumOptionGenerate("Emits ", ["InAndOut", "Inward", "Outward"]),
						elementOrder: ["InAndOut", "Inward", "Outward"],
					},
				},
			),
			shapeStyle: inpCreateEnum("Shape style", "Determines how particles will spread around", {
				enum: {
					config: "Volume",
					elements: enumOptionGenerate("Follow", ["Volume", "Surface"]),
					elementOrder: ["Volume", "Surface"],
				},
			}),
			shapePartial: {
				displayName: "Shape Partial",
				tooltip: "How much of the shape emits, like a cylinder's top or a disc's hole",
				types: cnumrange(1, 0, 1),
			},
		} satisfies { [k in keyof CreatorParticle]: BlockLogicFullInputDef },
		output: {
			output: {
				displayName: "Output particle",
				types: ["particle"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends InstanceBlockLogic<typeof definition> {
		constructor(block: InstanceBlockLogicArgs) {
			super(definition, block);

			this.on((arg) => {
				const res = {} as Record<string, unknown>;
				for (const [k, _] of pairs(this.definition.input)) {
					res[k] = arg[k];
				}
				this.output.output.set("particle", res as BlockLogicTypes.ParticleValue);
			});
		}
	}

	export type PreviewGui = CanvasGroup & { Sheet: ImageLabel };
	export type Config = BlockCreation.DefinitionToConfig<typeof definition>;

	// A CanvasGroup rather than a clipping Frame: clipping by a rotated parent is unsupported (GuiObject.ClipsDescendants)
	export const createPreview = (Parent: Instance): PreviewGui =>
		Element.create(
			"CanvasGroup",
			{
				Name: "BlockParticlePreview",
				AnchorPoint: new Vector2(0.5, 0.5),
				Position: new UDim2(0.5, 0, 0.5, 0),
				SizeConstraint: Enum.SizeConstraint.RelativeYY,
				// a quarter of the screen height: the preview parent's UIScale of 8 multiplies a RelativeYY size (measured)
				Size: new UDim2(0.25 / 8, 0, 0.25 / 8, 0),
				BackgroundTransparency: 1,
				Parent,
			},
			{
				Sheet: Element.create("ImageLabel", {
					Size: new UDim2(1, 0, 1, 0),
					BackgroundTransparency: 1,
				}),
			},
		);

	/** The texture as the Creator's settings give it; a Particle Flipbook's preview draws its Creator's with this */
	export const drawTexture = (group: PreviewGui, config: Partial<Config>) => {
		group.Sheet.Image = `rbxassetid://${BlockCreation.defaultIfWiredUnset(config.particleID, definition.input.particleID.types.string.config)}`;
		// these inputs can hold a config sequence, which the image shows by its value at time 0
		group.Sheet.ImageColor3 = ConfigSequences.firstColor(
			BlockCreation.defaultIfWiredUnset(config.color, definition.input.color.types.color.config),
		);
		group.Sheet.ImageTransparency = ConfigSequences.firstNumber(
			BlockCreation.defaultIfWiredUnset(config.transparency, definition.input.transparency.types.number.config),
		);
		group.Rotation = ConfigSequences.firstNumber(
			BlockCreation.defaultIfWiredUnset(config.rotation, definition.input.rotation.types.number.config),
		);
	};

	/** Seconds a particle lives, the first of a range: a One Shot flipbook plays its frames over it */
	export const lifetimeOf = (config: Partial<Config>) =>
		ConfigSequences.firstNumber(
			BlockCreation.defaultIfWiredUnset(config.lifetime, definition.input.lifetime.types.number.config),
		);

	const preview = BlockCreation.preview(definition, createPreview, drawTexture);

	export const Block = {
		...BlockCreation.defaults,
		id: `particlecreator`,
		displayName: `Particle Creator`,
		description: `Creates the particle. Pass the result of the configuration to ${ParticleEmitter.Block.displayName}!`,

		logic: { definition, ctor: Logic, preview },
	};
}

namespace ParticleFlipbook {
	const flipbookId = "particleflipbook";

	const definition = {
		inputOrder: ["particle", "flipbookLayout", "flipbookMode", "flipbookFramerate", "flipbookStartRandom"],
		input: {
			particle: {
				displayName: "Particle",
				types: { particle: { config: { particleID: defaultParticleID } } },
				configHidden: true,
			},
			flipbookLayout: {
				displayName: "Layout",
				tooltip: "How the texture is cut into frames. The texture must be 1024 by 1024",
				types: {
					enum: {
						config: "None",
						elements: {
							None: { displayName: "None" },
							Grid2x2: { displayName: "Grid 2x2" },
							Grid4x4: { displayName: "Grid 4x4" },
							Grid8x8: { displayName: "Grid 8x8" },
						},
						elementOrder: ["None", "Grid2x2", "Grid4x4", "Grid8x8"],
					},
				},
				connectorHidden: true,
			},
			flipbookMode: {
				displayName: "Mode",
				types: {
					enum: {
						config: "Loop",
						elements: {
							Loop: { displayName: "Loop", tooltip: "Plays the frames in order, over and over" },
							OneShot: {
								displayName: "One Shot",
								tooltip: "Plays the frames once over each particle's Lifetime, ignoring Framerate",
							},
							PingPong: { displayName: "Ping Pong", tooltip: "Plays the frames forward, then backward" },
							Random: { displayName: "Random", tooltip: "Fades between frames in a random order" },
						},
						elementOrder: ["Loop", "OneShot", "PingPong", "Random"],
					},
				},
				connectorHidden: true,
			},
			flipbookFramerate: {
				displayName: "Framerate",
				tooltip: "Frames a second; a range gives each particle its own",
				unit: "frames/second",
				types: {
					number: {
						config: 1,
						sequence: "range" as const,
						clamp: { min: 0, max: 30, step: 0.01, showAsSlider: true },
					},
				},
			},
			flipbookStartRandom: {
				displayName: "Start Random",
				tooltip: "Each particle starts on a random frame",
				types: { bool: { config: false } },
			},
		},
		output: {
			output: {
				displayName: "Output particle",
				types: ["particle"],
			},
		},
	} satisfies BlockLogicFullBothDefinitions;

	class Logic extends CalculatableBlockLogic<typeof definition> {
		constructor(block: BlockLogicArgs) {
			super(definition, block);
		}

		protected override calculate({
			particle,
			flipbookLayout,
			flipbookMode,
			flipbookFramerate,
			flipbookStartRandom,
		}: AllInputKeysToObject<(typeof definition)["input"]>): AllOutputKeysToObject<(typeof definition)["output"]> {
			return {
				output: {
					type: "particle",
					value: { ...particle, flipbookLayout, flipbookMode, flipbookFramerate, flipbookStartRandom },
				},
			};
		}
	}

	type Config = BlockCreation.DefinitionToConfig<typeof definition>;
	type Playback = { readonly side: number; readonly mode: string; readonly fps: number };

	const framesPerSide: { readonly [k in string]?: number } = { None: 1, Grid2x2: 2, Grid4x4: 4, Grid8x8: 8 };

	/** How each preview with more than one frame plays */
	const playing = new Map<ParticleCreator.PreviewGui, Playback>();
	/** Previews whose frame loop is running, so an update never starts a second one */
	const looping = new Set<ParticleCreator.PreviewGui>();

	// fixme: row-major frame order is assumed, not checked against the engine
	const animate = (gui: ParticleCreator.PreviewGui) =>
		task.spawn(() => {
			looping.add(gui);
			let side = 0;
			let step = 0;
			while (gui.Parent) {
				const playback = playing.get(gui);
				if (!playback) break;
				if (playback.side !== side) {
					side = playback.side;
					step = 0;
				}

				const count = side * side;
				const frame =
					playback.mode === "Random"
						? math.random(0, count - 1)
						: playback.mode === "PingPong"
							? count - 1 - math.abs((step % (2 * count - 2)) - (count - 1))
							: step % count;
				gui.Sheet.Position = new UDim2(-(frame % side), 0, -math.floor(frame / side), 0);

				if (playback.fps > 0) step++;
				task.wait(playback.fps > 0 ? 1 / playback.fps : 0.25);
			}
			looping.delete(gui);
		});

	/** The settings of the Particle Creator the particle comes from, through any Flipbooks between */
	const creatorConfigOf = (block: BlockModel): Partial<ParticleCreator.Config> | undefined => {
		let current = block;
		for (let hop = 0; hop < 8; hop++) {
			const particle = (BlockManager.manager.config.get(current) as Partial<Config> | undefined)?.particle;
			if (particle?.type !== "wire") return;

			const { blockUuid } = particle.config as BlockLogicTypes.WireValue;
			const source = current.Parent?.FindFirstChild(blockUuid) as BlockModel | undefined;
			if (!source) return;

			const id = BlockManager.manager.id.get(source);
			if (id === ParticleCreator.Block.id) {
				return BlockManager.manager.config.get(source) as Partial<ParticleCreator.Config> | undefined;
			}
			if (id !== flipbookId) return;
			current = source;
		}
	};

	// the Creator's texture, cut and played as this block's settings say
	const preview: LogicPreview = (block, parent) => {
		const gui = ParticleCreator.createPreview(parent);
		const apply = () => {
			const config = (BlockManager.manager.config.get(block) ?? {}) as Partial<Config>;
			const creator = creatorConfigOf(block) ?? {};
			ParticleCreator.drawTexture(gui, creator);

			const layout = BlockCreation.defaultIfWiredUnset(
				config.flipbookLayout,
				definition.input.flipbookLayout.types.enum.config,
			);
			const side = framesPerSide[layout] ?? 1;
			gui.Sheet.Size = new UDim2(side, 0, side, 0);
			if (playing.get(gui)?.side !== side) gui.Sheet.Position = new UDim2(0, 0, 0, 0);
			if (side <= 1) {
				playing.delete(gui);
				return;
			}

			const mode = BlockCreation.defaultIfWiredUnset(
				config.flipbookMode,
				definition.input.flipbookMode.types.enum.config,
			);
			const framerate = ConfigSequences.firstNumber(
				BlockCreation.defaultIfWiredUnset(
					config.flipbookFramerate,
					definition.input.flipbookFramerate.types.number.config,
				),
			);
			// One Shot spreads the frames over a particle's lifetime instead of using Framerate
			const fps =
				mode === "OneShot" ? (side * side) / math.max(ParticleCreator.lifetimeOf(creator), 0.01) : framerate;

			playing.set(gui, { side, mode, fps: math.min(fps, 30) });
			if (!looping.has(gui)) animate(gui);
		};
		apply();

		return {
			update: apply,
			destroy: () => {
				playing.delete(gui);
				gui.Destroy();
			},
		};
	};

	const page = BlockCreation.page((article) => {
		article.addPage("Flipbooks");
		article.addHeader("A texture of frames");
		article.addBody(
			"A flipbook texture holds several pictures in a grid. Wire a Particle Creator into this block and this block into a Particle Emitter, and each particle shows one picture at a time instead of the whole grid.",
		);
		article.addBody(
			"<b>Layout</b> is how many pictures the grid has on each side. Flipbooks work only with textures of 1024 by 1024.",
		);
		article.addHeader("Playing the frames");
		article.addBody(
			"<b>Mode</b> picks the order, <b>Framerate</b> how many frames a second, and <b>Start Random</b> makes each particle begin on a random frame. One Shot ignores Framerate and spreads the frames over each particle's Lifetime.",
		);
	});

	export const Block = {
		...BlockCreation.defaults,
		id: flipbookId,
		displayName: "Particle Flipbook",
		description: "Plays a particle's texture as an animation, frame by frame",
		page,

		logic: { definition, ctor: Logic, preview },
		modelSource: {
			model: BlockCreation.Model.fAutoCreated("GenericLogicBlockPrefab", "FLIPBOOK"),
			category: () => BlockCreation.Categories.particle,
		},
	} as const satisfies BlockBuilder;
}

export type ParticleEmitterBlockLogic = typeof ParticleEmitter.Logic;
export const ParticleBlocks: readonly BlockBuilder[] = [
	ParticleCreator.Block,
	ParticleFlipbook.Block,
	ParticleEmitter.Block,
];
