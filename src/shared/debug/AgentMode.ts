import { RunService, Workspace } from "@rbxts/services";

// both stamped with `os.time()` on the edit copy of `Workspace` by `scripts/studio-mcp.js play` just before a playtest,
// which Studio copies into it, and removed from the edit copy by `stop`. `lune/structure.json` strips them from Workspace on
// save, so they never reach `game/`
export const AgentSessionAttribute = "AgentSession";
/** Only by `play --placeholder`. The server writes "active" over the stamp once its saves are placeholders */
export const PlaceholderSavesAttribute = "PlaceholderSaves";

// the edit copy cannot be reached during play, so a stamp is only removed at stop; one left behind by a tool that died
// goes stale on its own instead of turning the owner's next session into the agent's
const stampFreshSeconds = 120;

// a client reads the stamp off the replicated Workspace, which is only whole once the game has loaded
if (RunService.IsStudio() && RunService.IsClient() && !game.IsLoaded()) game.Loaded.Wait();

const isStamped = (attribute: string): boolean => {
	const stamp = Workspace.GetAttribute(attribute);
	return typeIs(stamp, "number") && math.abs(os.time() - stamp) <= stampFreshSeconds;
};

/** Any Studio session, never a live server: `AgentCommands` and `AgentClientCommands` are registered */
export const AgentMode = RunService.IsStudio();

/**
 * A Studio playtest started by the agent's tooling: only then do the commands record remote traffic, server stats and
 * output, which would otherwise run in every development session
 */
export const AgentRecording = AgentMode && isStamped(AgentSessionAttribute);

/** A playtest on placeholder saves: no real save is loaded or written */
export const PlaceholderSession = AgentMode && isStamped(PlaceholderSavesAttribute);
