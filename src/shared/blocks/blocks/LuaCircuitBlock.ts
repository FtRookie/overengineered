import { Colors } from "engine/shared/Colors";
import { Objects } from "engine/shared/fixes/Objects";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockLimits } from "shared/blocks/BlockLimits";
import { LuaSandbox } from "shared/LuaSandbox";
import { Modules } from "shared/Modules";
import type { LogControl } from "client/gui/static/LogControl";
import type { LuaCircuitWorkers, LuaParallelBatch } from "client/luaCircuit/LuaCircuitWorkers";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type {
	BlockLogicArgs,
	BlockLogicFullBothDefinitions,
	BlockLogicInputDef,
	BlockLogicOutputDef,
} from "shared/blockLogic/BlockLogic";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { BlockBuilder } from "shared/blocks/Block";

/** Stands in for the script name in errors, the way a Script's path does in the console. */
const chunkName = "LuaCircuit";
// throttled code parks threads instead of finishing them; cap the pileup
const maxThreads = 1024;

const definitionPart = {
	types: {
		number: { config: 0 },
		bool: { config: false },
		string: { config: "" },
		vector3: { config: Vector3.zero },
		color: { config: new Color3(0, 0, 0) },
	},
	configHidden: true,
};

const ioNumbers = [1, 2, 3, 4, 5, 6, 7, 8] as const;

const definition = {
	inputOrder: ["code", ...ioNumbers.map((i) => `input${i}`)],
	outputOrder: ioNumbers.map((i) => `output${i}`),
	input: {
		code: {
			displayName: "Code",
			types: {
				code: {
					// dont change formatting, it's important how it is
					config: `-- Read your inputs using "getInput(index)"
							-- Write values to outputs using "setOutput(index, value)"
							-- You are limited to 8 kilobytes of code. If you're short, use minifers.

							onTick(function(deltaTime, tick)
								-- The code here is executed every tick.
								-- deltaTime shows how much time has elapsed since the previous tick. tick shows the current tick number.
								-- Remember that it makes no sense to change the same output several times here.

								-- Key Sensor -> Screen example
								local keyPressed = getInput(1) -- Key sensor
								if keyPressed then
									setOutput(1, "Key pressed") -- Screen
								else
									setOutput(1, "Key is not pressed") -- Screen
								end
							end)

							print("Hello, OverEngineered!")`.gsub("\n" + "\t".rep(7), "\n")[0],
					lengthLimit: 8192,
				},
			},
			tooltip: "Lua code to run.",
			connectorHidden: true,
		},
		...asObject(
			ioNumbers.mapToMap((i) =>
				$tuple(`input${i}` as `input${typeof i}`, {
					displayName: `Input ${i}`,
					...definitionPart,
				} satisfies BlockLogicInputDef),
			),
		),
	},
	output: asObject(
		ioNumbers.mapToMap((i) =>
			$tuple(`output${i}` as `output${typeof i}`, {
				displayName: `Output ${i}`,
				types: Objects.keys(definitionPart.types),
			} satisfies BlockLogicOutputDef),
		),
	),
} satisfies BlockLogicFullBothDefinitions;

type LuaCircuitModel =
	| (BlockModel & {
			readonly GreenLED: BasePart | undefined;
			readonly RedLED: BasePart | undefined;
	  })
	| undefined;

type LogLevel = "info" | "warn" | "error";

export type { Logic as LuaCircuitBlockLogic };
@injectable
class Logic extends BlockLogic<typeof definition> {
	static validOutputTypes: { readonly [k in string]?: keyof BlockLogicTypes.Primitives } = {
		number: "number",
		Vector3: "vector3",
		Color3: "color",
		string: "string",
		boolean: "bool",
	};
	private close: () => void = undefined!;

	constructor(
		block: BlockLogicArgs,
		@tryInject logControl?: LogControl,
		@tryInject playerDataStorage?: PlayerDataStorage,
		@tryInject workers?: LuaCircuitWorkers,
	) {
		super(definition, block);
		const instance = this.instance as unknown as LuaCircuitModel;
		if (!instance) return;
		if (instance.GreenLED) {
			instance.GreenLED.Material = Enum.Material.Neon;
			instance.GreenLED.Color = Colors.green;
		}

		const inputCaches = asObject(
			ioNumbers.mapToMap((i) => $tuple(i, this.initializeInputCache(`input${i}` as "input1"))),
		);

		/** Set by the panic hook below, in the shape a Luau error would have had if this were a real script. */
		let panicMessage: string | undefined;

		const showErr = (err: unknown) => {
			const text = tostring(err);
			// The VM's own wrapper is what proves the fault came from user code, so the hook's line belongs to it.
			log(
				`Runtime error: ${panicMessage !== undefined && text.startsWith("Fiu VM Error") ? panicMessage : text}`,
				"error",
			);
			blinkRedLEDLoop();
		};

		const log = function (text: string, level: LogLevel): void {
			switch (level) {
				case "warn":
					warn("[Lua Circuit]", text);
					logControl?.addLine(text, Colors.yellow);
					break;
				case "error":
					warn("[Lua Circuit]", text);
					logControl?.addLine(text, Colors.red);
					break;
				default:
					print("[Lua Circuit]", text);
					logControl?.addLine(text);
			}
		};

		const readTimeout = () => math.clamp(playerDataStorage?.config.get().graphics.luaTimeout ?? 1, 0.01, 10);
		let timeout = readTimeout();
		let tickStart = os.clock();
		const timedOut = () => os.clock() - tickStart > timeout;
		const vmSettings = Modules.vLuau().create_settings();

		// The interpreter runs user code as data, so a fault is raised by *its* Lua and reported at its source
		// position — the "Fiu:906: attempt to call a nil value" a player can do nothing with. Error handling
		// wraps every frame in a pcall (safe to yield through: pcall is Luau's documented exception), which is
		// what makes the panic hook fire with the proto still in hand. Only the frame that actually faulted
		// carries the raw message; the ones above it re-panic with the VM's own wrapper text and are skipped,
		// so what survives is the innermost line — the same one a real script would have reported.
		vmSettings.errorHandling = true;
		vmSettings.callHooks.panicHook = (message, _stack, debugging, proto) => {
			const text = tostring(message);
			if (text.startsWith("Fiu VM Error")) return;

			const line = proto.lineinfoenabled ? proto.instructionlineinfo?.[debugging.pc] : undefined;
			const [stripped] = text.gsub("^.-Fiu:%d+: ", "");
			panicMessage = `${chunkName}:${line ?? "?"}: ${stripped}`;
		};

		// runs on every function call and loop back-edge in user code
		vmSettings.callHooks.interruptHook = () => {
			if (!timedOut()) return;
			error(`Script timeout: ran longer than ${timeout} s in one tick`, 0);
		};

		const tasklib = {
			wait: (duration?: number) => {
				const start = time();
				duration = math.max(duration ?? 0, 0);

				const endTime = start + duration;
				let current = start;

				while (endTime >= current) {
					coroutine.yield();
					current = time();
				}

				return current - start;
			},
			waitTicks: (duration?: number) => {
				const start = time();
				duration = math.max(duration ?? 1, 1);

				for (let i = 0; i < duration; i++) {
					coroutine.yield();
				}

				return time() - start;
			},
			spawn: (callback: Callback, ...args: unknown[]) => {
				const thread = coroutine.create(() => {
					const [ok, err] = pcall(callback, ...args);
					if (!ok) showErr(err);
				});
				// resume immediately up to first yield, matching task.spawn semantics
				const [ok, err] = coroutine.resume(thread);
				if (!ok) showErr(err);
				if (coroutine.status(thread) !== "dead") {
					registerThread(thread);
				}
				return () => {
					const idx = coroutines.indexOf(thread);
					if (idx !== -1) coroutines.remove(idx);
				};
			},

			defer: (callback: Callback, ...args: unknown[]) => {
				const thread = coroutine.create(() => {
					const [ok, err] = pcall(callback, ...args);
					if (!ok) showErr(err);
				});
				// no immediate resume — runs on next tick
				registerThread(thread);
				return () => {
					const idx = coroutines.indexOf(thread);
					if (idx !== -1) coroutines.remove(idx);
				};
			},

			delay: (seconds: number, callback: Callback, ...args: unknown[]) => {
				const thread = coroutine.create(() => {
					// reuse wait so it drives off the same tick loop
					tasklib.wait(math.max(seconds, 0));
					const [ok, err] = pcall(callback, ...args);
					if (!ok) showErr(err);
				});
				registerThread(thread);
				return () => {
					const idx = coroutines.indexOf(thread);
					if (idx !== -1) coroutines.remove(idx);
				};
			},
		};
		const logFunction =
			(level: LogLevel) =>
			(...args: unknown[]) => {
				for (let i = 0; i < args.size(); i++) {
					args[i] ??= "nil";
				}

				log((args as defined[]).join(" "), level);
			};
		const createParallel = (pool: LuaCircuitWorkers) => {
			const definitions = new Map<string, { readonly key: string; readonly bytecode: string }>();

			const jobsOf = (jobs: unknown): unknown[][] => {
				if (!typeIs(jobs, "table")) error("parallel: jobs must be a table, one entry per job", 0);

				const list: unknown[][] = [];
				for (const job of jobs as unknown[]) {
					if (!LuaSandbox.isPlainData(job)) {
						error(
							`parallel: job ${list.size() + 1} holds a function or thread, which cannot be sent to a worker`,
							0,
						);
					}
					list.push(typeIs(job, "table") ? (job as unknown[]) : [job]);
				}
				return list;
			};
			const handleOf = (batch: LuaParallelBatch) => ({
				done: () => batch.finished,
				await: () => {
					while (!batch.finished) coroutine.yield();
					if (batch.error !== undefined) error(batch.error, 0);
					return batch.results;
				},
				cancel: () => pool.cancel(batch),
			});
			const run = (name: string, jobs: unknown) => {
				const definition = definitions.get(name);
				if (!definition) error(`parallel: "${tostring(name)}" is not defined`, 0);

				return handleOf(
					pool.run(this, definition.key, name, definition.bytecode, jobsOf(jobs), readTimeout(), log),
				);
			};

			return {
				define: (name: string, source: string): void => {
					if (!typeIs(name, "string") || !typeIs(source, "string")) {
						error("parallel.define takes a name and the source code, both strings", 2);
					}

					const [compiled, bytecode] = pcall(() => Modules.vLuau().luau_compile(source, `parallel:${name}`));
					if (!compiled) error(`Compilation error: ${tostring(bytecode)}`, 2);

					definitions.set(name, { key: pool.newKey(this), bytecode });
				},
				run,
				map: (name: string, jobs: unknown) => run(name, jobs).await(),
				workers: () => pool.count(),
			};
		};
		if (workers) this.onDisable(() => workers.release(this));

		const baseEnv = {
			...LuaSandbox.pure,
			print: logFunction("info"),
			warn: logFunction("warn"),
			task: tasklib,
			parallel: workers ? createParallel(workers) : undefined,

			onTick: (func: (dt: number, tick: number) => void): void => {
				try {
					// Create a coroutine and have it run every frame
					const c = coroutine.create((dt: number, tick: number) => {
						while (true as boolean) {
							try {
								func(dt, tick);
							} catch (err) {
								showErr(err);
								this.close();
								break;
							}
							// Yield and wait for the next frame's dt and tick
							const [ndt, ntick] = coroutine.yield();
							dt = (ndt as number) ?? dt;
							tick = (ntick as number) ?? tick;
						}
					});
					registerThread(c);
				} catch (err) {
					showErr(err);
					this.close();
				}
			},

			getInput: (input: number): string | number | boolean | Vector3 | Color3 | undefined => {
				if (!typeIs(input, "number") || input < 1 || input > 8 || input % 1 !== 0) {
					error("Input index must be an integer between 1 and 8", 2);
				}

				return inputCaches[input as 1].tryGet();
			},
			setOutput: (output: number, value: unknown): void => {
				if (!typeIs(output, "number") || output < 1 || output > 8 || output % 1 !== 0) {
					error("Output index must be an integer between 1 and 8", 2);
				}

				const storage = this.output[`output${output}` as "output1"];
				if (value === undefined) {
					storage.unset();
					return;
				}

				const retType = Logic.validOutputTypes[typeOf(value)];
				if (!retType) {
					error(`Invalid object type ${typeOf(value)}`, 2);
				}

				storage.set(retType as never, value as never);
			},
		};

		const safeEnv = LuaSandbox.protect(baseEnv);

		let blinking = false;
		const blinkRedLEDLoop = () => {
			if (blinking) return;
			blinking = true;

			this.event.loop(0.1, () => {
				if (instance.RedLED) {
					instance.RedLED.Color = instance.RedLED.Color === Colors.red ? new Color3(91, 93, 105) : Colors.red;
					instance.RedLED.Material =
						instance.RedLED.Material === Enum.Material.Neon
							? Enum.Material.SmoothPlastic
							: Enum.Material.Neon;
				}
			});
		};

		const coroutines: thread[] = [];
		const removedCoroutines: thread[] = [];
		const registerThread = (t: thread) => {
			if (coroutines.size() >= maxThreads) {
				error(`Too many active threads (max ${maxThreads})`, 2);
			}
			coroutines.push(t);
		};
		this.onTicc((ctx) => {
			timeout = readTimeout();
			tickStart = os.clock();
			for (const t of coroutines) {
				if (coroutine.status(t) === "dead") {
					removedCoroutines.push(t);
					continue;
				}
				// the tasks after one that ran out of time wait for the next tick instead of failing on its time
				if (timedOut()) break;

				const [success, data] = coroutine.resume(t, ctx.dt, ctx.tick);
				if (!success) {
					showErr(data);
				}
			}
			for (const removed of removedCoroutines) {
				coroutines.remove(coroutines.indexOf(removed));
			}
			removedCoroutines.clear();
		});

		this.onkFirstInputs(["code"], ({ code }) => {
			let bytecode: () => void;

			try {
				[bytecode, this.close] = Modules.vLuau().luau_execute(code, safeEnv, chunkName, vmSettings);
			} catch (err) {
				log(`Compilation error: ${tostring(err)}`, "error");
				blinkRedLEDLoop();
				return;
			}

			try {
				registerThread(coroutine.create(bytecode));
			} catch (err) {
				showErr(err);
			}
		});
	}
}

const examples = {
	toggle: `-- Input 1: a Key Sensor. Output 1: switches on or off each time the key is pressed
local on = false
local wasPressed = false
onTick(function()
    local pressed = getInput(1) == true
    if pressed and not wasPressed then
        on = not on
    end
    wasPressed = pressed
    setOutput(1, on)
end)`,
	average: `-- Input 1: a number. Output 1: its average over the last 10 ticks
local values = {}
onTick(function()
    local value = getInput(1)
    if type(value) ~= "number" then return end

    table.insert(values, value)
    if #values > 10 then table.remove(values, 1) end

    local sum = 0
    for _, v in ipairs(values) do sum = sum + v end
    setOutput(1, sum / #values)
end)`,
	blink: `-- Output 1: on for half a second, then off for half a second, over and over
task.spawn(function()
    while true do
        setOutput(1, true)
        task.wait(0.5)
        setOutput(1, false)
        task.wait(0.5)
    end
end)`,
	parallel: `-- Output 1: how many primes are below 40000, counted on 8 workers at once
parallel.define("primes", [[
    return function(from, to)
        local count = 0
        for n = math.max(from, 2), to do
            local prime = true
            for d = 2, math.sqrt(n) do
                if n % d == 0 then prime = false break end
            end
            if prime then count += 1 end
        end
        return count
    end
]])

local jobs = {}
for i = 0, 7 do
    table.insert(jobs, { i * 5000, (i + 1) * 5000 - 1 })
end

local counts = parallel.map("primes", jobs)
local total = 0
for _, count in ipairs(counts) do
    total += count
end
setOutput(1, total)`,
	parallelData: `-- Output 1: the furthest of 4000 points from the centre, searched on 4 workers
parallel.define("furthest", [[
    return function(points)
        local best = { distance = -1 }
        for _, point in ipairs(points) do
            if point.Magnitude > best.distance then
                best = { point = point, distance = point.Magnitude }
            end
        end
        return best
    end
]])

local random = Random.new(1)
local points = {}
for i = 1, 4000 do
    points[i] = random:NextUnitVector() * random:NextNumber(0, 100)
end

local jobs = {}
for i = 0, 3 do
    -- each job gets only its quarter of the points, wrapped so it arrives as one argument
    local quarter = table.move(points, i * 1000 + 1, (i + 1) * 1000, 1, {})
    table.insert(jobs, { quarter })
end

local best = { distance = -1 }
for _, found in ipairs(parallel.map("furthest", jobs)) do
    if found.distance > best.distance then best = found end
end
setOutput(1, best.point)`,
	parallelBackground: `-- Output 1: a sum worked out on 2 workers, while onTick keeps running every tick
parallel.define("sum", [[
    return function(from, to)
        local total = 0
        for i = from, to do total += i % 7 end
        return total
    end
]])

local handle = nil
onTick(function()
    if not handle then
        handle = parallel.run("sum", { { 1, 100000 }, { 100001, 200000 } })
    end
    if not handle.done() then return end

    local ok, results = pcall(handle.await)
    if ok then
        setOutput(1, results[1] + results[2])
    else
        warn(results)
    end
    handle = nil
end)`,
};

const sandboxNames: readonly (readonly [string, readonly string[]])[] = [
	["Libraries", ["math", "string", "table", "bit32", "buffer", "utf8", "coroutine", "os"]],
	["Types", ["Vector2", "Vector3", "CFrame", "Color3", "BrickColor", "Enum", "Random", "Ray", "vector", "DateTime"]],
	["Output", ["print", "warn", "error", "assert"]],
	["Errors", ["pcall", "xpcall"]],
	["Values", ["type", "typeof", "tostring", "tonumber", "select", "time", "JSON.encode", "JSON.decode"]],
	["Tables", ["pairs", "ipairs", "next", "rawget", "rawset", "rawequal", "rawlen", "setmetatable", "getmetatable"]],
];

const page = BlockCreation.page((article) => {
	article.addPage("Running code");
	{
		article.addHeader("Inputs, outputs and onTick");
		article.addBody(
			"Your code runs once when you enter ride mode. A function passed to <b>onTick(function(deltaTime, tick) ... end)</b> then runs every logic tick. deltaTime is the seconds since the previous tick, and tick is the tick number.",
		);
		article.addBody(
			"<b>getInput(n)</b> reads Input n, from 1 to 8, and returns nil while it has no value. Inputs can only be wired, not configured.",
		);
		article.addBody(
			"<b>setOutput(n, value)</b> sets Output n to a number, boolean, string, Vector3 or Color3, and it keeps that value until you set it again. Setting nil clears it.",
		);
	}
	article.addPage("Examples");
	{
		article.addHeader("A toggle");
		article.addBody(
			"Variables made outside onTick keep their value from one tick to the next, so the code can remember whether the key was already held.",
		);
		article.addCode(examples.toggle);
		article.addHeader("An average");
		article.addBody("A table remembers the last 10 values, which smooths out a value that jumps around.");
		article.addCode(examples.average);
		article.addHeader("A blinker");
		article.addBody(
			"task.wait pauses only the task it runs in, so a loop with waits can run alongside everything else.",
		);
		article.addCode(examples.blink);
	}
	article.addPage("What the code can use");
	{
		article.addHeader("The sandbox");
		article.addBody("Besides the functions on these pages, your code can use these names:");
		article.addCode(
			sandboxNames
				.map(([section, names]) => [`-- ${section}`, ...names.map((name) => `\t${name}`)].join("\n"))
				.join("\n\n"),
		);
		article.addBody("There is no game, workspace, Instance or require. You cannot override any of these.");
		article.addBody(
			"<b>task.wait(seconds)</b>, <b>task.waitTicks(count)</b>, <b>task.spawn</b>, <b>task.defer</b> and <b>task.delay</b> run on logic ticks. task.wait and task.waitTicks return the seconds that passed.",
		);
		article.addBody(
			"task.spawn, task.defer and task.delay return a function that cancels the task. They do not return a thread.",
		);
	}
	article.addPage("Parallel compute");
	{
		article.addHeader("Splitting work across cores");
		article.addBody(
			"<b>parallel</b> runs a function many times at once on separate workers, which use the other cores of your computer. Use it for long calculations: a worker cannot read inputs, set outputs or wait, so everything else stays in your normal code.",
		);
		article.addBody(
			"<b>parallel.define(name, source)</b> compiles source code that returns a function, and saves it under the name. Write the source as a string, usually between [[ and ]].",
		);
		article.addBody(
			"<b>parallel.map(name, jobs)</b> calls that function once for each job, spread over the workers, and returns a table of the results in the same order as the jobs.",
		);
		article.addCode(examples.parallel);
		article.addBody(
			"parallel.map waits until every job is done, so it returns on a later logic tick at the earliest. Your other tasks and onTick functions keep running while it waits.",
		);
	}
	article.addPage("Parallel: passing data");
	{
		article.addHeader("Arguments");
		article.addBody(
			"A worker cannot see the variables of your code. Everything it needs must be sent with the job, and the job becomes the arguments of the function.",
		);
		article.addBody(
			"A job that is a table holds the arguments: the job { 1, 2 } calls the function with 1 and 2. Any other value is the only argument, so the job 5 calls it with 5. To send one table as one argument, put it inside another: the job { points } calls the function with points.",
		);
		article.addCode(examples.parallelData);
		article.addHeader("What can be sent");
		article.addBody(
			"Numbers, strings, booleans, tables, buffers and the types such as Vector3, CFrame and Color3 can be sent, in the arguments and in the result. Functions and coroutines cannot, and sending one is an error.",
		);
		article.addBody(
			"Tables arrive as copies. A worker that changes a table changes only its own copy, so send back anything it works out in the result. Only the first value the function returns comes back: return a table to send back more.",
		);
		article.addBody(
			"A table should be either a list (1, 2, 3, ...) or have only named keys. A table with both keeps only the list part, and a list with a gap loses everything after the gap. Use false rather than nil in the middle of a job.",
		);
		article.addBody(
			"Copying takes time, and each job gets its own copy. Send each job only the part of the data it works on, as in the example above, rather than everything to every job.",
		);
	}
	article.addPage("Parallel: without waiting");
	{
		article.addHeader("Handles");
		article.addBody(
			"<b>parallel.run(name, jobs)</b> starts the jobs like parallel.map, but returns a handle straight away instead of waiting.",
		);
		article.addBody(
			"<b>handle.done()</b> says whether every job is finished. <b>handle.await()</b> waits until they are and returns the results, the same table parallel.map returns; once done() is true it returns at once. <b>handle.cancel()</b> stops jobs that have not started and throws away the results.",
		);
		article.addCode(examples.parallelBackground);
		article.addBody(
			"await raises the error of a job that failed, and an error inside onTick stops the block, so the example calls it through pcall.",
		);
		article.addBody("<b>parallel.workers()</b> returns how many workers have been started so far.");
	}
	article.addPage("Parallel: limits and errors");
	{
		article.addHeader("What a worker has");
		article.addBody(
			"A worker has the same libraries and types as your code, with print and warn. It has no task, onTick, getInput, setOutput or parallel, and a function that tries to wait fails.",
		);
		article.addHeader("Limits");
		article.addBody(
			"Each job can run for as long as the Lua Circuit timeout in Settings, Graphics, 1 second by default. A job that runs longer stops with an error.",
		);
		article.addBody(
			"Workers are started when they are first needed, up to 96, and a job waits for a free worker when all of them are busy.",
		);
		article.addBody(
			"The game waits for running jobs before it shows the next frame, so jobs that take a long time lower your frame rate. Many short jobs run better than a few long ones.",
		);
		article.addHeader("Errors");
		article.addBody(
			"A job that errors, runs out of time or tries to wait makes the whole parallel.map, or await, fail with its error and the number of the job. A compile error in parallel.define, or a job that holds a function, fails straight away.",
		);
	}
	article.addPage("Limits and errors");
	{
		article.addHeader("Limits");
		article.addBody(
			"Code is limited to 8 kilobytes, about 8000 characters. In each logic tick your code can run for 1 second, or as long as <b>Lua Circuit timeout</b> in Settings, Graphics allows. A task still running after that stops with an error, so split long work up with task.wait. Tasks that have not run yet that tick wait for the next one.",
		);
		article.addBody("At most 1024 tasks can be running or waiting at once, onTick functions included.");
		article.addHeader("Errors");
		article.addBody(
			"print and warn show a line on your screen. Compile and runtime errors show in red, and the red light on the block blinks. An error inside an onTick function stops all code in the block until ride mode ends.",
		);
	}
});

export const LuaCircuitBlock = {
	...BlockCreation.defaults,
	id: "luacircuit",
	displayName: "Lua Circuit",
	description: "Allows you to run Lua code to program your buildings. If the code is too large, use a minifier.",
	page,
	limit: 1,
	requirements: BlockLimits.achievements(["VERIFIED"], "Join the community and verify your account"),
	featured: true,

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
