/** Each handoff defers from the thread the last one deferred, and past 80 deep the engine drops the thread unresumed */
const maxDeferredHandoffs = 40;

export class Lock {
	private holder?: thread;
	private readonly waiting: thread[] = [];
	private handoffs = 0;

	execute<T>(func: () => T): T {
		// a holder stopped by the script timeout, or cancelled, dies without reaching the release below
		if (this.holder && coroutine.status(this.holder) !== "dead") {
			// the releasing thread hands the lock over still held, so a later caller cannot take it first
			this.waiting.push(coroutine.running());
			coroutine.yield();
		}

		this.holder = coroutine.running();
		try {
			return func();
		} finally {
			this.release();
		}
	}

	private release() {
		for (;;) {
			const waiter = this.waiting.shift();
			if (!waiter) break;
			// a waiter cancelled while queued is dead and never takes the lock
			if (coroutine.status(waiter) === "dead") continue;

			this.holder = waiter;
			this.handoffs++;
			if (this.handoffs % maxDeferredHandoffs === 0) task.delay(0, waiter);
			else task.defer(waiter);
			return;
		}

		this.holder = undefined;
	}
}

/** A {@link Lock} per key, each dropped once nothing holds or waits for it */
export class KeyedLock<K extends defined> {
	private readonly locks = new Map<K, { readonly lock: Lock; waiting: number }>();

	execute<T>(key: K, func: () => T): T {
		const entry = this.locks.getOrSet(key, () => ({ lock: new Lock(), waiting: 0 }));
		entry.waiting++;

		try {
			return entry.lock.execute(func);
		} finally {
			entry.waiting--;
			if (entry.waiting === 0) this.locks.delete(key);
		}
	}

	isIdle(): boolean {
		return this.locks.size() === 0;
	}
}
