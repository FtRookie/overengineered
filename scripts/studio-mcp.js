/* eslint-disable no-undef */
// Drives the open Roblox Studio through its built-in MCP server, for sessions where the Roblox_Studio tools did not
// load and for anything that has to address one window of a Server & Clients playtest. See docs/claude/STUDIO_MCP.md.
//
//   node scripts/studio-mcp.js studios                          every connected window and what it is
//   node scripts/studio-mcp.js luau <target> [file.luau]       run Luau (stdin without a file), print every return value
//   node scripts/studio-mcp.js console [target]                 the window's console output
//   node scripts/studio-mcp.js play [--placeholder] | stop [target]  solo playtest in the edit window, as the agent's session
//                                 play waits for the game to load: it fails on block errors or after 90 s, with the console's errors;
//                                 --placeholder plays on placeholder saves, so no real save is loaded or written, and stops
//                                 the playtest if the game does not confirm it. Local place files only
//   node scripts/studio-mcp.js servers start [players] ['<settings json>'] [edit target]  a Server & Clients session, no mouse or window
//                                 focus needed by the script; returns once every player has loaded. The settings are merged over
//                                 the defaults the test accounts start with; the edit target is edit:place.rbxl unless given
//   node scripts/studio-mcp.js servers add [players] | leave [PlayerName] | end [edit target]  more players join, one leaves, or the
//                                 session ends and all its windows close
//   node scripts/studio-mcp.js pull <target> <Service.Child...> <out.rbxm>  one instance of a window, with its descendants,
//                                 written as a binary model file; reads the window and changes nothing in it
//   node scripts/studio-mcp.js agent <command> ['<json arg>']   the game's server half, AgentCommands ('help' lists)
//   node scripts/studio-mcp.js client <command> ['<json arg>'] [client target]  its client half, AgentClientCommands
//   node scripts/studio-mcp.js assembly [name [dx,dy,dz] [--run]]  place a test build from scripts/assemblies.json, wired;
//                                 --run then runs its try steps (none lists them)
//   node scripts/studio-mcp.js plan <plan.json> [--out results.json]  a list of steps, results written after each
//   node scripts/studio-mcp.js tool <name> ['<json>'] [target]  any MCP tool, studio_id and datamodel_type filled in
//   node scripts/studio-mcp.js ui list|mark ['<query>'] [target]  on-screen buttons and boxes, numbered, with click points;
//                                 mark also tags them on screen for a screenshot. ui click <n | '<query>'>, ui unmark;
//                                 a query is JSON or plain text matched against path, text and name, closest first
//   node scripts/studio-mcp.js ui press '<query>' [target]     the button's own handler, no mouse; covered or scrolled
//                                 away is fine. A button without one gets a real click if it is on screen
//   node scripts/studio-mcp.js ui open '<A > B > C>' [target]  presses each step in turn, waiting for it to appear
//   node scripts/studio-mcp.js ui type '<query>' '<text>' [target]  fills a text box and submits it as Enter does
//   node scripts/studio-mcp.js ui scroll '<query>' [target]    scroll the first match into view, even one scrolled away;
//                                 with "to": [x, y], set the CanvasPosition of the ScrollingFrame that is or holds it
//   node scripts/studio-mcp.js keys [filter] [target]           live keybinds: action id, keys, settings path
//   node scripts/studio-mcp.js key '<action | path>' [seconds | down | up] [target]  runs a keybind's handlers with no
//                                 keyboard, so the input type is left as it is; down and up split a hold across calls
//
// A target is `edit`, `edit:<window name>` (as `studios` lists it, e.g. edit:newmap.rbxl), `server`, `client` (the
// only client) or `client:<PlayerName>`, or a raw studio id.
// A plan is a JSON list of steps: ["agent" | "client", command, arg?], ["play", "--placeholder"?], ["stop"], ["sleep", ms] or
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
// `PlaceholderSavesAttribute` there
const PlaceholderSaves = "PlaceholderSaves";
const stamp = `workspace:SetAttribute("${AgentSession}", os.time()) workspace:SetAttribute("${PlaceholderSaves}", nil) return "agent session stamped"`;
const unstamp = `workspace:SetAttribute("${AgentSession}", nil) workspace:SetAttribute("${PlaceholderSaves}", nil) return "agent session unstamped"`;
// refuses before anything starts where the game would go on to real saves: a published place, or scripts without the switch
const stampPlaceholder = `
if game.PlaceId ~= 0 then error("placeholder saves need a local place file; this one is a published place") end
local ts = game:GetService("ServerScriptService"):FindFirstChild("TS")
local main = ts and ts:FindFirstChild("SandboxGame")
if not main or not string.find(main.Source, "PlaceholderSession", 1, true) then
	error("the SandboxGame script in this place does not know placeholder sessions; is Rojo connected?")
end
workspace:SetAttribute("${PlaceholderSaves}", os.time())
return "placeholder saves stamped"`;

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

	// a window name may hold colons of its own
	const [kind, player] = target.split(/:(.*)/s);
	const datamodel = { edit: "Edit", server: "Server", client: "Client" }[kind];
	if (datamodel === undefined)
		throw new Error(`unknown target '${target}': edit[:window], server, client[:Player] or an id`);

	const matches = [];
	for (const window of await describe(client)) {
		// a named window is found by its name alone: while it plays, it answers as server and client rather than edit
		if (kind === "edit" && player !== undefined) {
			if (window.name === player) matches.push(window.id);
			continue;
		}

		const role = window.roles.find((r) => r.datamodel === datamodel);
		if (role && (player === undefined || role.text === `client ${player}`)) matches.push(window.id);
	}
	if (matches.length === 0) throw new Error(`no window is '${target}'; run 'studios'`);
	if (matches.length > 1)
		throw new Error(
			`'${target}' matches ${matches.length} windows; name the window (edit:<name>) or player, or pass an id`,
		);
	return { studio_id: matches[0], datamodel_type: datamodel };
}

// runs wrapped Luau and returns { ok, values } or { ok: false, error }
async function luau(client, where, code) {
	const res = await client.call("execute_luau", { datamodel_type: "Edit", ...where, code: wrap(code) });
	if (failed(res)) return { ok: false, error: reasonOf(res) };
	return JSON.parse(textOf(res));
}

const loadTimeoutMs = 90_000;
const consoleOf = async (client, studio_id) => textOf(await client.call("get_console_output", { studio_id })) ?? "";
// the console's error lines, with the indented lines that follow each (a block error lists its blocks below it)
const errorsIn = (text) => {
	const lines = text.split("\n");
	const picked = [];
	for (let i = 0; i < lines.length; i++) {
		if (!/error|exception|stack begin/i.test(lines[i])) continue;
		picked.push(lines[i]);
		while (i + 1 < lines.length && /^\s/.test(lines[i + 1])) picked.push(lines[++i]);
	}
	return picked;
};

// a solo playtest's window reports as server + client while it runs, and as edit once stopped; returns once the game's
// client half has loaded, and fails with the console's errors when block errors appear or it has not loaded in time
async function play(client, args = []) {
	const placeholder = args.includes("--placeholder");
	const [target = "edit", ...unknown] = args.filter((arg) => arg !== "--placeholder");
	if (target.startsWith("--") || unknown.length > 0)
		throw new Error(`play takes [--placeholder] [target], not '${args.join(" ")}'`);

	const where = await resolve(client, target);
	const stamped = await luau(client, where, stamp);
	if (!stamped.ok) return stamped;
	if (!placeholder) return await startPlay(client, where);

	const switched = await luau(client, where, stampPlaceholder);
	if (!switched.ok) {
		await luau(client, where, unstamp);
		return switched;
	}
	const reply = await startPlay(client, where);
	const confirmed = await luau(
		client,
		{ studio_id: where.studio_id, datamodel_type: "Server" },
		`return workspace:GetAttribute("${PlaceholderSaves}")`,
	);
	if (confirmed.ok && confirmed.values[0] === "active")
		return reply.ok ? { ok: true, values: [`${reply.values[0]}, on placeholder saves`] } : reply;

	await stop(client, where.studio_id);
	const reason = "the game did not confirm placeholder saves, so the playtest was stopped";
	return { ok: false, error: reply.ok ? reason : `${reason}\n${reply.error}` };
}
async function startPlay(client, where) {
	const before = await consoleOf(client, where.studio_id);
	const res = await client.call("start_stop_play", { studio_id: where.studio_id, is_start: true });
	if (failed(res)) return { ok: false, error: reasonOf(res) };

	const started = Date.now();
	const since = async () => {
		const text = await consoleOf(client, where.studio_id);
		return text.startsWith(before) ? text.slice(before.length) : text;
	};
	while (Date.now() - started < loadTimeoutMs) {
		await sleep(2000);
		const output = await since();
		const blockErrors = output.match(/Found block errors:[\s\S]*?(?=\nStack Begin|$)/);
		if (blockErrors) return { ok: false, error: `the game reported asset errors:\n${blockErrors[0]}` };
		const loaded = await luau(
			client,
			{ studio_id: where.studio_id, datamodel_type: "Client" },
			`local p = game:GetService("Players").LocalPlayer return p ~= nil and p:FindFirstChild("AgentClient") ~= nil`,
		);
		if (loaded.ok && loaded.values[0] === true) {
			return { ok: true, values: [`${textOf(res)}, loaded in ${Math.round((Date.now() - started) / 1000)} s`] };
		}
	}
	const errors = errorsIn(await since());
	return {
		ok: false,
		error: `the game did not load within ${loadTimeoutMs / 1000} s; console errors:\n${errors.slice(-30).join("\n") || "(none)"}`,
	};
}
async function stop(client, target = "server") {
	const where = await resolve(client, target);
	const res = await client.call("start_stop_play", { studio_id: where.studio_id, is_start: false });
	if (failed(res)) return { ok: false, error: reasonOf(res) };
	await sleep(1000);
	// a solo playtest's window is the edit window again once stopped
	await luau(client, { studio_id: where.studio_id, datamodel_type: "Edit" }, unstamp);
	return { ok: true, values: [textOf(res)] };
}

// Server & Clients sessions through StudioTestService. Starting one is for plugin scripts only, which is what the edit
// window runs execute_luau as; adding players and ending belong to the server, leaving to the client that leaves
const testService = `local test = game:GetService("StudioTestService")`;
const serversLoadTimeoutMs = 240_000;
// `edit` alone matches every open place
const mainPlace = "edit:place.rbxl";
const testSettingsFile = path.join(__dirname, "..", ".studiotest.json");
const loadedPlayers = `
local names = {}
for _, p in game:GetService("Players"):GetPlayers() do if p.Character then table.insert(names, p.Name) end end
return names`;

// the windows of a session connect one by one, each after it has opened, so every look needs a fresh connection
async function fresh(run) {
	const client = await open();
	try {
		return await run(client);
	} finally {
		client.child.kill();
	}
}

// waits until the server counts `count` players with a character and each client's half of the game has loaded
async function waitForPlayers(count) {
	const started = Date.now();
	let seen = "no server window yet";
	while (Date.now() - started < serversLoadTimeoutMs) {
		await sleep(3000);
		const names = await fresh(async (client) => {
			const windows = await describe(client);
			const server = windows.find((w) => w.roles.some((r) => r.datamodel === "Server"));
			if (!server) return;
			const reply = await luau(client, { studio_id: server.id, datamodel_type: "Server" }, loadedPlayers);
			if (!reply.ok) return;
			// an empty Luau table is encoded as {}
			const joined = Array.isArray(reply.values[0]) ? reply.values[0] : [];
			seen = `${joined.length} of ${count} joined`;
			if (joined.length !== count) return;

			for (const name of joined) {
				const window = windows.find((w) => w.roles.some((r) => r.text === `client ${name}`));
				const ready =
					window &&
					(await luau(
						client,
						{ studio_id: window.id, datamodel_type: "Client" },
						`return game:GetService("Players").LocalPlayer:FindFirstChild("AgentClient") ~= nil`,
					));
				if (!ready || !ready.ok || ready.values[0] !== true) {
					seen += `, ${name} still loading`;
					return;
				}
			}
			return joined;
		});
		if (names) {
			const seconds = Math.round((Date.now() - started) / 1000);
			return { ok: true, values: [`${names.join(", ")} loaded in ${seconds} s`] };
		}
	}
	return { ok: false, error: `not loaded within ${serversLoadTimeoutMs / 1000} s: ${seen}` };
}

// the test settings reach the place through Rojo, so a change has to show in the edit window before the session copies it
async function writeTestSettings(client, where, json) {
	const settings = JSON.parse(json);
	if (typeof settings !== "object" || settings === null || Array.isArray(settings))
		throw new Error("the settings are not a JSON object");
	const text = JSON.stringify(settings) + "\n";
	if (JSON.stringify(JSON.parse(fs.readFileSync(testSettingsFile, "utf8"))) + "\n" === text) return;

	const source = `local m = game:GetService("ServerScriptService"):FindFirstChild("studiotest") return m and m.Source or ""`;
	const before = (await luau(client, where, source)).values?.[0];
	fs.writeFileSync(testSettingsFile, text, "utf8");
	for (let attempt = 0; attempt < 20; attempt++) {
		await sleep(500);
		const now = await luau(client, where, source);
		if (now.ok && now.values[0] !== before) return;
	}
	throw new Error("the settings did not reach Studio within 10 s; is Rojo connected?");
}

async function servers(client, [action, first, second, third]) {
	if (action === "start") {
		const count = Number(first ?? 2);
		const where = await resolve(client, third ?? mainPlace);
		await writeTestSettings(client, where, second ?? "{}");
		const stamped = await luau(client, where, stamp);
		if (!stamped.ok) return stamped;
		const started = await luau(
			client,
			where,
			`${testService}
if not test.EditModeActive then error("a test is already running") end
local failure
task.spawn(function()
	local ok, reason = pcall(test.ExecuteMultiplayerTestAsync, test, ${count}, "")
	if not ok then failure = reason end
end)
task.wait(2)
if failure then error(failure) end
return "started"`,
		);
		if (!started.ok) {
			await luau(client, where, unstamp);
			return started;
		}
		return await waitForPlayers(count);
	}

	if (action === "add") {
		const count = Number(first ?? 1);
		const added = await luau(
			client,
			await resolve(client, "server"),
			`${testService}
local before = #game:GetService("Players"):GetPlayers()
test:AddPlayers(${count})
return before`,
		);
		return added.ok ? await waitForPlayers(added.values[0] + count) : added;
	}

	if (action === "leave") {
		// after the reply has gone out: the window that would send it closes
		return await luau(
			client,
			await resolve(client, first ? `client:${first}` : "client"),
			`${testService}
if not test:CanLeaveTest() then error("this client cannot leave now") end
task.delay(1, function() test:LeaveTest() end)
return game:GetService("Players").LocalPlayer.Name .. " is leaving"`,
		);
	}

	if (action === "end") {
		const ended = await luau(
			client,
			await resolve(client, "server"),
			`${testService} test:EndTest("done") return "ended"`,
		);
		if (!ended.ok) return ended;
		// a call to a window that has closed never gets an answer, so only the edit window is asked, on a connection that
		// has not seen the closed ones
		for (let attempt = 0; attempt < 20; attempt++) {
			await sleep(1500);
			const done = await fresh(async (after) => {
				const name = (first ?? mainPlace).replace(/^edit:/, "");
				const editor = after.studios.find((studio) => studio.name === name || studio.id === name);
				if (!editor) return;
				const where = { studio_id: editor.id, datamodel_type: "Edit" };
				const idle = await luau(after, where, `${testService} return test.EditModeActive`);
				if (idle.ok && idle.values[0] === true) return await luau(after, where, unstamp);
			});
			if (done) return done.ok ? { ok: true, values: ["the session has ended"] } : done;
		}
		return { ok: false, error: "the session did not end within 30 s" };
	}

	throw new Error(
		"servers start [players] ['<settings json>'] [edit target] | add [players] | leave [PlayerName] | end [edit target]",
	);
}

// On-screen GUI found by what it shows rather than by path: names repeat (the settings sidebar holds 16 `Wrapper`s), so
// a path can name the wrong instance or none. Click points come from AbsolutePosition, which is the space
// user_mouse_input clicks in (measured: no GuiInset correction, even for an IgnoreGuiInset ScreenGui, whose top bar
// buttons sit at negative y). Screenshots are in physical pixels, display scaling times larger, so a point read off a
// screenshot is not a click point.
//
// query: { text?, name?, path?, match?, class?, minSize?: [w, h], maxSize?: [w, h], all?, covered?, offscreen? } — text,
// name and path (as `ui list` prints it, from PlayerGui) match a case-insensitive substring, and `match` any of the three;
// without `all`, only buttons and text boxes are listed, and without `covered`, not one that another button lies over
// (the topmost at its centre takes the click). `offscreen` keeps what is scrolled or clipped out of view, as long as it
// and its ancestors are visible. `best` is the closest match: the whole path, text or name equal to what was asked
// before a part of it, then reading order
const uiFind = (query) => `
local query = game:GetService("HttpService"):JSONDecode([==[${JSON.stringify(query ?? {})}]==])
local player = game:GetService("Players").LocalPlayer
local gui = player:WaitForChild("PlayerGui")
local viewport = workspace.CurrentCamera.ViewportSize
local inset = game:GetService("GuiService"):GetGuiInset()

local function contains(haystack, needle)
	return needle == nil or string.find(string.lower(haystack), string.lower(needle), 1, true) ~= nil
end
-- Inside a BillboardGui, AbsolutePosition is measured from the billboard's own corner, so the centre on screen is the
-- billboard's projected anchor plus the object's offset from the billboard's middle. StudsOffsetWorldSpace is on the
-- world axes and StudsOffset on the camera's (Creator Docs, BillboardGui); the Extents offsets are not followed.
-- nil when the anchor is behind the camera
local function centerOf(o)
	local inner = o.AbsolutePosition + o.AbsoluteSize / 2
	local board = o:FindFirstAncestorWhichIsA("BillboardGui")
	if not board then return inner end
	local adornee = board.Adornee or board.Parent
	local world
	if adornee:IsA("Attachment") then
		world = adornee.WorldPosition
	elseif adornee:IsA("BasePart") then
		world = adornee.Position
	elseif adornee:IsA("Model") then
		world = adornee:GetPivot().Position
	else
		return nil
	end
	local camera = workspace.CurrentCamera
	world += board.StudsOffsetWorldSpace + camera.CFrame:VectorToWorldSpace(board.StudsOffset)
	local point, inFront = camera:WorldToViewportPoint(world)
	if not inFront then return nil end
	return Vector2.new(point.X, point.Y - inset.Y) + (inner - board.AbsoluteSize / 2)
end
-- visible all the way up, its ScreenGui on, and the centre inside every clipping ancestor and the screen
local function onScreen(o, center)
	if not center then return false end
	if o.AbsoluteSize.X < 2 or o.AbsoluteSize.Y < 2 then return false end
	if not query.offscreen and (center.X < 0 or center.X > viewport.X or center.Y < -inset.Y or center.Y > viewport.Y - inset.Y) then return false end
	local inBoard = o:FindFirstAncestorWhichIsA("BillboardGui") ~= nil
	local node = o
	while node and node ~= gui do
		if node:IsA("GuiObject") then
			if not node.Visible then return false end
			if not inBoard and not query.offscreen and node ~= o and (node.ClipsDescendants or node:IsA("ScrollingFrame")) then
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
	if not center or o:FindFirstAncestorWhichIsA("BillboardGui") then return false end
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

	local center = centerOf(o)
	if not onScreen(o, center) then continue end
	if not query.all and not query.covered and covered(o, center) then continue end

	local size = o.AbsoluteSize
	if query.minSize and (size.X < query.minSize[1] or size.Y < query.minSize[2]) then continue end
	if query.maxSize and (size.X > query.maxSize[1] or size.Y > query.maxSize[2]) then continue end

	local text = string.gsub(string.gsub(textOf(o), "<[^>]+>", ""), "%s+", " ")
	if not contains(text, query.text) or not contains(o.Name, query.name) then continue end
	local path = pathOf(o)
	if not contains(path, query.path) then continue end
	if query.match and not (contains(text, query.match) or contains(o.Name, query.match) or contains(path, query.match)) then continue end

	table.insert(found, {
		class = o.ClassName,
		text = string.sub(text, 1, 60),
		size = string.format("%dx%d", size.X, size.Y),
		x = math.floor(center.X + 0.5),
		y = math.floor(center.Y + 0.5),
		path = path,
		instance = o,
		fullText = text,
	})
end
-- reading order: top to bottom, then left to right
table.sort(found, function(a, b)
	if math.abs(a.y - b.y) > 8 then return a.y < b.y end
	return a.x < b.x
end)
for i, f in found do f.n = i end

local function same(a, b)
	return b ~= nil and string.lower(a) == string.lower(b)
end
local function exactness(f)
	local asked = query.path or query.match
	if same(f.path, asked) then return 0 end
	if same(f.fullText, query.text or query.match) then return 1 end
	if asked and string.sub(string.lower(f.path), -#asked - 1) == "." .. string.lower(asked) then return 2 end
	if same(f.instance.Name, query.name or query.match) then return 3 end
	return 4
end
local best
for _, f in found do
	if not best or exactness(f) < exactness(best) then best = f end
end
for _, f in found do f.fullText = nil end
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
	box.Position = UDim2.fromOffset(f.x - o.AbsoluteSize.X / 2, f.y - o.AbsoluteSize.Y / 2)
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
local center = centerOf(o)
query.offscreen = false
return {
	path = target.path,
	text = target.text,
	moved = moved,
	visible = onScreen(o, center),
	x = math.floor(center.X + 0.5),
	y = math.floor(center.Y + 0.5),
}`;

// The best match, pressed through the game's own handler (AgentClientCommands `press`), so it works covered or scrolled
// away. A button the game reads through raw Activated has no handler there; it is reported with its click point instead
const uiPressCode = (query) => `${uiFind({ ...query, covered: true, offscreen: true })}
if not best then return { found = false } end
local folder = player:FindFirstChild("AgentClient")
if not folder then error("no AgentClient: not playing, or the game has not loaded") end
local reply = folder.Call:Invoke("press", best.instance)
if not reply.ok then error(reply.error) end
local o = best.instance
local center = centerOf(o)
query.offscreen = false
return { found = true, pressed = reply.result, path = best.path, text = best.text, x = best.x, y = best.y, visible = onScreen(o, center) and not covered(o, center) }`;

// The best matching text box, typed into as a player would and submitted with Enter: CaptureFocus clears it as a click
// does (ClearTextOnFocus), and ReleaseFocus(true) fires FocusLost with enterPressed
const uiTypeCode = (query, text) => `${uiFind({ ...query, class: "TextBox", covered: true, offscreen: true })}
if not best then error("no text box matches") end
local box = best.instance
box:CaptureFocus()
box.Text = [==[${text}]==]
box:ReleaseFocus(true)
return { path = best.path, text = box.Text }`;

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

const uiBestCode = (query) => `${uiFind(query)}
if not best then return nil end
best.instance = nil
return best`;

// a JSON object is a query; any other text matches a button's path, text or name, the closest first
const queryOf = (arg) => (arg?.trimStart().startsWith("{") ? JSON.parse(arg) : arg ? { match: arg } : {});

async function clickAt(client, where, point) {
	const res = await client.call("user_mouse_input", {
		studio_id: where.studio_id,
		datamodel_type: "Client",
		actions: [
			{ action: "moveTo", x: point[0], y: point[1] },
			{ action: "mouseButtonClick", mouse_button: "left" },
		],
	});
	if (failed(res)) return { ok: false, error: reasonOf(res) };
	return { ok: true };
}

// the handler when the button has one; otherwise a real click, which only reaches a button on screen and uncovered
async function press(client, where, query) {
	const reply = await luau(client, where, uiPressCode(query));
	if (!reply.ok) return reply;
	const hit = reply.values[0];
	if (!hit.found) return { ok: true, found: false };
	if (hit.pressed) return { ok: true, found: true, how: "pressed", hit };
	if (!hit.visible) return { ok: false, error: `${hit.path} has no handler to press and is not clickable on screen` };

	const clicked = await clickAt(client, where, [hit.x, hit.y]);
	return clicked.ok ? { ok: true, found: true, how: `clicked (${hit.x}, ${hit.y})`, hit } : clicked;
}

// each step of 'A > B > C' pressed in turn, waiting for it to appear, as a menu opens a level at a time
async function openMenu(client, where, chain, timeoutMs = 5000) {
	const steps = chain
		.split(">")
		.map((s) => s.trim())
		.filter((s) => s !== "");
	for (const [i, step] of steps.entries()) {
		const deadline = Date.now() + timeoutMs;
		let result;
		for (;;) {
			result = await press(client, where, queryOf(step));
			if (!result.ok || result.found || Date.now() > deadline) break;
			await sleep(250);
		}
		if (!result.ok) return report(result);
		if (!result.found)
			return report({ ok: false, error: `step ${i + 1} '${step}': nothing matches after ${timeoutMs} ms` });

		console.log(`${String(i + 1).padStart(2)} ${step.padEnd(24)} ${result.how}  ${result.hit.path}`);
		// a pressed menu builds its next level in the following frames
		await sleep(300);
	}
}

async function ui(client, [action, arg, target, extra]) {
	const where = await resolve(client, (action === "type" ? extra : target) ?? "client");
	if (action === "list") return printUi(await luau(client, where, uiListCode(queryOf(arg))));
	if (action === "mark") return printUi(await luau(client, where, uiMarkCode(queryOf(arg))));
	if (action === "unmark") return report(await luau(client, where, uiUnmarkCode));
	if (action === "scroll") return report(await luau(client, where, uiScrollCode(queryOf(arg))));
	if (action === "open") return openMenu(client, where, arg ?? "");
	if (action === "type") {
		if (target === undefined) throw new Error("ui type <box> <text>");
		return report(await luau(client, where, uiTypeCode(queryOf(arg), target)));
	}
	if (action === "press") {
		const result = await press(client, where, queryOf(arg));
		if (!result.ok) return report(result);
		if (!result.found) return report({ ok: false, error: "nothing matches" });
		return console.log(`${result.how}  ${result.hit.path}`);
	}
	if (action !== "click")
		throw new Error(
			"ui: list | mark | unmark | scroll <query> | click <n | query> | press <query> | open '<A > B > C>' | type <query> <text>",
		);

	// a number is a mark from the last 'ui mark'; anything else is a query whose closest match is clicked
	let point;
	if (/^\d+$/.test(arg ?? "")) {
		const reply = await luau(client, where, uiMarkedPoint(Number(arg)));
		if (!reply.ok) return report(reply);
		point = reply.values[0];
	} else {
		const reply = await luau(client, where, uiBestCode(queryOf(arg)));
		if (!reply.ok) return report(reply);
		const best = reply.values[0];
		if (!best) return report({ ok: false, error: "nothing on screen matches" });
		point = [best.x, best.y];
		console.log(`clicking ${JSON.stringify(best.text)} ${best.path}`);
	}

	const clicked = await clickAt(client, where, point);
	if (!clicked.ok) return report(clicked);
	console.log(`clicked (${point[0]}, ${point[1]})`);
}

async function bridge(client, side, name, arg, target) {
	const half = halves[side];
	const where = await resolve(client, target ?? half.datamodel);
	// a window named by id or name holds several datamodels while it plays; the half lives in its own
	const datamodel = { server: "Server", client: "Client" }[half.datamodel];
	return luau(client, { ...where, datamodel_type: datamodel }, bridgeCode(half, name, arg));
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

// A reply over ~100KB arrives cut short, so the model comes over in base64 pages; each page serializes the instance
// again and the length check catches an instance that changed between pages
const pullPage = 48_000;
async function pull(client, [target, instancePath, out]) {
	if (!target || !instancePath || !out) throw new Error("pull <target> <Service.Child...> <out.rbxm>");
	const where = await resolve(client, target);
	const [service, ...names] = instancePath.split(".");
	const find = `local instance = game:GetService(${JSON.stringify(service)})
for _, name in HttpService:JSONDecode([==[${JSON.stringify(names)}]==]) do
	instance = instance:FindFirstChild(name)
	if not instance then error("no ${instancePath}") end
end
local model = game:GetService("SerializationService"):SerializeInstancesAsync({ instance })`;

	const chunks = [];
	let total;
	for (let offset = 0; total === undefined || offset < total; offset += pullPage) {
		const reply = await luau(
			client,
			where,
			`${find}
local size = math.clamp(buffer.len(model) - ${offset}, 0, ${pullPage})
local page = buffer.create(size)
buffer.copy(page, 0, model, ${offset}, size)
return buffer.len(model), buffer.tostring(game:GetService("EncodingService"):Base64Encode(page))`,
		);
		if (!reply.ok) return report(reply);
		const [length, page] = reply.values;
		if (total !== undefined && length !== total)
			throw new Error(`${instancePath} changed while it was read; pull again`);
		total = length;
		chunks.push(Buffer.from(page, "base64"));
	}

	fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
	fs.writeFileSync(out, Buffer.concat(chunks));
	console.log(`${instancePath}: ${total} bytes to ${out}`);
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
			console.log(
				side === "sleep"
					? `try: wait ${cmd} ms`
					: `try: ${side} ${cmd}${arg === undefined ? "" : ` '${JSON.stringify(arg)}'`}`,
			);
	}
	if (entry.expect) console.log(`expect: ${entry.expect}`);
}

async function runPlan(client, steps, out) {
	fs.mkdirSync(path.dirname(out), { recursive: true });
	const results = [];
	let broken = false;
	for (const [index, step] of steps.entries()) {
		const cleanup = step[0] === "stop" && index === steps.length - 1;
		if (broken && !cleanup) continue;

		const started = Date.now();
		let reply;
		try {
			if (step[0] === "sleep") {
				await sleep(step[1]);
				continue;
			} else if (step[0] === "play") {
				reply = await play(client, step.slice(1));
			} else if (step[0] === "stop") {
				reply = await stop(client);
			} else if (step[0] === "agent" || step[0] === "client") {
				reply = await bridge(client, step[0], step[1], step[2], step[3]);
			} else {
				const where = step[2] ? await resolve(client, step[2]) : {};
				const res = await client.call(step[0], { ...where, ...(step[1] ?? {}) });
				reply = failed(res) ? { ok: false, error: reasonOf(res) } : { ok: true, values: [textOf(res)] };
			}
		} catch (err) {
			// play throws only before it starts anything; the final stop could then end a session already running
			if (step[0] === "play") throw err;
			reply = { ok: false, error: err.message };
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

const commands = [
	"studios",
	"luau",
	"console",
	"play",
	"stop",
	"servers",
	"pull",
	"agent",
	"client",
	"assembly",
	"plan",
	"tool",
	"ui",
	"keys",
	"key",
];

async function main() {
	if (!commands.includes(command)) {
		const lines = fs.readFileSync(__filename, "utf8").split("\n");
		console.error(
			lines
				.slice(4, lines.indexOf("//", 4))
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
			report(await play(client, rest));
		} else if (command === "stop") {
			report(await stop(client, rest[0]));
		} else if (command === "servers") {
			report(await servers(client, rest));
		} else if (command === "pull") {
			await pull(client, rest);
		} else if (command === "agent" || command === "client") {
			report(await bridge(client, command, rest[0], rest[1] ? JSON.parse(rest[1]) : undefined, rest[2]));
		} else if (command === "assembly") {
			await assembly(client, rest);
		} else if (command === "plan") {
			const at = rest.indexOf("--out");
			const out = path.resolve(at >= 0 ? rest[at + 1] : path.join(os.tmpdir(), "studio-mcp", "results.json"));
			await runPlan(client, JSON.parse(fs.readFileSync(rest[0], "utf8")), out);
		} else if (command === "tool") {
			const args = rest[1] ? JSON.parse(rest[1]) : {};
			const where = rest[2] ? await resolve(client, rest[2]) : {};
			print(await client.call(rest[0], { ...where, ...args }));
		} else if (command === "ui") {
			await ui(client, rest);
		} else if (command === "keys") {
			const reply = await bridge(client, "client", "keybinds", undefined, rest[1]);
			if (!reply.ok) return report(reply);
			const filter = (rest[0] ?? "").toLowerCase();
			for (const k of (reply.values[0] ?? []).sort((a, b) => a.action.localeCompare(b.action)))
				if (`${k.action} ${k.path}`.toLowerCase().includes(filter))
					console.log(`${k.action.padEnd(28)} ${k.keys.join(" | ").padEnd(16)} ${k.path}`);
		} else if (command === "key") {
			const [name, how, target] = rest;
			const arg =
				how === "down" || how === "up"
					? { action: name, state: how }
					: { action: name, hold: Number(how ?? 0) };
			report(await bridge(client, "client", "key", arg, target));
		}
	} catch (err) {
		console.error(`studio-mcp: ${err.message}`);
		process.exitCode = 1;
	} finally {
		client.child.kill();
	}
}

main();
