type TipEntry = { readonly name: string; readonly tips: readonly string[] };

/**
 * Shown in the help's Tips article, a page per group, and posted to chat. `{key:action}` becomes the player's current
 * binding, in the help as a key block and in chat as bold text.
 */
export const tipGroups = [
	{
		name: "Building",
		tips: [
			"Hold a block in the block menu to see its demo, if it has one.",
			"Building tool: point at a block and press {key:build_pick} or the middle mouse button to pick that block and material.",
			"Hold {key:build_grid_hold_off} while building to place a block off the grid.",
			"{key:build_rotateX}, {key:build_rotateY} and {key:build_rotateZ} turn a block before you place it.",
			"When selecting, hold {key:selection_assembly} to grab everything welded to a block, or {key:selection_machine} for the whole machine.",
			"Hold {key:selection_box} while selecting to drag a box around blocks.",
			"Editing tool: {key:edit_move} moves, {key:edit_rotate} rotates, {key:edit_scale} scales, and {key:edit_mirrorY} and {key:edit_mirrorZ} mirror.",
			"Editing tool: {key:edit_copy} copies and {key:edit_paste} pastes.",
			"Painting tool: point at a block and press {key:paint_pick} to copy its color and material.",
			"Touching blocks weld together. To cut or fix a weld, use the Welding tool and drag from one block's marker to the other.",
			"Welding tool: click a block's marker to cut or fix all its welds at once.",
			"The Grid button at the top right sets how far blocks move and turn each step.",
			"Hold {key:edit_scale_sameSize} while scaling to scale all sides evenly.",
		],
	},
	{
		name: "Getting started",
		tips: [
			"New here? In build mode, open Settings, Tutorial to learn to build a plane or car.",
			"Stuck? The Help button (?) at the top explains the tools and many blocks.",
		],
	},
	{
		name: "Blocks",
		tips: [
			"Metal paint makes some blocks much tougher, but also much heavier.",
			"Some materials are harder to set on fire. Some glow when hot.",
			"A Multiplexer switches between two values.",
			"A Fallback gives a value you choose until its input has one.",
			"Radios send values without wires, even to other players' builds.",
			"A Disconnector or Propellants can drop stages or a payload.",
			"Wings stall past 20° with Realistic aerodynamics, or 45° with Simplified.",
			"An Extinguisher Bomb can put out fires.",
			"One Lua Circuit can replace many logic blocks. Join the community server and verify to unlock it.",
		],
	},
	{
		name: "Logic",
		tips: [
			"An input with no wire uses the value you set with the Configuring tool.",
			"Configuring tool: {key:config_copy} copies settings, {key:config_paste} pastes them, and {key:config_reset} resets them.",
			"Hold {key:wire_hideConnected} while wiring to hide markers that are already connected.",
			"Hold {key:weld_hideWires} while welding to hide the weld lines.",
			"Many blocks have a help page. Press Discover in Help to open a random one.",
			"Make wire markers and wires bigger, thicker or see-through in Settings, Interface.",
			"Want two keys to control one thing? Wire both into an OR Gate, then wire the OR Gate to the input.",
			"A Memory Cell stores one value.",
		],
	},
	{
		name: "Saving and sharing",
		tips: [
			"Turn on Automatic slot loading in Settings, General to get your last build back when you join.",
			"Export a slot as a code so a friend can import your build.",
			"Forgot to save? Your plot goes to the Autosave slot every 5 minutes, and to Last exit when you leave.",
			"Entering ride mode saves your build to the Last run slot.",
		],
	},
	{
		name: "Performance",
		tips: [
			"Laggy? Turn off Others shadows and Others effects in Settings, Graphics.",
			"Lower Load distance in Settings, Environment to load less terrain on slow devices.",
		],
	},
	{
		name: "The world",
		tips: [
			"{key:freecam} opens the free camera. {key:freecam_cinematic} opens cinematic mode.",
			"A day lasts 20 minutes for everyone. Set your own time of day in Settings, Environment.",
			"Turn off impact physics in Settings, Physics.",
			"Air density in Settings, Physics changes how things fly and float. At 0, there is no air.",
		],
	},
	{
		name: "Other players",
		tips: [
			"PvP only works when both players turn it on in Settings, General.",
			"Hide sounds, particles and other effects from other players' blocks in Settings, General.",
			"Blacklisted players can't enter your plot or hurt you. Isolation mode in Settings, Blacklist blocks everyone.",
		],
	},
	{
		name: "Interface",
		tips: [
			"Change any key in Settings, Keybinds. On a phone, use Arrange buttons there to move on-screen buttons.",
			"Reset Window Properties in Settings, Interface puts windows back where they started.",
			"Some achievements are hidden until you earn them.",
			"Turn these tips off in Settings, Interface.",
			"These tips can be read in the Help menu next to the Settings button",
		],
	},
] as const satisfies readonly TipEntry[];
