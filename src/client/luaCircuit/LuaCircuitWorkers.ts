import { ReplicatedFirst } from "@rbxts/services";
import { ServiceIntegrityChecker } from "client/integrity/ServiceIntegrityChecker";
import { HostedService } from "engine/shared/di/HostedService";

/** Every Actor holds its own interpreter, so this caps memory; Roblox recommends more Actors than cores for balancing */
const maxWorkers = 96;

type LogLevel = "info" | "warn";
type LogLine = readonly [level: LogLevel, text: string];

type Worker = {
	readonly actor: Actor;
	ready: boolean;
	busy: boolean;
	/** Definitions whose bytecode this worker has already been sent */
	readonly loaded: Set<string>;
};

export type LuaParallelBatch = {
	readonly owner: object;
	readonly key: string;
	readonly name: string;
	readonly bytecode: string;
	readonly timeout: number;
	readonly log: (text: string, level: LogLevel) => void;
	/** Indexed like the jobs; a job that returned nil leaves a hole */
	readonly results: unknown[];
	remaining: number;
	finished: boolean;
	error?: string;
};

type Job = { readonly batch: LuaParallelBatch; readonly index: number; readonly args: unknown[] };

/** A pool of Actors, shared by every Lua Circuit, that run parallel.define functions on other cores */
@injectable
export class LuaCircuitWorkers extends HostedService {
	private readonly workers: Worker[] = [];
	private readonly queue: Job[] = [];
	private head = 0;
	private readonly running = new Map<number, Job & { readonly worker: Worker }>();
	private readonly batches = new Map<object, Set<LuaParallelBatch>>();
	private readonly keys = new Map<object, string[]>();
	private nextJobId = 0;
	private nextKey = 0;
	private folder?: Folder;

	constructor() {
		super();
		this.onDestroy(() => this.folder?.Destroy());
	}

	/** How many workers exist now; more start while jobs wait, up to {@link maxWorkers} */
	count(): number {
		return this.workers.size();
	}

	/** A key for one parallel.define, released with its owner */
	newKey(owner: object): string {
		const key = tostring(this.nextKey++);
		this.keys.getOrSet(owner, () => []).push(key);
		return key;
	}

	run(
		owner: object,
		key: string,
		name: string,
		bytecode: string,
		jobs: readonly unknown[][],
		timeout: number,
		log: (text: string, level: LogLevel) => void,
	): LuaParallelBatch {
		const batch: LuaParallelBatch = {
			owner,
			key,
			name,
			bytecode,
			timeout,
			log,
			results: [],
			remaining: jobs.size(),
			finished: jobs.size() === 0,
		};
		if (batch.finished) return batch;

		this.batches.getOrSet(owner, () => new Set()).add(batch);
		for (let i = 0; i < jobs.size(); i++) {
			this.queue.push({ batch, index: i, args: jobs[i] });
		}
		this.dispatch();
		return batch;
	}

	cancel(batch: LuaParallelBatch): void {
		this.finish(batch, "cancelled");
	}

	/** Stops every batch of `owner` and drops its definitions from the workers; the last owner's release removes them */
	release(owner: object): void {
		const batches = this.batches.get(owner);
		if (batches) {
			for (const batch of [...batches]) this.finish(batch, "cancelled");
		}
		this.batches.delete(owner);

		const keys = this.keys.get(owner);
		if (!keys) return;
		this.keys.delete(owner);

		// each worker's interpreter would stay in memory until the player leaves
		if (this.keys.isEmpty()) {
			for (const worker of this.workers) worker.actor.Destroy();
			this.workers.clear();
			this.running.clear();
			this.queue.clear();
			this.head = 0;
			return;
		}

		for (const worker of this.workers) {
			if (!keys.any((key) => worker.loaded.has(key))) continue;

			for (const key of keys) worker.loaded.delete(key);
			worker.actor.SendMessage("forget", keys);
		}
	}

	private finish(batch: LuaParallelBatch, failure: string | undefined): void {
		if (batch.finished) return;

		batch.finished = true;
		batch.error = failure;
		this.batches.get(batch.owner)?.delete(batch);
	}

	private dispatch(): void {
		while (this.head < this.queue.size()) {
			const job = this.queue[this.head];
			if (job.batch.finished) {
				this.head++;
				continue;
			}

			const worker = this.workers.find((w) => w.ready && !w.busy);
			if (!worker) {
				this.grow();
				return;
			}

			this.head++;
			this.send(worker, job);
		}

		this.queue.clear();
		this.head = 0;
	}

	private send(worker: Worker, job: Job): void {
		const batch = job.batch;
		const id = this.nextJobId++;
		const first = !worker.loaded.has(batch.key);

		const [sent, err] = pcall(() =>
			worker.actor.SendMessage(
				"job",
				id,
				batch.key,
				batch.name,
				first ? batch.bytecode : undefined,
				job.args,
				batch.timeout,
			),
		);
		if (!sent) {
			this.finish(batch, `parallel:${batch.name}: job ${job.index + 1} cannot be sent: ${err}`);
			return;
		}

		if (first) worker.loaded.add(batch.key);
		worker.busy = true;
		this.running.set(id, { ...job, worker });
	}

	private completed(id: number, ok: boolean, value: unknown, logs: readonly LogLine[]): void {
		const job = this.running.get(id);
		if (!job) return;

		this.running.delete(id);
		job.worker.busy = false;

		const batch = job.batch;
		if (!batch.finished) {
			for (const [level, text] of logs) batch.log(text, level);

			if (!ok) {
				this.finish(batch, `${tostring(value)} (job ${job.index + 1})`);
			} else {
				batch.results[job.index] = value;
				if (--batch.remaining === 0) this.finish(batch, undefined);
			}
		}

		this.dispatch();
	}

	/** Starts workers for the jobs no starting worker will take, within {@link maxWorkers} */
	private grow(): void {
		const starting = this.workers.count((w) => !w.ready);
		const wanted = math.min(this.queue.size() - this.head - starting, maxWorkers - this.workers.size());
		if (wanted <= 0) return;

		if (!this.folder) {
			this.folder = new Instance("Folder");
			this.folder.Name = "LuaCircuitActors";
			this.folder.Parent = ReplicatedFirst;
			ServiceIntegrityChecker.whitelistInstance(this.folder);
		}
		const template = script.Parent!.WaitForChild("LuaCircuitWorker");

		const created: Actor[] = [];
		for (let i = 0; i < wanted; i++) {
			const actor = new Instance("Actor");
			const worker: Worker = { actor, ready: false, busy: false, loaded: new Set() };

			const ready = new Instance("BindableEvent");
			ready.Name = "Ready";
			ready.Parent = actor;
			ready.Event.Once(() => {
				worker.ready = true;
				this.dispatch();
			});

			const done = new Instance("BindableEvent");
			done.Name = "Done";
			done.Parent = actor;
			done.Event.Connect((id: number, ok: boolean, value: unknown, logs: readonly LogLine[]) =>
				this.completed(id, ok, value, logs),
			);

			template.Clone().Parent = actor;
			this.workers.push(worker);
			created.push(actor);
		}

		// a worker can fire Ready, and so re-enter grow, as soon as its actor is parented, so every new worker is listed first
		for (const actor of created) actor.Parent = this.folder;
	}
}
