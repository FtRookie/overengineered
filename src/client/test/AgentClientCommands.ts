import { Base64 } from "@rbxts/crypto";
import { HttpService, Players, ReplicatedStorage, Workspace } from "@rbxts/services";
import { ExportCodeParts } from "client/controller/SaveImportController";
import { castCursor, openBlockGroup } from "client/CursorService";
import { GraphData } from "client/gui/graph/GraphSessionStore";
import { HelpQuickStartPopup } from "client/gui/HelpQuickStartPopup";
import { AlertPopup } from "client/gui/popup/AlertPopup";
import { BugReportPopup } from "client/gui/popup/BugReportPopup";
import { ExportSlotPopup } from "client/gui/popup/ExportSlotPopup";
import { PlayerReportPopup } from "client/gui/popup/PlayerReportPopup";
import { TextCopyPopup } from "client/gui/popup/TextCopyPopup";
import { createCodePopup } from "client/gui/popup/TouchIDEPopup";
import { VerificationCodePopup } from "client/gui/popup/VerificationCodePopup";
import { RulesPopup } from "client/gui/RulesGui";
import { UpdateLogsPopup } from "client/gui/UpdateLogGui";
import { ServiceIntegrityChecker } from "client/integrity/ServiceIntegrityChecker";
import { Ponder } from "client/ponders/Ponder";
import { Cutscene } from "client/scene/Cutscene";
import { updateCutscene, updateCutsceneMusic } from "client/scene/UpdateCutscene";
import { ShapeTool } from "client/tools/ShapeTool";
import { BuildingDiffer } from "client/tutorial2/BuildingDiffer";
import { studioButtonPresses } from "engine/client/gui/ButtonComponent";
import { InputController } from "engine/client/InputController";
import { GameMaterials } from "engine/shared/data/Materials";
import { HostedService } from "engine/shared/di/HostedService";
import { JSON } from "engine/shared/fixes/Json";
import { Objects } from "engine/shared/fixes/Objects";
import { BlockConfig } from "shared/blockLogic/BlockConfig";
import { BlockLogic, CalculatableBlockLogic } from "shared/blockLogic/BlockLogic";
import {
	BlockBackedInputLogicValueStorage,
	BlockLogicValueResults,
	LogicValueStorageContainer,
} from "shared/blockLogic/BlockLogicValueStorage";
import { ButtonPresses } from "shared/blocks/blocks/grouped/ButtonBlocks";
import { LuaCircuitBlock } from "shared/blocks/blocks/LuaCircuitBlock";
import { BlockConfigStore } from "shared/building/BlockConfigStore";
import { BlockManager } from "shared/building/BlockManager";
import { BuildingManager } from "shared/building/BuildingManager";
import { AgentCalls } from "shared/debug/AgentCalls";
import { CustomRemotes } from "shared/Remotes";
import { TestFramework } from "shared/test/TestFramework";
import { VectorUtils } from "shared/utils/VectorUtils";
import { applyModifiers } from "shared/weaponProjectiles/BaseProjectileLogic";
import { LaserProjectile } from "shared/weaponProjectiles/LaserProjectileLogic";
import { WeaponFireSound } from "shared/weaponProjectiles/WeaponFireSound";
import { WeaponModule } from "shared/weaponProjectiles/WeaponModuleSystem";
import type { SaveImportController } from "client/controller/SaveImportController";
import type { SkyEffectsController, SkyEffectsForce } from "client/controller/SkyEffectsController";
import type { SurveyController } from "client/controller/SurveyController";
import type { CursorFilter } from "client/CursorService";
import type { GraphController } from "client/gui/graph/GraphController";
import type { HelpArticle } from "client/gui/help/HelpArticle";
import type { PopupController } from "client/gui/PopupController";
import type { BuildingMode } from "client/modes/build/BuildingMode";
import type { PlayModeController } from "client/modes/PlayModeController";
import type { RideMode } from "client/modes/ride/RideMode";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { ToolController } from "client/tools/ToolController";
import type { TutorialService } from "client/tutorial2/TutorialService";
import type { Keybinds } from "engine/client/Keybinds";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { BlockLogicTickContext, GenericBlockLogic } from "shared/blockLogic/BlockLogic";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { ReadonlyLogicValueStorage } from "shared/blockLogic/BlockLogicValueStorage";
import type { PlayerDataStorageRemotes, PlayerDataStorageRemotesSlots } from "shared/remotes/PlayerDataRemotes";

let releaseButton: (() => void) | undefined;

/**
 * The agent's client half, in Studio only (`AgentMode`): what the client alone holds (input type, the Run button, its block
 * config cache, the tutorials) behind `LocalPlayer.AgentClient.Call`. The server half is `AgentCommands`. See
 * docs/claude/STUDIO_MCP.md
 */
@injectable
export class AgentClientCommands extends HostedService {
	constructor(
		@inject buildingMode: BuildingMode,
		@inject playModes: PlayModeController,
		@inject playerData: PlayerDataStorage,
		@inject tutorials: TutorialService,
		@inject blockList: BlockList,
		@inject popupController: PopupController,
		@inject slotRemotes: PlayerDataStorageRemotesSlots,
		@inject buildingRemotes: PlayerDataStorageRemotes,
		@inject saveImports: SaveImportController,
		@inject rideMode: RideMode,
		@inject toolController: ToolController,
		@inject keybinds: Keybinds,
		@inject skyEffects: SkyEffectsController,
		@inject di: DIContainer,
	) {
		super();

		const log = AgentCalls.recordLog(this);
		const plot = () => buildingMode.targetPlot.get();
		const blockNamed = (uuid: string) => {
			const block = plot().tryGetBlock(uuid as BlockUuid);
			if (!block) throw `no block '${uuid}' on the player's plot`;

			return block;
		};
		const tutorialNamed = (name: string) => {
			const tutorial = tutorials.allTutorials.find((t) => t.name === name);
			if (!tutorial) throw `no tutorial '${name}': ${tutorials.allTutorials.map((t) => t.name).join(", ")}`;

			return tutorial;
		};

		const runningTutorial = () => {
			const running = tutorials.getRunning();
			if (!running) throw "no tutorial is running";

			return running;
		};
		const tutorialStatus = () => {
			const running = runningTutorial();
			const texts: string[] = [];
			for (const label of running.controller.gui.instance.GetDescendants()) {
				if (!label.IsA("TextLabel") || !label.Visible || label.Text === "") continue;
				texts.push(label.Text);
			}

			return { step: running.runner.current.get(), count: running.runner.count(), texts };
		};
		// a skipped request sends what is missing and ends once the plot shows it, a few frames later
		const skipStep = () => {
			const running = runningTutorial();
			const step = running.runner.current.get();
			if (running.runner.isFinished()) throw "the tutorial has no steps left";

			running.runner.skip();
			const started = os.clock();
			while (!running.isDestroyed() && running.runner.current.get() === step) {
				if (os.clock() - started > 15) throw `step ${step} did not end within 15 seconds of its skip`;
				task.wait();
			}
		};

		let watching: { Disconnect(): void } | undefined;
		let watched: string[] = [];
		type PrimitiveKeys = keyof BlockLogicTypes.Primitives;
		type Machine = NonNullable<ReturnType<RideMode["getCurrentMachine"]>>;
		const taps = new Map<
			string,
			{
				readonly machine: Machine;
				readonly logic: GenericBlockLogic;
				readonly input: string;
				readonly original: ReadonlyLogicValueStorage<PrimitiveKeys>;
				readonly storage: LogicValueStorageContainer<PrimitiveKeys>;
			}
		>();

		const container = AgentCalls.create(this, "AgentClient", {
			// changes the player's own settings as the settings menu does, saved to their account: put them back afterwards
			settings: (config: PartialThrough<PlayerConfig>) => {
				playerData.sendPlayerConfig(config);
			},
			state: () => ({
				mode: playModes.playmode.get() ?? "none",
				inputType: InputController.inputType.get(),
				loadedSlot: playerData.loadedSlot.get() ?? "none",
				seated:
					Players.LocalPlayer.Character?.FindFirstChildOfClass("Humanoid")?.SeatPart?.GetFullName() ?? "no",
				blocks: plot().getBlocks().size(),
			}),
			// what the Run button does, from the spawn position with that key; refused while its action is disabled, as in
			// tutorial mode
			ride: (spawn?: string) => {
				if (!buildingMode.runAction.canExecute.get()) throw "Run is disabled right now";
				buildingMode.spawnPosition.set(spawn ?? "plot");
				buildingMode.runAction.execute();
				return "ride requested";
			},
			build: () => CustomRemotes.modes.set.send({ mode: "build" }),
			// what the save popup's Save does: the plot's blocks into the player's own slot
			saveSlot: (arg: { readonly index: number; readonly name: string }) =>
				playerData.sendPlayerSlot({ index: arg.index, name: arg.name, save: true }),
			// the running ride's inputs and outputs of these blocks after each logic tick, the way the graph tool reads
			// them; a tick is kept only when something changed. `readLogic` returns and clears them
			watchLogic: (uuids: readonly string[]) => {
				const machine = rideMode.getCurrentMachine();
				if (!machine) throw "not in ride mode";

				const logics = machine.blocks
					.getAll()
					.filter((l) => l.instance && uuids.includes(BlockManager.manager.uuid.get(l.instance) ?? ""));
				watching?.Disconnect();
				watched = [];
				let last = "";
				watching = machine.runner.onAfterTick((ctx) => {
					const line = logics
						.map((l) => {
							const values = l
								.getDebugInfo(ctx)
								.map((i) => `${i.label}=${"value" in i ? tostring(i.value) : i.type}`);
							return `${BlockManager.manager.uuid.get(l.instance!)!.sub(1, 4)} ${values.join(" ")}`;
						})
						.join(" | ");
					if (line === last || watched.size() >= 2000) return;

					last = line;
					watched.push(`${ctx.tick}: ${line}`);
				});

				return logics.size();
			},
			// After every logic tick over `seconds`: each Calculatable block evaluated in that tick, its stored outputs
			// against `calculate` run again on its inputs as they read now
			calcInvariant: (seconds: number) => {
				const machine = rideMode.getCurrentMachine();
				if (!machine) throw "not in ride mode";

				type Value = { readonly value: unknown; readonly type: string };
				type Parts = {
					readonly evaluatedTick?: number;
					readonly currentCustomResult?: string;
					readonly missingInputs: string;
					readonly input: { readonly [k in string]: ReadonlyLogicValueStorage<never> };
					readonly _output: { readonly [k in string]: { tryJustGet(): Value | undefined } };
					calculate(inputs: unknown, ctx: unknown): unknown;
				};
				const calcs = machine.blocks
					.getAll()
					.filter((l) => l instanceof CalculatableBlockLogic)
					.map((l) => l as unknown as Parts);

				let checked = 0;
				let ticks = 0;
				const mismatches = new Map<string, number>();
				const samples: string[] = [];
				const miss = (kind: string, sample: string) => {
					mismatches.set(kind, (mismatches.get(kind) ?? 0) + 1);
					if (samples.size() < 12) samples.push(sample);
				};
				const same = (a: unknown, b: unknown) =>
					a === b || (a !== a && b !== b) || (typeIs(a, "table") && typeIs(b, "table"));

				const connection = machine.runner.onAfterTick((ctx) => {
					ticks++;
					for (const logic of calcs) {
						if (logic.evaluatedTick !== ctx.tick) continue;
						if (!(logic as unknown as GenericBlockLogic).isEnabled()) continue;

						const partial = logic.missingInputs === "partial";
						const inputs: { [k in string]: unknown } = {};
						let complete = true;
						for (const [key, storage] of pairs(logic.input)) {
							const value = storage.get(ctx);
							if (!typeIs(value, "table")) {
								if (partial && value === BlockLogicValueResults.availableLater) continue;
								complete = false;
								break;
							}
							inputs[key] = value.value;
							inputs[`${key}Type`] = value.type;
							inputs[`${key}Changed`] = false;
						}
						if (!complete) continue;

						const before = new Map<string, Value | undefined>();
						for (const [key, output] of pairs(logic._output)) before.set(key, output.tryJustGet());
						const held = logic.currentCustomResult;
						const result = logic.calculate(inputs, ctx);

						checked++;
						const id = (logic as unknown as GenericBlockLogic).instance
							? BlockManager.manager.id.get((logic as unknown as GenericBlockLogic).instance!)
							: "?";
						if (typeIs(result, "string")) {
							if (held !== result) miss("result differs", `${id}: held ${held} expected ${result}`);
							for (const [key, value] of before) {
								if (value)
									miss("stored, expected unset", `${id}.${key}: stored ${tostring(value.value)}`);
							}
							continue;
						}
						if (held !== undefined) miss("result differs", `${id}: held ${held} expected values`);

						const returned = result as { readonly [k in string]?: Value };
						for (const [key, stored] of before) {
							// a block that writes its outputs itself returns nothing for them; the write is the expectation
							const expected = returned[key] ?? logic._output[key].tryJustGet();
							if (stored === undefined && expected === undefined) continue;
							if (stored === undefined || expected === undefined) {
								miss(
									"set differs",
									`${id}.${key}: stored ${tostring(stored?.value)} expected ${tostring(expected?.value)}`,
								);
							} else if (!same(stored.value, expected.value) || stored.type !== expected.type) {
								miss(
									"stale",
									`${id}.${key}: stored ${tostring(stored.value)} expected ${tostring(expected.value)}`,
								);
							}
						}
					}
				});
				task.wait(seconds);
				connection.Disconnect();

				const kinds: { [k in string]: number } = {};
				for (const [kind, count] of mismatches) kinds[kind] = count;
				return { ticks, checked, mismatches: kinds, samples };
			},
			// the running ride's logic tick times over `seconds`, in ms; tick is shadowed on the runner while measuring
			abTickTime: (seconds: number) => {
				const machine = rideMode.getCurrentMachine();
				if (!machine) throw "not in ride mode";

				type Timed = { tick?: (this: Timed, dt?: number) => void };
				const runner = machine.runner as unknown as Timed;
				const times: number[] = [];
				const timed = function (this: Timed, dt?: number) {
					runner.tick = undefined;
					const started = os.clock();
					machine.runner.tick(dt);
					times.push((os.clock() - started) * 1000);
					runner.tick = timed;
				};
				runner.tick = timed;
				task.wait(seconds);
				runner.tick = undefined;

				const sorted = [...times].sort();
				let sum = 0;
				for (const tickTime of times) sum += tickTime;
				const at = (p: number) => sorted[math.min(sorted.size() - 1, math.floor(sorted.size() * p))];

				return { ticks: times.size(), mean: sum / times.size(), p50: at(0.5), p95: at(0.95), max: at(1) };
			},
			// per logic tick over `seconds`: output reads, input evaluations, and the evaluations whose inputs changed so
			// the block ran; the methods are wrapped on the BlockLogic class table while counting
			abCount: (seconds: number) => {
				const machine = rideMode.getCurrentMachine();
				if (!machine) throw "not in ride mode";

				type Methods = {
					getOutputValue: (self: unknown, ...args: unknown[]) => unknown;
					executeFuncWithValues: (
						self: unknown,
						ctx: unknown,
						pkeys: unknown,
						func: Callback,
						...rest: unknown[]
					) => void;
				};
				const methods = BlockLogic as unknown as Methods;
				const getOutputValue = methods.getOutputValue;
				const executeFuncWithValues = methods.executeFuncWithValues;
				type Row = {
					blocks: number;
					tickSubs: number;
					recalcSubs: number;
					evaluations: number;
					always: number;
					ran: number;
				};
				type Signals = { ticked: { subscribed?: unknown[] }; recalculated: { subscribed?: unknown[] } };
				const rows = new Map<string, Row>();
				const rowOf = (logic: unknown) => {
					const instance = (logic as GenericBlockLogic).instance;
					const id = instance ? BlockManager.manager.id.get(instance) : "(none)";
					let row = rows.get(id);
					if (!row)
						rows.set(
							id,
							(row = { blocks: 0, tickSubs: 0, recalcSubs: 0, evaluations: 0, always: 0, ran: 0 }),
						);
					return row;
				};
				for (const logic of machine.blocks.getAll()) {
					const row = rowOf(logic);
					const signals = logic as unknown as Signals;
					row.blocks++;
					row.tickSubs += signals.ticked.subscribed?.size() ?? 0;
					row.recalcSubs += signals.recalculated.subscribed?.size() ?? 0;
				}

				let reads = 0;
				let evaluations = 0;
				let ran = 0;
				methods.getOutputValue = (logic, ...args) => {
					reads++;
					return getOutputValue(logic, ...args);
				};
				methods.executeFuncWithValues = (logic, ctx, pkeys, func, ...rest) => {
					const row = rowOf(logic);
					evaluations++;
					row.evaluations++;
					if (rest[0] !== true || (pkeys as { keys: unknown[] }).keys.size() === 0) row.always++;
					executeFuncWithValues(
						logic,
						ctx,
						pkeys,
						(...args: unknown[]) => {
							ran++;
							row.ran++;
							return func(...args);
						},
						...rest,
					);
				};

				let ticks = 0;
				const counting = machine.runner.onAfterTick(() => ticks++);
				task.wait(seconds);
				counting.Disconnect();
				methods.getOutputValue = getOutputValue;
				methods.executeFuncWithValues = executeFuncWithValues;

				const list: (Row & { id: string })[] = [];
				for (const [id, row] of rows) list.push({ id, ...row });
				const byType = list
					.sort((x, y) => x.evaluations > y.evaluations)
					.map(
						(r) =>
							`${r.id} x${r.blocks} subs ${r.tickSubs}/${r.recalcSubs} eval ${string.format("%.1f", r.evaluations / ticks)} always ${string.format("%.1f", r.always / ticks)} ran ${string.format("%.1f", r.ran / ticks)}`,
					);

				return {
					ticks,
					blocks: machine.blocks.getAll().size(),
					readsPerTick: reads / ticks,
					evaluationsPerTick: evaluations / ticks,
					ranPerTick: ran / ticks,
					byType,
				};
			},
			// Per logic tick over `seconds`: the sinks (non-Calculatable blocks with inputs) none of whose sources changed
			// since the tick before. A source is what a sink's inputs reach through Calculatable blocks: a non-Calculatable
			// output, a start-of-tick read, or a config input a key control can write
			sinkProbe: (seconds: number) => {
				const machine = rideMode.getCurrentMachine();
				if (!machine) throw "not in ride mode";

				type Value = { readonly value: unknown; readonly type: string };
				type Wire = {
					readonly outputBlock: GenericBlockLogic;
					readonly key: string;
					readonly readsStartOfTick: boolean;
				};
				type Parts = {
					readonly input: { readonly [k in string]: unknown };
					readonly _output: { readonly [k in string]?: { tryJustGet(): Value | undefined } };
					readonly variableInputs: ReadonlySet<string>;
				};
				type Source = {
					readonly label: string;
					readonly read: (ctx: BlockLogicTickContext) => unknown;
					last?: unknown;
					lastType?: unknown;
					changed: boolean;
					changes: number;
				};
				type Sink = {
					readonly logic: GenericBlockLogic;
					readonly label: string;
					readonly sources: Source[];
					readonly under: Set<GenericBlockLogic>;
				};
				const parts = (logic: GenericBlockLogic) => logic as unknown as Parts;
				const idOf = (logic: GenericBlockLogic) =>
					logic.instance ? (BlockManager.manager.id.get(logic.instance) ?? "?") : "?";

				const all = machine.blocks.getAll();
				const fused = new Set<GenericBlockLogic>(all.filter((l) => l instanceof CalculatableBlockLogic));
				const sources = new Map<string, Source>();
				const source = (identity: string, label: string, read: Source["read"]) => {
					let found = sources.get(identity);
					if (!found) {
						found = { label, read, changed: false, changes: 0 };
						sources.set(identity, found);
					}
					return found;
				};

				const collect = (logic: GenericBlockLogic, sink: Sink) => {
					for (const [key, storage] of pairs(parts(logic).input)) {
						if (storage instanceof BlockBackedInputLogicValueStorage) {
							const wire = storage as unknown as Wire;
							const from = wire.outputBlock;
							if (!wire.readsStartOfTick && fused.has(from)) {
								if (sink.under.has(from)) continue;
								sink.under.add(from);
								collect(from, sink);
								continue;
							}

							const label = `${idOf(from)}.${wire.key}${wire.readsStartOfTick ? " (start of tick)" : ""}`;
							const identity = `${tostring(from)}.${wire.key}.${wire.readsStartOfTick}`;
							const outputs = parts(from)._output;
							sink.sources.push(
								source(
									identity,
									label,
									wire.readsStartOfTick
										? () => from.getOutputSnapshot(wire.key)
										: () => outputs[wire.key]?.tryJustGet(),
								),
							);
							continue;
						}

						if (!parts(logic).variableInputs.has(key)) continue;
						const held = storage as ReadonlyLogicValueStorage<PrimitiveKeys>;
						sink.sources.push(
							source(tostring(storage), `${idOf(logic)}.${key} (config)`, (ctx) => held.get(ctx)),
						);
					}
				};

				const sinks: Sink[] = [];
				for (const logic of all) {
					if (fused.has(logic) || asMap(parts(logic).input).isEmpty()) continue;

					const sink: Sink = { logic, label: idOf(logic), sources: [], under: new Set() };
					collect(logic, sink);
					sinks.push(sink);
				}

				const same = (a: unknown, b: unknown) => a === b || (a !== a && b !== b);
				let ticks = 0;
				let sourcesChanged = 0;
				let skippable = 0;
				let fusedSaved = 0;
				const skipsByType = new Map<string, number>();
				const connection = machine.runner.onAfterTick((ctx) => {
					ticks++;
					for (const [, s] of sources) {
						const read = s.read(ctx);
						const value = typeIs(read, "table") ? (read as Value).value : read;
						const valueType = typeIs(read, "table") ? (read as Value).type : undefined;
						s.changed = !same(value, s.last) || valueType !== s.lastType;
						s.last = value;
						s.lastType = valueType;
						if (ticks === 1) continue;
						if (!s.changed) continue;

						s.changes++;
						sourcesChanged++;
					}
					if (ticks === 1) return;

					const needed = new Set<GenericBlockLogic>();
					const saved = new Set<GenericBlockLogic>();
					for (const sink of sinks) {
						if (sink.sources.any((s) => s.changed)) {
							for (const logic of sink.under) needed.add(logic);
							continue;
						}

						skippable++;
						skipsByType.set(sink.label, (skipsByType.get(sink.label) ?? 0) + 1);
						for (const logic of sink.under) saved.add(logic);
					}
					for (const logic of saved) if (!needed.has(logic)) fusedSaved++;
				});
				task.wait(seconds);
				connection.Disconnect();

				const measured = math.max(1, ticks - 1);
				const sinkCounts = new Map<string, number>();
				for (const sink of sinks) sinkCounts.set(sink.label, (sinkCounts.get(sink.label) ?? 0) + 1);
				const byType: string[] = [];
				for (const [label, count] of sinkCounts) {
					const skipped = (skipsByType.get(label) ?? 0) / measured / count;
					byType.push(`${label} x${count} skippable ${math.round(skipped * 100)}%`);
				}

				const sourceSets = new Set<string>();
				let underTotal = 0;
				const underAll = new Set<GenericBlockLogic>();
				for (const sink of sinks) {
					const ids = sink.sources.map((s) => s.label);
					ids.sort();
					sourceSets.add(ids.join("|"));
					underTotal += sink.under.size();
					for (const logic of sink.under) underAll.add(logic);
				}
				const changing = [...sources]
					.map(([, s]) => s)
					.sort((a, b) => a.changes > b.changes)
					.filter((_, i) => i < 12)
					.map((s) => `${s.label} changed ${math.round((s.changes / measured) * 100)}% of ticks`);

				return {
					ticks: measured,
					sinks: sinks.size(),
					distinctSourceSets: sourceSets.size(),
					sources: sources.size(),
					fused: fused.size(),
					fusedUnderSinks: underAll.size(),
					averageFusedPerSink: underTotal / math.max(1, sinks.size()),
					perTick: {
						sourcesChanged: sourcesChanged / measured,
						skippableSinks: skippable / measured,
						fusedBlocksSaved: fusedSaved / measured,
					},
					byType,
					mostChanging: changing,
				};
			},
			// What fusing the ride's Calculatable blocks into closures would cost, against what they cost now. Now: their
			// own time inside output reads over `seconds`, nested reads excluded, the timer's overhead measured and
			// subtracted. Fused: one pass over the same blocks in wire order, timed, and compared with the outputs they hold
			fusionProbe: (seconds: number) => {
				const machine = rideMode.getCurrentMachine();
				if (!machine) throw "not in ride mode";

				type Value = { readonly value: unknown; readonly type: string };
				type Outputs = { readonly [k in string]?: { tryJustGet(): Value | undefined } };
				type Calc = GenericBlockLogic;
				// the members a Calculatable block keeps to itself, reached past their protected and private modifiers
				type Parts = { calculate(inputs: unknown, ctx: unknown): unknown; readonly _output: Outputs };
				const parts = (logic: GenericBlockLogic) => logic as unknown as Parts;
				type Wire = {
					readonly outputBlock: GenericBlockLogic;
					readonly key: string;
					readonly readsStartOfTick: boolean;
				};
				type Read = (target: unknown, ctx: unknown, key: unknown) => unknown;
				type Shadow = { getOutputValue?: Read };

				const all = machine.blocks.getAll();
				const calcs = all.filter(
					(l) =>
						l instanceof CalculatableBlockLogic &&
						!asMap(
							(
								l as unknown as {
									readonly definition: { readonly input: { readonly [k in string]: unknown } };
								}
							).definition.input,
						).isEmpty(),
				) as Calc[];
				const isCalc = new Set<GenericBlockLogic>(calcs);

				// the cost of the timing wrapper itself, around a function that does nothing
				const nothing: Read = () => undefined;
				const stack: number[] = [];
				let calcTime = 0;
				let calcReads = 0;
				let otherReads = 0;
				const timed = (read: Read, calc: boolean): Read => {
					return (target, ctx, key) => {
						const started = os.clock();
						stack.push(0);
						const result = read(target, ctx, key);
						const elapsed = os.clock() - started;
						const nested = stack.pop()!;
						if (!stack.isEmpty()) stack[stack.size() - 1] += elapsed;
						if (calc) {
							calcTime += elapsed - nested;
							calcReads++;
						} else otherReads++;
						return result;
					};
				};
				const calibrate = timed(nothing, true);
				let started = os.clock();
				for (let i = 0; i < 100000; i++) calibrate(undefined, undefined, undefined);
				const wrapped = os.clock() - started;
				started = os.clock();
				for (let i = 0; i < 100000; i++) nothing(undefined, undefined, undefined);
				const overhead = (wrapped - (os.clock() - started)) / 100000;
				calcTime = 0;
				calcReads = 0;

				for (const logic of all) {
					const read = (logic as unknown as { getOutputValue: Read }).getOutputValue;
					(logic as unknown as Shadow).getOutputValue = timed(read, isCalc.has(logic));
				}
				let ticks = 0;
				const counting = machine.runner.onAfterTick(() => ticks++);
				task.wait(seconds);
				counting.Disconnect();
				for (const logic of all) (logic as unknown as Shadow).getOutputValue = undefined;

				// fused: each block reads a fused source's result directly, and anything else from its stored value
				type Node = {
					readonly logic: Calc;
					readonly keys: string[];
					readonly sources: { readonly node?: Node; readonly key: string; readonly read?: () => unknown }[];
					readonly inputs: { [k in string]: unknown };
					out?: { readonly [k in string]?: Value };
				};
				const ctx = machine.runner.getContext(false);
				const nodes = new Map<GenericBlockLogic, Node>();
				for (const logic of calcs) {
					nodes.set(logic, { logic, keys: [], sources: [], inputs: {} });
				}
				for (const [logic, node] of nodes) {
					for (const [key, storage] of pairs(logic.input as { readonly [k in string]: unknown })) {
						node.keys.push(key);
						if (storage instanceof BlockBackedInputLogicValueStorage) {
							const wire = storage as unknown as Wire;
							const source = wire.readsStartOfTick ? undefined : nodes.get(wire.outputBlock);
							if (source) {
								node.sources.push({ node: source, key: wire.key });
								continue;
							}

							const outputs = parts(wire.outputBlock)._output;
							node.sources.push({
								key: wire.key,
								read: wire.readsStartOfTick
									? () => wire.outputBlock.getOutputSnapshot(wire.key)
									: () => outputs[wire.key]?.tryJustGet(),
							});
							continue;
						}

						const held = storage as ReadonlyLogicValueStorage<PrimitiveKeys>;
						node.sources.push({ key, read: () => held.get(ctx) });
					}
				}

				const order: Node[] = [];
				const state = new Map<Node, "visiting" | "done">();
				let cyclic = 0;
				const visit = (node: Node) => {
					const at = state.get(node);
					if (at === "done") return;
					if (at === "visiting") {
						cyclic++;
						return;
					}

					state.set(node, "visiting");
					for (const source of node.sources) if (source.node) visit(source.node);
					state.set(node, "done");
					order.push(node);
				};
				for (const [, node] of nodes) visit(node);

				// chains: groups of Calculatable blocks joined by direct wires; depth is the longest wire path in one
				const neighbours = new Map<Node, Node[]>();
				for (const [, node] of nodes) neighbours.set(node, []);
				for (const [, node] of nodes) {
					for (const source of node.sources) {
						if (!source.node) continue;
						neighbours.get(node)!.push(source.node);
						neighbours.get(source.node)!.push(node);
					}
				}
				const depth = new Map<Node, number>();
				for (const node of order) {
					let deepest = 0;
					for (const source of node.sources) {
						if (source.node) deepest = math.max(deepest, depth.get(source.node) ?? 0);
					}
					depth.set(node, deepest + 1);
				}
				const chainSizes: number[] = [];
				const chainDepths: number[] = [];
				const grouped = new Set<Node>();
				for (const [, start] of nodes) {
					if (grouped.has(start)) continue;

					grouped.add(start);
					const queue = [start];
					let size = 0;
					let chainDepth = 0;
					while (queue.size() > 0) {
						const node = queue.pop()!;
						size++;
						chainDepth = math.max(chainDepth, depth.get(node) ?? 0);
						for (const linked of neighbours.get(node)!) {
							if (grouped.has(linked)) continue;
							grouped.add(linked);
							queue.push(linked);
						}
					}
					chainSizes.push(size);
					chainDepths.push(chainDepth);
				}
				const sizesSorted = [...chainSizes].sort((a, b) => a > b);
				let depthSum = 0;
				for (const d of chainDepths) depthSum += d;
				const chains = {
					count: chainSizes.size(),
					averageLength: calcs.size() / chainSizes.size(),
					averageDepth: depthSum / chainDepths.size(),
					single: chainSizes.filter((s) => s === 1).size(),
					largest: sizesSorted.filter((_, i) => i < 5),
					deepest: [...chainDepths].sort((a, b) => a > b)[0],
				};

				const evaluate = (node: Node) => {
					const inputs = node.inputs;
					for (let i = 0; i < node.keys.size(); i++) {
						const source = node.sources[i];
						const value = (source.node ? source.node.out?.[source.key] : source.read!()) as
							Value | string | undefined;
						if (value === undefined || typeIs(value, "string")) {
							node.out = undefined;
							return;
						}

						const key = node.keys[i];
						inputs[key] = value.value;
						inputs[`${key}Type`] = value.type;
						inputs[`${key}Changed`] = true;
					}

					const result = parts(node.logic).calculate(inputs, ctx);
					node.out = typeIs(result, "string") ? undefined : (result as Node["out"]);
				};

				const passes = 200;
				started = os.clock();
				for (let pass = 0; pass < passes; pass++) {
					for (const node of order) evaluate(node);
				}
				const fusedPass = (os.clock() - started) / passes;

				let compared = 0;
				const mismatches = new Map<string, number>();
				const samples: string[] = [];
				for (const node of order) {
					for (const [key, output] of pairs(
						parts(node.logic)._output as { readonly [k in string]: { tryJustGet(): Value | undefined } },
					)) {
						compared++;
						const real = output.tryJustGet();
						const fused = node.out?.[key];
						const same =
							real === undefined
								? fused === undefined
								: fused !== undefined &&
									fused.type === real.type &&
									(fused.value === real.value ||
										(fused.value !== fused.value && real.value !== real.value));
						if (same) continue;

						const kind =
							real === undefined
								? "only fused has a value"
								: fused === undefined
									? "only real has a value"
									: "values differ";
						mismatches.set(kind, (mismatches.get(kind) ?? 0) + 1);
						if (samples.size() < 6) {
							const id = node.logic.instance ? BlockManager.manager.id.get(node.logic.instance) : "?";
							samples.push(`${id}.${key}: real ${tostring(real?.value)} fused ${tostring(fused?.value)}`);
						}
					}
				}

				return {
					ticks,
					calculatable: calcs.size(),
					chains,
					cyclic,
					readsPerTick: { calculatable: calcReads / ticks, other: otherReads / ticks },
					overheadMicroseconds: overhead * 1e6,
					nowMsPerTick: {
						raw: (calcTime / ticks) * 1000,
						withoutTimer: ((calcTime - calcReads * overhead) / ticks) * 1000,
					},
					fusedPassMs: fusedPass * 1000,
					compared,
					mismatches,
					samples,
				};
			},
			// at most `count` of the oldest lines, since a reply over ~100KB arrives cut short
			readLogic: (count?: number) => {
				const lines = watched.filter((_, i) => i < (count ?? 200));
				watched = watched.filter((_, i) => i >= (count ?? 200));
				return lines;
			},
			// holds a value on one input of the running ride in place of what its wire (or config) gives it, from the
			// next tick until `untap`; tapping it again changes the held value. vector3 is [x, y, z], color [r, g, b] 0-255
			tap: (arg: {
				readonly uuid: string;
				readonly input: string;
				readonly type: string;
				readonly value: unknown;
			}) => {
				const machine = rideMode.getCurrentMachine();
				if (!machine) throw "not in ride mode";

				const logic = machine.blocks
					.getAll()
					.find((l) => l.instance && BlockManager.manager.uuid.get(l.instance) === arg.uuid);
				if (!logic) throw `no logic block '${arg.uuid}' in the ride`;

				const definition = logic.definition.input[arg.input];
				if (!definition) throw `no input '${arg.input}': ${asMap(logic.definition.input).keys().join(", ")}`;
				if (!(arg.type in definition.types)) {
					throw `input '${arg.input}' takes ${asMap(definition.types).keys().join(", ")}, not ${arg.type}`;
				}

				const key = `${arg.uuid}/${arg.input}`;
				const held = taps.get(key);
				const tap =
					held?.machine === machine
						? held
						: {
								machine,
								logic,
								input: arg.input,
								original: logic.input[arg.input],
								storage: new LogicValueStorageContainer<PrimitiveKeys>(definition.types),
							};
				if (tap !== held) {
					taps.set(key, tap);
					logic.replaceInput(arg.input, tap.storage);
				}

				const v = arg.value;
				const value =
					arg.type === "vector3" && typeIs(v, "table")
						? new Vector3(...(v as [number, number, number]))
						: arg.type === "color" && typeIs(v, "table")
							? Color3.fromRGB(...(v as [number, number, number]))
							: v;
				tap.storage.set(arg.type as never, value as never);

				return `${key} held at ${tostring(value)}`;
			},
			// puts the wire (or config) back on one tapped input, or on every one
			untap: (arg?: { readonly uuid: string; readonly input: string }) => {
				const keys = arg ? [`${arg.uuid}/${arg.input}`] : [...taps].map(([k]) => k);
				for (const key of keys) {
					const tap = taps.get(key);
					if (!tap) throw `'${key}' is not tapped`;

					taps.delete(key);
					if (tap.machine === rideMode.getCurrentMachine()) tap.logic.replaceInput(tap.input, tap.original);
				}

				return keys.size();
			},
			// the game's own InputController; the console's `require` returns a copy of its own
			inputType: (inputType: InputType) => {
				InputController.inputType.set(inputType);
				return InputController.inputType.get();
			},
			// the owner's cache, seeded from the slot-load reply and the owner's edits; the server's copy is `config` there
			config: (uuid: string) => BlockManager.manager.config.get(blockNamed(uuid)) ?? "none",
			// what the config tool sends, with the given inputs merged over the current config as the tutorial does
			configure: (arg: { readonly uuid: string; readonly config: PlacedBlockConfig }) => {
				const block = blockNamed(arg.uuid);
				const current = BlockConfig.addDefaults(
					BlockManager.manager.config.get(block) ?? {},
					blockList.blocks[BlockManager.manager.id.get(block)]!.logic!.definition.input,
				);
				const config = JSON.deserialize<PlacedBlockConfig>(HttpService.JSONEncode(arg.config));
				const cfg = Objects.deepCombine(current, config);
				const response = buildingMode.building.updateConfigOperation.execute({
					plot: plot(),
					configs: [{ block, cfg }],
				});
				if (!response.success) throw response.message;

				return BlockManager.manager.config.get(block) ?? "none";
			},
			// every weapon of the server's plots as the module graph has it: what each firing block fires from, and how
			// many modules, markers and collections are held
			weapons: () => {
				const modules = WeaponModule.allModules.values();
				const cores = modules.filter((m) => m.block.weaponConfig?.type === "CORE");
				return {
					modules: modules.size(),
					held: WeaponFireSound.held(),
					beams: LaserProjectile.projectileMap.size(),
					projectiles: Workspace.FindFirstChild("Projectiles")?.GetChildren().size(),
					removed: modules.filter((m) => m.instance.Parent === undefined).map((m) => m.block.id),
					collections: new Set(modules.map((m) => m.parentCollection)).size(),
					cores: cores.map((core) => ({
						uuid: core.uuid,
						id: core.block.id,
						linked: core.parentCollection.modules.map((m) => m.block.id).sort((a, b) => a < b),
						blocked: core.parentCollection.modules.flatmap((m) =>
							m.allMarkers
								.map((name, { occupiedWith }) =>
									name !== "inputMarker" && occupiedWith.block && !occupiedWith.module
										? `${m.block.id}.${name} by ${BlockManager.manager.id.get(occupiedWith.block)}`
										: "",
								)
								.filter((text) => text !== ""),
						),
						fires: core.outputs.map(({ module, outputs, modifiers }) => ({
							from: module.block.id,
							uuid: module.uuid,
							markers: outputs.size(),
							speed: applyModifiers(1, modifiers, "speedModifier"),
							impact: applyModifiers(0, modifiers, "impactDamage"),
							heat: applyModifiers(0, modifiers, "heatDamage"),
							recoil: applyModifiers(1, modifiers, "recoilModifier"),
							range: applyModifiers(1, modifiers, "rangeModifier"),
						})),
					})),
				};
			},
			// the config tool with one block selected, as a click on it would
			configSelect: (uuid: string) => {
				const block = blockNamed(uuid);
				const tool = buildingMode.tools.configTool;
				toolController.selectedTool.set(tool);
				tool.selectBlockByUuid(uuid as BlockUuid);

				return block.Name;
			},
			// the tool at a hotbar slot (1-based, as its number key) or by its key, as "buildTool"; 0 unequips
			openTool: (tool: number | string) => {
				if (tool === 0) {
					toolController.selectedTool.set(undefined);
					return "none";
				}

				const keys = Objects.keys(buildingMode.tools);
				const target = typeIs(tool, "number")
					? toolController.tools.get()[tool - 1]
					: buildingMode.tools[tool as (typeof keys)[number]];
				if (!target) throw `no tool '${tool}': 1-${toolController.tools.get().size()} or ${keys.join(", ")}`;

				toolController.selectedTool.set(target);
				return keys.find((key) => buildingMode.tools[key] === target) ?? "selected";
			},
			// the edit tool equipped with these blocks selected, as clicking them would leave it
			editSelect: (uuids: readonly string[]) => {
				const tool = buildingMode.tools.editTool;
				toolController.selectedTool.set(tool);
				tool.selected.setRange(uuids.map((uuid) => plot().getBlock(uuid as BlockUuid)));
				return tool.selected.get().size();
			},
			// the build tool holding a block, as a click in its block list would; requirements are not checked here
			selectBlock: (id: string) => {
				const block = blockList.blocks[id as BlockId];
				if (!block) throw `no block '${id}'`;

				const tool = buildingMode.tools.buildTool;
				toolController.selectedTool.set(tool);
				tool.selectedBlock.set(block);
				return block.displayName;
			},
			slots: () => playerData.slots.get(),
			achievement: (id: string) => playerData.achievements.get()?.[id] ?? "none",
			loadSlot: (index: number) => {
				const response = playerData.loadPlayerSlot(index);
				if (!response.success) throw response.message;

				return plot().getBlocks().size();
			},
			tutorials: () => tutorials.allTutorials.map((t) => t.name),
			runTutorial: (name: string) => {
				tutorials.run(tutorialNamed(name));
				return "started";
			},
			// the running tutorial's step (1-based, as its progress bar shows it) and every text it has on screen
			tutorialStatus: () => tutorialStatus(),
			// what the Skip button does, `count` times, each time waiting for the step to end before skipping the next
			tutorialSkip: (count?: number) => {
				for (let i = 0; i < (count ?? 1); i++) skipStep();
				return tutorialStatus();
			},
			// skips until step `step` (1-based) is running
			tutorialSkipTo: (step: number) => {
				while (runningTutorial().runner.current.get() < step) skipStep();
				return tutorialStatus();
			},
			// the build mode's mirror planes, in studs from the plot's middle; {} turns them off
			mirror: (mode: { readonly x?: number; readonly y?: number; readonly z?: number }) =>
				buildingMode.mirrorMode.set(mode),
			// the Shape tool's points as if clicked, in studs from the plot's origin, then its Confirm
			shape: (points: readonly (readonly [number, number, number])[]) => {
				const tool = toolController.selectedTool.get();
				if (!(tool instanceof ShapeTool)) throw "equip the Shape tool first";

				for (const [x, y, z] of points) tool.addPoint(plot().origin.PointToWorldSpace(new Vector3(x, y, z)));
				if (!tool.placedPoints.get().isEmpty()) tool.placeTheShape();
			},
			// the Shape tool's Edit mode: picks points of placed shapes, given in studs from the plot's origin, then moves
			// them by `by` or does `run`; answers with the points picked afterwards
			shapeEdit: ({
				pick,
				by,
				drag,
				run,
			}: {
				readonly pick?: readonly (readonly [number, number, number])[];
				readonly by?: readonly [number, number, number];
				readonly drag?: boolean; // moves as a drag's release does: with the handle still held for a moment
				readonly run?: "extend" | "fill" | "flatten";
			}) => {
				const tool = toolController.selectedTool.get();
				if (!(tool instanceof ShapeTool)) throw "equip the Shape tool first";

				const { origin } = plot();
				tool.editing.set(true);
				if (pick)
					tool.editor.selected.set(pick.map(([x, y, z]) => origin.PointToWorldSpace(new Vector3(x, y, z))));
				if (by) {
					if (drag) {
						const held = tool.editor as unknown as { grabbed: boolean };
						held.grabbed = true;
						task.delay(0.05, () => (held.grabbed = false));
					}
					const amount = origin.VectorToWorldSpace(new Vector3(by[0], by[1], by[2]));
					tool.editor.move(tool.editor.selected.get().map((from) => ({ from, to: from.add(amount) })));
				}
				if (run) tool.editor[run]();

				task.wait(1.5);
				return tool.editor.selected.get().map((p) => tostring(origin.PointToObjectSpace(p)));
			},
			// what a placing tool sends, through the client's own place operation (it caches the placed configs);
			// `at` is in studs from the plot's origin, `yaw` in degrees about its up axis, then `rotation` in degrees about
			// its own X, Y and Z, as CFrame.Angles turns them
			place: (
				blocks: readonly {
					readonly id: string;
					readonly at: readonly [number, number, number];
					readonly yaw?: number;
					readonly rotation?: readonly [number, number, number];
					readonly config?: PlacedBlockConfig;
					readonly mirror?: boolean;
					readonly color?: readonly [number, number, number]; // 0–255 each; white without
					readonly scale?: readonly [number, number, number]; // along the block's own axes; 1, 1, 1 without
				}[],
			) => {
				const target = plot();
				const requests = blocks.flatmap((b) => {
					const request: PlaceBlockRequest = {
						id: b.id as BlockId,
						location: target.origin
							.mul(new CFrame(b.at[0], b.at[1], b.at[2]))
							.mul(CFrame.Angles(0, math.rad(b.yaw ?? 0), 0))
							.mul(
								CFrame.Angles(
									math.rad(b.rotation?.[0] ?? 0),
									math.rad(b.rotation?.[1] ?? 0),
									math.rad(b.rotation?.[2] ?? 0),
								),
							),
						color: { color: Color3.fromRGB(...(b.color ?? [255, 255, 255])), alpha: 1 },
						material: GameMaterials.plastic,
						// through JSON's own decoder, so a datatype written as JSON.serialize writes it arrives as that datatype
						config: b.config && JSON.deserialize<PlacedBlockConfig>(HttpService.JSONEncode(b.config)),
						uuid: undefined,
						scale: b.scale ? new Vector3(...b.scale) : undefined,
					};
					if (!b.mirror) return [request];

					// the copies the build tool's mirror ghosts add
					const copies = BuildingManager.getMirroredBlocks(
						target.instance.BuildingArea.GetPivot(),
						{ id: request.id, pos: request.location, scale: Vector3.one },
						buildingMode.mirrorMode.get(),
						blockList,
					);
					return [
						request,
						...copies.map((m): PlaceBlockRequest => ({ ...request, id: m.id, location: m.pos })),
					];
				});

				// deduplicated by position as BuildTool.place does, the last request at a position winning, in the order given
				const lastAt = new Map<Vector3, number>();
				requests.forEach((b, i) => lastAt.set(VectorUtils.roundVector3To(b.location.Position, 0.001), i));
				const response = buildingMode.building.placeOperation.execute({
					plot: target,
					blocks: requests.filter(
						(b, i) => lastAt.get(VectorUtils.roundVector3To(b.location.Position, 0.001)) === i,
					),
				});
				if (!response.success) throw response.message;

				return response.models.map((m) => m.Name);
			},
			// the configs a server-side load left in ReplicatedStorage (`reloadAsVersion`) into this client's store for
			// its plot
			seedConfigs: () => {
				const seed = ReplicatedStorage.WaitForChild("AgentSeedConfigs", 10);
				if (!seed) throw "no AgentSeedConfigs: run the server's reloadAsVersion first";

				const parts: string[] = [];
				for (let i = 0; i < ((seed.GetAttribute("Parts") as number | undefined) ?? 0); i++) {
					parts.push((seed.WaitForChild(tostring(i), 10) as StringValue).Value);
				}
				const configs = JSON.deserialize<Record<BlockUuid, PlacedBlockConfig>>(parts.join(""));
				BlockConfigStore.load(plot().instance.WaitForChild("Blocks"), configs);
				return Objects.size(configs);
			},
			// what the delete tool sends, through the client's own delete operation; "all" clears the plot
			remove: (uuids: readonly string[] | "all") => {
				const target = plot();
				const response = buildingMode.building.deleteOperation.execute({
					plot: target,
					blocks: uuids === "all" ? "all" : uuids.map((uuid) => target.getBlock(uuid as BlockUuid)),
				});
				if (!response.success) throw response.message;

				return uuids === "all" ? "all" : uuids.size();
			},
			// what the wire tool sends: each output wired to an input, through the client's own connect operation
			connect: (
				wires: readonly {
					readonly from: string;
					readonly output: string;
					readonly to: string;
					readonly input: string;
				}[],
			) => {
				for (const wire of wires) {
					const response = buildingMode.building.logicConnectOperation.execute({
						plot: plot(),
						outputBlock: blockNamed(wire.from),
						outputConnection: wire.output as BlockConnectionName,
						inputBlock: blockNamed(wire.to),
						inputConnection: wire.input as BlockConnectionName,
					});
					if (!response.success)
						throw `${wire.from}.${wire.output} -> ${wire.to}.${wire.input}: ${response.message}`;
				}

				return wires.size();
			},
			// the open group and every grouped block's group, keyed by uuid
			groups: () => {
				const grouped: Record<string, string> = {};
				for (const block of plot().getBlocks()) {
					const group = BlockManager.manager.group.get(block);
					if (group !== undefined) grouped[BlockManager.manager.uuid.get(block)] = group;
				}

				return { open: openBlockGroup.get() ?? "none", grouped };
			},
			// a graph window drawing the given [time, value] samples; a [time] alone is a gap
			graph: (arg: {
				readonly samples: readonly (readonly number[])[];
				readonly lines?: boolean;
				readonly yMin?: number;
				readonly yMax?: number;
			}) => {
				const graphs = di.resolve<GraphController>();
				const group = graphs.store.addGroup("Agent");
				group.lines = arg.lines ?? true;
				group.yAxis.min = arg.yMin;
				group.yAxis.max = arg.yMax;

				const output = graphs.store.bindOutput(group, "agent" as BlockUuid, "result", "Agent", 1);
				group.y.push(output.id);
				for (const [sampleTime, value] of arg.samples) {
					if (value === undefined) GraphData.pushGap(output, sampleTime, false);
					else GraphData.push(output, sampleTime, value, value, value, 1);
				}

				graphs.visible.set(true);
				return group.id;
			},
			// a graph of one block output, bound as the graph window's output picker binds it
			graphOutput: (arg: { readonly uuid: string; readonly output: string }) => {
				const graphs = di.resolve<GraphController>();
				const group = graphs.store.addGroup("Agent");
				const output = graphs.store.bindOutput(group, arg.uuid as BlockUuid, arg.output, arg.output, 1);
				group.y.push(output.id);
				graphs.visible.set(true);
				return group.id;
			},
			// each graphed output's sample count, gaps and highest value
			graphSamples: () =>
				di
					.resolve<GraphController>()
					.store.groups.get()
					.flatmap((g) => [...g.outputs])
					.map((o) => ({
						name: o.name,
						count: o.count,
						gaps: o.gaps.filter((gap) => gap).size(),
						max: math.max(0, ...o.c0),
					})),
			// presses or releases a button block in ride mode, with a ray straight down onto it in place of the cursor's
			pressBlock: (arg: { readonly uuid: string; readonly up?: boolean }) => {
				releaseButton?.();
				releaseButton = undefined;
				if (arg.up) return;

				const position = blockNamed(arg.uuid).GetPivot().Position;
				releaseButton = ButtonPresses.press(
					new Ray(position.add(new Vector3(0, 10, 0)), Vector3.yAxis.mul(-1)),
				);
			},
			// opens a group as its eye button does; no name closes it
			openGroup: (name?: string) => {
				const started = os.clock();
				openBlockGroup.set(name);
				return { open: openBlockGroup.get() ?? "none", ms: (os.clock() - started) * 1000 };
			},
			// through the client's own regroup operation, as the Groups window does; no group ungroups
			regroup: (arg: { readonly uuids: readonly string[]; readonly group?: string }) => {
				const response = buildingMode.building.regroupOperation.execute({
					plot: plot(),
					blocks: arg.uuids.map(blockNamed),
					group: arg.group,
				});
				if (!response.success) throw response.message;

				return arg.uuids.size();
			},
			// a regroup request straight to the server, past the client's checks; plot is a Workspace.Plots child name
			regroupRaw: (arg: {
				readonly plot?: string;
				readonly datas: readonly { readonly uuid: string; readonly group?: unknown }[];
			}) => {
				const target =
					arg.plot === undefined ? plot().instance : Workspace.WaitForChild("Plots").FindFirstChild(arg.plot);
				if (!target) throw `no plot '${arg.plot}'`;

				return buildingRemotes.building.regroup.send({ plot: target, datas: arg.datas } as never);
			},
			// the uuids the edit tool holds selected
			editSelected: () =>
				[...buildingMode.tools.editTool.selected.get()].map((b) => BlockManager.manager.uuid.get(b)),
			// what the tools see under the cursor this frame
			cursorHit: (filter?: CursorFilter) => {
				const started = os.clock();
				const hit = castCursor(filter);
				const ms = (os.clock() - started) * 1000;
				if (!hit) return { hit: "nothing", ms };

				return {
					block: hit.block ? BlockManager.manager.uuid.get(hit.block) : "none",
					ms,
					part: hit.part.GetFullName(),
					position: ((p) => [p.X, p.Y, p.Z])(VectorUtils.roundVector3To(hit.position, 0.01)),
				};
			},
			// the plot as TypeScript, as the tutorial recordings write it: uuid, id, location from the plot origin, config
			serializePlot: () => BuildingDiffer.serializePlotToTsCode(plot()),
			placeFinished: (name: string) => {
				const response = tutorials.placeFinished(tutorialNamed(name));
				if (!response) throw `'${name}' has no finished build, or a tutorial is running`;
				if (!response.success) throw response.message;

				return plot().getBlocks().size();
			},
			// the Export popup for the current build, with an export that only fails, to look at the layout
			showExport: () => {
				popupController.showPopup(
					new ExportSlotPopup("current", () => ({ success: false, message: "agent preview" })),
				);
				return "shown";
			},
			// a pasted code through the controller Import & Load ends in, popups and all; returns before any prompt
			importCode: (code: string) => {
				saveImports.importSlot(code);
				return "started";
			},
			// the copy popup an export code is shown in, holding `text`
			showCopy: (text: string) => {
				popupController.showPopup(new TextCopyPopup(text, "agent preview"));
				return "shown";
			},
			// the Lua circuit's IDE, the touch one on a touch screen, holding `code`, with a save that goes nowhere
			showIDE: (code: string) => {
				const luaCodeLimit = LuaCircuitBlock.logic.definition.input.code.types.code.lengthLimit;
				popupController.showPopup(createCodePopup(luaCodeLimit, code, () => {}));
				return "shown";
			},
			// the /verify popup with a made-up code, so none is published
			showVerificationCode: (code: string) => {
				popupController.showPopup(new VerificationCodePopup(code, 10));
				return "shown";
			},
			// a settings write that changes nothing, as dragging a window or re-submitting a setting does
			rewriteSettings: () => {
				const sprintSpeed = playerData.config.get().character.sprintSpeed;
				playerData.sendPlayerConfig({ character: { sprintSpeed } });
				return sprintSpeed;
			},
			setConfig: (config: Parameters<typeof playerData.sendPlayerConfig>[0]) =>
				playerData.sendPlayerConfig(config),
			getConfig: () => playerData.config.get(),
			// the ids the help menu lists under Blocks
			// 40 at a time from `from`, so the text fits in one reply
			pages: (from?: number) =>
				blockList.sorted
					.filter((b) => b.page !== undefined && !b.hidden)
					.filter((_, i) => i >= (from ?? 0) && i < (from ?? 0) + 40)
					.map((b) => {
						const titles: string[] = [];
						const texts: string[][] = [];
						const write = (_: unknown, text: unknown) => {
							const desktop = typeIs(text, "table") ? (text as { Desktop?: string }).Desktop : text;
							if (typeIs(desktop, "string")) texts[texts.size() - 1]?.push(desktop);
							return recorder;
						};
						const recorder: object = setmetatable(
							{
								addPage: (_: unknown, title: string) => {
									titles.push(title);
									texts.push([]);
									return recorder;
								},
								addHeader: write,
								addBody: write,
							},
							{ __index: () => () => recorder },
						);
						const [ok, err] = pcall(() => b.page!.write(recorder as HelpArticle));
						return { id: b.id, titles, texts, error: ok ? undefined : tostring(err) };
					}),
			// what the block menu's ponder button does
			ponder: (id: string) => {
				const block = blockList.blocks[id];
				if (!block) throw `no block '${id}'`;
				if (!block.ponder) throw `block '${id}' has no ponder`;

				// destroyed now, not after its hide animation, so an open ponder gives the camera back before the next
				// one saves it to restore
				for (const popup of popupController.getShown()) {
					if (popup instanceof Ponder) popup.destroy();
				}
				if (!Ponder.open(block, blockList, popupController)) throw `block '${id}' has no ponder`;
				return "opened";
			},
			// the update's cutscene, as it plays once for each player
			cutscene: () => {
				task.spawn(() => Cutscene.play(updateCutscene, updateCutsceneMusic, di));
				return "playing";
			},
			// what the pause button does, on every open ponder
			ponderPaused: (paused: boolean) => {
				for (const popup of popupController.getShown()) {
					if (popup instanceof Ponder) popup.isPaused.set(paused);
				}
				return paused ? "paused" : "playing";
			},
			// a ponder whose builder throws, as a broken ponder definition does: what it leaves behind
			ponderFailing: () => {
				const [ok, err] = pcall(() =>
					Ponder.openBuilt(
						() => {
							throw "agent: failing ponder";
						},
						blockList,
						popupController,
					),
				);
				return {
					threw: !ok && tostring(err).find("agent: failing ponder")[0] !== undefined,
					cameraType: tostring(Workspace.CurrentCamera!.CameraType),
					fieldOfView: Workspace.CurrentCamera!.FieldOfView,
					boxLeft: Workspace.FindFirstChild("PonderBox", true) !== undefined,
					popups: popupController.getShown().size(),
				};
			},
			// exports the plot and imports it back through the same call the import popup ends in, after its prompts;
			// "number" goes by a build number instead of the full code
			importCurrent: (mode?: "static" | "number") => {
				const exported = playerData.exportPlayerSlot({
					mode: mode ?? "static",
					creatorId: tostring(Players.LocalPlayer.UserId),
					slotIndex: "current",
					whitelist: [],
					blacklist: [],
					isPublic: false,
					expiration: "5m",
				});
				if (!exported.success) throw exported.message;

				const validated = slotRemotes.importSlotValidate.send({ payloadString: exported.data });
				if (!validated.success) throw validated.message;

				const result = playerData.importPlayerSlot({
					reqId: validated.reqId,
					options: { skipInvalidBlocks: true },
				});
				if (!result.success) throw result.message;

				const blocks = plot().getBlocks();
				return {
					loadedSlot: playerData.loadedSlot.get() ?? "none",
					blocks: blocks.size(),
					leftOut: result.leftOut,
					code: exported.data.sub(1, 20),
					configsSeeded: blocks.filter((b) => BlockManager.manager.config.get(b) !== undefined).size(),
				};
			},
			// a slot's static code through ExportCodeParts: whether each part fits a TextBox, the parts reassemble in any
			// order, and the server takes the reassembled code
			exportParts: (slotIndex: number) => {
				const exported = playerData.exportPlayerSlot({
					mode: "static",
					creatorId: tostring(Players.LocalPlayer.UserId),
					slotIndex,
					whitelist: [],
					blacklist: [],
					isPublic: false,
					expiration: "5m",
				});
				if (!exported.success) throw exported.message;

				const code = exported.data;
				const parts = ExportCodeParts.split(code);
				const box = new Instance("TextBox");
				const fits = parts.map((part) => pcall(() => (box.Text = part))[0]);
				box.Destroy();

				// pasted in order, then in reverse, through the collector the import box uses
				const collect = (order: readonly string[]) => {
					const collector = new ExportCodeParts.Collector();
					const steps: (string | number)[] = [];
					let joined: string | undefined;
					for (const text of order) {
						const part = ExportCodeParts.parse(text);
						if (!part) throw "a part did not parse";

						const added = collector.add(part);
						if ("missing" in added) steps.push(`missing ${added.missing}`);
						else {
							steps.push("complete");
							joined = added.code;
						}
					}
					return { steps, joined };
				};
				const inOrder = collect(parts);
				const reversed = collect(parts.map((_, i) => parts[parts.size() - 1 - i]));
				const joined = inOrder.joined ?? "";
				const validated = slotRemotes.importSlotValidate.send({ payloadString: joined });

				return {
					codeLength: code.size(),
					partLengths: parts.map((p) => p.size()),
					partsFitTextBox: fits,
					stepsInOrder: inOrder.steps,
					stepsReversed: reversed.steps,
					rejoinedEqualsCode: joined === code && reversed.joined === code,
					wholeCodeNotAPart: ExportCodeParts.parse(code) === undefined,
					serverValidates: validated.success ? true : validated.message,
				};
			},
			// a slot's reference code (it names the stored slot rather than carrying the blocks) through the server's
			// validation; `damageSignature` swaps the code's signature for text that is not Base64
			importReference: (arg: { readonly slotIndex: number; readonly damageSignature?: boolean }) => {
				const exported = playerData.exportPlayerSlot({
					mode: "reference",
					creatorId: tostring(Players.LocalPlayer.UserId),
					slotIndex: arg.slotIndex,
					whitelist: [],
					blacklist: [],
					isPublic: false,
					expiration: "5m",
				});
				if (!exported.success) throw exported.message;

				let code = exported.data;
				if (arg.damageSignature) {
					const packet = JSON.deserialize<{ signature: string }>(Base64.Decode(code));
					packet.signature = "not base64!";
					code = Base64.Encode(JSON.serialize(packet));
				}

				const validated = slotRemotes.importSlotValidate.send({ payloadString: code });
				return validated.success ? { validates: true, blocks: validated.issues } : validated.message;
			},
			// the survey toast the survey controller shows after a while of play, without the wait
			showSurvey: () => {
				di.resolve<SurveyController>().show();
				return "shown";
			},
			// the bug report popup Settings opens
			showBugReport: () => {
				popupController.showPopup(new BugReportPopup(popupController));
				return "shown";
			},
			// the player report popup, aimed at the local player since a solo playtest has nobody else; the server
			// refuses a report on yourself, so sending shows that refusal
			showPlayerReport: () => {
				popupController.showPopup(new PlayerReportPopup(popupController, Players.LocalPlayer));
				return "shown";
			},
			// a player report straight through the remote, as a modified client could send it
			submitPlayerReport: (arg: { readonly targetId: number; readonly reason: string; readonly body: string }) =>
				CustomRemotes.playerReport.submit.send(arg),
			// what the build mode's update log action opens
			showUpdateLogs: () => {
				popupController.showPopup(new UpdateLogsPopup());
				return "shown";
			},
			// the guide a player with no saved builds gets on joining
			showQuickStart: () => {
				popupController.showPopup(new HelpQuickStartPopup());
				return "shown";
			},
			// what a player who has not accepted the rules gets on joining; accepting here saves nothing
			showRules: () => {
				popupController.showPopup(new RulesPopup(() => {}));
				return "shown";
			},
			showAlert: (text: string) => {
				popupController.showPopup(new AlertPopup(text, undefined, 0));
				return "shown";
			},
			// hides the last opened popup the way its own close does
			closeTopPopup: () => {
				const shown = popupController.getShown();
				const top = shown[shown.size() - 1];
				if (!top) throw "no popup is open";

				top.hideThenDestroy();
				return top.instance.Name;
			},
			// what a click on the button does, without the mouse; false for a button whose handler is not a
			// ButtonComponent, which only a real click reaches
			press: (button: Instance) => {
				if (!typeIs(button, "Instance") || !button.IsA("GuiButton")) throw "not a GuiButton";

				const press = studioButtonPresses.get(button);
				if (!press) return false;

				press();
				return true;
			},
			// holds sky effects at the given strengths (0 to 1) whatever the sky shows; an empty table hands them back
			sky: (force: SkyEffectsForce) => {
				skyEffects.force = force;
				return force;
			},
			// every live keybind: its action id, where the settings list it, and its keys
			keybinds: () =>
				[...keybinds.registrations.getAll()].map(([action, r]) => ({
					action,
					path: r.displayPath.join(" > "),
					keys: r.getKeys().map((comb) => comb.join("+")),
				})),
			// runs a keybind's handlers without the keyboard: by action id or settings path, closest first;
			// state "down" or "up" splits a hold across calls, otherwise it is held for `hold` seconds
			key: (
				arg: string | { readonly action: string; readonly state?: "down" | "up"; readonly hold?: number },
			) => {
				const { action, state, hold } = typeIs(arg, "string")
					? { action: arg, state: undefined, hold: 0 }
					: arg;
				const asked = action.lower();
				const all = [...keybinds.registrations.getAll()].map(([, r]) => r);
				const pathOf = (r: (typeof all)[number]) => r.displayPath.join(" > ").lower();
				const tiers = [
					all.filter((r) => r.action.lower() === asked || pathOf(r) === asked),
					all.filter((r) => r.displayPath[r.displayPath.size() - 1].lower() === asked),
					all.filter((r) => pathOf(r).find(asked, 1, true)[0] !== undefined),
				];
				const matches = tiers.find((t) => !t.isEmpty());
				if (!matches) throw `no keybind '${action}'`;
				if (matches.size() > 1) throw `'${action}' is ambiguous: ${matches.map((r) => r.action).join(", ")}`;

				const registration = matches[0];
				if (state !== "up") registration.simulate(true);
				if (state === "up") registration.simulate(false);
				if (state === undefined) {
					task.wait(hold ?? 0);
					registration.simulate(false);
				}

				return `${registration.action} (${registration.displayPath.join(" > ")})`;
			},
			// the Studio tests (*.test modules) whose label contains the filter, with each one's error; the admin
			// panel's TestFramework.run only logs a failure
			tests: (filter?: string) => {
				const results: { label: string; ok: boolean; error?: string }[] = [];
				for (const mscript of TestFramework.findAllTestScripts()) {
					for (const [group, funcs] of pairs(TestFramework.loadTestsFromScript(mscript))) {
						for (const [name, func] of pairs(funcs)) {
							const label = `${group}.${name}`;
							if (filter !== undefined && label.find(filter, 1, true)[0] === undefined) continue;

							const [ok, err] = pcall(() => func(di));
							results.push({ label, ok, error: ok ? undefined : tostring(err) });
						}
					}
				}

				return results;
			},
			log: (filter?: string) => log(filter),
		});
		container.Parent = Players.LocalPlayer;
		ServiceIntegrityChecker.whitelistInstance(container);
	}
}
