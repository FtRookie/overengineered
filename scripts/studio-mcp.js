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
//   node scripts/studio-mcp.js assembly [name [dx,dy,dz] [--run]]  place a test build from scripts/assemblies.json, wired;
//                                 --run then runs its try steps (none lists them)
//   node scripts/studio-mcp.js plan <plan.json> [--out results.json]  a list of steps, results written after each
//   node scripts/studio-mcp.js tool <name> ['<json>'] [target]  any MCP tool, studio_id and datamodel_type filled in
//   node scripts/studio-mcp.js ui list|mark ['<query>'] [target]  on-screen buttons and boxes, numbered, with click points;
//                                 mark also tags them on screen for a screenshot. ui click <n | '<query>'>, ui unmark
//   node scripts/studio-mcp.js ui scroll '<query>' [target]    scroll the first match into view, even one scrolled away;
//                                 with "to": [x, y], set the CanvasPosition of the ScrollingFrame that is or holds it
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

// the game's halves, created in every Studio session (src/shared/debug/AgentMode.ts)
const halves = {
	agent: { datamodel: "server", container: `game:GetService("ServerStorage")`, name: "AgentCommands" },
	client: { datamodel: "client", container: `game:GetService("Players").LocalPlayer`, name: "AgentClient" },
};
const bridgeCode = (half, name, arg) => {
	const decoded = arg === undefined ? "nil" : `HttpService:JSONDecode([==[${JSON.stringify(arg)}]==])`;
	return `
local folder = ${half.container}:WaitForChild("${half.name}", 10)
if not folder then error("no ${half.name}: not playing, or the game has not loaded") end
local reply = folder.Call:Invoke(${JSON.stringify(name ?? "help")}, ${decoded})
if not reply.ok then error(reply.error) end
return reply.result`;
};

// the same name as `AgentSessionAttribute` in src/shared/debug/AgentMode.ts, which turns on the commands' recording; the
// edit copy is out of reach during play, so the stamp goes on before play starts and comes off after it stops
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

// On-screen GUI found by what it shows rather than by path: names repeat (the settings sidebar holds 16 `Wrapper`s), so
// a path can name the wrong instance or none. Click points come from AbsolutePosition, which is the space
// user_mouse_input clicks in (measured: no GuiInset correction, even for an IgnoreGuiInset ScreenGui, whose top bar
// buttons sit at negative y). Screenshots are in physical pixels, display scaling times larger, so a point read off a
// screenshot is not a click point.
//
// query: { text?, name?, class?, minSize?: [w, h], maxSize?: [w, h], all?, covered?, offscreen? } — text and name match
// a case-insensitive substring; without `all`, only buttons and text boxes are listed, and without `covered`, not one
// that another button lies over (the topmost at its centre takes the click). `offscreen` keeps what is scrolled or
// clipped out of view, as long as it and its ancestors are visible
const uiFind = (query) => `
local query = game:GetService("HttpService"):JSONDecode([==[${JSON.stringify(query ?? {})}]==])
local player = game:GetService("Players").LocalPlayer
local gui = player:WaitForChild("PlayerGui")
local viewport = workspace.CurrentCamera.ViewportSize
local inset = game:GetService("GuiService"):GetGuiInset()

local function contains(haystack, needle)
	return needle == nil or string.find(string.lower(haystack), string.lower(needle), 1, true) ~= nil
end
-- visible all the way up, its ScreenGui on, and the centre inside every clipping ancestor and the screen
local function onScreen(o, center)
	if o.AbsoluteSize.X < 2 or o.AbsoluteSize.Y < 2 then return false end
	if not query.offscreen and (center.X < 0 or center.X > viewport.X or center.Y < -inset.Y or center.Y > viewport.Y - inset.Y) then return false end
	local node = o
	while node and node ~= gui do
		if node:IsA("GuiObject") then
			if not node.Visible then return false end
			if not query.offscreen and node ~= o and (node.ClipsDescendants or node:IsA("ScrollingFrame")) then
				local p, s = node.AbsolutePosition, node.AbsoluteSize
				if center.X < p.X or center.X > p.X + s.X or center.Y < p.Y or center.Y > p.Y + s.Y then return false end
			end
		elseif node:IsA("LayerCollector") and not node.Enabled then
			return false
		end
		node = node.Parent
	end
	return node == gui
end
-- another button or box drawn over the centre takes the click, as a collapsed dropdown's options lie under it
local function covered(o, center)
	for _, hit in gui:GetGuiObjectsAtPosition(center.X, center.Y) do
		if hit:FindFirstAncestor("AgentMarks") then continue end
		if hit == o or hit:IsDescendantOf(o) or o:IsDescendantOf(hit) then return false end
		if hit:IsA("GuiButton") or hit:IsA("TextBox") then return true end
	end
	return false
end
-- the path from PlayerGui, with [n] after a name its siblings share, so it names one instance
local function pathOf(o)
	local parts = {}
	local node = o
	while node and node ~= gui do
		local name = node.Name
		local parent = node.Parent
		if parent then
			local same, index = 0, 0
			for _, sibling in parent:GetChildren() do
				if sibling.Name == name then
					same += 1
					if sibling == node then index = same end
				end
			end
			if same > 1 then name ..= "[" .. index .. "]" end
		end
		table.insert(parts, 1, name)
		node = parent
	end
	return table.concat(parts, ".")
end
local function textOf(o)
	if o:IsA("TextButton") or o:IsA("TextBox") or o:IsA("TextLabel") then
		local t = o.Text
		if t == "" and o:IsA("TextBox") then t = "(" .. o.PlaceholderText .. ")" end
		if t ~= "" then return t end
	end
	-- a button whose caption is a child label
	for _, d in o:GetDescendants() do
		if d:IsA("TextLabel") and d.Visible and d.Text ~= "" then return d.Text end
	end
	return ""
end

local found = {}
for _, o in gui:GetDescendants() do
	if not o:IsA("GuiObject") or o:FindFirstAncestor("AgentMarks") then continue end
	if not query.all and not (o:IsA("GuiButton") or o:IsA("TextBox")) then continue end
	if query.class and not o:IsA(query.class) then continue end

	local center = o.AbsolutePosition + o.AbsoluteSize / 2
	if not onScreen(o, center) then continue end
	if not query.all and not query.covered and covered(o, center) then continue end

	local size = o.AbsoluteSize
	if query.minSize and (size.X < query.minSize[1] or size.Y < query.minSize[2]) then continue end
	if query.maxSize and (size.X > query.maxSize[1] or size.Y > query.maxSize[2]) then continue end

	local text = string.gsub(string.gsub(textOf(o), "<[^>]+>", ""), "%s+", " ")
	if not contains(text, query.text) or not contains(o.Name, query.name) then continue end

	table.insert(found, {
		class = o.ClassName,
		text = string.sub(text, 1, 60),
		size = string.format("%dx%d", size.X, size.Y),
		x = math.floor(center.X + 0.5),
		y = math.floor(center.Y + 0.5),
		path = pathOf(o),
		instance = o,
	})
end
-- reading order: top to bottom, then left to right
table.sort(found, function(a, b)
	if math.abs(a.y - b.y) > 8 then return a.y < b.y end
	return a.x < b.x
end)
for i, f in found do f.n = i end
`;

// numbered tags over every match, in their own ScreenGui above everything; IgnoreGuiInset off puts its Position space
// on AbsolutePosition's. The click points are kept on the player for `ui click <n>`
const uiMarkCode = (query) => `${uiFind(query)}
local old = gui:FindFirstChild("AgentMarks")
if old then old:Destroy() end
local layer = Instance.new("ScreenGui")
layer.Name = "AgentMarks"
layer.DisplayOrder = 1000000
layer.IgnoreGuiInset = false
layer.ResetOnSpawn = false
local points = {}
for _, f in found do
	local o = f.instance
	local box = Instance.new("Frame")
	box.BackgroundTransparency = 1
	box.Position = UDim2.fromOffset(o.AbsolutePosition.X, o.AbsolutePosition.Y)
	box.Size = UDim2.fromOffset(o.AbsoluteSize.X, o.AbsoluteSize.Y)
	local stroke = Instance.new("UIStroke")
	stroke.Color = Color3.fromRGB(255, 220, 0)
	stroke.Thickness = 2
	stroke.Parent = box
	local tag = Instance.new("TextLabel")
	tag.Size = UDim2.fromOffset(22, 16)
	tag.BackgroundColor3 = Color3.fromRGB(255, 220, 0)
	tag.TextColor3 = Color3.new(0, 0, 0)
	tag.Font = Enum.Font.GothamBold
	tag.TextSize = 13
	tag.Text = tostring(f.n)
	tag.Parent = box
	box.Parent = layer
	points[f.n] = { f.x, f.y }
end
layer.Parent = gui
player:SetAttribute("AgentMarks", game:GetService("HttpService"):JSONEncode(points))
for _, f in found do f.instance = nil end
return found`;

const uiListCode = (query) => `${uiFind(query)}
for _, f in found do f.instance = nil end
return found`;

// The first match, scrolled into view: each ScrollingFrame around it, innermost first, centred on it as far as its
// canvas allows. With query.to = [x, y], the ScrollingFrame that is or holds the first match gets that CanvasPosition
// instead. Either way the reply says whether the match's centre ended up on screen, and where to click it
const uiScrollCode = (query) => `${uiFind({ ...query, all: true, offscreen: true })}
local target = found[1]
if not target then error("nothing matches") end
local o = target.instance
local moved = {}
local function record(frame)
	table.insert(moved, { frame = pathOf(frame), canvas = { math.floor(frame.CanvasPosition.X), math.floor(frame.CanvasPosition.Y) } })
end
if query.to then
	local frame = if o:IsA("ScrollingFrame") then o else o:FindFirstAncestorWhichIsA("ScrollingFrame")
	if not frame then error("no ScrollingFrame at or above " .. target.path) end
	frame.CanvasPosition = Vector2.new(query.to[1], query.to[2])
	record(frame)
else
	local frame = o:FindFirstAncestorWhichIsA("ScrollingFrame")
	while frame do
		local room = frame.AbsoluteCanvasSize - frame.AbsoluteWindowSize
		local offset = (o.AbsolutePosition + o.AbsoluteSize / 2) - (frame.AbsolutePosition + frame.AbsoluteWindowSize / 2)
		local wanted = frame.CanvasPosition + offset
		frame.CanvasPosition = Vector2.new(math.clamp(wanted.X, 0, math.max(room.X, 0)), math.clamp(wanted.Y, 0, math.max(room.Y, 0)))
		record(frame)
		-- AbsolutePosition catches up a frame later; an outer frame measured before then scrolls to the old spot
		task.wait()
		frame = frame:FindFirstAncestorWhichIsA("ScrollingFrame")
	end
end
task.wait()
local center = o.AbsolutePosition + o.AbsoluteSize / 2
query.offscreen = false
return {
	path = target.path,
	text = target.text,
	moved = moved,
	visible = onScreen(o, center),
	x = math.floor(center.X + 0.5),
	y = math.floor(center.Y + 0.5),
}`;

const uiUnmarkCode = `
local player = game:GetService("Players").LocalPlayer
local layer = player.PlayerGui:FindFirstChild("AgentMarks")
if layer then layer:Destroy() end
player:SetAttribute("AgentMarks", nil)
return "unmarked"`;

const uiMarkedPoint = (n) => `
local marks = game:GetService("Players").LocalPlayer:GetAttribute("AgentMarks")
if not marks then error("nothing is marked: run 'ui mark' first") end
local point = game:GetService("HttpService"):JSONDecode(marks)[${n}]
if not point then error("no mark ${n}") end
return point`;

const printUi = (reply) => {
	if (!reply.ok) return report(reply);
	const found = reply.values[0] ?? [];
	if (found.length === 0) console.log("nothing on screen matches");
	for (const f of found)
		console.log(
			`${String(f.n).padStart(3)}  (${f.x}, ${f.y})  ${f.size.padEnd(9)} ${f.class.padEnd(11)} ${JSON.stringify(f.text)}  ${f.path}`,
		);
};

async function ui(client, [action, arg, target]) {
	const where = await resolve(client, target ?? "client");
	if (action === "list") return printUi(await luau(client, where, uiListCode(arg ? JSON.parse(arg) : {})));
	if (action === "mark") return printUi(await luau(client, where, uiMarkCode(arg ? JSON.parse(arg) : {})));
	if (action === "unmark") return report(await luau(client, where, uiUnmarkCode));
	if (action === "scroll") return report(await luau(client, where, uiScrollCode(JSON.parse(arg ?? "{}"))));
	if (action !== "click") throw new Error("ui: list | mark | unmark | scroll <query json> | click <n | query json>");

	// a number is a mark from the last 'ui mark'; anything else is a query whose first match is clicked
	let point;
	if (/^\d+$/.test(arg ?? "")) {
		const reply = await luau(client, where, uiMarkedPoint(Number(arg)));
		if (!reply.ok) return report(reply);
		point = reply.values[0];
	} else {
		const reply = await luau(client, where, uiListCode(JSON.parse(arg ?? "{}")));
		if (!reply.ok) return report(reply);
		const first = reply.values[0]?.[0];
		if (!first) return report({ ok: false, error: "nothing on screen matches" });
		point = [first.x, first.y];
		console.log(`clicking ${JSON.stringify(first.text)} ${first.path}`);
	}

	const res = await client.call("user_mouse_input", {
		studio_id: where.studio_id,
		datamodel_type: "Client",
		actions: [
			{ action: "moveTo", x: point[0], y: point[1] },
			{ action: "mouseButtonClick", mouse_button: "left" },
		],
	});
	if (failed(res)) return report({ ok: false, error: reasonOf(res) });
	console.log(`clicked (${point[0]}, ${point[1]})`);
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
	for (const value of reply.values)
		console.log(typeof value === "string" ? value : JSON.stringify(value, undefined, 2));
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

// A named build placed on the agent's plot in build mode, its wires connected; prints each role's uuid and the build's
// `try` steps (plan steps) with "{role}" replaced by that uuid, and with --run runs them. A tutorial entry places that
// tutorial's finished build instead
async function assembly(client, args) {
	const run = args.includes("--run");
	const [name, shift] = args.filter((a) => a !== "--run");
	const all = JSON.parse(fs.readFileSync(path.join(__dirname, "assemblies.json"), "utf8"));
	if (name === undefined || name === "list") {
		for (const [key, entry] of Object.entries(all)) console.log(`${key.padEnd(14)} ${entry.about}`);
		return;
	}

	const entry = all[name];
	if (!entry) throw new Error(`no assembly '${name}': ${Object.keys(all).join(", ")}`);
	if (entry.tutorial) return report(await bridge(client, "client", "placeFinished", entry.tutorial));

	const offset = shift ? shift.split(",").map(Number) : [0, 0, 0];
	const roles = Object.keys(entry.blocks);
	const blocks = roles.map((role) => {
		const block = entry.blocks[role];
		return { ...block, at: block.at.map((v, i) => v + offset[i]) };
	});
	const placed = await bridge(client, "client", "place", blocks);
	if (!placed.ok) return report(placed);

	const uuids = Object.fromEntries(roles.map((role, i) => [role, placed.values[0][i]]));
	if (entry.wires?.length) {
		const wires = entry.wires.map((w) => ({ ...w, from: uuids[w.from], to: uuids[w.to] }));
		const wired = await bridge(client, "client", "connect", wires);
		if (!wired.ok) return report(wired);
	}

	console.log(JSON.stringify(uuids, undefined, 2));
	const steps = JSON.parse(JSON.stringify(entry.try ?? []).replace(/\{(\w+)\}/g, (m, k) => uuids[k] ?? m));
	if (run) {
		await runPlan(client, steps, path.join(os.tmpdir(), "studio-mcp", `assembly-${name}.json`));
	} else {
		for (const [side, cmd, arg] of steps)
			console.log(side === "sleep" ? `try: wait ${cmd} ms` : `try: ${side} ${cmd}${arg === undefined ? "" : ` '${JSON.stringify(arg)}'`}`);
	}
	if (entry.expect) console.log(`expect: ${entry.expect}`);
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

		console.log(
			`### ${step
				.slice(0, 3)
				.map((s) => (typeof s === "string" ? s : JSON.stringify(s)))
				.join(" ")}  (${Date.now() - started} ms)`,
		);
		report(reply);
		results.push({ step, reply });
		fs.writeFileSync(out, JSON.stringify(results, undefined, 2));
		if (!reply.ok) broken = true;
	}
	console.log(`results: ${out}`);
}

const commands = ["studios", "luau", "console", "play", "stop", "agent", "client", "assembly", "plan", "tool", "ui"];

async function main() {
	if (!commands.includes(command)) {
		console.error(
			fs
				.readFileSync(__filename, "utf8")
				.split("\n")
				.slice(4, 23)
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
		} else if (command === "assembly") {
			await assembly(client, rest);
		} else if (command === "plan") {
			const at = rest.indexOf("--out");
			const out = path.resolve(at >= 0 ? rest[at + 1] : path.join(os.tmpdir(), "studio-mcp", "results.json"));
			fs.mkdirSync(path.dirname(out), { recursive: true });
			await runPlan(client, JSON.parse(fs.readFileSync(rest[0], "utf8")), out);
		} else if (command === "tool") {
			const args = rest[1] ? JSON.parse(rest[1]) : {};
			const where = rest[2] ? await resolve(client, rest[2]) : {};
			print(await client.call(rest[0], { ...where, ...args }));
		} else if (command === "ui") {
			await ui(client, rest);
		}
	} catch (err) {
		console.error(`studio-mcp: ${err.message}`);
		process.exitCode = 1;
	} finally {
		client.child.kill();
	}
}

main();
