export class Lock {
	private isInLock = false;

	execute<T>(func: () => T): T {
		while (this.isInLock) {
			task.wait();
		}

		this.isInLock = true;
		try {
			return func();
		} finally {
			this.isInLock = false;
		}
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
