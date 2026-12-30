--[[
	The Workspace properties the game depends on. Several cannot be read or set by a script, so nothing in the game
	notices one that was changed in Studio by accident. The unit tests hold game/Services/Workspace.rbxmx to these, and
	`npm run checkplace` holds place.rbxl to them. To change one on purpose, change it here too.
]]

local roblox = require("@lune/roblox")
local rbxRequire = require("../node_modules/@rbxts/lunit/scripts/lune-shim")

local Enum = roblox.Enum
local Vector3 = roblox.Vector3
local GameEnvironment = rbxRequire("out/shared/data/GameEnvironment").GameEnvironment

local expected: { [string]: any } = {
	-- simplified wings run on RunService:BindToSimulation, which needs it
	UseFixedSimulation = Enum.RolloutState.Enabled,
	PhysicsSteppingMethod = Enum.PhysicsSteppingMethod.Adaptive,
	-- realistic aerodynamics
	FluidForces = Enum.FluidForces.Experimental,
	AutoSimulate = true,
	SimulationRate = 1,
	Gravity = GameEnvironment.EarthGravity,
	GravityDirection = Vector3.new(0, -1, 0),
	GlobalWind = Vector3.zero,

	AuthorityMode = Enum.AuthorityMode.Automatic,
	SignalBehavior = Enum.SignalBehavior.AncestryDeferred,
	StreamingEnabled = false,

	FallHeightEnabled = true,
	-- a radar's area reaching 2048 studs down has its middle 1024 below the block, and is deleted under this
	FallenPartsDestroyHeight = -20000,
	TouchesUseCollisionGroups = true,
	TouchEventsUseCollisionGroups = Enum.RolloutState.Enabled,
	RejectCharacterDeletions = Enum.RejectCharacterDeletions.Enabled,
	PlayerCharacterDestroyBehavior = Enum.PlayerCharacterDestroyBehavior.Enabled,
	AllowThirdPartySales = false,
}

local workspaceProperties = {}

--- One line for each property of `workspace` that is not what the game needs, and how many were compared
function workspaceProperties.differences(workspace: any): ({ string }, number)
	local found, compared = {}, 0
	for name, want in expected do
		compared += 1
		local ok, got = pcall(function()
			return workspace[name]
		end)
		if not ok then
			table.insert(found, `Workspace.{name} cannot be read, expected {tostring(want)}`)
		elseif got ~= want then
			table.insert(found, `Workspace.{name} is {tostring(got)}, expected {tostring(want)}`)
		end
	end
	table.sort(found)
	return found, compared
end

return workspaceProperties
