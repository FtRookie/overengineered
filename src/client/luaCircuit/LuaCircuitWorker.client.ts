import { LuaSandbox } from "shared/LuaSandbox";
import { Modules } from "shared/Modules";

type LogLine = readonly [level: "info" | "warn", text: string];

// Only the copies LuaCircuitWorkers clones into Actors run; the StarterPlayerScripts template has no Actor ancestor.
const actor = script.GetActor();
if (actor) {
	const fiu = Modules.fiu();
	const done = actor.WaitForChild("Done") as BindableEvent;
	const ready = actor.WaitForChild("Ready") as BindableEvent;

	let deadline = 0;
	let limit = 0;
	let chunkName = "";
	let panicMessage: string | undefined;
	let logs: LogLine[] = [];

	const settings = Modules.fiuSettings();
	settings.errorHandling = true;
	settings.callHooks.interruptHook = () => {
		if (os.clock() <= deadline) return;
		error(`Script timeout: ran longer than ${limit} s`, 0);
	};
	settings.callHooks.panicHook = (message, _stack, debugging, proto) => {
		const text = tostring(message);
		if (text.startsWith("Fiu VM Error")) return;

		const line = proto.lineinfoenabled ? proto.instructionlineinfo?.[debugging.pc] : undefined;
		const [stripped] = text.gsub("^.-Fiu:%d+: ", "");
		panicMessage = `${chunkName}:${line ?? "?"}: ${stripped}`;
	};

	const logTo =
		(level: LogLine[0]) =>
		(...args: unknown[]) => {
			for (let i = 0; i < args.size(); i++) {
				args[i] ??= "nil";
			}
			logs.push([level, (args as defined[]).join(" ")]);
		};
	const base = { ...LuaSandbox.pure, print: logTo("info"), warn: logTo("warn") };

	const functions = new Map<string, Callback>();
	/** Why a definition failed to load here, so its later jobs on this worker fail the same way */
	const failures = new Map<string, string>();
	const errorText = (err: unknown) => {
		const text = tostring(err);
		return panicMessage !== undefined && text.startsWith("Fiu VM Error") ? panicMessage : text;
	};

	actor.BindToMessageParallel(
		"job",
		(jobId: number, key: string, name: string, bytecode: string | undefined, args: unknown[], timeout: number) => {
			logs = [];
			panicMessage = undefined;
			chunkName = `parallel:${name}`;
			limit = timeout;
			deadline = os.clock() + timeout;

			let fn = functions.get(key);
			if (!fn && bytecode !== undefined) {
				const [loaded, made] = pcall(() => {
					const [start] = fiu.luau_load(bytecode, LuaSandbox.protect(base), settings);
					return start();
				});
				if (loaded && typeIs(made, "function")) {
					fn = made as Callback;
					functions.set(key, fn);
				} else {
					failures.set(key, loaded ? `${chunkName} must return a function` : errorText(made));
				}
			}
			if (!fn) {
				done.Fire(jobId, false, failures.get(key) ?? `${chunkName} is not defined on this worker`, logs);
				return;
			}

			const thread = coroutine.create(fn);
			const [ok, result] = coroutine.resume(thread, ...args);
			if (ok && coroutine.status(thread) !== "dead") {
				done.Fire(jobId, false, `${chunkName}: a parallel function cannot yield`, logs);
				return;
			}
			if (ok && !LuaSandbox.isPlainData(result)) {
				done.Fire(jobId, false, `${chunkName}: a result cannot hold a function or thread`, logs);
				return;
			}
			const value = ok ? result : errorText(result);
			// an event refuses some plain data, such as a table that holds itself
			const [sent, err] = pcall(() => done.Fire(jobId, ok, value, logs));
			if (!sent) done.Fire(jobId, false, `${chunkName}: the result cannot be sent: ${err}`, logs);
		},
	);

	actor.BindToMessage("forget", (keys: string[]) => {
		for (const key of keys) {
			functions.delete(key);
			failures.delete(key);
		}
	});

	ready.Fire();
}
