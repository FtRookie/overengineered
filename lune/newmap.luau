--[[
  New Map Saver
  Saves the new map from its Studio window into newmap.rbxl and local/map (the layout of game/), both ignored by git.

    node scripts/studio-mcp.js studios       find the new map's window id
    lune run newmap <window id>

  The window is only read. Services keep game/Services' properties wherever the window's value cannot be read by
  script or set by Lune, so newmap.rbxl is a copy of the window's instances, not of every setting.
]]

local fs = require("@lune/fs")
local process = require("@lune/process")
local roblox = require("@lune/roblox")
local serde = require("@lune/serde")
local shared = require("./_shared")

local CONFIG = {
	OutputPath = "newmap.rbxl",
	OutputRoot = "local/map",
	StagingPath = "local/map/_pull",
}

local SERVICES = { "Workspace", "Players", "Lighting", "MaterialService", "StarterGui", "StarterPlayer", "SoundService", "TextChatService" }

-- every root lune/structure.json saves, as dotted paths in the window
local PULLS = {
	"Workspace.Assets",
	"Workspace.Map",
	"Workspace.Obstacles",
	"Workspace.Plots",
	"Workspace.Terrain",
	"Workspace.SpawnPositions",
	"Workspace.Triggers",
	"Workspace.Atmosphere",
	"Workspace.IslandMesh",
	"Workspace.IslandRail",
	"Workspace.Roads",
	"Workspace.TerrainDetail",
	"Lighting.Sky",
	"Lighting.SunRays",
	"Lighting.Atmosphere",
	"Lighting.Bloom",
	"Lighting.DepthOfField",
	"Lighting.ColorCorrection",
	"Lighting.Blur",
	"ReplicatedFirst.3D Atmosphere",
	"ReplicatedStorage.TerrainModels",
	"ReplicatedStorage.SpaceModels",
	"ReplicatedStorage.Modules",
	"StarterGui.BSOD",
	"StarterGui.Interface",
	"StarterGui.Popups",
	"StarterGui.RideTimer",
	"StarterGui.ScreenGui",
	"StarterGui.Sounds",
	"StarterGui.Tests",
	"StarterGui.Unscaled",
	"StarterPlayer.StarterPlayerScripts.PlayerModule",
	"TextChatService.ChatWindowConfiguration",
	"TextChatService.ChatInputBarConfiguration",
	"TextChatService.BubbleChatConfiguration",
	"TextChatService.ChannelTabsConfiguration",
}

local window = process.args[1]
if not window then
	print("usage: lune run newmap <window id>   (node scripts/studio-mcp.js studios lists them)")
	process.exit(1)
end

local function node(args: { string }): string
	local result = process.exec("node", args)
	if not result.ok then
		error(`node {table.concat(args, " ")} failed: {result.stderr ~= "" and result.stderr or result.stdout}`)
	end
	return result.stdout
end

-- the property names game/Services stores: only the service's own Properties block, the first in the file
local function serviceFile(name: string): string
	return fs.readFile(`game/Services/{name}.rbxmx`)
end
local function propertyNames(text: string): { string }
	local block = text:sub(text:find("<Properties>", 1, true), text:find("</Properties>", 1, true))
	local names = {}
	for prop in block:gmatch('<[%w]+ name="([%w_]+)"') do
		if prop ~= "Name" then table.insert(names, prop) end
	end
	return names
end

local READ_PROPERTIES = [[
local HttpService = game:GetService("HttpService")
local names = HttpService:JSONDecode(%s)
local function enc(v)
	local t = typeof(v)
	if t == "number" or t == "boolean" or t == "string" then return { t = t, v = v } end
	if t == "Vector3" then return { t = t, v = { v.X, v.Y, v.Z } } end
	if t == "Vector2" then return { t = t, v = { v.X, v.Y } } end
	if t == "Color3" then return { t = t, v = { v.R, v.G, v.B } } end
	if t == "EnumItem" then return { t = t, e = tostring(v.EnumType), v = v.Name } end
	if t == "CFrame" then return { t = t, v = { v:GetComponents() } } end
	if t == "UDim2" then return { t = t, v = { v.X.Scale, v.X.Offset, v.Y.Scale, v.Y.Offset } } end
	if t == "NumberRange" then return { t = t, v = { v.Min, v.Max } } end
	return nil
end
local out = {}
for service, list in names do
	local svc = game:GetService(service)
	local props = {}
	for _, name in list do
		local ok, v = pcall(function() return svc[name] end)
		if ok then props[name] = enc(v) end
	end
	out[service] = props
end
return HttpService:JSONEncode(out)
]]

local function decode(e): any
	local v = e.v
	if e.t == "number" or e.t == "boolean" or e.t == "string" then return v end
	if e.t == "Vector3" then return roblox.Vector3.new(v[1], v[2], v[3]) end
	if e.t == "Vector2" then return roblox.Vector2.new(v[1], v[2]) end
	if e.t == "Color3" then return roblox.Color3.new(v[1], v[2], v[3]) end
	if e.t == "EnumItem" then return (roblox.Enum :: any)[e.e][v] end
	if e.t == "CFrame" then return roblox.CFrame.new(table.unpack(v)) end
	if e.t == "UDim2" then return roblox.UDim2.new(v[1], v[2], v[3], v[4]) end
	if e.t == "NumberRange" then return roblox.NumberRange.new(v[1], v[2]) end
	return nil
end

-- 1. the window's instances and service properties
if fs.isDir(CONFIG.StagingPath) then fs.removeDir(CONFIG.StagingPath) end
fs.writeDir(CONFIG.StagingPath)
local missing = {}
for _, path in PULLS do
	print(`pulling {path}`)
	local ok, err = pcall(node, { "scripts/studio-mcp.js", "pull", window, path, `{CONFIG.StagingPath}/{path}.rbxm` })
	if not ok then
		if not tostring(err):find(`no {path}`, 1, true) then error(err) end
		missing[path] = true
		shared.log(`{shared.colors.YELLOW}{path} is not in the window, skipped`)
	end
end

local names = {}
for _, service in SERVICES do
	names[service] = propertyNames(serviceFile(service))
end
local code = READ_PROPERTIES:format(`[==[{serde.encode("json", names)}]==]`)
local text = node({ "scripts/studio-mcp.js", "tool", "execute_luau", serde.encode("json", { code = code, datamodel_type = "Edit" }), window })
local values = serde.decode("json", text:sub((text:find("{", 1, true))))

-- 2. newmap.rbxl: game/Services' properties, the window's values over them, then the pulled instances
local dm = roblox.Instance.new("DataModel")
local copied, overlaid, skipped = 0, 0, {}
for _, name in SERVICES do
	local svc = dm:GetService(name)
	local fileText = serviceFile(name)
	local base = roblox.deserializeModel(fileText)[1]
	for _, prop in propertyNames(fileText) do
		if pcall(function() (svc :: any)[prop] = (base :: any)[prop] end) then
			copied += 1
		else
			table.insert(skipped, `{name}.{prop}`)
		end
	end
	for _, child in base:GetChildren() do child.Parent = svc end

	for prop, e in values[name] or {} do
		local ok, v = pcall(decode, e)
		if ok and v ~= nil and pcall(function() (svc :: any)[prop] = v end) then
			overlaid += 1
		else
			table.insert(skipped, `{name}.{prop} (window value)`)
		end
	end
end

for _, path in PULLS do
	if missing[path] then continue end
	local parts = string.split(path, ".")
	local parent: any = dm:GetService(parts[1])
	for i = 2, #parts - 1 do
		local nextParent = parent:FindFirstChild(parts[i])
		if not nextParent then
			nextParent = roblox.Instance.new(parts[i])
			nextParent.Parent = parent
		end
		parent = nextParent
	end
	local existing = parent:FindFirstChild(parts[#parts])
	if existing then existing:Destroy() end
	for _, instance in roblox.deserializeModel(fs.readFile(`{CONFIG.StagingPath}/{path}.rbxm`)) do
		instance.Parent = parent
	end
end
fs.removeDir(CONFIG.StagingPath)

fs.writeFile(CONFIG.OutputPath, roblox.serializePlace(dm))
shared.log(`{shared.colors.LIME}{CONFIG.OutputPath}: {copied} properties from game/Services, {overlaid} from the window, {#skipped} not settable`)
if #skipped > 0 then print("  " .. table.concat(skipped, ", ")) end

-- 3. local/map, split by lune/structure.json as savechanges splits place.rbxl into game/
local split = process.exec("lune", { "run", "lune/savechanges", CONFIG.OutputPath, CONFIG.OutputRoot })
local lines = string.split(split.stdout, "\n")
for i = math.max(1, #lines - 4), #lines do print(lines[i]) end
-- savechanges exits with 0 after an error it caught itself
if not split.ok or split.stdout:find("Extraction failed", 1, true) then process.exit(1) end
