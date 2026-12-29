import { t } from "engine/shared/t";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { BlockLogicFullInputDef } from "shared/blockLogic/BlockLogic";
import type { SoundLogic } from "shared/blockLogic/SoundLogic";

type LEnum<T extends string> = {
	readonly config: NoInfer<T>;
	readonly elementOrder: NoInfer<readonly T[]>;
	readonly elements: BlockLogicTypes.Enum<T>["elements"];
};
/** Infers the T of the `enum` type because without this it returns Enum\<string\> which is not helpful */
export const inferEnumLogicType = <const T extends string>(value: LEnum<T>): LEnum<T> => value;

export namespace BlockLogicTypes {
	export type IdListOfType<T extends BlockLogicFullInputDef["types"]> = keyof T;
	export type TypeListOfType<T extends BlockLogicFullInputDef["types"]> = TypeListOfOutputTypea<
		keyof T & keyof Primitives
	>;

	export type IdListOfOutputType<T extends readonly (keyof Primitives)[]> = T[number];
	export type TypeListOfOutputType<T extends readonly (keyof Primitives)[]> = TypeListOfOutputTypea<T[number]>;

	type TypeListOfOutputTypea<T extends keyof Primitives> = Primitives[T]["config"];

	type BCType<TDefault, TConfig> = {
		readonly config: TConfig;

		/** @deprecated Used only to indicate the type for the type system */
		readonly default: TDefault;
	};
	type BCPrimitive<TDefault> = BCType<TDefault, TDefault>;

	export type UnsetValue = { readonly ___nominal: "Unset" };
	export type Unset = BCPrimitive<UnsetValue>;

	export type WireValue = {
		/** OUTPUT block uiid */
		readonly blockUuid: BlockUuid;

		/** OUTPUT connector name */
		readonly connectionName: BlockConnectionName;

		readonly prevConfig: PlacedBlockConfig[string] | undefined;
	};
	export type Wire = BCPrimitive<WireValue>;

	export type BoolControls = {
		readonly config: {
			readonly enabled: boolean;
			readonly key: string;
			readonly switch: boolean;
			readonly reversed: boolean;
		};
		readonly canBeSwitch: boolean;
		readonly canBeReversed: boolean;
	};
	export type Bool = BCPrimitive<boolean> & {
		readonly control?: BoolControls;
	};

	export type NumberControlModesResetMode = "onRelease" | "onDoublePress" | "never";
	export type NumberControlModesSmoothMode =
		| "resetOnRelease"
		| "instantResetOnRelease"
		| "stopOnRelease"
		| "resetOnDoublePress"
		| "instantResetOnDoublePress"
		| "stopOnDoublePress"
		| "never";
	export interface NumberControlModes {
		readonly type: "smooth" | "instant";
		readonly smooth: {
			readonly speed: number;
			readonly mode: NumberControlModesSmoothMode;
		};
		readonly instant: {
			readonly mode: NumberControlModesResetMode;
		};
	}
	export interface NumberControlKey {
		readonly key: string | KeyCode;
		readonly value: number;
	}

	export type NumberControlKeys = readonly NumberControlKey[];
	export type NumberControl = {
		readonly config: {
			/** Starting value */
			readonly startValue: number;

			readonly enabled: boolean;
			readonly keys: NumberControlKeys;
			readonly mode: NumberControlModes;
		};
	};
	export type ConfigSequenceShape = "range" | "curve";

	export type Number = BCPrimitive<number> & {
		readonly control?: NumberControl;
		readonly clamp?: {
			readonly showAsSlider: boolean;
			readonly min: number;
			readonly max: number;
			readonly step?: number;
		};
		readonly sequence?: ConfigSequenceShape;
		/** As on {@link String} */
		readonly imageId?: boolean;
	};
	export type String = BCPrimitive<string> & {
		/** The value names an image: a decal id or a link entered in the config tool is replaced by its image's id */
		readonly imageId?: boolean;
		/** Text longer than a text box holds can be entered, in parts */
		readonly unlimited?: boolean;
	};
	export type Key = BCPrimitive<string>;
	export type Vec3 = BCPrimitive<Vector3> & {
		/** Config only: the input holds a list of Vector3 edited as rows, never a wire. Its `config` is that list. */
		readonly list?: boolean;
	};
	export type Color = BCPrimitive<Color3> & {
		readonly sequence?: ConfigSequenceShape;
	};
	export type Byte = BCPrimitive<number>;
	export type ByteArray = BCPrimitive<readonly number[]> & {
		readonly lengthLimit: number;
		/** Largest value an element may hold. A byte when omitted; the editor sizes its cells from this. */
		readonly valueLimit?: number;
	};
	export type Code = BCPrimitive<string> & {
		readonly lengthLimit: number;
	};
	/** A single-line arithmetic expression. Stored as a plain string; the editor draws it in math notation. */
	export type Expression = BCPrimitive<string>;

	type EnumElement = {
		readonly displayName: string;
		readonly tooltip?: string;
	};
	export type Enum<T extends string = string> = BCPrimitive<T> & {
		readonly elementOrder: readonly T[];
		readonly elements: { readonly [k in T]: EnumElement };
	};

	export type SoundEffect<T extends SoundLogic.Instances = SoundLogic.Instances> = {
		readonly type: T;
		readonly properties: Partial<Instances[T]>;
	};
	export type SoundValue = {
		readonly id: string;
		readonly effects?: readonly SoundEffect[];
		readonly speed?: number;
		readonly start?: number;
		readonly length?: number;
	};
	export type Sound = BCPrimitive<SoundValue>;

	//
	/** Set by the Particle Flipbook block, which adds them to the particle it passes on */
	export type ParticleFlipbookValue = {
		readonly flipbookLayout?: string;
		readonly flipbookMode?: string;
		readonly flipbookFramerate?: number | NumberSequence;
		readonly flipbookStartRandom?: boolean;
	};
	export type ParticleValue = ParticleFlipbookValue & {
		readonly particleID: string;

		readonly lightEmission?: number;
		readonly lightInfluence?: number;
		readonly zOffset?: number;
		readonly shapePartial?: number;
		readonly windAffectsDrag?: boolean;

		readonly acceleration?: Vector3;
		readonly spreadAngle?: Vector3;

		readonly color?: Color3 | ColorSequence;

		readonly shape?: Enum.ParticleEmitterShape;
		readonly shapeStyle?: Enum.ParticleEmitterShapeStyle;
		readonly shapeInOut?: Enum.ParticleEmitterShapeInOut;
		readonly emissionDirection?: Enum.NormalId;

		readonly velocityInheritance?: number;
		readonly lockedToPart?: boolean;
		readonly rotationSpeed?: number | NumberSequence;
		readonly transparency?: number | NumberSequence;
		readonly orientation?: number;
		readonly brightness?: number;
		readonly timeScale?: number;
		readonly rotation?: number | NumberSequence;
		readonly lifetime?: number | NumberSequence;
		readonly squash?: number | NumberSequence;
		readonly speed?: number | NumberSequence;
		readonly rate?: number;
		readonly size?: number | NumberSequence;
		readonly drag?: number;
	};

	export type Particle = BCPrimitive<ParticleValue>;

	export type Primitives = {
		readonly unset: Unset;
		readonly wire: Wire;

		readonly bool: Bool;
		readonly number: Number;
		readonly string: String;
		readonly key: Key;
		readonly vector3: Vec3;
		readonly color: Color;
		readonly byte: Byte;
		readonly bytearray: ByteArray;
		readonly code: Code;
		readonly expression: Expression;
		readonly enum: Enum;
		readonly sound: Sound;
		readonly particle: Particle;
	};

	export type Controls = {
		readonly [k in ExtractKeys<Primitives, { readonly control?: unknown }>]: Primitives[k]["control"] & defined;
	};

	export namespace T {
		export const soundEffect = t.interface({
			type: t.string,
			properties: t.mappedInterfaceKV(t.string, t.any),
		}) as t.Type<SoundEffect>;

		export const primitives: { [k in keyof Primitives]?: t.Type<Primitives[k]["config"]> } = {
			bool: t.boolean,
			number: t.number,
			string: t.string,
			key: t.string,
			byte: t.numberWithBounds(0, 255),
			bytearray: t.array(t.numberWithBounds(0, 255, 1)),
			code: t.string,
			expression: t.string,
			enum: t.string,
			vector3: t.vector3,
			color: t.color,
			sound: t.interface({
				id: t.string,
				effects: t.array(soundEffect).orUndefined(),
			}),
			particle: t.interface({
				particleID: t.string,
			}),
		};

		export const fromBlockConfigDefinition = <T extends BlockLogicFullInputDef["types"]>(def: T) => {
			type ret = ReturnType<typeof t.union<readonly t.Type<Primitives[keyof T & keyof Primitives]["config"]>[]>>;

			// an array's element bound is per-definition, so it is built here rather than read off the map
			const v = asMap(def).map((k, v) => {
				if (k === "bytearray") {
					const { valueLimit } = v as unknown as ByteArray;
					return t.array(t.numberWithBounds(0, valueLimit ?? 255, 1)) as never;
				}

				return primitives[k as keyof BlockLogicTypes.Primitives]!;
			});
			return t.union(...v) as ret;
		};
	}
}
