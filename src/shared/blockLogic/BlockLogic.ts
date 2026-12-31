import { Component } from "engine/shared/component/Component";
import { ComponentInstance } from "engine/shared/component/ComponentInstance";
import { Objects } from "engine/shared/fixes/Objects";
import { BlockLogicValueResults } from "shared/blockLogic/BlockLogicValueStorage";
import {
	BlockBackedInputLogicValueStorage,
	isCustomBlockLogicValueResult,
	LogicValueStorages,
	UnsetBlockLogicValueStorage,
	LogicValueStorageContainer,
} from "shared/blockLogic/BlockLogicValueStorage";
import { RemoteEvents } from "shared/RemoteEvents";
import { PartUtils } from "shared/utils/PartUtils";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { ReadonlyLogicValueStorage, TypedLogicValue } from "shared/blockLogic/BlockLogicValueStorage";

type Primitives = BlockLogicTypes.Primitives;
type PrimitiveKeys = keyof Primitives;

export type BlockLogicWithConfigDefinitionTypes<TKeys extends PrimitiveKeys> = {
	readonly [k in TKeys]: OmitOverUnion<Primitives[k], "default">;
};

export type BlockLogicInputDef = {
	readonly displayName: string;
	readonly types: Partial<BlockLogicWithConfigDefinitionTypes<PrimitiveKeys>>;
	readonly group?: string;
	readonly connectorHidden?: boolean;
	readonly configHidden?: boolean;
};

export type BlockLogicNoConfigDefinitionTypes<TKeys extends PrimitiveKeys> = {
	readonly [k in TKeys]: OmitOverUnion<Primitives[k], "default" | "config">;
};
export type BlockLogicOutputDef = {
	readonly displayName: string;
	readonly tooltip?: string;
	readonly unit?: string;
	readonly types: readonly PrimitiveKeys[];
	readonly group?: string;
	readonly connectorHidden?: boolean;
};

export type BlockLogicInputDefs = { readonly [k in string]: BlockLogicInputDef };
export type BlockLogicOutputDefs = { readonly [k in string]: BlockLogicOutputDef };

export type BlockLogicBothDefinitions = {
	/** Visual order for the inputs */
	readonly inputOrder?: readonly string[];

	/** Visual order for the outputs (wire markers) */
	readonly outputOrder?: readonly string[];

	readonly input: BlockLogicInputDefs;
	readonly output: BlockLogicOutputDefs;

	/** Its output depends on earlier ticks (memory, counters, delays), so it is where a wire loop is cut (`LogicLoops`) */
	readonly stateful?: boolean;
};

export type BlockLogicFullInputDef = {
	readonly displayName: string;
	readonly tooltip?: string;
	readonly unit?: string;
	readonly types: Partial<BlockLogicWithConfigDefinitionTypes<PrimitiveKeys>>;
	readonly group?: string;
	readonly connectorHidden?: boolean;
	readonly configHidden?: boolean;
};
export type BlockLogicFullOutputDef = BlockLogicOutputDef;
export type BlockLogicFullBothDefinitions = {
	/** Visual order for the inputs */
	readonly inputOrder?: readonly string[];

	/** Visual order for the outputs (wire markers) */
	readonly outputOrder?: readonly string[];

	readonly input: { readonly [k in string]: BlockLogicFullInputDef };
	readonly output: { readonly [k in string]: BlockLogicFullOutputDef };

	/** Its output depends on earlier ticks (memory, counters, delays), so it is where a wire loop is cut (`LogicLoops`) */
	readonly stateful?: boolean;
};

//

export type GenericBlockLogicCtor<TDef extends BlockLogicBothDefinitions = BlockLogicFullBothDefinitions> = new (
	block: InstanceBlockLogicArgs,
	...args: any[]
) => GenericBlockLogic<TDef>;

export type GenericBlockLogic<TDef extends BlockLogicBothDefinitions = BlockLogicFullBothDefinitions> =
	BlockLogic<TDef>;

//

/**
 * What a `sequence` input's config can hold besides its declared type (`BlockLogicTypes.ConfigSequenceShape`).
 * Inferred rather than matched against a required `sequence`, so the generic definition every block is checked
 * against widens too; otherwise it would be narrower than any block that sets the flag.
 */
type SequenceFlagOf<TTypes, TKey extends string> = TTypes extends {
	readonly [k in TKey]?: { readonly sequence?: infer S };
}
	? Extract<S, BlockLogicTypes.ConfigSequenceShape>
	: never;
type ListFlagOf<TTypes> = TTypes extends { readonly vector3?: { readonly list?: infer L } } ? Extract<L, true> : never;
type ConfigSequenceOf<TDef extends BlockLogicInputDef> =
	| ([SequenceFlagOf<TDef["types"], "number">] extends [never] ? never : NumberSequence)
	| ([SequenceFlagOf<TDef["types"], "color">] extends [never] ? never : ColorSequence)
	| ([ListFlagOf<TDef["types"]>] extends [never] ? never : readonly Vector3[]);

type ValueTypeByInputDef<TDef extends BlockLogicInputDef> =
	| (TDef extends {
			readonly types: { readonly enum: { readonly elementOrder: readonly (infer E)[] } };
	  }
			? E & (Primitives[keyof TDef["types"] & PrimitiveKeys] & defined)["default"]
			: (Primitives[keyof TDef["types"] & PrimitiveKeys] & defined)["default"])
	| ConfigSequenceOf<TDef>;

type AllInputKeysToArgsObject<TDef extends BlockLogicInputDefs, TKeys extends keyof TDef = keyof TDef> = {
	readonly [k in TKeys]: ValueTypeByInputDef<TDef[k]>;
};
type AllInputKeysToTypesObject<TDef extends BlockLogicInputDefs, TKeys extends keyof TDef = keyof TDef> = {
	readonly [k in string & TKeys as `${k}Type`]: keyof TDef[k]["types"] & PrimitiveKeys;
};
type AllInputKeysToChangedObject<TDef extends BlockLogicInputDefs, TKeys extends keyof TDef = keyof TDef> = {
	readonly [k in string & TKeys as `${k}Changed`]: boolean;
};
export type AllInputKeysToObject<
	TDef extends BlockLogicInputDefs,
	TKeys extends keyof TDef = keyof TDef,
> = AllInputKeysToArgsObject<TDef, TKeys> &
	AllInputKeysToTypesObject<TDef, TKeys> &
	AllInputKeysToChangedObject<TDef, TKeys>;
export type AllInputKeysToObjectAny<TDef extends BlockLogicInputDefs, TKeys extends keyof TDef = keyof TDef> = Partial<
	AllInputKeysToArgsObject<TDef, TKeys>
> &
	Partial<AllInputKeysToTypesObject<TDef, TKeys>> &
	AllInputKeysToChangedObject<TDef, TKeys>;

export type AllOutputKeysToObject<TDef extends BlockLogicOutputDefs> = {
	readonly [k in string & keyof TDef]: Omit<TypedLogicValue<TDef[k]["types"][number]>, "changedSinceLastTick">;
};

type OutputBlockLogicValues<TDef extends BlockLogicOutputDefs> = {
	readonly [k in keyof TDef]: LogicValueStorageContainer<PrimitiveKeys & TDef[k]["types"][number]>;
};
type ReadonlyBlockLogicValues<TDef extends BlockLogicInputDefs> = {
	readonly [k in keyof TDef]: ReadonlyLogicValueStorage<PrimitiveKeys & keyof (TDef[k]["types"] & defined)>;
};

export type DebugInfo = {
	kind: "input" | "output" | "info";
	/** Connector key, absent on `info` */
	key?: string;
	label: string;
	type: "GARBAGE" | "AVAILABLELATER" | "disabled" | keyof BlockLogicTypes.Primitives | "";
	/** Unset for the sentinels, which carry their meaning in `type` */
	value?: Primitives[PrimitiveKeys]["default"];
};

const isnan = (val: unknown) => val !== val;
/** Suffixed key names, built once per subscription instead of concatenated every tick */
type PrecomputedInputKeys = {
	readonly keys: readonly string[];
	readonly types: readonly string[];
	readonly changed: readonly string[];
	readonly ticks: readonly string[];
	/** One subscription's read of this tick, held until a change is found; a subscription never re-enters itself within a tick */
	readonly scratchValues: unknown[];
	readonly scratchTypes: unknown[];
	readonly scratchChanged: boolean[];
	/**
	 * The block's input epoch at which every key was a constant input held by both caches. While that epoch is
	 * current a read finds nothing changed, so a subscription that only runs on a change is skipped.
	 */
	settledAt?: number;
};
const precomputeInputKeys = (keys: readonly (string | number | symbol)[]): PrecomputedInputKeys => {
	const names: string[] = [];
	const types: string[] = [];
	const changed: string[] = [];
	const ticks: string[] = [];

	for (const key of keys) {
		const name = tostring(key);
		names.push(name);
		types.push(`${name}Type`);
		changed.push(`${name}Changed`);
		ticks.push(`${name}Tick`);
	}

	return { keys: names, types, changed, ticks, scratchValues: [], scratchTypes: [], scratchChanged: [] };
};
/** What `BlockLogic.variableInputs` is until a block has such an input; never written to */
const noVariableInputs = new Set<string>();

const inputValuesToFullObject = <TDef extends BlockLogicBothDefinitions, K extends keyof TDef["input"] & string>(
	ctx: BlockLogicTickContext,
	inputs: {
		readonly [k in K]: ReadonlyLogicValueStorage<
			keyof BlockLogicTypes.Primitives & keyof (TDef["input"][k]["types"] & defined)
		>;
	},
	pkeys: PrecomputedInputKeys,
	inputCachePrev: { [k in string]: unknown },
	inputCacheNext: { [k in string]: unknown },
	returnUndefinedIfUnchanged: boolean,
	variable: ReadonlySet<string>,
	epoch: number,
): AllInputKeysToObject<TDef["input"], K> | BlockLogicValueResults | undefined => {
	const keys = pkeys.keys;
	if (keys.size() === 0) {
		return {} as never;
	}

	const scratchValues = pkeys.scratchValues;
	const scratchTypes = pkeys.scratchTypes;
	const scratchChanged = pkeys.scratchChanged;
	let anyChanged = false;
	let settled = true;

	// the bound is keys.size() itself: with a local as the bound, rbxtsc emits a while loop instead of a numeric for
	for (let i = 0; i < keys.size(); i++) {
		const k = keys[i];
		const typeKey = pkeys.types[i];
		const tickKey = pkeys.ticks[i];

		// A constant input returns one value all ride, and that value is all the caches ever hold for it. So when
		// the previous cache holds a value, the input is unchanged: the unchanged case of the code below, unfetched.
		const held = inputCachePrev[k];
		if (held !== undefined && !variable.has(k)) {
			scratchValues[i] = held;
			scratchTypes[i] = inputCachePrev[typeKey];
			scratchChanged[i] = false;

			if (inputCacheNext[tickKey] !== ctx.tick) {
				inputCacheNext[k] = held;
				inputCacheNext[tickKey] = ctx.tick;
				inputCacheNext[typeKey] = inputCachePrev[typeKey];
			}
			continue;
		}
		settled = false;

		const value = inputs[k as K].get(ctx);
		if (isCustomBlockLogicValueResult(value)) {
			return value;
		}

		let equalToPrev: boolean;
		if (isnan(value.value)) {
			equalToPrev = isnan(inputCachePrev[k]);
		} else {
			equalToPrev = inputCachePrev[k] === value.value;
		}

		const changed = !equalToPrev || inputCachePrev[typeKey] !== value.type;
		anyChanged ||= changed;

		scratchValues[i] = value.value;
		scratchTypes[i] = value.type;
		scratchChanged[i] = changed;

		if (inputCacheNext[tickKey] !== ctx.tick) {
			inputCacheNext[k] = value.value;
			inputCacheNext[tickKey] = ctx.tick;
			inputCacheNext[typeKey] = value.type;
		}
	}

	if (settled) pkeys.settledAt = epoch;
	if (returnUndefinedIfUnchanged && !anyChanged) {
		return undefined;
	}

	const input: { [k in string | number | symbol]: unknown } = {};
	for (let i = 0; i < keys.size(); i++) {
		input[keys[i]] = scratchValues[i];
		input[pkeys.types[i]] = scratchTypes[i];
		input[pkeys.changed[i]] = scratchChanged[i];
	}

	return input as AllInputKeysToObject<TDef["input"], K>;
};

export type BlockLogicTickContext = {
	/** Current tick number */
	readonly tick: number;

	/** Time between the previous tick and the current one, seconds */
	readonly dt: number;
};
export type BlockLogicArgs = {
	readonly instance?: BlockModel;
};

type TickSubscription = { readonly callback: (ctx: BlockLogicTickContext) => void; dead?: boolean };
/**
 * `ArgsSignal` for the per-tick signals, which fire with one argument: its rest parameter compiles to a new table on
 * every fire, subscribed or not. Its self-call guard is left out, as both signals fire after their once-per-tick check.
 */
class TickSignal {
	private readonly subscribed: TickSubscription[] = [];
	private readonly errorHandler = (err: unknown) => {
		warn(
			`Exception in signal ${tostring(this).sub("table: ".size() + 1)} handling ${tostring(this.firingSub).sub("function: ".size() + 1)}:\n${err}`,
			`\nat`,
			debug.traceback(undefined, 2),
		);

		return err;
	};
	private firingSub?: defined;
	private firing = 0;
	private hasDead = false;

	Connect(callback: (ctx: BlockLogicTickContext) => void): SignalConnection {
		const entry: TickSubscription = { callback };
		this.subscribed.push(entry);

		const signal = this;
		return {
			Disconnect() {
				if (entry.dead) return;
				entry.dead = true;

				if (signal.firing > 0) {
					signal.hasDead = true;
					return;
				}

				const index = signal.subscribed.indexOf(entry);
				if (index !== -1) signal.subscribed.remove(index);
			},
		};
	}
	private finishFiring() {
		this.firing--;
		if (this.firing > 0 || !this.hasDead) return;

		this.hasDead = false;
		const subs = this.subscribed;
		let kept = 0;
		for (let i = 0; i < subs.size(); i++) {
			const sub = subs[i];
			if (sub.dead) continue;
			subs[kept++] = sub;
		}
		while (subs.size() > kept) subs.pop();
	}
	Fire(ctx: BlockLogicTickContext): void {
		const subs = this.subscribed;
		const count = subs.size();
		if (count === 0) return;

		this.firing++;
		for (let i = 0; i < count; i++) {
			const sub = subs[i];
			if (sub.dead) continue;

			this.firingSub = sub.callback;
			const [success, result] = xpcall(sub.callback, this.errorHandler, ctx);
			if (!success) {
				this.finishFiring();
				error(result, 2);
			}
		}

		this.firingSub = undefined;
		this.finishFiring();
	}
}

export abstract class BlockLogic<TDef extends BlockLogicBothDefinitions> extends Component {
	private readonly _input: Writable<ReadonlyBlockLogicValues<TDef["input"]>>;
	readonly input: ReadonlyBlockLogicValues<TDef["input"]>;

	private readonly _output: OutputBlockLogicValues<TDef["output"]>;
	protected readonly output: OutputBlockLogicValues<TDef["output"]>;

	private readonly ticked = new TickSignal();
	private readonly recalculated = new TickSignal();

	readonly instance?: BlockModel;

	constructor(
		readonly definition: TDef,
		args: BlockLogicArgs,
		disableIfBroken: boolean = true,
	) {
		super();

		this.instance = args.instance;
		if (args.instance) {
			ComponentInstance.init(this, args.instance);
		}

		this._input = Objects.mapValues(definition.input, () => UnsetBlockLogicValueStorage) as typeof this._input;
		this.input = this._input;

		this._output = Objects.mapValues(
			definition.output,
			(k, v) => new LogicValueStorageContainer<PrimitiveKeys>(v.types),
		) as typeof this._output;
		this.output = this._output;

		if (disableIfBroken) {
			this.onDescendantDestroyed(() => this.disable());
		}
	}

	private _initializeInputCache<K extends keyof TDef["input"]>(
		key: K,
		initFunc: (
			keys: readonly K[],
			func: (inputs: AllInputKeysToObject<TDef["input"], K>, ctx: BlockLogicTickContext) => void,
			elseFunc?: (result: BlockLogicValueResults) => void,
		) => SignalConnection,
	) {
		type ttypes = keyof TDef["input"][K]["types"] & PrimitiveKeys;
		type tvalue = Primitives[ttypes]["default"];

		let value: unknown;
		let valueType: unknown;

		// unwired inputs are backed by a constant storage holding the configured value; use it before the first tick populates the cache
		const tryGetConfigured = () => this.tryGetConfigured(key);

		const typeKey = `${tostring(key)}Type` as never;
		initFunc(
			[key],
			(ctx) => {
				value = ctx[key];
				valueType = ctx[typeKey];
			},
			(result) => {
				if (result !== BlockLogicValueResults.availableLater) return;
				value = valueType = undefined;
			},
		);

		return {
			get: () => (value ?? tryGetConfigured()?.value) as tvalue,
			tryGet: () => (value ?? tryGetConfigured()?.value) as tvalue | undefined,
			getType: () => (valueType ?? tryGetConfigured()?.type) as ttypes,
			tryGetType: () => (valueType ?? tryGetConfigured()?.type) as ttypes | undefined,
		};
	}
	private tryGetConfigured(
		key: keyof TDef["input"],
	): Omit<TypedLogicValue<PrimitiveKeys>, "changedSinceLastTick"> | undefined {
		const storage = this._input[key];
		if (!(storage instanceof LogicValueStorageContainer)) return undefined;

		return (storage as LogicValueStorageContainer<PrimitiveKeys>).tryJustGet();
	}
	/**
	 * {@link initializeInputCache} for a `connectorHidden` input, without its per-tick read. Such an input is never
	 * wired (`WireTool` refuses it, `BlockConfig.addDefaults` gives it a concrete type, and the save check flags an input
	 * that becomes hidden), so its storage holds the configured constant, which this reads directly.
	 */
	protected initializeConfigCache<K extends keyof TDef["input"]>(key: K) {
		type ttypes = keyof TDef["input"][K]["types"] & PrimitiveKeys;
		type tvalue = Primitives[ttypes]["default"];

		return {
			get: () => this.tryGetConfigured(key)?.value as tvalue,
			tryGet: () => this.tryGetConfigured(key)?.value as tvalue | undefined,
			getType: () => this.tryGetConfigured(key)?.type as ttypes,
			tryGetType: () => this.tryGetConfigured(key)?.type as ttypes | undefined,
		};
	}
	/** Initializes an object that stores and auto-updates a single input. **Might be processed before recalc, do not use in blocks where this.on\*Recalc\*() is used.** */
	protected initializeInputCache<K extends keyof TDef["input"]>(key: K) {
		return this._initializeInputCache(key, this.onk.bind(this));
	}
	/** Initializes an object that stores and auto-updates a single input. **Processed only on recalc, do not use in blocks without any outputs.** */
	protected initializeRecalcInputCache<K extends keyof TDef["input"]>(key: K) {
		return this._initializeInputCache(key, this.onkRecalcInputs.bind(this));
	}

	protected subscribeOnDestroyed(instance: Instance, func: () => void) {
		const update = () => {
			if (instance.IsA("BasePart") && !instance.CanTouch) return;

			func();
		};

		instance.GetPropertyChangedSignal("Parent").Once(update);
		instance.Destroying.Once(update);
	}

	/** Subscribe this instance to unset all outputs on disable */
	protected unsetOutputsOnDisable() {
		this.onDisable(() => {
			if (this.isDestroying()) return;
			for (const [, output] of pairs(this.output)) {
				output.unset();
			}
		});
	}

	protected onDescendantDestroyed(func: () => void) {
		if (!this.instance) return;

		const subscribe = (instance: Instance) => {
			this.subscribeOnDestroyed(instance, func);
		};

		PartUtils.applyToAllDescendantsOfType("BasePart", this.instance, (part) => subscribe(part));
		PartUtils.applyToAllDescendantsOfType("Constraint", this.instance, (part) => subscribe(part));
		PartUtils.applyToAllDescendantsOfType("WeldConstraint", this.instance, (part) => subscribe(part));
	}

	initializeInputs(config: PlacedBlockConfig, allBlocks: ReadonlyMap<BlockUuid, GenericBlockLogic>) {
		// explicit copying is needed
		for (const key of asMap(this.input).keys()) {
			if (!typeIs(key, "string")) {
				throw `Invalid key type ${typeOf(key)}`;
			}
			if (!(key in config)) {
				throw `Invalid block config provided; Key ${tostring(key)} was not found in config keys ${asMap(config).keys().join()}`;
			}

			const cfg = config[key];
			if (cfg.type === "wire") {
				const outputBlock = allBlocks.get(cfg.config.blockUuid);
				if (!outputBlock) {
					throw `Invalid connection to a nonexistent block ${cfg.config.blockUuid}`;
				}

				const output = outputBlock.output[cfg.config.connectionName];
				if (!output) {
					throw `Invalid connection to a nonexistent block ${cfg.config.blockUuid} output ${cfg.config.connectionName}`;
				}

				this.replaceInput(
					key,
					new BlockBackedInputLogicValueStorage(
						this.definition.input[key],
						outputBlock,
						cfg.config.connectionName,
						() => this.disableAndBurn(),
					),
				);
				continue;
			}

			if (cfg.type === "unset") {
				//

				continue;
			}

			const def = this.definition.input[key].types[cfg.type];
			if (!def) continue;

			const storageCtor = LogicValueStorages[cfg.type];
			const storage = new storageCtor(cfg.config as never, def as never);
			storage.owner = this;
			// Only an input's first storage counts as constant: nothing of the input can have been cached before it.
			if (this._input[key] === UnsetBlockLogicValueStorage)
				this._input[key as keyof TDef["input"]] = storage as never;
			else this.replaceInput(key, storage);
		}
	}

	replaceInput(
		key: keyof TDef["input"],
		value: ReadonlyLogicValueStorage<PrimitiveKeys & keyof TDef["input"][keyof TDef["input"]]["types"]>,
	) {
		if (!(key in this._input)) {
			throw `Key ${tostring(key)} is not in input definition (${asMap(this.definition.input).keys().join()})`;
		}

		this._input[key] = value;
		if (this.variableInputs === noVariableInputs) this.variableInputs = new Set();
		this.variableInputs.add(key as string);
		this.inputEpoch++;
	}
	/** @deprecated Internal use only: a storage made from config was written to, so its input is no longer constant */
	inputWritten(storage: unknown) {
		for (const [key, input] of pairs(this._input)) {
			if (input !== storage) continue;
			this.replaceInput(key, input);
		}
	}

	private calculatingRightNow = false;
	private isGarbage = false;
	private refreshedTick?: number;
	getOutputValue(
		ctx: BlockLogicTickContext,
		key: keyof typeof this.output,
	): TypedLogicValue<TDef["output"][keyof TDef["output"]]["types"][number]> | BlockLogicValueResults {
		if (this.calculatingRightNow) {
			const value = this._output[key].get(ctx);
			if (!isCustomBlockLogicValueResult(value)) {
				return value;
			}

			return BlockLogicValueResults.availableLater;
		}

		this.calculatingRightNow = true;
		// a second refresh in one tick returns at once, in both refreshOutputs
		if (this.refreshedTick !== ctx.tick && this.isEnabled()) {
			this.refreshOutputs(ctx);
			this.refreshedTick = ctx.tick;
		}

		if (this.isGarbage) {
			this.calculatingRightNow = false;
			return BlockLogicValueResults.garbage;
		}

		const value = this._output[key].get(ctx);

		this.calculatingRightNow = false;
		return value;
	}

	/** What a read of an output, and the runner for a register, run first */
	refreshOutputs(ctx: BlockLogicTickContext): void {
		this.recalculate(ctx);
	}

	/** @deprecated Internal use only */
	setOutputValue(key: string, valueType: PrimitiveKeys, value: BlockLogicTypes.Primitives[PrimitiveKeys]["default"]) {
		this.output[key].set(valueType, value);
	}

	protected onTicc(func: (ctx: BlockLogicTickContext) => void): SignalConnection {
		return this.ticked.Connect(func);
	}

	private readonly outputSnapshot: { [k in string]?: TypedLogicValue<PrimitiveKeys> | BlockLogicValueResults } = {};
	private readonly snapshotSource: { [k in string]?: object } = {};
	snapshotOutputs(): void {
		if (this.isGarbage) {
			for (const [key] of pairs(this._output)) {
				this.outputSnapshot[key as string] = BlockLogicValueResults.garbage;
				this.snapshotSource[key as string] = undefined;
			}
			return;
		}

		for (const [key, storage] of pairs(this._output)) {
			const k = key as string;
			const stored = storage.tryJustGet();
			if (!stored) {
				this.outputSnapshot[k] = BlockLogicValueResults.availableLater;
				this.snapshotSource[k] = undefined;
				continue;
			}
			if (this.snapshotSource[k] === stored) continue;

			this.snapshotSource[k] = stored;
			this.outputSnapshot[k] = { value: stored.value, type: stored.type, changedSinceLastTick: false };
		}
	}
	getOutputSnapshot(key: string): TypedLogicValue<PrimitiveKeys> | BlockLogicValueResults {
		return this.outputSnapshot[key] ?? BlockLogicValueResults.availableLater;
	}
	/** What an output holds now; unlike {@link getOutputValue} it calculates nothing */
	peekOutput(key: string): unknown {
		return this._output[key]?.tryJustGet()?.value;
	}
	/** Runs the provided function when another block requests a value from this one, but no more than once per tick. */
	private onRecalc(func: (ctx: BlockLogicTickContext) => void): SignalConnection {
		return this.recalculated.Connect(func);
	}

	private prevTick?: number;
	/** @sealed */
	ticc(ctx: BlockLogicTickContext) {
		if (!this.isEnabled()) return;

		// execute only once per tick
		if (this.prevTick === ctx.tick) {
			return;
		}

		this.prevTick = ctx.tick;
		this.ticked.Fire(ctx);
	}

	private prevRecalcTick?: number;
	/** @sealed */
	recalculate(ctx: BlockLogicTickContext) {
		if (!this.isEnabled()) return;

		this.ticc(ctx);

		// execute only once per tick
		if (this.prevRecalcTick === ctx.tick) {
			return;
		}

		this.prevRecalcTick = ctx.tick;
		this.recalculated.Fire(ctx);
	}

	//

	private readonly inputCache1: { [k in string]: unknown } = {};
	private readonly inputCache2: { [k in string]: unknown } = {};
	/**
	 * Inputs that are wired, were replaced, or had the storage made from config written to (a key control does
	 * that). Every other input is constant: it is unset, or on that storage, which returns one value all ride.
	 */
	private variableInputs = noVariableInputs;
	/** Raised when an input is replaced or an input cache is cleared: only then can a constant input read as changed again */
	private inputEpoch = 0;
	private executeFuncWithValues<TKeys extends keyof TDef["input"]>(
		ctx: BlockLogicTickContext,
		pkeys: PrecomputedInputKeys,
		func: (inputs: AllInputKeysToObject<TDef["input"], TKeys>, ctx: BlockLogicTickContext) => void,
		skipIfUnchanged: boolean,
		elseFunc?: (result: BlockLogicValueResults) => void,
	) {
		// alternating between caches so that multiple calls to this in the same tick don't get stuck thinking the values aren't changed
		const evenTick = ctx.tick % 2 === 0;
		const cacheNext = evenTick ? this.inputCache2 : this.inputCache1;

		const epoch = this.inputEpoch;
		if (skipIfUnchanged && pkeys.settledAt === epoch) {
			// Nothing to read, but a read also marks its inputs as cached this tick, and that mark is what keeps
			// an input cleared later in the tick from being cached again before the next one.
			for (const tickKey of pkeys.ticks) {
				cacheNext[tickKey] = ctx.tick;
			}

			return;
		}

		const inputs = inputValuesToFullObject(
			ctx,
			this.input,
			pkeys,
			evenTick ? this.inputCache1 : this.inputCache2,
			cacheNext,
			skipIfUnchanged,
			this.variableInputs,
			epoch,
		);

		if (!inputs) return;

		if (isCustomBlockLogicValueResult(inputs)) {
			elseFunc?.(inputs);
			for (const k of pkeys.keys) {
				this.inputCache1[k] = undefined;
				this.inputCache2[k] = undefined;
			}
			this.inputEpoch++;

			return;
		}

		func(inputs as never, ctx);
	}

	/** Runs the provided function when any of the input values change, but only if all of them are available. */
	protected on(
		func: (inputs: AllInputKeysToObject<TDef["input"]>, ctx: BlockLogicTickContext) => void,
	): SignalConnection {
		const pkeys = precomputeInputKeys(Objects.keys(this.input));
		return this.onTicc((ctx) => this.executeFuncWithValues(ctx, pkeys, func, true));
	}
	/** Runs the provided function when any of the provided input values change, but only if all of them are available. */
	protected onk<const TKeys extends keyof TDef["input"]>(
		keys: readonly TKeys[],
		func: (inputs: AllInputKeysToObject<TDef["input"], TKeys>, ctx: BlockLogicTickContext) => void,
	): SignalConnection {
		const pkeys = precomputeInputKeys(keys);
		return this.onTicc((ctx) => this.executeFuncWithValues(ctx, pkeys, func, true));
	}

	private onStartWithInputs<const TKeys extends keyof TDef["input"]>(
		keys: readonly TKeys[],
		func: (inputs: AllInputKeysToObject<TDef["input"]>, ctx: BlockLogicTickContext) => void,
	): void {
		const prevFunc = func;
		func = (...args: Parameters<typeof prevFunc>) => {
			prevFunc(...args);
			connection.Disconnect();
		};

		const pkeys = precomputeInputKeys(keys);
		const connection = this.onTicc((ctx) => this.executeFuncWithValues(ctx, pkeys, func, false));
	}
	/** Runs the provided function first time all of the input values are available. */
	protected onFirstInputs(
		func: (inputs: AllInputKeysToObject<TDef["input"]>, ctx: BlockLogicTickContext) => void,
	): void {
		this.onStartWithInputs(Objects.keys(this.input), func);
	}
	/** Runs the provided function first time all of the provided input values are available. */
	protected onkFirstInputs<const TKeys extends keyof TDef["input"]>(
		keys: readonly TKeys[],
		func: (inputs: AllInputKeysToObject<TDef["input"], TKeys>, ctx: BlockLogicTickContext) => void,
	): void {
		this.onStartWithInputs(keys, func);
	}

	/** Runs the provided function when another block requests a value from this one, but no more than once per tick, if all of the input values are available and only when any input value changes. */
	protected onRecalcInputs(
		func: (inputs: AllInputKeysToObject<TDef["input"]>, ctx: BlockLogicTickContext) => void,
		elseFunc?: (result: BlockLogicValueResults) => void,
	): SignalConnection {
		return this.onkRecalcInputs(Objects.keys(this.input), func, elseFunc);
	}

	/** Runs the provided function when another block requests a value from this one, but no more than once per tick, if all of the provided sinput values are available and only when any input value changes. */
	protected onkRecalcInputs<const TKeys extends keyof TDef["input"]>(
		keys: readonly TKeys[],
		func: (inputs: AllInputKeysToObject<TDef["input"], TKeys>, ctx: BlockLogicTickContext) => void,
		elseFunc?: (result: BlockLogicValueResults) => void,
	): SignalConnection {
		const empty = {} as AllInputKeysToObject<TDef["input"], TKeys>;
		if (!asMap(this.input).any()) {
			return this.onRecalc((ctx) => func(empty, ctx));
		}

		const pkeys = precomputeInputKeys(keys);
		return this.onRecalc((ctx) => this.executeFuncWithValues(ctx, pkeys, func, true, elseFunc));
	}

	/** Runs the provided function when another block requests a value from this one, but no more than once per tick, only when any input value changes. */
	protected onkRecalcInputsAny<const TKeys extends keyof TDef["input"]>(
		keys: readonly TKeys[],
		func: (inputs: AllInputKeysToObjectAny<TDef["input"], TKeys>, ctx: BlockLogicTickContext) => void,
	): SignalConnection {
		const pkeys = precomputeInputKeys(keys);
		const caches = keys.map((key) => this.initializeRecalcInputCache(key));
		const prevValues: unknown[] = [];
		const prevTypes: unknown[] = [];

		return this.onkRecalcInputs([], (_, ctx) => {
			const obj: { [k in string | number | symbol]: unknown } = {};

			for (let i = 0; i < caches.size(); i++) {
				const v = caches[i].tryGet();
				const t = caches[i].tryGetType();

				obj[pkeys.keys[i]] = v;
				obj[pkeys.types[i]] = t;
				obj[pkeys.changed[i]] = prevValues[i] !== v || prevTypes[i] !== t;

				prevValues[i] = v;
				prevTypes[i] = t;
			}

			func(obj as never, ctx);
		});
	}

	/** Runs the provided function on every tick, but only if all of the input values are available. */
	protected onAlwaysInputs(
		func: (inputs: AllInputKeysToObject<TDef["input"]>, ctx: BlockLogicTickContext) => void,
	): void {
		const pkeys = precomputeInputKeys(Objects.keys(this.input));
		this.onTicc((ctx) => this.executeFuncWithValues(ctx, pkeys, func, false));
	}

	getDebugInfo(ctx: BlockLogicTickContext): readonly DebugInfo[] {
		const result: DebugInfo[] = [];
		if (!this.isEnabled()) {
			result.push({
				kind: "info",
				label: "",
				type: "disabled",
			});
		}

		const forInput = (
			k: keyof TDef["input"],
			input: ReadonlyBlockLogicValues<TDef["input"]>[keyof TDef["input"]] & defined,
		) => {
			const value = input.get(ctx);

			if (isCustomBlockLogicValueResult(value)) {
				result.push({
					kind: "input",
					key: tostring(k),
					label: `[${tostring(k)}]`,
					type: `${value.sub("$BLOCKLOGIC_".size() + 1)}` as never,
				});
			} else {
				result.push({
					kind: "input",
					key: tostring(k),
					label: `[${tostring(k)}]`,
					type: value.type,
					value: value.value,
				});
			}
		};

		const forOutput = (
			k: keyof TDef["output"],
			output: OutputBlockLogicValues<TDef["output"]>[keyof TDef["output"]] & defined,
		) => {
			// Storage keeps the last value after a block stops running, so a destroyed or burned block would keep
			// reporting it as though it were live. Pausing does not disable, so a paused ride still reads real values.
			const value = this.isEnabled() ? output.tryJustGet() : undefined;

			if (value !== undefined) {
				result.push({
					kind: "output",
					key: tostring(k),
					label: `[${tostring(k)}]`,
					type: value.type,
					value: value.value,
				});

				return;
			}

			// An output holding nothing still reports the sentinel a reader would get, as inputs already do. Taken
			// from state rather than getOutputValue, which recalculates the block as a side effect.
			result.push({
				kind: "output",
				key: tostring(k),
				label: `[${tostring(k)}]`,
				type: this.isGarbage ? "GARBAGE" : "AVAILABLELATER",
			});
		};

		if (this.definition.inputOrder) {
			for (const k of this.definition.inputOrder) {
				forInput(k, this.input[k]);
			}
		} else {
			for (const [k, input] of pairs(this.input)) {
				forInput(k, input);
			}
		}

		if (this.definition.outputOrder) {
			for (const k of this.definition.outputOrder) {
				forOutput(k, this.output[k]);
			}
		} else {
			for (const [k, output] of pairs(this.output)) {
				forOutput(k, output);
			}
		}

		return result;
	}

	disableAndBurn(): void {
		this.isGarbage = true;
		this.disable();

		if (this.instance?.PrimaryPart) {
			RemoteEvents.Burn.send([this.instance?.PrimaryPart]);
		}
	}
}

export type InstanceBlockLogicArgs = ReplaceWith<BlockLogicArgs, { readonly instance: BlockModel }>;
/** Block logic with a required block model instance */
export abstract class InstanceBlockLogic<
	TDef extends BlockLogicFullBothDefinitions,
	TBlock extends BlockModel = BlockModel,
> extends BlockLogic<TDef> {
	readonly instance: TBlock;

	constructor(definition: TDef, args: InstanceBlockLogicArgs) {
		super(definition, args);
		this.instance = args.instance as TBlock;
	}
}

/** Block logic that calculates its output only based on its logical inputs (ADD, MUX, converters, etc.) */
export abstract class CalculatableBlockLogic<TDef extends BlockLogicBothDefinitions> extends BlockLogic<TDef> {
	private currentCustomResult?: BlockLogicValueResults;
	// an input without a value: propagate = outputs take AVAILABLELATER/GARBAGE, GARBAGE burns;
	// partial = calculate gets undefined, a GARBAGE input keeps its last value; hold = outputs kept
	protected readonly missingInputs: "propagate" | "partial" | "hold" = "propagate";

	private unset(results: BlockLogicValueResults) {
		this.currentCustomResult = results;

		if (results === BlockLogicValueResults.garbage) {
			this.disableAndBurn();
		}

		for (const [, v] of pairs(this.output)) {
			v.unset();
		}
	}

	override getOutputValue(
		ctx: BlockLogicTickContext,
		key: keyof TDef["output"],
	): TypedLogicValue<TDef["output"][keyof TDef["output"]]["types"][number]> | BlockLogicValueResults {
		// super() call should happen before checking this.currentCustomResult for nil since it calculates
		const result = super.getOutputValue(ctx, key);

		return this.currentCustomResult ?? result;
	}

	private evaluatedTick?: number;
	private inputKeys?: PrecomputedInputKeys;
	private readonly computedValues: unknown[] = []; // inputs the stored outputs came from, while computed
	private readonly computedTypes: unknown[] = [];
	private computed = false;
	override refreshOutputs(ctx: BlockLogicTickContext) {
		if (this.evaluatedTick === ctx.tick) return;
		this.evaluatedTick = ctx.tick;

		const pkeys = (this.inputKeys ??= precomputeInputKeys(Objects.keys(this.input)));
		const keys = pkeys.keys;
		const values = this.computedValues;
		const types = this.computedTypes;
		const changed = pkeys.scratchChanged;
		let anyChanged = keys.size() === 0 || !this.computed;

		for (let i = 0; i < keys.size(); i++) {
			const value = (this.input as { readonly [k in string]: ReadonlyLogicValueStorage<PrimitiveKeys> })[
				keys[i]
			].get(ctx);
			let incoming: unknown;
			let incomingType: unknown;
			if (isCustomBlockLogicValueResult(value)) {
				if (this.missingInputs !== "partial") {
					this.computed = false;
					if (this.missingInputs === "propagate") this.unset(value);
					return;
				}
				if (value === BlockLogicValueResults.garbage) {
					changed[i] = false;
					continue;
				}
			} else {
				incoming = value.value;
				incomingType = value.type;
			}

			const prev = values[i];
			const differs = (isnan(incoming) ? !isnan(prev) : prev !== incoming) || types[i] !== incomingType;
			changed[i] = differs;
			anyChanged ||= differs;
			values[i] = incoming;
			types[i] = incomingType;
		}

		if (!anyChanged) return;
		this.computed = true;

		const inputs: { [k in string]: unknown } = {};
		for (let i = 0; i < keys.size(); i++) {
			inputs[keys[i]] = values[i];
			inputs[pkeys.types[i]] = types[i];
			inputs[pkeys.changed[i]] = changed[i];
		}

		const results = this.calculate(inputs as never, ctx);
		if (isCustomBlockLogicValueResult(results)) {
			this.unset(results);
			return;
		}

		this.currentCustomResult = undefined;
		for (const [k, v] of pairs(results)) {
			this.output[k].set(v.type, v.value);
		}
	}

	protected abstract calculate(
		inputs: AllInputKeysToObject<TDef["input"]>,
		ctx: BlockLogicTickContext,
	): AllOutputKeysToObject<TDef["output"]> | BlockLogicValueResults;
}
