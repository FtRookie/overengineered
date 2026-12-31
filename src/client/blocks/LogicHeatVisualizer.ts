import { Workspace } from "@rbxts/services";
import { createBlockBox, createLogicLabel } from "client/blocks/LogicVisualizer";
import { Component } from "engine/shared/component/Component";
import { ComponentInstance } from "engine/shared/component/ComponentInstance";
import { Strings } from "engine/shared/fixes/String.propmacro";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { BlockLogicTickContext, GenericBlockLogic } from "shared/blockLogic/BlockLogic";
import type { BlockLogicRunner } from "shared/blockLogic/BlockLogicRunner";

/** `time`: how long each block takes to calculate. `activity`: how often any of its values changes */
export type LogicHeatKind = "time" | "activity";

/** Seconds a block's average reaches back: over less, one that works in bursts jumps between cold and hot */
const averagedTime = 2;
/** Seconds between redraws: the numbers cannot be read any faster */
const redrawInterval = 0.5;
/** Microseconds a tick at the cold and at the hot end; between them by order of magnitude */
const coldTime = 1;
const hotTime = 200;

/** Blue to red by how hot, 0–1 */
const heatColor = (heat: number) => Color3.fromHSV((1 - math.clamp(heat, 0, 1)) * 0.66, 1, 1);

type Entry = {
	readonly block: GenericBlockLogic;
	average?: number;
	spent: number;
	readonly watched: ReturnType<typeof watchedValues>;
	drawn?: { readonly box: BoxHandleAdornment; readonly label: BillboardGui & { readonly Label: TextLabel } };
};

/** What a block's activity goes by: its outputs or, for one without any, like a lamp, the inputs that can be wired */
const watchedValues = (block: GenericBlockLogic): readonly { readonly peek: () => unknown; last?: unknown }[] => {
	const outputs = asMap(block.definition.output).map((key) => ({ peek: () => block.peekOutput(key as string) }));
	if (!outputs.isEmpty()) return outputs;

	return asMap(block.definition.input)
		.filter((_, input) => !input.connectorHidden)
		.map((key) => ({ peek: () => block.input[key]?.peek?.() }));
};
/** Whether any holds another value than at the last call */
const haveChanged = (watched: ReturnType<typeof watchedValues>): boolean => {
	let changed = false;
	for (const entry of watched) {
		const value = entry.peek();
		if (entry.last === value) continue;

		entry.last = value;
		changed = true;
	}
	return changed;
};

type Method = (self: GenericBlockLogic, ctx: BlockLogicTickContext, key?: string) => unknown;
/** What the runner or a block reading this one calls: every calculation runs inside one of these */
const measuredMethods = ["ticc", "refreshOutputs", "getOutputValue"] as const;

/** Colors each logic block by how much it does. Work a block does outside the logic tick is not counted */
@injectable
export class LogicHeatVisualizer extends Component {
	private readonly entries: readonly Entry[];
	private secondsPerTick = 1 / 60;
	private nextRedraw = 0;

	constructor(
		runner: BlockLogicRunner,
		blocks: readonly GenericBlockLogic[],
		private readonly kind: LogicHeatKind,
		@inject playerData: PlayerDataStorage,
	) {
		super();

		const parent = new Instance("Folder");
		parent.Name = "LogicHeatVisualizer";
		parent.Parent = Workspace;
		ComponentInstance.init(this, parent);

		this.entries = blocks.map((block): Entry => ({ block, spent: 0, watched: watchedValues(block) }));
		const finishTick = kind === "time" ? this.measureTime() : undefined;

		const config = playerData.config.get().visuals.logicDebug;
		this.event.subscribeRegistration(() =>
			runner.onAfterTick((ctx) => {
				finishTick?.(ctx);
				const newest = math.min(ctx.dt / averagedTime, 1);
				if (ctx.dt > 0) this.secondsPerTick += (ctx.dt - this.secondsPerTick) * newest;

				for (const entry of this.entries) {
					// every value counts as changed the first time it is seen
					const first = entry.average === undefined;
					const now =
						kind === "time" ? entry.spent * 1_000_000 : haveChanged(entry.watched) && !first ? 1 : 0;
					entry.spent = 0;
					entry.average = first ? now : entry.average! + (now - entry.average!) * newest;
				}

				if (os.clock() < this.nextRedraw) return;
				this.nextRedraw = os.clock() + redrawInterval;
				for (const entry of this.entries) this.draw(entry, parent, config);
			}),
		);
	}

	/**
	 * Times the blocks for as long as this exists. A block calculates the ones it reads from in the middle of its own
	 * work, so the clock of the reading one stands still meanwhile. @returns what to call after each tick
	 */
	private measureTime() {
		let current: Entry | undefined;
		let since = 0;
		let finishedTick = -1;

		for (const entry of this.entries) {
			// set on the block itself they come before its class's, which are back once these are removed
			const methods = entry.block as unknown as { [k in string]?: Method };
			for (const name of measuredMethods) {
				const original = methods[name]!;
				methods[name] = (block, ctx, key) => {
					// what is read for display after the tick is no work of the block's
					if (ctx.tick === finishedTick) return original(block, ctx, key);

					const started = os.clock();
					if (current) current.spent += started - since;
					const reading = current;
					current = entry;
					since = started;

					const result = original(block, ctx, key);

					const ended = os.clock();
					entry.spent += ended - since;
					current = reading;
					since = ended;
					return result;
				};
			}
			this.onDisable(() => {
				for (const name of measuredMethods) methods[name] = undefined;
			});
		}

		return (ctx: BlockLogicTickContext) => {
			finishedTick = ctx.tick;
			// a block that threw never got to hand the clock back
			current = undefined;
		};
	}

	private draw(entry: Entry, parent: Instance, config: PlayerConfig["visuals"]["logicDebug"]) {
		const { block, average = 0 } = entry;
		if (this.kind === "activity" && entry.watched.isEmpty()) return;

		if (!entry.drawn) {
			const box = createBlockBox(block, parent);
			if (!box) return;

			box.Transparency = 0.4;
			entry.drawn = { box, label: createLogicLabel(block, parent, config) };
		}

		const { box, label } = entry.drawn;
		if (this.kind === "time") {
			box.Color3 = heatColor(math.log(math.max(average, coldTime) / coldTime) / math.log(hotTime / coldTime));
			label.Label.Text = `${"%.1f".format(average)} µs`;
		} else {
			// by the root, for the ones that change now and then to stand out from those that never do
			box.Color3 = heatColor(math.sqrt(average));
			label.Label.Text = `${math.round(average / this.secondsPerTick)}/s`;
		}
	}
}

export type LogicStatDefinition = GuiObject & { readonly ValueLabel: TextLabel };

/** What the whole build's logic does: changes of all blocks together a second, as in the activity heat, and time a frame */
export class LogicStats extends Component {
	constructor(
		runner: BlockLogicRunner,
		blocks: readonly GenericBlockLogic[],
		activity: LogicStatDefinition,
		frameTime: LogicStatDefinition,
	) {
		super();

		const seen = blocks.map(watchedValues);
		for (const watched of seen) haveChanged(watched);

		let changes = 0;
		this.event.subscribeRegistration(() =>
			runner.onAfterTick(() => {
				for (const watched of seen) {
					if (haveChanged(watched)) changes++;
				}
			}),
		);

		type Sample = {
			readonly at: number;
			readonly changes: number;
			readonly seconds: number;
			readonly frames: number;
		};
		const sample = (): Sample => ({ at: os.clock(), changes, ...runner.spent });
		const samples: Sample[] = [sample()];
		this.event.loop(redrawInterval, () => {
			const newest = sample();
			samples.push(newest);
			while (samples.size() > 2 && newest.at - samples[1].at >= averagedTime) samples.shift();

			const oldest = samples[0];
			const frames = newest.frames - oldest.frames;
			activity.ValueLabel.Text = Strings.commaSeparated(
				math.round((newest.changes - oldest.changes) / math.max(newest.at - oldest.at, 0.001)),
			);
			frameTime.ValueLabel.Text =
				frames === 0 ? "-" : `${"%.2f".format(((newest.seconds - oldest.seconds) / frames) * 1000)} ms`;
		});
	}
}
