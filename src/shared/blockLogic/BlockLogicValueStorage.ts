import { Strings } from "engine/shared/fixes/String.propmacro";
import type {
	BlockLogic,
	BlockLogicBothDefinitions,
	BlockLogicNoConfigDefinitionTypes,
	BlockLogicFullInputDef,
	BlockLogicTickContext,
} from "shared/blockLogic/BlockLogic";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { ConfigSequences } from "shared/blockLogic/ConfigSequences";

export type BlockLogicValueResults = (typeof BlockLogicValueResults)[keyof typeof BlockLogicValueResults];
export const BlockLogicValueResults = {
	/** Indicates that the value is not yet available, but will be later. Any block receiving this should defer its execution until available. */
	availableLater: "$BLOCKLOGIC_AVAILABLELATER",

	/** Indicates that the value is not available and never will be. Any block receiving this should disable and destroy itself. */
	garbage: "$BLOCKLOGIC_GARBAGE",
} as const;

const blockLogicValueResultsBackwards = asObject(asMap(BlockLogicValueResults).valuesSet());
export const isCustomBlockLogicValueResult = (value: unknown): value is BlockLogicValueResults =>
	typeIs(value, "string") && value in blockLogicValueResultsBackwards;

type Primitives = BlockLogicTypes.Primitives;
type PrimitiveKeys = keyof Primitives;

type MiniPrimitives = { readonly [k in PrimitiveKeys]: Omit<Primitives[k], "config" | "default"> };

//

type Filter<K extends PrimitiveKeys> = {
	readonly filter: (value: Primitives[K]["default"], definition: MiniPrimitives[K]) => Primitives[K]["default"];
};
type GenericFilter = Filter<PrimitiveKeys>;
const Filters: { readonly [k in PrimitiveKeys]?: Filter<k> } = {
	byte: {
		filter: (value) => {
			if (typeIs(value, "table")) {
				$warn("clamping a table", Strings.pretty(value ?? "NIL"));
			}

			return math.clamp(value, 0, 255);
		},
	},
	number: {
		filter: (value, definition) => {
			if (definition.clamp) {
				const clamp = definition.clamp;
				const raw = value as ConfigSequences.NumberValue;
				if (typeIs(raw, "NumberSequence")) {
					return new NumberSequence(
						raw.Keypoints.map(
							(k) => new NumberSequenceKeypoint(k.Time, math.clamp(k.Value, clamp.min, clamp.max)),
						),
					) as unknown as number;
				}

				value = math.clamp(value, clamp.min, clamp.max);
			}

			// -0 (0 times a negative, a negated 0) equals 0 but is written "-0"
			return value === 0 ? 0 : value;
		},
	},
};

type DefinitionTypes<TType extends PrimitiveKeys> =
	Partial<BlockLogicNoConfigDefinitionTypes<TType>> | readonly TType[];
const filterValue = <TType extends PrimitiveKeys>(
	value: Primitives[TType]["default"],
	definitionTypes: DefinitionTypes<TType>,
	valueType: TType,
): Primitives[TType]["default"] => {
	const isArr = (types: typeof definitionTypes): types is readonly TType[] => 1 in types;
	if (isArr(definitionTypes)) {
		return filterValueArr(value, definitionTypes, valueType);
	}

	if (!definitionTypes[valueType]) {
		return value;
	}

	const filter = Filters[valueType] as GenericFilter | undefined;
	if (!filter) return value;

	return filter.filter(value, definitionTypes[valueType]!);
};
const filterValueArr = <TType extends PrimitiveKeys>(
	value: Primitives[TType]["default"],
	definitionTypes: readonly TType[],
	valueType: TType,
): Primitives[TType]["default"] => {
	if (!definitionTypes.includes(valueType)) {
		return value;
	}

	const filter = Filters[valueType] as GenericFilter | undefined;
	if (!filter) return value;

	return filter.filter(value, {});
};

//

export type TypedLogicValue<TTypes extends PrimitiveKeys> = {
	readonly value: Primitives[TTypes]["default"] & defined;
	readonly type: TTypes;
	readonly changedSinceLastTick: boolean;
};

export type ReadonlyLogicValueStorage<TTypes extends PrimitiveKeys> = {
	get(ctx: BlockLogicTickContext): TypedLogicValue<TTypes> | BlockLogicValueResults;
	/** The value held now; unlike {@link get} it calculates nothing */
	peek?(): unknown;
};
export type WriteonlyLogicValueStorage<TTypes extends PrimitiveKeys> = {
	set<TType extends TTypes & PrimitiveKeys>(valueType: TType, value: Primitives[TType]["default"]): void;
};
export type ILogicValueStorage<TTypes extends PrimitiveKeys> = ReadonlyLogicValueStorage<TTypes> &
	WriteonlyLogicValueStorage<TTypes>;

/** Storage for a value of a block logic. Automatically filters the value based on the type. */
export class LogicValueStorageContainer<TType extends PrimitiveKeys>
	implements ReadonlyLogicValueStorage<TType>, WriteonlyLogicValueStorage<TType>
{
	private value?: Omit<TypedLogicValue<TType>, "changedSinceLastTick">;
	private lastChangeTick?: number;
	private changedThisTick = false;
	private wasChanged = false;
	// What get() returns, built once per stored value: every reader only reads the fields, so handing out the
	// same never-mutated table is indistinguishable from a fresh one, and an input read allocates nothing.
	private resultChanged?: TypedLogicValue<TType>;
	private resultUnchanged?: TypedLogicValue<TType>;

	constructor(private readonly definitions: DefinitionTypes<TType>) {}

	get(ctx: BlockLogicTickContext): TypedLogicValue<TType> | BlockLogicValueResults {
		if (!this.value) {
			return BlockLogicValueResults.availableLater;
		}

		if (this.changedThisTick) {
			this.changedThisTick = false;
			this.lastChangeTick = ctx.tick;
		}

		if (ctx.tick === this.lastChangeTick) {
			return (this.resultChanged ??= {
				value: this.value.value,
				type: this.value.type,
				changedSinceLastTick: true,
			});
		}

		return (this.resultUnchanged ??= {
			value: this.value.value,
			type: this.value.type,
			changedSinceLastTick: false,
		});
	}
	unset(): void {
		this.changedThisTick = true;
		this.wasChanged = true;

		this.value = undefined;
		this.resultChanged = this.resultUnchanged = undefined;
	}
	set<TType2 extends TType>(valueType: TType2, value: Primitives[TType2]["default"]): void {
		value = filterValue(value, this.definitions, valueType);

		const stored = this.value;
		if (stored && stored.type === valueType && stored.value === value && !typeIs(value, "table")) return;

		this.changedThisTick = true;
		this.wasChanged = true;

		this.value = {
			type: valueType,
			value,
		};
		this.resultChanged = this.resultUnchanged = undefined;
	}

	/** Returns the currently stored value or throws if there's none yet. Use only inside BlockLogic. */
	justGet(): typeof this.value & defined {
		if (this.value === undefined) {
			throw "Trying to get an unset cached output " + this.wasChanged + "\n" + debug.traceback();
		}

		return this.value;
	}
	peek(): unknown {
		return this.value?.value;
	}
	/** Returns the currently stored value. Use only inside BlockLogic. */
	tryJustGet(): typeof this.value {
		return this.value;
	}
}

/**
 * Storage for a value of a block logic that gets its value from another block output. Automatically filters the value based on the type.
 * A value of a type the input does not accept, which a Lua Circuit can output, reads as garbage and calls `onWrongType` once.
 */
export class BlockBackedInputLogicValueStorage<
	TType extends PrimitiveKeys,
> implements ReadonlyLogicValueStorage<TType> {
	constructor(
		private readonly inputDefinitions: BlockLogicFullInputDef,
		readonly outputBlock: BlockLogic<BlockLogicBothDefinitions>,
		private readonly key: string,
		private readonly onWrongType?: () => void,
	) {}

	private wrongType = false;

	private readsStartOfTick = false;
	readStartOfTick(): void {
		this.readsStartOfTick = true;
	}

	peek(): unknown {
		return this.outputBlock.peekOutput(this.key);
	}

	// The output storage hands out one never-mutated result per stored value, and filtering is a pure function of
	// it, so the same result in means the same filtered result out.
	private lastSource?: TypedLogicValue<PrimitiveKeys>;
	private lastFiltered?: TypedLogicValue<TType>;

	get(ctx: BlockLogicTickContext): TypedLogicValue<TType> | BlockLogicValueResults {
		const result = this.readsStartOfTick
			? this.outputBlock.getOutputSnapshot(this.key)
			: this.outputBlock.getOutputValue(ctx, this.key);
		if (isCustomBlockLogicValueResult(result)) {
			return result;
		}
		if (this.wrongType) return BlockLogicValueResults.garbage;
		if (result === this.lastSource) return this.lastFiltered!;

		const types = this.inputDefinitions.types as DefinitionTypes<PrimitiveKeys>;
		if (!(1 in types ? (types as readonly PrimitiveKeys[]).includes(result.type) : result.type in types)) {
			this.wrongType = true;
			this.onWrongType?.();
			return BlockLogicValueResults.garbage;
		}

		const filtered = {
			type: result.type,
			value: filterValue(result.value, this.inputDefinitions.types, result.type),
			changedSinceLastTick: result.changedSinceLastTick,
		} as TypedLogicValue<TType>;
		this.lastSource = result;
		this.lastFiltered = filtered;

		return filtered;
	}
}

export const UnsetBlockLogicValueStorage: ReadonlyLogicValueStorage<PrimitiveKeys> = {
	get(): BlockLogicValueResults {
		return BlockLogicValueResults.garbage;
	},
};

//

type ConfigStorageOwner = { inputWritten(storage: unknown): void };
const NewPrimitiveLogicValueStorage = <TType extends PrimitiveKeys>(valueType: TType) => {
	return class extends LogicValueStorageContainer<TType> {
		/**
		 * Told the first time this is written to after it was made. A key control does that (`ClientMachine`),
		 * and until then the value is the configured constant.
		 */
		owner?: ConfigStorageOwner;

		constructor(config: Primitives[TType]["config"], definition: OmitOverUnion<Primitives[TType], "default">) {
			super({ [valueType]: definition } as unknown as BlockLogicNoConfigDefinitionTypes<TType>);
			this.set(valueType, config);
		}

		override set<TType2 extends TType>(valueType: TType2, value: Primitives[TType2]["default"]): void {
			super.set(valueType, value);
			this.written();
		}
		override unset(): void {
			super.unset();
			this.written();
		}
		private written() {
			const owner = this.owner;
			if (!owner) return;

			this.owner = undefined;
			owner.inputWritten(this);
		}
	};
};

type ConfigBackedLogicValueStorage<TType extends PrimitiveKeys> = ReadonlyLogicValueStorage<TType> & {
	owner?: ConfigStorageOwner;
};
type ConfigBackedLogicValueStorageCtor<TType extends PrimitiveKeys> = new (
	config: Primitives[TType]["config"],
	definition: OmitOverUnion<Primitives[TType], "default">,
) => ConfigBackedLogicValueStorage<TType>;
export const LogicValueStorages: {
	readonly [k in Exclude<PrimitiveKeys, "wire" | "unset">]: ConfigBackedLogicValueStorageCtor<k>;
} = {
	number: NewPrimitiveLogicValueStorage("number"),
	bool: NewPrimitiveLogicValueStorage("bool"),
	key: NewPrimitiveLogicValueStorage("key"),
	vector3: NewPrimitiveLogicValueStorage("vector3"),
	string: NewPrimitiveLogicValueStorage("string"),
	color: NewPrimitiveLogicValueStorage("color"),
	byte: NewPrimitiveLogicValueStorage("byte"),
	bytearray: NewPrimitiveLogicValueStorage("bytearray"),
	code: NewPrimitiveLogicValueStorage("code"),
	expression: NewPrimitiveLogicValueStorage("expression"),
	enum: NewPrimitiveLogicValueStorage("enum"),
	sound: NewPrimitiveLogicValueStorage("sound"),
	particle: NewPrimitiveLogicValueStorage("particle"),
};
