/* eslint-disable no-undef */
// Drives the open Roblox Studio through its built-in MCP server, for sessions where the Roblox_Studio tools did not
// load and for anything that has to address one window of a Server & Clients playtest. See docs/claude/STUDIO_MCP.md.
//
//   node scripts/studio-mcp.js studios                          every connected window and what it is
//   node scripts/studio-mcp.js luau <target> [file.luau]       run Luau (stdin without a file), print every return value
//   node scripts/studio-mcp.js console [target]                 the window's console output
//   node scripts/studio-mcp.js play | stop                      solo playtest in the edit window, as the agent's session
//   node scripts/studio-mcp.js agent <command> ['<json arg>']   the game's server half, AgentCommands ('help' lists)
//   node scripts/studio-mcp.js client <command> ['<json arg>'] [client target]  its client half, AgentClientCommands
//   node scripts/studio-mcp.js plan <plan.json> [--out results.json]  a list of steps, results written after each
//   node scripts/studio-mcp.js tool <name> ['<json>'] [target]  any MCP tool, studio_id and datamodel_type filled in
//
// A target is `edit`, `server`, `client` (the only client) or `client:<PlayerName>`, or a raw studio id.
// A plan is a JSON list of steps: ["agent" | "client", command, arg?], ["play"], ["stop"], ["sleep", ms] or
// [mcpTool, args, target?]; a failed step skips the rest, except a final ["stop"], which always runs.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { open, sleep } = require("./studio-mcp-client");

const [command, ...rest] = process.argv.slice(2);

const textOf = (res) => res.result?.content?.find((c) => c.type === "text")?.text;
const failed = (res) => res.error !== undefined || res.result?.isError === true;
const reasonOf = (res) => res.error?.message ?? textOf(res) ?? "no reason given";

// the console's Luau VM is not the game's: it sees instances, not module state, and only the first return value comes
// back as text, so every value is packed into one JSON string, with anything JSON cannot hold passed through tostring
const wrap = (code) => `
local HttpService = game:GetService("HttpService")
local function plain(v, depth)
	local kind = typeof(v)
	if kind == "number" or kind == "string" or kind == "boolean" then return v end
	if v == nil then return "nil" end
	if kind == "table" and depth < 8 then
		local out = {}
		-- an array keeps its integer keys, so JSONEncode writes a list rather than {"1": ...}
		if #v > 0 then
			for i, x in ipairs(v) do out[i] = plain(x, depth + 1) end
			return out
		end
		for k, x in v do out[tostring(k)] = plain(x, depth + 1) end
		return out
	end
	return tostring(v)
end
local packed = table.pack(pcall(function()
${code}
end))
if not packed[1] then return HttpService:JSONEncode({ ok = false, error = tostring(packed[2]) }) end
local values = {}
for i = 2, packed.n do values[i - 1] = plain(packed[i], 0) end
return HttpService:JSONEncode({ ok = true, values = values })`;

// the game's halves, created only in an agent session (src/shared/debug/AgentMode.ts)
const halves = {
	agent: { datamodel: "server", container: `game:GetService("ServerStorage")`, name: "AgentCommands" },
	client: { datamodel: "client", container: `game:GetService("Players").LocalPlayer`, name: "AgentClient" },
};
const bridgeCode = (half, name, arg) => {
	const decoded = arg === undefined ? "nil" : `HttpService:JSONDecode([==[${JSON.stringify(arg)}]==])`;
	return `
local folder = ${half.container}:WaitForChild("${half.name}", 10)
if not folder then error("no ${half.name}: not playing, the game has not loaded, or the session was not started with 'play'") end
local reply = folder.Call:Invoke(${JSON.stringify(name ?? "help")}, ${decoded})
if not reply.ok then error(reply.error) end
return reply.result`;
};

// the same name as `AgentSessionAttribute` in src/shared/debug/AgentMode.ts; the edit copy is out of reach during play,
// so the stamp goes on before play starts and comes off after it stops
const AgentSession = "AgentSession";
const stamp = `workspace:SetAttribute("${AgentSession}", os.time()) return "agent session stamped"`;
const unstamp = `workspace:SetAttribute("${AgentSession}", nil) return "agent session unstamped"`;

const probes = {
	Edit: `return "edit"`,
	Server: `local n = {} for _, p in game:GetService("Players"):GetPlayers() do table.insert(n, p.Name) end return "server " .. table.concat(n, ",")`,
	Client: `local p = game:GetService("Players").LocalPlayer return "client " .. (p and p.Name or "?")`,
};

// one window can be several things: a solo playtest is edit, server and client at once
async function describe(client) {
	const windows = [];
	for (const studio of client.studios) {
		const roles = [];
		for (const [datamodel, code] of Object.entries(probes)) {
			const res = await client.call("execute_luau", { studio_id: studio.id, datamodel_type: datamodel, code });
			if (!failed(res)) roles.push({ datamodel, text: textOf(res) });
		}
		windows.push({ id: studio.id, name: studio.name, roles });
	}
	return windows;
}

async function resolve(client, target = "edit") {
	if (/^[0-9a-f-]{36}$/.test(target)) return { studio_id: target };

	const [kind, player] = target.split(":");
	const datamodel = { edit: "Edit", server: "Server", client: "Client" }[kind];
	if (datamodel === undefined) throw new Error(`unknown target '${target}': edit, server, client[:Player] or an id`);

	const matches = [];
	for (const window of await describe(client)) {
		const role = window.roles.find((r) => r.datamodel === datamodel);
		if (role && (player === undefined || role.text === `client ${player}`)) matches.push(window.id);
	}
	if (matches.length === 0) throw new Error(`no window is '${target}'; run 'studios'`);
	if (matches.length > 1)
		throw new Error(`'${target}' matches ${matches.length} windows; name the player or pass an id`);
	return { studio_id: matches[0], datamodel_type: datamodel };
}

// runs wrapped Luau and returns { ok, values } or { ok: false, error }
async function luau(client, where, code) {
	const res = await client.call("execute_luau", { datamodel_type: "Edit", ...where, code: wrap(code) });
	if (failed(res)) return { ok: false, error: reasonOf(res) };
	return JSON.parse(textOf(res));
}

// a solo playtest's window reports as server + client while it runs, and as edit once stopped
async function play(client) {
	const where = await resolve(client, "edit");
	const stamped = await luau(client, where, stamp);
	if (!stamped.ok) return stamped;
	const res = await client.call("start_stop_play", { studio_id: where.studio_id, is_start: true });
	return failed(res) ? { ok: false, error: reasonOf(res) } : { ok: true, values: [textOf(res)] };
}
async function stop(client) {
	const where = await resolve(client, "server");
	const res = await client.call("start_stop_play", { studio_id: where.studio_id, is_start: false });
	if (failed(res)) return { ok: false, error: reasonOf(res) };
	await sleep(1000);
	await luau(client, await resolve(client, "edit"), unstamp);
	return { ok: true, values: [textOf(res)] };
}

async function bridge(client, side, name, arg, target) {
	const half = halves[side];
	return luau(client, await resolve(client, target ?? half.datamodel), bridgeCode(half, name, arg));
}

function report(reply) {
	if (!reply.ok) {
		console.error(`ERROR: ${reply.error}`);
		process.exitCode = 1;
		return;
	}
	for (const value of reply.values) console.log(typeof value === "string" ? value : JSON.stringify(value, undefined, 2));
}

function print(res) {
	if (failed(res)) {
		console.error(`FAILED: ${reasonOf(res)}`);
		process.exitCode = 1;
		return;
	}
	for (const content of res.result.content) {
		if (content.type === "text") {
			console.log(content.text);
		} else if (content.type === "image" && content.data) {
			// a screenshot is base64 in the reply; written out so a terminal caller can open it
			const ext = (content.mimeType ?? "image/png").split("/")[1] ?? "png";
			const dir = process.env.STUDIO_MCP_OUT ?? os.tmpdir();
			const file = path.join(dir, `studio-mcp-${Date.now()}.${ext}`);
			fs.writeFileSync(file, Buffer.from(content.data, "base64"));
			console.log(`image saved: ${file}`);
		} else {
			console.log(`(${content.type} content not shown)`);
		}
	}
}

async function runPlan(client, steps, out) {
	const results = [];
	let broken = false;
	for (const [index, step] of steps.entries()) {
		const cleanup = step[0] === "stop" && index === steps.length - 1;
		if (broken && !cleanup) continue;

		const started = Date.now();
		let reply;
		if (step[0] === "sleep") {
			await sleep(step[1]);
			continue;
		} else if (step[0] === "play") {
			reply = await play(client);
		} else if (step[0] === "stop") {
			reply = await stop(client);
		} else if (step[0] === "agent" || step[0] === "client") {
			reply = await bridge(client, step[0], step[1], step[2], step[3]);
		} else {
			const where = step[2] ? await resolve(client, step[2]) : {};
			const res = await client.call(step[0], { ...where, ...(step[1] ?? {}) });
			reply = failed(res) ? { ok: false, error: reasonOf(res) } : { ok: true, values: [textOf(res)] };
		}

		console.log(`### ${step.slice(0, 3).map((s) => (typeof s === "string" ? s : JSON.stringify(s))).join(" ")}  (${Date.now() - started} ms)`);
		report(reply);
		results.push({ step, reply });
		fs.writeFileSync(out, JSON.stringify(results, undefined, 2));
		if (!reply.ok) broken = true;
	}
	console.log(`results: ${out}`);
}

const commands = ["studios", "luau", "console", "play", "stop", "agent", "client", "plan", "tool"];

async function main() {
	if (!commands.includes(command)) {
		console.error(
			fs
				.readFileSync(__filename, "utf8")
				.split("\n")
				.slice(4, 17)
				.join("\n")
				.replace(/^\/\/ ?/gm, ""),
		);
		process.exit(1);
	}

	const client = await open();
	try {
		if (command === "studios") {
			for (const window of await describe(client)) {
				const roles = window.roles.map((r) => r.text).join(" + ") || "(no datamodel answered)";
				console.log(`${window.id}  ${window.name ?? "(unnamed)"}  ${roles}`);
			}
		} else if (command === "luau") {
			report(await luau(client, await resolve(client, rest[0]), fs.readFileSync(rest[1] ?? 0, "utf8")));
		} else if (command === "console") {
			const where = await resolve(client, rest[0]);
			print(await client.call("get_console_output", { studio_id: where.studio_id }));
		} else if (command === "play") {
			report(await play(client));
		} else if (command === "stop") {
			report(await stop(client));
		} else if (command === "agent" || command === "client") {
			report(await bridge(client, command, rest[0], rest[1] ? JSON.parse(rest[1]) : undefined, rest[2]));
		} else if (command === "plan") {
			const at = rest.indexOf("--out");
			const out = path.resolve(at >= 0 ? rest[at + 1] : path.join(os.tmpdir(), "studio-mcp", "results.json"));
			fs.mkdirSync(path.dirname(out), { recursive: true });
			await runPlan(client, JSON.parse(fs.readFileSync(rest[0], "utf8")), out);
		} else if (command === "tool") {
			const args = rest[1] ? JSON.parse(rest[1]) : {};
			const where = rest[2] ? await resolve(client, rest[2]) : {};
			print(await client.call(rest[0], { ...where, ...args }));
		}
	} catch (err) {
		console.error(`studio-mcp: ${err.message}`);
		process.exitCode = 1;
	} finally {
		client.child.kill();
	}
}

main();
