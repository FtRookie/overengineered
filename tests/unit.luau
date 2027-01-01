--[[
	Headless unit tests.

	The `*.test.ts` suites run inside Studio via TestFramework, which means they never run in CI and never run
	before a commit. Anything that does not touch a Roblox service can be tested from the console instead, and
	this runs the *real* compiled modules through the Lune shim rather than a re-implementation.

	Scope is deliberately the code where a silent bug is expensive and a Studio session would not reveal it:
	the save-data upgrade chain above all. Add cases here rather than in a `.test.ts` whenever the subject does
	not need the engine.
]]

local fs = require("@lune/fs")
local roblox = require("@lune/roblox")
local assets = require("./_assets")
local report = require("./_report")
local workspaceProperties = require("./_workspace")
local rbxRequire = require("../node_modules/@rbxts/lunit/scripts/lune-shim")

local fail = report.fail
report.command = "npm run checkunit"

local passed = 0

local function test(name: string, body: () -> ())
	local ok, err = pcall(body)
	if ok then
		passed += 1
	else
		local message = string.match(tostring(err), "^([^\n]+)") or tostring(err)
		message = string.gsub(message, "^.*%.luau:%d+: ", "")
		fail(`{name}: {message}`)
	end
end

local function assertEq(actual, expected, what: string)
	if actual ~= expected then
		error(`{what}: expected {tostring(expected)}, got {tostring(actual)}`, 0)
	end
end

local function assertTrue(value, what: string)
	if not value then
		error(`{what}: expected truthy, got {tostring(value)}`, 0)
	end
end

report.title("headless unit tests")

--- shapes -------------------------------------------------------------------------------------

local ShapeGeometry = rbxRequire("out/shared/utils/ShapeGeometry").ShapeGeometry
local V3 = roblox.Vector3

local function holdsPoint(points, wanted, tolerance: number): boolean
	for _, point in points do
		if (point - wanted).Magnitude < tolerance then return true end
	end
	return false
end
local seeded = 7
local function randomIn(from: number, to: number): number
	seeded = (seeded * 48271) % 2147483647
	return from + seeded / 2147483647 * (to - from)
end
local function randomPoint()
	return V3.new(randomIn(-20, 20), randomIn(-20, 20), randomIn(-20, 20))
end
local function readBack(built)
	local function sideOf(piece) return piece.mark and piece.mark.side end
	if #built == 2 then return ShapeGeometry.pointsOfPair(built[1], sideOf(built[1]), built[2], sideOf(built[2])) end
	return ShapeGeometry.pointsOfWedge(built[1], sideOf(built[1]))
end

test("a triangle's points come back from the wedges built for it", function()
	for i = 1, 500 do
		local points = { randomPoint(), randomPoint(), randomPoint() }
		local centered = i % 2 == 0
		local across = (points[2] - points[1]):Cross(points[3] - points[1]).Unit * (if i % 3 == 0 then -1 else 1)
		local shape = { kind = "triangle", points = points, normal = across, centered = centered, thickness = 0.5 }
		local read = readBack(ShapeGeometry.build(shape))
		assertTrue(read, `triangle {i} reads back`)
		for _, point in points do
			assertTrue(holdsPoint(read.points, point, 0.01), `triangle {i} keeps its corner`)
		end
		assertEq(read.centered, centered, "centred")
		if not centered then assertTrue(read.normal:Dot(across) > 0.99, `triangle {i} keeps its side`) end
	end
end)
test("a right triangle is one wedge that is whole", function()
	local points = { V3.new(0, 0, 0), V3.new(4, 0, 0), V3.new(0, 0, 3) }
	local shape = { kind = "triangle", points = points, normal = V3.new(0, 1, 0), centered = true, thickness = 1 }
	local built = ShapeGeometry.build(shape)
	assertEq(#built, 1, "wedges")
	assertEq(built[1].mark.whole, true, "whole")
	for _, point in points do
		assertTrue(holdsPoint(ShapeGeometry.pointsOfWedge(built[1]).points, point, 0.001), "corner")
	end
end)
test("a rectangle stays one block until a corner moves out of place", function()
	local points = { V3.new(0, 0, 0), V3.new(6, 0, 0), V3.new(6, 0, 4), V3.new(0, 0, 4) }
	local shape = { kind = "quad", points = points, normal = V3.new(0, -1, 0), centered = false, thickness = 0.5 }
	local built = ShapeGeometry.build(shape)
	assertEq(#built, 1, "blocks")
	local read = ShapeGeometry.pointsOfQuad(built[1], built[1].mark.side)
	for _, point in points do assertTrue(holdsPoint(read.points, point, 0.001), "corner") end
	assertTrue(read.normal:Dot(shape.normal) > 0.999, "side")

	points[3] = V3.new(7, 2, 5)
	for _, piece in ShapeGeometry.build(shape) do assertEq(piece.kind, "triangle", "kind") end
end)
test("a bar's ends come back, on the side they were drawn on", function()
	local points = { V3.new(1, 2, 3), V3.new(5, 9, -4) }
	local shape = { kind = "line", points = points, normal = V3.new(0, 1, 0), centered = false, thickness = 0.4 }
	local built = ShapeGeometry.build(shape)[1]
	local read = ShapeGeometry.pointsOfLine(built, built.mark.side)
	for _, point in points do assertTrue(holdsPoint(read.points, point, 0.001), "end") end
end)
test("a shape mark from a client is read only when it is one", function()
	assertEq(ShapeGeometry.readMark(nil), nil, "nothing")
	assertEq(ShapeGeometry.readMark({ shape = "triangle" }), nil, "text")
	assertEq(ShapeGeometry.readMark({ shape = { kind = "cone" } }), nil, "unknown kind")
	local mark = ShapeGeometry.readMark({ shape = { kind = "triangle", side = 5, whole = "yes" } })
	assertEq(mark.side, nil, "side")
	assertEq(mark.whole, nil, "whole")
end)
test("the plane through points that are nearly flat", function()
	local normal = V3.new(1, 2, -0.5).Unit
	local across = normal:Cross(V3.new(0, 1, 0)).Unit
	local along = normal:Cross(across)
	local points = {}
	for i = 1, 12 do
		points[i] = V3.new(3, 4, 5) + across * randomIn(-9, 9) + along * randomIn(-9, 9) + normal * randomIn(-0.01, 0.01)
	end
	assertTrue(math.abs(ShapeGeometry.fitPlane(points):Dot(normal)) > 0.9999, "normal")
	assertEq(ShapeGeometry.fitPlane({ V3.new(0, 0, 0), V3.new(1, 1, 1), V3.new(2, 2, 2) }), nil, "a line has none")
end)

local PartGeometry = rbxRequire("out/shared/utils/PartGeometry").PartGeometry
test("every edge of a block, a wedge and a corner wedge is there to snap to", function()
	for class, count in { Part = 12, WedgePart = 9, CornerWedgePart = 8 } do
		local part = roblox.Instance.new(class)
		part.Size = V3.new(2, 4, 6)
		local edges = PartGeometry.edges(part)
		assertEq(#edges, count, class)
	end
end)

--- chat ---------------------------------------------------------------------------------------

local splitChatText = rbxRequire("out/client/gui/chat/ChatImages").splitChatText

local function describeParts(text: string): string
	local parts = splitChatText(text, false)
	if not parts then return "none" end
	local result = {}
	for _, part in parts do
		table.insert(result, if part.image then "[image]" else part.text)
	end
	return table.concat(result, "|")
end

test("a chat message without a known image stays one label", function()
	assertEq(describeParts("hello at 10:30:45 :nothing: <b>x</b>"), "none", "plain")
	assertEq(describeParts(""), "none", "empty")
end)
test("chat images are cut out and every word keeps its tags", function()
	assertEq(describeParts("hi :ptp: there"), "hi|[image]|there", "spaces")
	assertEq(describeParts(":Ptp::ptp:"), "[image]|[image]", "adjacent, any case")
	assertEq(describeParts("a:ptp:b"), "a|[image]|b", "no spaces")
	assertEq(
		describeParts("<font color='#FFF'>[A] <b>bob:</b></font> <b>go :ptp: x &lt;b&gt;</b>"),
		"<font color='#FFF'>[A]</font>|<font color='#FFF'><b>bob:</b></font>|<b>go</b>|[image]|<b>x</b>|<b>&lt;b&gt;</b>",
		"tags"
	)
end)
test("a long run in a chat message is cut between characters", function()
	local parts = splitChatText(":ptp:" .. string.rep("é", 30), false)
	assertEq(#parts, 3, "parts")
	assertEq(parts[2].text, string.rep("é", 24), "first piece")
	assertEq(splitChatText(":ptp: \255\128x", false) ~= nil, true, "invalid bytes end")
end)

--- line editor --------------------------------------------------------------------------------

local LineBuffer = rbxRequire("out/client/gui/popup/ide/LineBuffer").LineBuffer

test("a new line indents under an opened block and closes it once", function()
	local buffer = LineBuffer.new("if a then")
	buffer:newLine(true)
	assertEq(buffer:getText(), "if a then\n    \nend", "opened")
	assertEq(buffer:getSelected(), 1, "selected")
	buffer:setLine("    b()")
	buffer:newLine(true)
	assertEq(buffer:getText(), "if a then\n    b()\n    \nend", "second line")

	local plain = LineBuffer.new("    if a then")
	plain:newLine(false)
	assertEq(plain:getText(), "    if a then\n", "without assists")
end)
test("undo and redo restore the text and the line", function()
	local buffer = LineBuffer.new("a\nb\nc")
	buffer:select(1)
	buffer:removeLine()
	assertEq(buffer:getText(), "a\nc", "removed")
	buffer:moveLine(-1)
	assertEq(buffer:getText(), "c\na", "moved")
	buffer:undo()
	buffer:undo()
	assertEq(buffer:getText(), "a\nb\nc", "undone")
	assertEq(buffer:getSelected(), 1, "line after undo")
	buffer:redo()
	assertEq(buffer:getText(), "a\nc", "redone")
	buffer:setLine("x")
	assertEq(buffer:canRedo(), false, "an edit drops what could be redone")
end)
test("lines pasted into one line become lines, and the last line can only be emptied", function()
	local buffer = LineBuffer.new("a\nb")
	buffer:setLine("1\n2\n3")
	assertEq(buffer:getText(), "1\n2\n3\nb", "pasted")
	assertEq(buffer:getSelected(), 2, "selected")

	local last = LineBuffer.new("a")
	last:removeLine()
	assertEq(last:getText(), "", "emptied")
end)
test("a typed closer moves out one level, and comments toggle after the indent", function()
	local buffer = LineBuffer.new("if a then\n    b()\n    end")
	buffer:select(2)
	buffer:dedentCloser()
	assertEq(buffer:getText(), "if a then\n    b()\nend", "closer")
	buffer:select(1)
	buffer:toggleComment()
	assertEq(buffer:getLines()[2], "    -- b()", "commented")
	buffer:toggleComment()
	assertEq(buffer:getLines()[2], "    b()", "uncommented")
end)
test("coloring keeps every line of the code", function()
	local colorLines = rbxRequire("out/client/gui/popup/ide/highlighter/LineColors").colorLines
	local code = "local a = 1 < 2\n\n--[[ two\nlines ]] print(\"<b>\")\n    return a\n"
	local lines = colorLines(code, {})
	local bare = {}
	for i, line in lines do
		bare[i] = line:gsub("<[^>]+>", ""):gsub("&lt;", "<"):gsub("&gt;", ">"):gsub("&quot;", '"'):gsub("&apos;", "'"):gsub("&amp;", "&")
	end
	assertEq(table.concat(bare, "\n"), code, "text")
end)

test("a developer's emoji stays text in another player's message", function()
	assertEq(describeParts("hi :bungs_up:"), "none", "another player")
	assertEq(#splitChatText("hi :bungs_up:", true), 2, "a developer")
end)
test("the emoji menu goes by group and then by id", function()
	local list = rbxRequire("out/client/gui/chat/EmojiList")
	local ids = list.emojiMenu(true)
	for i = 2, #ids do
		local before, after = list.EmojiList[ids[i - 1]].group, list.EmojiList[ids[i]].group
		assertTrue(before < after or (before == after and ids[i - 1] < ids[i]), `{ids[i - 1]} before {ids[i]}`)
	end
	assertEq(table.find(ids, "redptp"), nil, "a variant in the menu")
	assertEq(table.find(list.emojiMenu(false), "flat"), nil, "a developer emoji in the menu of others")
end)
test("every emoji can be typed, and every variant of one is an emoji", function()
	local EmojiList = rbxRequire("out/client/gui/chat/EmojiList").EmojiList
	for id, emoji in EmojiList do
		assertEq(id, id:lower():gsub("[^%w_]", ""), "id")
		assertTrue(tonumber(emoji.icon) ~= nil, `{id} has no image`)
		for _, variant in emoji.variants or {} do
			assertTrue(EmojiList[variant] ~= nil, `{id} has the variant {variant}, which is not an emoji`)
		end
	end
end)

--- save data ------------------------------------------------------------------------------------

local BlocksSerializer = rbxRequire("out/shared/building/BlocksSerializer").BlocksSerializer

-- Enough of a BlockList for the upgraders that consult one. They look blocks up by id; an unknown id has to
-- resolve to nil rather than throw, which is what an emptied plot would hit in production anyway.
local emptyBlockList = { blocks = {}, sorted = {} }

test("latestVersion is a positive integer", function()
	local v = BlocksSerializer.latestVersion
	assertTrue(type(v) == "number" and v > 0 and v % 1 == 0, `latestVersion={tostring(v)}`)
end)

-- The chain is only as good as its weakest link and nothing else exercises it. A save at the oldest version
-- has to arrive at the newest, or a player whose slot has not been touched in a year silently fails to load.
test("upgradeSave carries the oldest save shape to latestVersion", function()
	local oldest = {
		version = 4,
		blocks = {
			{
				id = "block",
				location = roblox.CFrame.new(0, 0, 0),
			},
		},
	}

	local upgraded = BlocksSerializer.upgradeSave(oldest, emptyBlockList)
	assertTrue(upgraded ~= nil, "upgradeSave returned nil")
	assertEq(upgraded.version, BlocksSerializer.latestVersion, "resulting version")
	assertTrue(upgraded.blocks ~= nil, "resulting blocks")
	assertEq(#upgraded.blocks, 1, "block count preserved")
end)

test("upgradeSave keeps an old Fallback's typed value", function()
	local old = { version = 34, blocks = { { id = "fallback", uuid = "a", config = { fallback = { type = "number", config = 42 } } } } }
	local fallback = BlocksSerializer.upgradeSave(old, emptyBlockList).blocks[1].config.fallback
	assertEq(fallback.type, "number", "type")
	assertEq(fallback.config, 42, "value")
end)

test("upgradeSave leaves a current-version save alone", function()
	local current = { version = BlocksSerializer.latestVersion, blocks = {} }
	local result = BlocksSerializer.upgradeSave(current, emptyBlockList)
	assertEq(result.version, BlocksSerializer.latestVersion, "version unchanged")
end)

test("upgradeSave is idempotent", function()
	local once = BlocksSerializer.upgradeSave({ version = 4, blocks = {} }, emptyBlockList)
	local twice = BlocksSerializer.upgradeSave(once, emptyBlockList)
	assertEq(twice.version, once.version, "second pass changed the version")
end)

test("v39 turns the lost-target hold off on saved radars only", function()
	local saved = {
		version = 38,
		blocks = {
			{ id = "radarsection", uuid = "a", location = roblox.CFrame.new(), config = {} },
			{ id = "aesaradar", uuid = "b", location = roblox.CFrame.new() },
			{ id = "block", uuid = "c", location = roblox.CFrame.new() },
		},
	}

	local upgraded = BlocksSerializer.upgradeSave(saved, emptyBlockList)
	assertEq(upgraded.blocks[1].config.holdLostTarget.config, false, "radarsection hold")
	assertEq(upgraded.blocks[2].config.holdLostTarget.config, false, "aesaradar hold, no config before")
	assertEq(upgraded.blocks[3].config, nil, "other block config")
end)

local function near(a, b)
	return (a - b).Magnitude < 1e-6
end

test("v42 moves AESA Directions onto the radar's axes, typed and wired", function()
	-- the frame v41 aimed Directions in, relative to the radar's pivot
	local oldFrame = roblox.CFrame.Angles(math.rad(-90), 0, 0)
	local old = roblox.Vector3.new(1, 2, 3)

	local saved = {
		version = 41,
		blocks = {
			{ id = "constant", uuid = "src", location = roblox.CFrame.new() },
			{
				id = "aesaradar",
				uuid = "r",
				location = roblox.CFrame.new(5, 0, 0),
				config = {
					dir1 = { type = "vector3", config = old },
					dir2 = {
						type = "wire",
						config = {
							blockUuid = "src",
							connectionName = "result",
							prevConfig = { type = "vector3", config = old },
						},
					},
				},
			},
		},
	}

	local upgraded = BlocksSerializer.upgradeSave(saved, emptyBlockList)
	local byUuid = {}
	for _, b in upgraded.blocks do
		byUuid[b.uuid] = b
	end
	assertEq(#upgraded.blocks, 4, "a Rearrange and a Multiply added for the one wired Direction")

	local radar = byUuid.r
	assertTrue(near(radar.config.dir1.config, oldFrame:VectorToWorldSpace(old)), "typed Direction aims the same way")

	local rearrange = byUuid["r-dir2-rearrange"]
	local multiply = byUuid["r-dir2-multiply"]
	for _, b in { rearrange, multiply } do
		assertEq(b.collidable, false, `{b.id} does not collide`)
		assertTrue(near(b.location.Position, radar.location.Position + roblox.Vector3.new(0, -0.25, 0)), `{b.id} in the radar's base`)
		assertTrue(near(b.location.LookVector, radar.location.LookVector), `{b.id} turned with the radar`)
	end
	assertEq(rearrange.id, "vec3rearrange", "Rearrange block")
	assertEq(rearrange.config.input.config.blockUuid, "src", "Rearrange fed by the old source")
	assertEq(rearrange.config.input.config.connectionName, "result", "from the old source's output")
	assertEq(multiply.id, "mul", "Multiply block")
	assertEq(multiply.config.value1.config.blockUuid, rearrange.uuid, "Multiply fed by the Rearrange")
	assertEq(radar.config.dir2.type, "wire", "Direction 2 still wired")
	assertEq(radar.config.dir2.config.blockUuid, multiply.uuid, "Direction 2 fed by the Multiply")
	assertTrue(
		near(radar.config.dir2.config.prevConfig.config, oldFrame:VectorToWorldSpace(old)),
		"the value Direction 2 returns to when unwired aims the same way"
	)

	-- what the two blocks compute from a wired value: the Rearrange's order, then the Multiply's factor
	local order = rearrange.config.order.config
	local axes = { x = old.X, y = old.Y, z = old.Z }
	local rearranged = roblox.Vector3.new(axes[order:sub(1, 1)], axes[order:sub(2, 2)], axes[order:sub(3, 3)])
	assertTrue(
		near(rearranged * multiply.config.value2.config, oldFrame:VectorToWorldSpace(old)),
		"wired Direction aims the same way"
	)
end)

--- player config -------------------------------------------------------------------------------

local PlayerConfigUpdater = rbxRequire("out/server/PlayerConfigVersioning").PlayerConfigUpdater

test("PlayerConfigUpdater carries the oldest config to the newest", function()
	local upgraded = PlayerConfigUpdater.update({ version = 1 })
	assertTrue(upgraded ~= nil, "update returned nil")
	assertTrue(type(upgraded.version) == "number", "no version on the result")
	-- running it again must not move further, which is what makes the result the latest version
	assertEq(PlayerConfigUpdater.update(upgraded).version, upgraded.version, "chain is not settled")
end)

test("PlayerConfigUpdater turns lamp shadows off where the shadows of others are", function()
	local off = PlayerConfigUpdater.update({ version = 32, graphics = { othersShadows = false } })
	assertEq(off.graphics.lampShadows, false, "others off")
	local on = PlayerConfigUpdater.update({ version = 32, graphics = { othersShadows = true } })
	assertEq(on.graphics.lampShadows, nil, "others on")
end)

test("PlayerConfigUpdater handles a config with no version", function()
	-- a save from before versioning existed; update() backfills v10 rather than throwing
	local upgraded = PlayerConfigUpdater.update({})
	assertTrue(type(upgraded.version) == "number", "no version assigned to an unversioned config")
end)

test("PlayerConfigUpdater keeps grouped settings that have no version", function()
	local upgraded = PlayerConfigUpdater.update({ character = { sprintSpeed = 200 }, audio = { masterVolume = 30 } })
	assertEq(upgraded.character.sprintSpeed, 200, "sprint speed")
	assertEq(upgraded.audio.masterVolume, 30, "music volume")
	assertEq(upgraded.replication, nil, "a group the player never changed")
end)

test("PlayerConfigUpdater still groups an old config that has no version", function()
	local upgraded = PlayerConfigUpdater.update({ sprintSpeed = 200, music = true })
	assertEq(upgraded.character.sprintSpeed, 200, "sprint speed")
	assertEq(type(upgraded.environment.terrain.water.enabled), "boolean", "water switch")
end)

test("PlayerConfigUpdater unwraps a water group saved in its own switch", function()
	local function upgrade(enabled)
		local water = { enabled = enabled, waveSize = 0.4 }
		return PlayerConfigUpdater.update({ version = 31, environment = { terrain = { water = water } } }).environment.terrain.water
	end
	assertEq(upgrade({ enabled = false, waveSize = 0.15 }).enabled, true, "a wrapped switch")
	assertEq(upgrade({ enabled = false }).waveSize, 0.4, "the rest of the group")
	assertEq(upgrade(false).enabled, false, "a switch the player set")
end)

--- utility namespaces ---------------------------------------------------------------------------

test("Objects.deepCombine overrides only the named leaf", function()
	local Objects = rbxRequire("out/engine/shared/fixes/Objects").Objects
	local combined = Objects.deepCombine({ a = 1, b = { c = 2, d = 3 } }, { b = { c = 9 } })
	assertEq(combined.a, 1, "untouched top-level key")
	assertEq(combined.b.c, 9, "overridden leaf")
	assertEq(combined.b.d, 3, "sibling leaf preserved")
end)

test("Objects.deepCombine replaces a list whole, so it can shrink or empty", function()
	local Objects = rbxRequire("out/engine/shared/fixes/Objects").Objects
	local cleared = Objects.deepCombine({ overrides = { act = { { "J" } } } }, { overrides = { act = {} } })
	assertEq(#cleared.overrides.act, 0, "emptied list")
	local shorter = Objects.deepCombine({ list = { "a", "b", "c" } }, { list = { "x" } })
	assertEq(#shorter.list, 1, "shorter list length")
	assertEq(shorter.list[1], "x", "shorter list element")
	local kept = Objects.deepCombine({ b = { c = 2 } }, { b = {} })
	assertEq(kept.b.c, 2, "an empty table over an object changes nothing")
end)

test("a logic number stores -0 as 0", function()
	local Container = rbxRequire("out/shared/blockLogic/BlockLogicValueStorage").LogicValueStorageContainer
	for _, definitions in { { "number" }, { number = {} } } do
		local storage = Container.new(definitions)
		storage:set("number", 0 * -5)
		assertEq(tostring(storage:tryJustGet().value), "0", "stored 0 * -5")
		storage:set("number", -2.5)
		assertEq(storage:tryJustGet().value, -2.5, "a negative number is kept")
	end
end)

-- a saved setting can hold a table where the compared look holds a plain value
test("Objects.objectDeepEqualsExisting compares a table with a plain value as unequal", function()
	local Objects = rbxRequire("out/engine/shared/fixes/Objects").Objects
	local ok, result = pcall(Objects.objectDeepEqualsExisting, { a = { b = 1 } }, { a = true })
	assertTrue(ok, `threw: {tostring(result)}`)
	assertEq(result, false, "table against boolean")
	assertEq(Objects.objectDeepEqualsExisting({ a = 1, b = { c = 2, d = 3 } }, { b = { c = 2 } }), true, "nested subset")
	assertEq(Objects.objectDeepEqualsExisting({ a = 1, b = { c = 2 } }, { b = { c = 3 } }), false, "nested difference")
	assertEq(Objects.objectDeepEqualsExisting({ a = true }, { a = { b = 1 } }), false, "boolean against table")
end)

test("t validates and rejects", function()
	local t = rbxRequire("out/engine/shared/t").t
	-- a compiled namespace method is a Luau method, so it takes the colon
	assertTrue(t:typeCheck(5, t.number), "5 should satisfy t.number")
	assertTrue(not t:typeCheck("5", t.number), '"5" should not satisfy t.number')
	assertTrue(t:typeCheck({ x = 1 }, t.interface({ x = t.number })), "interface should match")
end)

test("JSON round-trips a Roblox datatype", function()
	local JSON = rbxRequire("out/engine/shared/fixes/Json").JSON
	local original = roblox.Vector3.new(1, 2, 3)
	local restored = JSON.deserialize(JSON.serialize(original))
	assertEq(tostring(restored), tostring(original), "Vector3 round-trip")
end)

test("MathUtils.round honours the step", function()
	local MathUtils = rbxRequire("out/engine/shared/fixes/MathUtils").MathUtils
	assertEq(MathUtils.round(1.24, 0.5), 1, "1.24 to nearest 0.5")
	assertEq(MathUtils.round(1.26, 0.5), 1.5, "1.26 to nearest 0.5")
end)

test("Strings.prettyNumber keeps the sign in front between -1 and 1", function()
	local Strings = rbxRequire("out/engine/shared/fixes/String.propmacro").Strings
	for value, expected in { [-0.02] = "-0.02", [-0.5] = "-0.5", [-0.0004] = "0", [-12.5] = "-12.5", [0.02] = "0.02", [-3] = "-3" } do
		assertEq(Strings.prettyNumber(value, 0.001), expected, tostring(value))
	end
end)

test("Strings.parseDuration reads unit forms, bare seconds, and rejects the rest", function()
	local Strings = rbxRequire("out/engine/shared/fixes/String.propmacro").Strings
	for input, expected in { ["30s"] = 30, ["1m"] = 60, ["1d"] = 86400, ["30d"] = 2592000, ["1w"] = 604800 } do
		assertEq(Strings.parseDuration(input), expected, input)
	end
	assertEq(Strings.parseDuration("1w2d"), 777600, "1w2d")
	assertEq(Strings.parseDuration(" 1D 12H "), 129600, "spaced, uppercase")
	assertEq(Strings.parseDuration("3600"), 3600, "bare number is seconds")
	for _, input in { "", "  ", "-1", "1.5h", "1y", "d", "1d x", "1dd", "s30" } do
		assertEq(Strings.parseDuration(input), nil, `"{input}"`)
	end
end)

test("Strings.commaSeparated groups integer digits in threes", function()
	local Strings = rbxRequire("out/engine/shared/fixes/String.propmacro").Strings
	for input, expected in {
		[0] = "0", [7] = "7", [999] = "999", [1000] = "1,000", [113519] = "113,519",
		[1234567] = "1,234,567", [-1234567] = "-1,234,567", [1234.5] = "1,234.5", [-999] = "-999",
	} do
		assertEq(Strings.commaSeparated(input), expected, tostring(input))
	end
	assertEq(Strings.commaSeparated(0 / 0), tostring(0 / 0), "nan passes through")
	assertEq(Strings.commaSeparated(math.huge), "inf", "inf passes through")
end)

--- signals ----------------------------------------------------------------------------------------

-- onkFirstInputs disconnects itself from the block's tick signal on its first call. When Fire stepped over the
-- subscriber after it, every block handler registered after one missed its first tick.
local ArgsSignal = rbxRequire("out/engine/shared/event/Signal").ArgsSignal

local function fireLog(setup: (signal: any, log: { string }) -> ()): string
	local signal = ArgsSignal.new()
	local log = {}
	setup(signal, log)
	signal:Fire()
	table.insert(log, "|")
	signal:Fire()
	return table.concat(log, " ")
end

test("Fire calls every subscriber in connection order", function()
	local got = fireLog(function(signal, log)
		for _, name in { "A", "B", "C" } do
			signal:Connect(function() table.insert(log, name) end)
		end
	end)
	assertEq(got, "A B C | A B C", "order")
end)

test("a subscriber disconnecting itself mid-Fire does not skip the next", function()
	local got = fireLog(function(signal, log)
		local a
		a = signal:Connect(function()
			table.insert(log, "A")
			a:Disconnect()
		end)
		signal:Connect(function() table.insert(log, "B") end)
		signal:Connect(function() table.insert(log, "C") end)
	end)
	assertEq(got, "A B C | B C", "calls")
end)

test("a subscriber disconnecting an earlier one mid-Fire does not skip or repeat", function()
	local got = fireLog(function(signal, log)
		local a = signal:Connect(function() table.insert(log, "A") end)
		signal:Connect(function()
			table.insert(log, "B")
			a:Disconnect()
		end)
		signal:Connect(function() table.insert(log, "C") end)
	end)
	assertEq(got, "A B C | B C", "calls")
end)

test("a subscriber disconnecting a later one mid-Fire stops it being called", function()
	local got = fireLog(function(signal, log)
		local c
		signal:Connect(function()
			table.insert(log, "A")
			if c then c:Disconnect() end
		end)
		signal:Connect(function() table.insert(log, "B") end)
		c = signal:Connect(function() table.insert(log, "C") end)
	end)
	assertEq(got, "A B | A B", "calls")
end)

test("a function connected twice still runs twice when the first copy disconnects itself", function()
	local got = fireLog(function(signal, log)
		local first
		local calls = 0
		local function f()
			calls += 1
			table.insert(log, "F" .. calls)
			if calls == 1 then first:Disconnect() end
		end
		first = signal:Connect(f)
		signal:Connect(f)
		signal:Connect(function() table.insert(log, "C") end)
	end)
	assertEq(got, "F1 F2 C | F3 C", "calls")
end)

test("a subscriber disconnecting an earlier one and itself mid-Fire does not skip the next", function()
	local got = fireLog(function(signal, log)
		local a = signal:Connect(function() table.insert(log, "A") end)
		local b
		b = signal:Connect(function()
			table.insert(log, "B")
			a:Disconnect()
			b:Disconnect()
		end)
		signal:Connect(function() table.insert(log, "C") end)
	end)
	assertEq(got, "A B C | C", "calls")
end)

-- InputHandlerComponent disables and re-enables its parent on every inputType change, which disconnects its
-- subscription and connects a fresh one from inside the Fire. When Fire also ran subscribers connected during
-- it, each fresh one reconnected again and the client hung until the script timeout killed it.
test("a subscriber that reconnects itself mid-Fire runs once per Fire", function()
	local signal = ArgsSignal.new()
	local calls = 0
	local connection
	local function handler()
		calls += 1
		if calls > 10 then error("still firing after 10 calls", 0) end
		connection:Disconnect()
		connection = signal:Connect(handler)
	end
	connection = signal:Connect(handler)

	signal:Fire()
	assertEq(calls, 1, "calls in the first Fire")
	signal:Fire()
	assertEq(calls, 2, "calls after the second Fire")
end)

test("a subscriber connected mid-Fire is first called by the next Fire", function()
	local got = fireLog(function(signal, log)
		local added = false
		signal:Connect(function()
			table.insert(log, "A")
			if added then return end
			added = true
			signal:Connect(function() table.insert(log, "late") end)
		end)
		signal:Connect(function() table.insert(log, "B") end)
	end)
	assertEq(got, "A B | A B late", "calls")
end)

test("a disconnected subscriber is removed once the Fire that disconnected it finishes", function()
	local signal = ArgsSignal.new()
	local count = 0
	local a
	a = signal:Connect(function()
		count += 1
		a:Disconnect()
	end)
	signal:Fire()
	signal:Fire()
	assertEq(count, 1, "calls")
	assertEq(#signal.subscribed, 0, "subscribers left")
end)

--- logic value storage ----------------------------------------------------------------------------

-- A wired consumer re-filters only when the source's result object changes, so a set of the value already stored
-- must keep that object, and anything that can differ underneath (a new value, NaN, a mutated table) must not.
local LogicValueStorageContainer =
	rbxRequire("out/shared/blockLogic/BlockLogicValueStorage").LogicValueStorageContainer
local tickCtx = { tick = 1, dt = 0 }

test("re-setting an equal value keeps the stored result", function()
	local storage = LogicValueStorageContainer.new({ number = { config = 0 } })
	storage:set("number", 5)
	local first = storage:get(tickCtx)
	storage:set("number", 5)
	assertTrue(rawequal(storage:get(tickCtx), first), "same result after an equal set")
	storage:set("number", 6)
	assertTrue(not rawequal(storage:get(tickCtx), first), "new result after a different set")
	assertEq(storage:get(tickCtx).value, 6, "value")
end)

test("NaN and tables are never skipped as equal", function()
	local storage = LogicValueStorageContainer.new({ number = { config = 0 } })
	local nan = 0 / 0
	storage:set("number", nan)
	local first = storage:get(tickCtx)
	storage:set("number", nan)
	assertTrue(not rawequal(storage:get(tickCtx), first), "NaN re-set invalidates")

	local bytes = LogicValueStorageContainer.new({ bytearray = { config = {} } })
	local buffer = { 1, 2 }
	bytes:set("bytearray", buffer)
	local before = bytes:get(tickCtx)
	bytes:set("bytearray", buffer)
	assertTrue(not rawequal(bytes:get(tickCtx), before), "same table re-set invalidates")
end)

--- logic loops ----------------------------------------------------------------------------------

-- Fake blocks wired with the real wire storage; `ticks` marks a stateful definition (Counter, Memory...). A wire
-- reading a register inside its own loop must read the start-of-tick value, and every other wire must not.
local LogicLoops = rbxRequire("out/shared/blockLogic/LogicLoops").LogicLoops
local BlockBackedInputLogicValueStorage =
	rbxRequire("out/shared/blockLogic/BlockLogicValueStorage").BlockBackedInputLogicValueStorage

local function loopGraph(spec: { { name: string, ticks: boolean, id: string? } }, wires: { { string } })
	local blocks, entries = {}, {}
	for i, s in spec do
		blocks[s.name] = { input = {}, definition = { stateful = s.ticks } }
		table.insert(entries, { uuid = string.format("%02d", i), id = s.id or "x", logic = blocks[s.name] })
	end
	local storages = {}
	for i, w in wires do
		local storage = BlockBackedInputLogicValueStorage.new({ types = {} }, blocks[w[1]], "result")
		blocks[w[2]].input["in" .. i] = storage
		storages[w[1] .. ">" .. w[2]] = storage
	end
	local registers = {}
	for _, r in LogicLoops.cutLoops(entries) do
		for name, b in blocks do
			if b == r then table.insert(registers, name) end
		end
	end
	table.sort(registers)
	local delayed = {}
	for key, storage in storages do
		if storage.readsStartOfTick then table.insert(delayed, key) end
	end
	table.sort(delayed)
	return table.concat(registers, ","), table.concat(delayed, ",")
end

test("wiring without loops gets no registers", function()
	local registers, delayed = loopGraph(
		{ { name = "S", ticks = true }, { name = "M", ticks = true }, { name = "A", ticks = false } },
		{ { "S", "M" }, { "M", "A" } }
	)
	assertEq(registers, "", "registers")
	assertEq(delayed, "", "delayed wires")
end)

test("two cross-wired memories both become registers", function()
	local registers, delayed = loopGraph(
		{ { name = "M1", ticks = true }, { name = "M2", ticks = true } },
		{ { "M1", "M2" }, { "M2", "M1" } }
	)
	assertEq(registers, "M1,M2", "registers")
	assertEq(delayed, "M1>M2,M2>M1", "delayed wires")
end)

test("a counter loop is cut at the counter only, and a reader outside the loop reads it fresh", function()
	local registers, delayed = loopGraph(
		{ { name = "C", ticks = true }, { name = "G", ticks = false }, { name = "Screen", ticks = true } },
		{ { "C", "G" }, { "G", "C" }, { "C", "Screen" } }
	)
	assertEq(registers, "C", "registers")
	assertEq(delayed, "C>G", "delayed wires")
end)

test("a gate loop with no stateful block is cut at its Fallback", function()
	local registers, delayed = loopGraph(
		{ { name = "N", ticks = false }, { name = "F", ticks = false, id = "fallback" } },
		{ { "N", "F" }, { "F", "N" } }
	)
	assertEq(registers, "F", "registers")
	assertEq(delayed, "F>N", "delayed wires")
end)

test("a gate wired to itself is its own register", function()
	local registers, delayed = loopGraph({ { name = "N", ticks = false } }, { { "N", "N" } })
	assertEq(registers, "N", "registers")
	assertEq(delayed, "N>N", "delayed wires")
end)

test("a Delay in a Fallback loop is the only register", function()
	local registers, delayed = loopGraph(
		{ { name = "N", ticks = false }, { name = "D", ticks = true }, { name = "F", ticks = false, id = "fallback" } },
		{ { "N", "D" }, { "D", "F" }, { "F", "N" } }
	)
	assertEq(registers, "D", "registers")
	assertEq(delayed, "D>F", "delayed wires")
end)

--- luau semantics -------------------------------------------------------------------------------

-- The tripwires in CLAUDE.md, and the guards written against them, depend on these. A Luau or compiler change
-- that alters one fails here rather than silently changing what those guards test.

local function truthy(value): boolean
	return if value then true else false
end

test('0 and "" are truthy; only false and nil are falsy', function()
	assertEq(truthy(0), true, "0")
	assertEq(truthy(""), true, '""')
	assertEq(truthy(false), false, "false")
	assertEq(truthy(nil), false, "nil")
end)

test("nil == nil is true and nil ~= nil is false", function()
	local a, b = nil, nil
	assertEq(a == b, true, "nil == nil")
	assertEq(a ~= b, false, "nil ~= nil")
end)

test("NaN ~= NaN is true, so x ~= x catches NaN but not nil", function()
	local nan = 0 / 0
	local none = nil
	assertEq(nan ~= nan, true, "NaN ~= NaN")
	assertEq(none ~= none, false, "nil ~= nil")
end)

test("2^53 + 1 == 2^53, so integers above 2^53 are not all representable", function()
	assertEq(2 ^ 53 + 1 == 2 ^ 53, true, "2^53 + 1 == 2^53")
end)

local t = rbxRequire("out/engine/shared/t").t
local TTypeMacros = rbxRequire("out/engine/shared/t.propmacro").TTypeMacros

test("a namespace method called with a dot binds its first argument to self", function()
	assertEq(t.typeCheck(5, t.number), false, "t.typeCheck(5, t.number)")
	assertEq(t:typeCheck(5, t.number), true, "t:typeCheck(5, t.number)")
end)

test("TTypeMacros.as returns the checker it was given, so .as<T>() validates nothing", function()
	assertTrue(rawequal(TTypeMacros.as(t.number), t.number), "as(t.number) is t.number itself")
	assertEq(t:typeCheck("str", TTypeMacros.as(t.any)), true, 't.any.as<number>() accepts "str"')
end)

local RemoteCodec = rbxRequire("out/engine/shared/event/RemoteCodec").RemoteCodec

local function roundTrip(value, schema, quantize)
	local encoded = RemoteCodec.encode(value, schema, quantize)
	return RemoteCodec.decode(encoded.data, encoded.refs, schema), encoded
end

test("RemoteCodec returns every value it writes unchanged", function()
	local numbers = { 0, 1, 255, 256, -1, -128, -32768, 32767, -32769, 2147483647, -2147483648, 2147483648, 0.5, 0.1, 1 / 3, 1e300, -1e-300, math.huge, -math.huge }
	for _, n in numbers do
		assertEq(roundTrip(n), n, `number {n}`)
	end
	local nan = roundTrip(0 / 0)
	assertTrue(nan ~= nan, "NaN")
	assertEq(1 / roundTrip(-0), -math.huge, "-0 keeps its sign")

	assertEq(roundTrip("a\0b\255"), "a\0b\255", "binary string")
	assertEq(roundTrip(""), "", "empty string")
	assertEq(roundTrip(true), true, "true")
	assertEq(roundTrip(false), false, "false")
	assertEq(roundTrip(nil), nil, "nil")

	local v3 = roblox.Vector3.new(0.1, -1 / 3, 12345.678)
	assertEq(roundTrip(v3), v3, "Vector3")
	local v2 = roblox.Vector2.new(0.1, -7)
	assertEq(roundTrip(v2), v2, "Vector2")
	local color = roblox.Color3.new(0.1, 1 / 3, 1)
	assertEq(roundTrip(color), color, "Color3")
	local cf = roblox.CFrame.new(0.1, 2, -3) * roblox.CFrame.Angles(0.3, 0.2, 0.1)
	assertEq(roundTrip(cf), cf, "CFrame")
	assertEq(roundTrip(roblox.Enum.Material.Neon), roblox.Enum.Material.Neon, "EnumItem")

	local bytes = buffer.fromstring("\1\2\3")
	assertEq(buffer.tostring(roundTrip(bytes)), "\1\2\3", "buffer")

	local nested = roundTrip({ 1, "two", { x = roblox.Vector3.one }, [10] = 5 })
	assertEq(nested[2], "two", "array item")
	assertEq(nested[3].x, roblox.Vector3.one, "nested map")
	assertEq(nested[10], 5, "sparse key kept")

	local long = {}
	for i = 1, 300 do
		long[i] = i + 0.1
	end
	local grown = roundTrip({ long, string.rep("x", 1000), roblox.Vector3.one })
	for i = 1, 300 do
		assertEq(grown[1][i], long[i], `item {i} written across the buffer growing`)
	end
	assertEq(grown[3], roblox.Vector3.one, "value after growth")
end)

test("RemoteCodec carries instances beside the buffer, once each", function()
	local part = roblox.Instance.new("Part")
	local other = roblox.Instance.new("Model")
	local decoded, encoded = roundTrip({ part, other, part })
	assertEq(#encoded.refs, 2, "instances listed once")
	assertTrue(rawequal(decoded[1], part) and rawequal(decoded[2], other) and rawequal(decoded[3], part), "instances restored")

	local lost = RemoteCodec.decode(encoded.data, { nil, other })
	assertEq(lost[1], nil, "an instance the receiver cannot see arrives as nil")
	assertTrue(rawequal(lost[2], other), "the rest keep their place")
end)

test("RemoteCodec writes an interface's fields without their names and keeps unnamed keys", function()
	local schema = t.interface({ block = t.number, color = t.color, data = TTypeMacros.orUndefined(t.string) })
	local value = { block = 300, color = roblox.Color3.new(1, 0, 0), reqid = 7 }
	local decoded, encoded = roundTrip(value, schema)
	assertEq(decoded.block, 300, "field")
	assertEq(decoded.color, value.color, "field")
	assertEq(decoded.data, nil, "absent field")
	assertEq(decoded.reqid, 7, "key the type does not name")
	assertTrue(buffer.len(encoded.data) < buffer.len(RemoteCodec.encode(value).data), "smaller than with names")

	local list = t.array(t.interface({ block = t.number, distance = t.number }))
	local hits = roundTrip({ { block = 1, distance = 2.5 }, { block = 3, distance = 4 } }, list)
	assertEq(hits[2].distance, 4, "array of interfaces")
	local merged = roundTrip({ a = 1, b = 2 }, t.intersection(t.interface({ a = t.number }), t.interface({ b = t.number })))
	assertEq(merged.a + merged.b, 3, "intersection")
end)

test("RemoteCodec quantizes listed Vector3 lists to the step and falls back when out of range", function()
	local schema = t.interface({ rim = t.array(t.vector3) })
	local rim = {}
	for i = 1, 24 do
		local angle = i / 24 * math.pi * 2
		table.insert(rim, roblox.Vector3.new(100.123 + math.cos(angle) * 12, 5 + i * 0.037, -3 + math.sin(angle) * 12))
	end
	local decoded, encoded = roundTrip({ rim = rim }, schema, { rim = 0.01 })
	for i, v in rim do
		assertTrue((decoded.rim[i] - v).Magnitude < 0.01, `point {i} within a step`)
	end
	assertTrue(buffer.len(encoded.data) < buffer.len(RemoteCodec.encode({ rim = rim }, schema).data), "smaller than exact")

	local far = { roblox.Vector3.zero, roblox.Vector3.new(1000, 0, 0) }
	local exact = roundTrip({ rim = far }, schema, { rim = 0.01 })
	assertEq(exact.rim[2], far[2], "beyond 16 bits stays exact")
end)

test("RemoteCodec refuses malformed buffers", function()
	local encoded = RemoteCodec.encode({ 1, 2, 3 })
	local function refuses(data, what)
		assertEq(pcall(RemoteCodec.decode, data, {}), false, what)
	end
	refuses(buffer.fromstring(buffer.tostring(encoded.data):sub(1, -2)), "truncated")
	refuses(buffer.fromstring(buffer.tostring(encoded.data) .. "\0"), "bytes left over")
	refuses(buffer.fromstring("\200"), "unknown tag")
	refuses(buffer.fromstring("\16\255\255\255\127"), "count larger than the buffer")
	refuses(buffer.fromstring(string.rep("\16\1", 40) .. "\0"), "nested too deep")
	refuses(buffer.fromstring("\18"), "object without a type")
	refuses(buffer.fromstring("\17\1\0\1"), "nil map key")
end)

--- lag machine score ------------------------------------------------------------------------------

local LagScore = rbxRequire("out/server/blocks/LagScore").LagScore
local lagList = { blocks = { tnt = { lagWeight = 5 }, tsliderdualplate = { lagWeight = 1 } } }
local function build(spec: { [string]: number }): { string }
	local ids = {}
	for id, n in spec do
		for _ = 1, n do
			table.insert(ids, id)
		end
	end
	return ids
end

test("LagScore is the heaviest weighted kind over the kinds present", function()
	local sliders = LagScore.of(build({ tsliderdualplate = 286, block = 2, anchorblock = 1 }), lagList)
	assertEq(sliders.score, 286 / 3, "sliders score")
	assertEq(sliders.kind, "tsliderdualplate", "sliders kind")
	assertEq(sliders.kinds, 3, "sliders kinds")
	local tnt = LagScore.of(build({ tnt = 99, block = 30, wedge = 10, x = 2 }), lagList)
	assertEq(tnt.score, 99 * 5 / 4, "tnt score")
end)

test("LagScore counts unweighted kinds for nothing, however many", function()
	assertEq(LagScore.of(build({ randomaccessmemory = 2000 }), lagList).score, 0, "one unweighted kind")
	assertEq(LagScore.of(build({ smalllamp = 1664, block = 100 }), lagList).score, 0, "two unweighted kinds")
	assertEq(LagScore.of({}, lagList).score, 0, "empty build")
end)

test("LagScore prefers a weighted kind over a more numerous unweighted one", function()
	local score = LagScore.of(build({ block = 470, tnt = 200, speaker = 49 }), lagList)
	assertEq(score.kind, "tnt", "kind")
	assertEq(score.score, 200 * 5 / 3, "score")
end)

--- Lock -------------------------------------------------------------------------------------------

-- the compiled Lock calls the global `task`, which Lune only offers as a library
local ltask = require("@lune/task")
task = task or ltask
local Lock = rbxRequire("out/engine/shared/fixes/Lock").Lock

test("Lock serves waiters in arrival order, even against a caller arriving as it is released", function()
	local lock = Lock.new()
	local order = {}
	ltask.spawn(function()
		lock:execute(function()
			table.insert(order, "A")
			ltask.wait(0.02)
		end)
		lock:execute(function()
			table.insert(order, "C")
		end)
	end)
	ltask.spawn(function()
		lock:execute(function()
			table.insert(order, "B")
		end)
	end)
	ltask.wait(0.2)
	assertEq(table.concat(order, ","), "A,B,C", "order")
end)

test("Lock skips a waiter cancelled while queued", function()
	local lock = Lock.new()
	local ran = {}
	ltask.spawn(function()
		lock:execute(function()
			ltask.wait(0.02)
		end)
	end)
	local cancelled = ltask.spawn(function()
		lock:execute(function()
			table.insert(ran, "B")
		end)
	end)
	ltask.spawn(function()
		lock:execute(function()
			table.insert(ran, "C")
		end)
	end)
	ltask.cancel(cancelled)
	ltask.wait(0.2)
	assertEq(table.concat(ran, ","), "C", "ran")
end)

test("Lock is free again once its holder has died without releasing it", function()
	local lock = Lock.new()
	local ran = {}
	local holder = ltask.spawn(function()
		lock:execute(function()
			ltask.wait(10)
		end)
	end)
	ltask.spawn(function()
		lock:execute(function()
			table.insert(ran, "queued")
		end)
	end)
	ltask.cancel(holder)
	ltask.spawn(function()
		lock:execute(function()
			table.insert(ran, "new")
		end)
	end)
	ltask.wait(0.2)
	assertEq(table.concat(ran, ","), "new,queued", "ran")
end)

-- the engine's limit, measured in Studio: a thread deferred past 80 deep is never resumed. Lune has no limit
test("Lock serves a queue longer than the engine's limit on nested defers", function()
	local depth = 0
	local engineTask = setmetatable({
		defer = function(thread)
			local nested = depth + 1
			if nested > 80 then return end
			ltask.defer(function()
				depth = nested
				coroutine.resume(thread)
				depth = 0
			end)
		end,
	}, { __index = ltask })

	local previous = task
	task = engineTask
	local lock = Lock.new()
	local order = {}
	for i = 1, 300 do
		ltask.spawn(function()
			lock:execute(function()
				if i == 1 then ltask.wait(0.02) end
				table.insert(order, i)
			end)
		end)
	end
	ltask.wait(0.5)
	task = previous

	assertEq(#order, 300, "served")
	for i, served in order do
		assertEq(served, i, "order")
	end
end)

--- courses --------------------------------------------------------------------------------------

local triggers = assets.parse("./game/Workspace/Triggers.rbxmx")[1]
local Workspace = _G.game:GetService("Workspace")
local findFirstChild = Workspace.FindFirstChild
Workspace.FindFirstChild = function(self, name)
	if name == "Triggers" then return triggers end
	return findFirstChild(self, name)
end

local getTriggerList = rbxRequire("out/shared/CourseTriggers").getTriggerList
local courseFolders = {}
for _, course in rbxRequire("out/shared/Courses").Courses do
	courseFolders[course.folder] = true
end

for folder in courseFolders do
	test(`{folder} course: the markers are numbered from 0 without gaps or repeats`, function()
		local group = triggers:FindFirstChild(folder)
		assertTrue(group, `Triggers.{folder}`)

		local numbers = {}
		for _, child in group:GetChildren() do
			local digits = string.match(child.Name, "^trigger(%d+)$")
			if not digits then
				assertTrue(string.match(child.Name, "^penalty%d+%.?%d*$"), `{child.Name} is a trigger<n> or penalty<n>`)
				continue
			end

			local number = tonumber(digits) :: number
			assertEq(numbers[number], nil, `another marker numbered {number}`)
			numbers[number] = child
		end

		local count = 0
		for _ in numbers do
			count += 1
		end
		for i = 0, count - 1 do
			assertTrue(numbers[i], `trigger{i} of {count}`)
		end
		assertTrue(count >= 2, `at least 2 markers, has {count}`)
		assertEq(#getTriggerList(folder), count, "markers the game reads")
	end)

	test(`{folder} course: every marker can be touched and stays in place`, function()
		for _, child in triggers:FindFirstChild(folder):GetChildren() do
			assertTrue(child:IsA("BasePart"), `{child.Name} is a part`)
			assertTrue(assets.prop(child, "CanTouch", true), `{child.Name}.CanTouch`)
			assertTrue(assets.prop(child, "Anchored", false), `{child.Name}.Anchored`)
			assertTrue(not assets.prop(child, "CanCollide", true), `{child.Name}.CanCollide is off`)
		end
	end)

	-- a run charges every marker it does not reach, so one moved off the course costs each run a penalty
	test(`{folder} course: no marker is far off the line between its neighbours`, function()
		local markers = getTriggerList(folder)
		assertTrue(markers, "markers")

		local function between(a, b)
			return (markers[a].CFrame.Position - markers[b].CFrame.Position).Magnitude
		end
		for i = 2, #markers do
			assertTrue(between(i - 1, i) > 1, `{markers[i].Name} is apart from {markers[i - 1].Name}`)
		end

		-- the sharpest corner on the map is a detour of 1.25; a marker moved across the map was 33
		for i = 2, #markers - 1 do
			local detour = (between(i - 1, i) + between(i, i + 1)) / between(i - 1, i + 1)
			assertTrue(
				detour < 3,
				string.format("%s is on the way, a detour of %.1f times", markers[i].Name, detour)
			)
		end

		-- the ends have one neighbour: the widest gap on the map is 5 times its course's median
		local gaps = {}
		for i = 2, #markers do
			table.insert(gaps, between(i - 1, i))
		end
		local first, last = gaps[1], gaps[#gaps]
		table.sort(gaps)
		local limit = gaps[math.ceil(#gaps / 2)] * 10
		assertTrue(first < limit, string.format("%s is %.0f studs from the next", markers[1].Name, first))
		assertTrue(last < limit, string.format("%s is %.0f studs from the one before", markers[#markers].Name, last))
	end)
end

--- formulas -------------------------------------------------------------------------------------

test("a formula cannot reach strings, tables or fields", function()
	local env = rbxRequire("out/shared/utils/FunctionEnvironment").FunctionEnvironment
	for _, formula in
		{
			"x ** 2",
			"i == 2",
			"Cylinder",
			'"Box"',
			"if i % 2 == 0 then Box else 'Cylinder'",
			"(i-1)%4+1",
			".5x + 2.5e-3 - -x",
			"sum(function(k) local y = k; return y * 2 end, 1, x)",
		}
	do
		assertEq(env.findForbidden(formula), nil, formula)
	end
	for _, formula in
		{
			"Cylinder:rep(1e9)",
			"(Cylinder).rep(Cylinder, 1e9)",
			"Cylinder.\nrep",
			"Cylinder.--\nrep(Cylinder, 9)",
			'"Box"["rep"]',
			"Cylinder[1]",
			'Cylinder.."a"',
			"x .. x",
			"`{x}{x}`",
			"{x}",
			"[[Box]]",
			'"\\u{48}"',
			"'\"Box\"'",
			"...",
		}
	do
		assertTrue(env.findForbidden(formula) ~= nil, formula)
	end
end)

test("a series that starts too high to count from is refused", function()
	local base = rbxRequire("out/shared/utils/FunctionEnvironment").FunctionEnvironment.baseEnv
	for _, from in { 2 ^ 53, -2 ^ 53, math.huge, -math.huge } do
		assertTrue(not pcall(base.sum, math.sin, from, from), "sum from " .. from)
		assertTrue(not pcall(base.prod, math.sin, from, from), "prod from " .. from)
	end
	assertEq(base.sum(math.abs, 1, 4), 10, "sum of 1 to 4")
end)

--- spawn positions ------------------------------------------------------------------------------

test("no two spawn positions share a name or Display", function()
	local spawns = assets.parse("./game/Workspace/SpawnPositions.rbxmx")[1]
	local getSpawnPositions = rbxRequire("out/shared/SpawnPositions").getSpawnPositions

	-- the game leaves a duplicate out
	local folder = nil
	Workspace.FindFirstChild = function()
		return folder
	end
	local fixed = #getSpawnPositions()
	folder = spawns
	local listed = {}
	for _, position in getSpawnPositions() do
		listed[position[1]] = (listed[position[1]] or 0) + 1
	end

	local parts = spawns:GetChildren()
	local total = 0
	for _ in listed do
		total += 1
	end
	assertEq(total, fixed + #parts, "spawn positions in the game")
end)

Workspace.FindFirstChild = findFirstChild

--- flight controller mapping --------------------------------------------------------------------

test("SurfaceMapper finds what each output does to a craft, whichever way round it is wired", function()
	local surfaces = rbxRequire("out/shared/SurfaceMapping")
	-- degrees per second squared per degree about pitch, roll and yaw: an elevator, a reversed aileron, a surface that
	-- does two jobs, a rudder and an output that turns nothing
	local effects = { { 40, 0, 25, 0, 0 }, { 0, -90, 60, 5, 0 }, { 0, 4, 0, 30, 0 } }
	local damping, stiffness = { 6, 9, 5 }, { 120, 0, 90 }

	local mapper = surfaces.SurfaceMapper.new(5)
	local rates, below, right = { 0, 0, 0 }, 1, 0
	local dt, substeps = 1 / 60, 20
	for step = 0, 90 do
		local time = step * dt
		local angles = { 0.3 * math.sin(3 * time), 0, 0.2, 0, 0 }
		for i = 1, 5 do
			local since = time - (i - 1) * 0.3
			if since >= 0 and since < 0.3 then
				angles[i] += if since < 0.15 then 2 else -2
			end
		end
		mapper:add({
			dt = dt,
			rates = table.clone(rates),
			windBelow = below,
			windRight = right,
			speed = 300,
			weight = 0,
			angles = angles,
		})
		for _ = 1, substeps do
			local h = dt / substeps
			local change = {}
			for axis = 1, 3 do
				change[axis] = 3 - damping[axis] * rates[axis]
				for i = 1, 5 do
					change[axis] += effects[axis][i] * angles[i]
				end
			end
			change[1] -= stiffness[1] * below
			change[3] += stiffness[3] * right
			below += (rates[1] - 1.2 * below) * h
			right -= rates[3] * h
			for axis = 1, 3 do
				rates[axis] += change[axis] * h
			end
		end
	end

	local map = mapper:solve()
	assertTrue(map and map.explained > 0.95, "the fit explains the turning")
	for axis = 1, 3 do
		for i = 1, 5 do
			local off = math.abs(map.effects[axis][i] - effects[axis][i])
			assertTrue(off < 8, `effect {i} about axis {axis}, off by {off}`)
		end
	end

	local wanted = surfaces.SurfaceMapping.anglesFor(map.effects, { 50, 100, 0 })
	for axis, target in { 50, 100, 0 } do
		local got = 0
		for i = 1, 5 do
			got += effects[axis][i] * wanted[i]
		end
		assertTrue(math.abs(got - target) < 20, `asked {target} about axis {axis}, got {got}`)
	end
end)

test("SurfaceMapping gives up on an axis nothing turns", function()
	local anglesFor = rbxRequire("out/shared/SurfaceMapping").SurfaceMapping.anglesFor
	-- two ailerons and an elevator, with only a trace of yaw between them
	local angles = anglesFor({ { 0, 0, 300 }, { 280, 280, 0 }, { 39, 35, 0 } }, { 0, 0, 50 })
	for i, angle in angles do
		assertTrue(math.abs(angle) < 2, `output {i} at {angle} degrees`)
	end
end)

--- build numbers --------------------------------------------------------------------------------

test("a build number finds its code however it is typed, and nothing else passes for one", function()
	local BuildNumbers = rbxRequire("out/server/database/BuildNumbers").BuildNumbers
	local InMemory = rbxRequire("out/engine/server/backend/InMemoryDatabaseBackend").InMemoryDatabaseBackend
	local numbers = BuildNumbers.new(InMemory.new())

	local number = numbers:add("the code")
	assertEq(#number, 8, "digits")
	local shown = BuildNumbers:format(number)
	for _, typed in { number, shown, ` {shown}\n`, (string.gsub(shown, " ", "-")) } do
		assertEq(numbers:find(BuildNumbers:parse(typed)), "the code", `typed as "{typed}"`)
	end
	for _, typed in { "", "1234567", "123456789", "1234 567a", "eyJ12345678" } do
		assertEq(BuildNumbers:parse(typed), nil, `"{typed}" as a number`)
	end

	numbers:remove(number)
	assertEq(numbers:find(number), nil, "a removed number")
end)

--- physics --------------------------------------------------------------------------------------

test("Mach 1 falls with the air's density as in the standard atmosphere, then stays", function()
	local Physics = rbxRequire("out/shared/Physics").Physics
	local ground = Physics.GetSpeedOfSoundOnHeight(0)
	local function share(height)
		return Physics.GetSpeedOfSoundOnHeight(height) / ground
	end
	assertEq(share(-5000), 1, "below the ground")
	-- 5.5 km has 0.569 of the density and 318.1 of the 340.3 m/s of sea level
	assertTrue(math.abs(share(60000 * (1 - 0.569)) - 318.1 / 340.3) < 0.002, "halfway")
	assertTrue(math.abs(share(60000 * (1 - 0.297)) - 295.1 / 340.3) < 0.002, "at 11 km")
	assertEq(share(60000), share(90000), "without air")
end)

--- place properties -----------------------------------------------------------------------------

test("game/Services/Workspace.rbxmx has the properties the game depends on", function()
	local workspace = roblox.deserializeModel(fs.readFile("game/Services/Workspace.rbxmx"))[1]
	local differences = workspaceProperties.differences(workspace)
	if #differences > 0 then error(table.concat(differences, "; "), 0) end
end)

report.detail(`{passed} passed, {report.failures} failed`)
report.finish(`{passed} headless unit tests pass`)
