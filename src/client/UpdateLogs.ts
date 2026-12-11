import { ContentProvider } from "@rbxts/services";

/** How a log stands out in the list. Halo: a pulsing yellow glow around it. HotStuff: a background running from cold purple to white-hot */
export type UpdateLogEffect = "Halo" | "HotStuff";

type PreProcess = {
	readonly Header: string;
	readonly Icon?: string;
	readonly Effect?: UpdateLogEffect;
	readonly Date: string;
	readonly Content: string;
};
export type UpdateLog = {
	readonly Header: string;
	readonly Icon?: string;
	readonly Effect?: UpdateLogEffect;
	readonly Date: string;
	readonly Content: readonly string[];
};

const logs: PreProcess[] = [
	// Remember to uncomment PVP toggle before pushing this update
	// {
	// 	Header: "<b>Si vis pacem, Para bellum.</b>",
	// 	Icon: "72678352495549",
	// 	Date: "2026-12-25",
	// 	Content: `
	// 	- Added PvP toggle
	// 	- Added Cannons [ammo, loader, base, barrel]
	// 	- Added Machine guns [ammo, loader, barrel, muzzle, armored barrel]
	// 	- Added Laser (weapon) [emitter, lens]
	// 	- Added Plasma [breech, barrel, muzzles, upgrader]
	// 	- Bullets and shells bounce off when they hit at a shallow angle
	// 	`,
	// },
	{
		Header: "Group Project",
		Date: "2026-12-10",
		Effect: "Halo",
		Content: `
			- Winter is here: snow now covers the terrain, trees and grass, and light snow falls around you
			- ^^^^ Turn it off with Snow in Settings, Environment
			- ^^^^ Snowfall, right below it, sets how much snow falls
			- ^^^^ A light white fog comes in while snow is falling
			- Added Block Groups: give a set of blocks a name, then open the group to fade out everything else
			- ^^^^ While a group is open, tools only work on its blocks, and blocks you place join it
			- ^^^^ Group fade in Settings, Interface sets how see-through the other blocks are
			- ^^^^ The eye button goes through three steps: other blocks faded, other blocks hidden, then closed
			- Added Glider Parachute: opens a wing you can steer, gliding your build forward
			- ^^^^ Unlocked by the achievement Fallen Star
			- ^^^^ Its wing now unfolds out of a backpack, and can be coloured with Canopy Color or Canopy Image
			- ^^^^ Canopy Size sets how wide the wing is; a larger wing lifts more
			- ^^^^ It now flies like a real wing, banks into its turns, and keeps your build hanging upright beneath it
			- ^^^^ Added Dive, W by default, to fly faster; Brake is gentler
			- ^^^^ It settles into a steady glide, 5 studs forward for every stud it drops; flying faster than that makes it climb
			- ^^^^ Renamed to Paraglider
			- Added Player Detector: gives the offset and username of the closest player within range, ignoring blacklisted players
			- Added Straight, T and Cross Gearboxes: pass rotation straight through, or split it three or four ways
			- ^^^^ Corner Gearbox has a new model, with its discs inside the block
			- Added Flex Tube: a fabric tube that folds up as its two ends come together
			- ^^^^ Where a device cannot reshape it, it now still bends between its ends instead of staying straight
			- Added Rigid Tube: a ribbed tube that keeps its shape
			- Added Random String: random text from hexadecimal, Base64, letters, digits, or your own list of words
			- Added Cooldown: while its input is on, it stays on for a set time, then turns off for one tick and repeats
			- Added IMPLY, NIMPLY and JK Latch blocks
			- Added Between: true when a number is between Min and Max; Allow Equal decides whether Min and Max themselves count
			- Added Drag to the Edit tool: your selection follows the cursor and rests on whatever is under it
			- Added Infinite Torque to Turn Table Motors and Servos
			- Custom Display can now draw one pixel at a time
			- ^^^^ Custom Display, Display and Display16 now share one limit
			- AESA Radar has a new model
			- ^^^^ It is now limited to 8
			- Buttons can now be pressed through other parts
			- Added Affect Player to the Attractor: it pulls your character like gravity
			- Lua Circuit is now limited by time instead of steps: Lua Circuit timeout in Settings, Graphics sets how long its code can run in one tick, 1 second by default
			- ^^^^ Added parallel: Lua Circuit code can split long calculations across your CPU cores, see its help page
			- Added Player nametags in Settings, Interface: hide the names above other players
			- ^^^^ Set a key for it in Settings, Keybinds
			- Every tool and button can now have a key in Settings, Keybinds: equip a tool directly, Save, Run, Stop, Settings, select all, paint everything, weld all and more
			- ^^^^ They start without a key, so nothing changes until you set one
			- ^^^^ Keys for placing blocks and polygon points, which only worked on a controller, now work from the keyboard too
			- ^^^^ Camera keys: Zoom while held, Field of View up and down, and toggles for Improved, Strict Follow and Player Centered
			- ^^^^ Zoom Field of View in Settings, Camera sets how far Zoom zooms in
			- ^^^^ A key combination can have up to 4 keys
			- ^^^^ More keys: FPS counter, UI Scale up and down, Local shadows, Mute, Automatic time, time forward and back, Fog, and Load distance up and down
			- ^^^^ Keys to show each Telemetry readout and to switch each unit, like km/h to MPH
			- ^^^^ Keys to pause, step and visualize logic in ride mode, to turn each mirror plane on and off, and to open Graphs
			- ^^^^ Hide interface can be rebound; it is still Shift + G
			- ^^^^ P pauses and resumes a Ponder
			- Added Mute in Settings, Sounds: silences every sound and the music without changing your volumes
			- Block Groups have their own Group tool on the hotbar: select blocks with it, then name the group in its window
			- ^^^^ An open group stays open when you switch to another tool
			- Custom Display pixels are now sharp instead of blurred into each other
			- Added Measure from camera to Beacons in Settings, Interface
			- Added Public lasers in Settings, General: Off, Simple or Full
			- Added help pages for every tool in the Help menu (F1)
			- Added About the game to the Help menu (F1): where the game came from
			- Improved many block help pages, and pages now link to the blocks they mention
			- ^^^^ The Lua Circuit page now has example code, coloured like the code editor, that you can copy
			- Help page text no longer stretches across wide windows, so lines are easier to read
			- Your save slots now keep the order you put them in
			- Polygon tool points can now be as small as 0.01
			- Spotlight reaches twice as far: a Range of 100 now lights up to 120 studs
			- Military Wheels and Tires are now unlocked by the achievement Cartographer
			- Aircraft Wheels and Tires are now unlocked by the achievement Flight School Graduate
			- A very loud Speaker sound is now blocked for 5 minutes for the player who played it
			- Nights are darker
			- Jet engines in builds saved before wings could block their exhaust now keep their full thrust
			- Fallbacks in builds saved before May 2026 keep their last value again when Value goes missing
			- ^^^^ To do this in any Fallback, leave Fallback value unset
			- Fixed logic debug labels breaking on very long text
			- ^^^^ Text values in debug labels now show < and > as written
			- Fixed Screen breaking on very long text: it now shows the first 20000 characters
			- Fixed old long blocks, like 1x2 cylinders, not welding to everything they used to
			- Fixed the Enabled switch on wings not stopping their lift
			- Fixed Impulse Extender pulses ending a tick early
			- Fixed Speedometer's Angular Velocity being wrong in some units
			- Fixed Demultiplexer, Shift Register, Byte Rotate and Number to Byte giving wrong results for some values
			- Fixed getting out of a seat in build mode dragging the seat with you
			- Fixed removed keybinds coming back the next time you joined
			- Fixed an error when deleting a row from a color or number list in block settings while editing another row
			- Fixed machines not starting when a Particle Creator, Tracer or RCS Engine setting list had more than one row
			- Fixed errors when pressing Undo or Redo again before the last one had finished
			- Fixed the Config tool keeping blocks selected after Undo removed them
			- Fixed selecting more than 8000 blocks at once
			- Lua Circuit code over the size limit can no longer be saved, and pasting over 20000 characters is undone instead of breaking the editor
			- Fixed the tutorial plane's controls breaking when pressed
			- Fixed Aero Debug breaking when a wing or seat was destroyed
			- Fixed errors when a Knob or Thumb was being dragged as the machine stopped
			- Fixed errors when a window with a slider closed while you dragged it
			- Fixed errors when blocks being scaled were removed mid-drag
			- A block now burns when a Lua Circuit sends it a value of a type its input does not take, instead of breaking
			- An Undo or Redo that fails can now be pressed again
			- Fixed Handle settings with a decimal Torque not reaching the server
			- Fixed choices in Settings breaking after opening the same page many times
			- Machines in ride mode send less network data, most of all with parachutes, paragliders and Beacons
			- A Beacon that breaks while its light is on now goes dark
			- Photocell now sees the light from Lamps and Spotlights shining on what it looks at
		`,
	},
	{
		Header: "The Thinker",
		Date: "2026-12-08",
		Content: `
			- Added Photocell: outputs the color in front of it
			- ^^^^ Shaded by distance, time of day and the sun's angle
			- Added GUI Text Box: outputs the text you type into it
			- Added a suspension car tutorial in the Help menu (F1)
			- The quadcopter tutorial now teaches mirroring
			- Added the achievement Booksmart: finish every tutorial
			- Added Ponders for more blocks, like Beacon, Parachute, RAM and Thermal Seeker
			- Added an Update Logs button in ride mode
			- Added a warning when your speaker plays a very loud sound
			- ^^^^ Turn it off with Loud Sound Warning in Settings, Sounds
			- Flight Controller's Throttle now sets a speed to hold, as a share of its new Top Speed
			- ^^^^ It turns more smoothly, and lowering the throttle no longer stalls the plane
			- AESA Radar's Directions now use the same axes as its Offsets, so (0, 1, 0) aims out of its face
			- ^^^^ Existing builds are converted and keep aiming as before
			- Photocell now sees through glass, shows shadows, and sees Neon at full brightness
			- ^^^^ It fades into the fog instead of fading over its Max Distance
			- ^^^^ Turn on Reflections to also see what shiny surfaces reflect
			- Synthesizers pause while laying more than 50 cubic studs a second on surfaces, or 10 in the air
			- Synthesizers give off heat while extruding, and Turntable Motors and Servos while turning
			- Fixed Extinguisher Bomb smoke sometimes never stopping
			- Fixed parachutes causing lag when their pack is destroyed while open
			- Fixed Control Surfaces connecting to blocks they don't touch
			- Fixed the logic visualizer breaking on some color settings
		`,
	},
	{
		Header: "Flaps Down",
		Date: "2026-12-08",
		Content: `
			- Added Control Surface: a wing surface that turns on a hinge, like a servo
			- ^^^^ Its angle only changes lift with Simplified aerodynamics
			- Added Repeater: sends a set number of pulses each time its input turns true
			- Added a quadcopter tutorial in the Help menu (F1)
			- Flight Controller now helps you take off, throttles up in a stall, and only steers while you're seated
			- ^^^^ Fixed it losing control when banking past 90°
			- Added Paint placed blocks in Settings: turn it off to place blocks in their own colors
			- The Lua editor now shows each error on its line
			- Added Thumb Inside Track to the GUI Slider
			- Flat Seat and Control Surface arrows now hide in ride mode
			- Fixed Propellant Charges not launching off anchored blocks
			- Fixed Number to Byte and Byte Arithmetic Shift Right giving wrong results for some values
			- Fixed Proximity Scanners briefly dropping Receivers
			- Fixed tutorial steps overlapping
			- Less lag and memory use across logic blocks, the Edit tool, sounds and the server
		`,
	},
	{
		Header: "Hot Stuff",
		Effect: "HotStuff",
		Date: "2026-12-07",
		Content: `
			- Added Thermal Camera: a camera that makes hot things stand out from a grey world
			- ^^^^ Color it with Tint and Hot Color, or turn on Heat Colored
			- Added Thermal Seeker: finds the hottest thing in front of it
			- ^^^^ Rocket and jet engines, fire, players, and turning motors and servos give off heat; engines more at higher throttle
			- Added IR Spotlight: a light only heat sensors can see
			- ^^^^ Switch it on and off quickly to throw off Thermal Seekers, and blind Thermal Cameras it points at
			- Added snapping to the middle of faces and edges in the Polygon tool, and to the lines through the middle of a face
			- Added the Shaft to the Polygon tool's line blocks
			- Added tips: one shows up in chat every 5 minutes, and all of them are in the Help menu under Tips
			- ^^^^ Turn them off with Tips in chat in Settings, Interface
			- Added Synthesizer: leaves a line behind it as it moves, like a 3D printer
			- ^^^^ Only you can see the line
			- ^^^^ Unlocked by a hidden achievement
			- Added Parachute: opens a canopy that slows your build down, press again to cut it away
			- ^^^^ Unlocked by the achievement Fallen Star: fall from space to the ground
			- ^^^^ Turn off Public parachutes in Settings to hide other players' parachutes
			- Added a sound editor to the Speaker: set the volume, speed and the part of the sound that plays
			- ^^^^ Search the Creator Store for sounds by name
			- Added a text size switch to the code editor, for touch screens
			- The Edit tool now moves mirrored copies along with your edit, and puts them back if you cancel
			- RAM now burns on an address that isn't a whole number, like any other invalid address
			- Fixed other players seeing rocket engine flames at full length at any throttle
			- Fixed jet engine start and shut-down sounds playing at the wrong volume
		`,
	},
	{
		Header: "Help Wanted",
		Date: "2026-12-04",
		Content: `
			- Added help pages for 173 blocks in the Help menu (F1 or /info)
			- ^^^^ Each page has a picture of the block, and some show it in use, like lit lamps or a laser bouncing off mirrors
			- ^^^^ Blocks that work the same share one page, like Lamps and TNT
			- Added /verify in chat: gives you a command to link your Roblox account in our Community Server
			- Added Weld tool colors in Settings, for welded and unwelded wires
			- Less lag from rocket engines
			- Added Drag and Follow to the Handle's Drag Mode, now the default
			- ^^^^ What you grab stays in front of you as you walk and turn
			- Fixed explosives released by a Disconnector or Propellant Charge sometimes not damaging other players or their builds
			- Fixed clicking the knob of a toggle switch doing nothing
			- Fixed the Polygon tool's Precision Mode removing a point when a shape can't be placed
		`,
	},
	{
		Header: "OE 4 DummiEZ",
		Date: "2026-12-04",
		Content: `
			- Added Legacy versions of the Gyroscope's Follow Angle, Follow Camera and Follow Cursor
			- ^^^^ Gyroscopes in saved builds use them, so they keep working as they did
			- Added Player Feedback, rate the game and tell us what you think
			- ^^^^ Asked once per update, after you've played for 10 minutes
			- Added Bug Report in Settings
			- Added Report a Player in the Blacklist tab of Settings
			- Added Flight Controller, one block that flies your plane
			- ^^^^ It steers to wherever you point the camera; W and S set the throttle, A and D set yaw
			- ^^^^ Wire it to your engines and to servos on your wings
			- Added PWM Controller: switches between a high and a low value on a timer
			- ^^^^ Similar to CLK, but numerical
			- Added Sorted Queue: like Queue, but values come out smallest or largest first
			- ^^^^ Sorts numbers, text, and vectors by magnitude
			- Certain block weld regions now scale incrementally
			- ^^^^ Block maintains a consistent border instead of growing as the block gets larger
			- ^^^^ Blocks in your saved builds keep the welds they had
			- Fixed importing Reference codes
			- Importing an incomplete code now tells you to copy it again
			- Tapping or clicking an export code selects all of it
			- Fixed TNT with its blast radius or pressure wired to logic
			- Fixed some chat messages showing up blank
		`,
	},
	{
		Header: "Sharing Is Caring",
		Date: "2026-12-01",
		Icon: "91270053911856",
		Effect: "Halo",
		Content: `
			- Added Save Import/Export, by ek
			- ^^^^ Share a slot or your current build as a signed code
			- ^^^^ Make it public or only for players you list, and block anyone you want
			- ^^^^ Codes can expire after 5 minutes, 1 hour, 1 day, 7 days, 30 days, or never
			- ^^^^ Static codes keep the build as it was, Reference codes follow the slot and stop working once resaved
			- ^^^^ Codes are signed by the server, so you cannot edit them
			- Import & Load at the end of the slot list loads an export onto your plot
			- ^^^^ Unknown blocks are skipped, and builds that don't fit are moved onto your plot
			- ^^^^ Shows a loading screen and clears undo history
			- Various improvements to build saving
			- ^^^^ Saving and riding are blocked until a build has finished loading
			- Added Corner Gearbox: turns rotation by 90 degrees
			- Fixed Gyroscope Disable X Y Z
			- Fixed joints of scaled and rotated blocks being in the wrong place
			- Fixed blocks placed with the Polygon tool not updating right away
			- Text and Button blocks no longer accept a sound as their text
			- Popups can be used with a controller
			- Fixed other players' effects sometimes coming back after turning off a Public setting
			- Fixed getting kicked when a laser is destroyed while in rode mode
			- Fixed sprint getting stuck after changing a setting while holding Shift
			- Fixed Back Mount sometimes not being worn when you ride
			- Fixed the hotbar order breaking when switching modes while rearranging it
			- Ponders show block settings from the first step
			- Help button is now available in ride mode
			- Tutorial for new players is skipped entirely for now
			- Highlighted special update logs
		`,
	},
	{
		Header: "Blast Radius",
		Date: "2026-11-26",
		Content: `
			- Impact TNT triggers on hard hits from any side, including spin
			- ^^^^ Light scrapes no longer set it off
			- Explosions appear where the TNT blew up
			- Blocks shield what's behind them from explosions
			- ^^^^ Bigger or denser TNT breaks through more layers
			- Destroyed blocks are thrown by the blast
			- Added Shaped Charge: blasts in a cone out of its top face
			- ^^^^ Wider charges spray wider, taller ones focus
			- Added rare asteroid fields in space, above 30k altitude
			- Favorite blocks with the star next to their name
			- Ping shown next to FPS
			- ^^^^ Ping Sensor now outputs your real ping, half of what it read before
			- Key Sensor lights up while pressed, with Logic Effects on
			- Mirror works with Edit, Delete and Undo
			- Mobile button layout is kept in Autosave, Last exit and Last run
			- Fixed undoing a collision toggle disabling collisions for all selected blocks
			- Fixed a blue band over Earth's edge at high altitude
		`,
	},
	{
		Header: "Graphical Revolution",
		Date: "2026-11-23",
		Content: `
			- Added new GUI blocks
			- ^^^^ GUI Switch: an on/off toggle switch; color @0 = off, @1 = on
			- ^^^^ GUI Bar: fills up based on Value between Min and Max
			- ^^^^ GUI Slider: outputs a number based on position
			- ^^^^ GUI Joystick: outputs X, Y, Angle
			- ^^^^ GUI Panel: a plain frame
			- ^^^^ GUI Line: draws lines/spline between two or more points
			- ^^^^ All GUI blocks now have adjustable Rounding (0-0.5)
			- Some settings take several values, press + to add more: random ranges, or changes over a particle's lifetime
			- Particle Creator preview, with animated flipbooks
			- Added Ponders for select blocks (WIP): hold a block in the block menu to see it in action
			- Added Spawn block: sets where you spawn when you ride, picked by Weight, optionally in your Vehicle Seat
			- Added a Help menu: press Help in the top bar, F1, or type /info
			- Aero Debug in ride: per-wing lift on Simple, or total lift, drag and center of pressure on Realistic
			- Rearrange the hotbar: hold a tool and drag it; reset it in Interface settings
			- More keys can be rebound, including tool slots, undo/redo and every tool's controller buttons
			- Fog customizations in Environment tab
			- Customization settings for the Edit and Polygon tools' handles, points and preview
			- Polygon tool can now use Suspension, Universal Joint and Ball Joint
			- Weld all and Unweld all buttons for Weld tool
			- Ride telemetry readouts can be turned off in Interface settings
			- Radio Receiver/Transmitter is now limited to 200 in total
		`,
	},
	{
		Header: "Shapeshifting",
		Date: "2026-11-14",
		Content: `
			- Triangle tool is now Polygon tool: it builds Triangles, Lines and Polygons, picked from the new shape row
			- ^^^^ Click the first point again to finish with what you've drawn
			- Polygon tool has its own block menu: Wedge, Wing, Block, Cylinder, Hollow Cylinder, Scalable Trusses, Rope, Baseless Rope and Chain
			- ^^^^ Ropes stretch across the line (up to 50 studs) with their length set to match, chains are laid link by link
			- Press R (D-pad Up, or the Rotate button on mobile) to cycle through the ways a shape can be built
			- ^^^^ On controller, D-pad Down now cycles the alignment
			- Points snap to the corners of blocks
			- Rectangles and right-angled shapes are built from fewer parts
			- Fixed the Polygon tool not warning when a shape would stick out of your plot
			- Fixed picking a block with a controller clearing your Polygon tool points
			- Lua Circuit now includes BrickColor, Random, Ray, vector and os
			- ^^^^ rawget, rawset, rawequal and rawlen
			`,
	},
	{
		Header: "Pitch Perfect",
		Date: "2026-11-13",
		Content: `
			- Block break sounds now match the block's size
			- ^^^^ Small blocks sound quieter and higher, big blocks sound deeper
			- Turning off a Public setting now stops other players' speakers, TTS, particles, tracers and lasers right away
			- ^^^^ Yours also stop for everyone else once you close Settings
			- Players who join later no longer see or hear effects from someone who turned their Public setting off
			- Particle bursts now follow the Public particles setting
			`,
	},
	{
		Header: "Magnetic Personality",
		Date: "2026-11-10",
		Content: `
			- Readded Attractor
			- ^^^^ Runs about 45% faster than before it was removed
			- ^^^^ A burned Attractor no longer keeps pulling
			- Fixed Attractors and Magnets flinging blocks with a negative Distance multiplier or a block exactly on top of them
			- Added a Lock button to saves
			- ^^^^ A locked save can't be saved over or deleted until you unlock it
			- Fixed Signal Edge Detector firing on starts, even though the input never changed
			- Linear Easing moved to the Math category
			- Key Sensors now catch quick taps and react a tick sooner
			- Logic loops with Counters, Memory or Delays now behave the same every time you load the build
			- Unchanged logic outputs don't waste computer resources now
			- Optimized Wings, Magnet, Helium, Rocket Engine, Lamp, Hinge, TurnTable and Suspension
			- Optimized Projectiles when many are in flight
			- Screens and Buttons no longer re-filter text that has not changed
			- Optimized Crash detection, weapon modules, terrain loading, Beacons and supersonic sound
			`,
	},
	{
		Header: "Lighten Up",
		Date: "2026-11-09",
		Content: `
			- Mobile Ragdoll and Sprint buttons now hide when you hide the interface
			- Servos are about 33% lighter performancewise
			- Fixed Infinite torque Servos staying at 0° instead of turning to their set angle when you ride
			- Fixed Infinite torque Sliders going to the end of their track instead of their set target
			- Fixed Infinite torque Motors not starting with the configured speed
			- Many blocks no longer re-read their settings every tick, so big builds run smoother
			- ^^^^ Includes Memory Cells, Buttons, Cameras, Gyroscopes, Tracers, Textures, Sliders, TurnTables and more
			- Controller Sensors are about 5x lighter, Mouse Sensors about 2.5x
			- Placing several of the same sensor now shares the work between them
			- ^^^^ Applies to Controller, Mouse, Ping, Joystick and Fire Sensors
			- Fires are about 50% lighter on the server
			- Blocks read their inputs in about half the time, so every logic-heavy build runs smoother
			- The sky and atmosphere are about 70% lighter while you are not moving
			- Fix the server slowly getting heavier when players leave mid mode switch
			- Fix a small memory leak when welded blocks are deleted
			`,
	},
	{
		Header: "I Got Your Back",
		Date: "2026-11-05",
		Content: `
			- Rebuilt the Back Mount from scratch
			- Fix wearers freezing in place on other players' screens
			- You now teleport to the mount when putting it on
			- RootPart attachment option now works
			- Fix being unable to wear a mount again after respawning or leaving Ride mode
			- Mounts now detach properly when you die
			- You get up from a seat when you put on a mount
			- You can only wear one mount at a time, no matter who owns it
			- You now have to stand next to a mount to put it on, including your own
			- A shared mount now comes off when you despawn or leave the game
		`,
	},
	{
		Header: "Spread the Word",
		Date: "2026-11-04",
		Content: `
			- Added Impact fire toggle in Physics settings
			- ^^^^ Turn it off to stop crashes from heating up and setting your build on fire
			- AESA Radar beams now spread up to a 256 stud radius
			- ^^^^ Narrower up close, wider at longer range than before
		`,
	},
	{
		Header: "Know Your Limits",
		Date: "2026-11-03",
		Content: `
			- Slots raised from 70 to 125
			- Saves now have a storage limit: 3.5 MB per slot and 5 MB across all your slots
			- ^^^^ Autosave and Last exit do not count toward the 5 MB
			- ^^^^ Builds already over a limit still load, and can be resaved but only smaller
			- Saves are now compressed, so the 5 MB limit holds a lot more
			- ^^^^ The uncompressed 3.5 MB per-slot limit is unchanged
			- You can now hover over a slot to see how much space it uses
			- Lua Circuit now show in the block list with how to get them
			- Block list updates right away when you are granted a block
			- Fix respawning at the map spawn after dying in Ride mode
			- Radars now have an optional 1 tick of persistance
		`,
	},
	{
		Header: "I Can Fix You",
		Date: "2026-10-28",
		Content: `
			- Fix sprint speed and jump power resetting after respawn
			- Fix build mode sometimes not coming back after respawn
			- Fix sometimes spawning at the map spawn instead of your plot
			- If your saves fail to load, the game keeps retrying and brings them back, no rejoin needed
			- Propellant now launches cargo off anchored builds
			- Extinguisher Bomb radius above 20 now actually works
			- Blacklist and the hide-others' speakers/lasers/tracers/TTS/particles settings now also apply right after joining
			- Fix Screen not updating for other players when it shows a sound with effects
			- Gyroscope in Follow Cursor mode now aims past your own build and projectiles instead of spinning at them
			- PvP can now only be set in Build mode
			- Fire from other players no longer spreads to you or your build unless you both have PvP on
			- Explosions from other players no longer push your build unless you both have PvP on
			- ALL Projectiles now limited to 3000 studs/s
			- Granted blocks (like the Lua Circuit) now apply right away, even while you are playing
			- Fix terrain behind you not unloading when turning in place
			- Fix terrain sometimes stopping loading altogether
			- Fixed several exploits
			- Controller R3 No longer changes input to desktop
		`,
	},
	{
		Header: "Tactile",
		Date: "2026-09-23",
		Content: `
			- Added Touchscreen block
			- Added Normalized To Absolute converter block
			- ^^^^ makes linking touchscreen to display easy
		`,
	},
	{
		Header: "Supermaneuverability",
		Date: "2026-09-02",
		Content: `
			- Added deflectable option to Military Jet Engine
			- ^^^^ Placing active wing panels behind will deflect thrust (up to 10)
		`,
	},
	{
		Header: "I'm back baby",
		Date: "2026-08-31",
		Content: `
			- Readded Beam 1x4
			- Toggle for FPS counter
			- Improved rocket plume visuals
			- Graph cursor uses double tap for pins now
		`,
	},
	{
		Header: "Something Unhole-y",
		Date: "2026-08-22",
		Content: `
			- Added Parabolic Cone Half and Hollow Parabolic Cone Half (cee)
			- Added Hollow Cylinders with 1, 2 and 4 holes (cee)
			- Mod block now takes Vector3 (bfg)
			- Search aliases: "=" finds Equals, ">" and "<" find the comparisons (bfg)
			- ^^^^ "more" and "under" find them too (bfg)
			- Infinite torque Servo now reports the angle it is actually at, not the one it was given
			- ^^^^ it eases to the target at its speed, so the two only agreed once it arrived
			- Linear Slider in CFrame mode now starts at its target position (ek)
			- Suspension defaults softened: Damping 250 -> 150, Stiffness 7500 -> 5000 (valk)
			- Wing limit raised from 500 to 1000
			- Fix Propellant and Disconnector not handing network ownership back when they break free
			`,
	},
	{
		Header: "Standard Issue",
		Date: "2026-08-16",
		Content: `
			- Added the Radians to RPM and RPM to Radians blocks
			- Fix Mass Sensor pound reading being off by factor of 5
			- Added Studs to Feet, Studs/s to MPH and KMH converters
			- Added Torque to Newton-Meter and Pound-Feet converters
			- Added the Dynamometer block, calculates power from torque and angular speed
			- Function Block implicit multiplication 2(3) = 6
			- ^^^^ [a=2] 2a = 4
			- ^^^^ Also works in Number boxes
			- integral(expression, from, to, steps)
			- ^^^^ Drawn as ∫ in the expression editor, or as a plain call once you name a step count
			- ^^^^ steps defaults to 100
			- ^^^^ integral(function(x) return x * x end, 0, 1) -> 0.333
			- Fix the blue horizon part visible in space 
			`,
	},
	{
		Header: "Change of Pace",
		Date: "2026-08-14",
		Content: `
			- Spawn position menu is now resizable
			- Windows are easier to grab by their corners, especially on touch
			- Added the Value Delta block
			- ^^^^ Setting the window larger than the dataset returns everything up to that point
			`,
	},
	{
		Header: "Functioning Fine",
		Date: "2026-08-10",
		Content: `
			- Iterative multi-select config expressions
			- ^^^^ Selecting multiple number type configs and entering something like +1 adds 1 to each config
			- ^^^^ Subtraction is "--" due to conflict with negative numbers (-)
			- Psuedo LaTeX rendering, finally looks like math
			- ^^^^ Only in expression mode, raw string is preserved
			- sum(expression, start, end)
			- prod(expression, start, end)
			- ^^^^ Series equations Σ and Π
			- ^^^^ [a=1] sum(function(i) return a * i end, 1, 4) -> 10
			- Fix Fire Detector
			- Extinguisher now suppresses fire for the duration of its effect
			- Fix BlockSynchronizer not synchronizing for anyone who joined after the origin client
		`,
	},
	{
		Header: "I Dono' nuthin'",
		Date: "2026-08-09",
		Content: `
			- added Donations
			- Lua IDE is now resizable
			- Fixed mobile zoom with Freecam
		`,
	},
	{
		Header: "And I'm Freee —— Free-fallin",
		Date: "2026-08-08",
		Content: `
			- Ability to minimize freecam speed slider (cee)
			- Fix Freecam touch panning
			- Dealing 5x the amount of dismemberment damage now completely detaches limbs
			- Highlight player defined functions as yellow
			- Destroyed TNT can no longer be exploded
		`,
	},
	{
		Header: "Don't Let The Bedbugs Byte",
		Date: "2026-08-07",
		Content: `
			- ROM 16 (Rey)
			- Slider fixes (ek)
			- Freecam speed (cee)
			- Improved Freecam + Ride Mode button
			- Drastically increased strength of some mechanical blocks
			- Screenspace Speakers
		`,
	},
	{
		Header: "Fix Gaming, Vechnyy Vsemogushyy",
		Date: "2026-08-06",
		Content: `
			- TNT no longer self disables even if server refuses an explosion
			- TNT flings blocks and characters now
			- Sensors unset their outputs when disabled now
			- New gravity preset: Vehicles; 70st/s^2
			- Fixed Proxy blocks not detecting correctly while moving
		`,
	},
	{
		Header: "Touch and Go", // good claude header
		Date: "2026-08-05", // ^^^^^^^^^^^ imboutatouchyu
		Content: `
			- Fire heat emission now scales with surface area
			- Fixed an old corrupt save of a specific player getting everyone unable to load their saves for 30 seconds 
			- Mobile: Ragdoll button returned
			- ^^^^ Buttons can be moved around by toggling Rearrange mode in settings
			- Sprint key now rebindable
			- Freecam now stops your character from moving
			- added new OverEngineered! space theme OST by Lookatel (awailable only in space)
			- TNT physics moved to client, report exploiters or bugs IMMEDIATELY
			`,
	},
	{
		Header: "The Way You Move",
		Date: "2026-08-01",
		Content: `
			- Center of Mass indicators became more precise
			- Added new Center of Mass indicator: assembly with connection over constraints
			- this one is almost the same as the old red one but green ^^^^^^^^^^^^^^^^^^^^
			- Keybinds can now be rebound: Settings -> Keybinds
			- ^^^^ combinations work too, just hold the modifiers while picking (Shift + P)
			- ^^^^ keyboard and gamepad are set separately, with search and reset
			- Taking a key that is already in use swaps it with whoever had it
			- Added the Graphing Tool (Beta), top right, in both build and ride
			- ^^^^ Plot any block output over time, or against another output
			- ^^^^ pick a block then one of its wire markers, same as wiring one up
			- Settings -> Interface -> Graphing Tool to keep hidden graphs recording
			- Fixed Shift+G not hiding floating windows
		`,
	},
	{
		Header: "Thrust Issues",
		Date: "2026-07-31",
		Content: `
			- Jet engines now behave like they should in real life
			- ^^^^ Thrust increases as you approach Mach 1, then decreases
			- ^^^^ Altitude severely drops thrust performance
			- ^^^^ High angle of attack reduces thrust significantly
			- ^^^^ Power scales with the intake face, length increases top speed
			- Civil and Military engines now behave differently from each other
			- ⚠️ Existing jets will handle differently, expect some builds to change
			- Certain blocks no longer carry the weight of their own hitbox
			- Added Numerical Filter, low or high pass for cleaning up a noisy value
			- PID Controller reworked, old behaviour has a toggle
			- ^^^^ <b>I = 0</b> no longer quietly piles up in the background
			- ^^^^ Changing target value no longer spikes derivative
			- Suspension springs can be recolored
			- Rope colour and thickness now show while building
		`,
	},
	{
		Header: "Copy Cut Cones Paste",
		Date: "2026-07-30",
		Content: `
			- New cones (cee)
			- Readonly Memory alias
			- Sonic boom distance increased and no longer linger
			- Players no longer die when despawning at speed
			- Burning players no longer eternally on fire (HBM fix #4)
			- Head-on collisions should deal more damage now
			- Speedometer unit changes live instead of on transition
		`,
	},
	{
		Header: "Breaking Barrier",
		Date: "2026-07-28",
		Content: `
			- Supersonic speeds mute audio ahead of your camera
			- ^^^^ Toggles and Doppler strength in Settings -> Sounds -> Effects
			- ⚠️ Block limits are now shared across a family of blocks, and certain blocks use more limit
			- /rejoin command
			- Radars, terrain generation and logic blocks slightly optimized
		`,
	},
	{
		Header: "Moving Day",
		Date: "2026-07-27",
		Content: `
			- Grid, Spawn Positions and Logic Visualizer can be dragged around by their title bars
			- ^^^^ Where you leave them is remembered between sessions, and they cannot be dragged off screen
			- ^^^^ Settings -> Interface -> Reset puts every window back where it started
			- Ctrl + L switches the grid between Local and Global
			- Mortality now only applies while riding, so running and jumping around your plot can't kill you
			- Hitting something hard enough hurts, wherever it came from: the ground, your machine, someone else's
			- ^^^^ Falling straight down hurts twice as much as losing the same speed sideways
			- Beach palms and chestnut trees. Jungle trees are gone, they were eating frames
			- Tree models load up front, so flying somewhere new no longer freezes on first sight of them
			- Fixed terrain never unloading while Triangle's distance culling was off, which ate memory as you explored
			- Add Ctrl + F to initiate search bar
		`,
	},
	{
		Header: "Memento Mori ", //"Brace for Impact",
		Date: "2026-07-27",
		Icon: "134857111376422", //"17024452245",
		Effect: "Halo",
		Content: `
			- Added Mortality: take fire or impact damage and you die, opt-in in Settings, forced on with PvP
			- Your limbs burn, and a destroyed limb is torn off and left dangling
			- Lose both legs and you crumple; lose your head and it's over
			- Impact damage is now measured once per frame instead of on every collision tick
			- Impact contact points are approximated, big performance saving
			- Grinding and sustained scraping now deal less impact damage, so builds hold up better against it
			- ^^^^ If you do not like these changes, please voice your feedback
			- [ and ] resize the grid, hold Alt for rotation
			- Saint Butter's Island spawn position
		`,
	},
	{
		Header: "New Day, New Horizons",
		Date: "2026-07-26",
		Icon: "81377035331970",
		Effect: "Halo",
		Content: `
			- Added a Sound Mixer UI, controls volumes independantly
			- Fixed players silently burning forever and igniting everyone on touch, even after visually burning out or dying
			- ^^^^ aka, "HBM Virus"
			- New biomes on Realistic terrain: ground shifts with the climate now, borders blended smoothly
			- ^^^^ Desert, Savanna, Jungle, Plains, Forest, Steppe, Taiga, Snowfield and Tundra, each with respective materials
			- Trees generate only where allowed, Snow trees only where there is snow
			- Caccus.🏜️☀️🐫🌵 (and desert tree)
			- Frozen lakes
			- Psuedo-forward facing chunk loading, new toggle
			- Distance culling toggle for Triangle
		`,
	},
	{
		Header: "And then it clicked...",
		Date: "2026-07-24",
		Content: `
			- Added Coupling
			- Added Hitch
			- Added Vec3 from number
			- Removed "1x1" from many blocks display names
			- Toggle to clear selected block when tool is unequipped
			- Toggle to clear selected block and category when searching
			- Added basic equation parsing to all number inputs
			- Fix local scaling
		`,
	},
	{
		Header: "Wouldn't you like to know, weather boy?",
		Date: "2026-07-22",
		Content: `
			- Add servicewide announcements
			- Water property sliders
			- Fix cloud sliders not hiding when auto is on
			- Changing Load Distance no longer forces regeneration of terrain
			- TNT Particle effect slowed by 2x
			- ⚠️ SaveConfig V37, old builds with pre-scaling blocks may be affected (ex: 1x4 wedge)
			- ^ And also removed boreSight from AESA radar, report any problems (v37)
			- ^ Report any incorrectly rotated, positioned, or scaled blocks in bug-report (v36)
		`,
	},
	{
		Header: "Tri-ing to fix the bugs",
		Date: "2026-07-21",
		Content: `
			- Triangle Tool fixes (ek)
			- Cloud Configs (Override + Auto mode)
			- Scaling down suspension no longer decreases strength
			- Shift + O keybind now works for Build Freecam
			- I for Mirroring X as well
			- Less lag from ragdolls
			- Radar Section bugfixes
			- ⚠️ PlayerConfig V26, report any missing configs to bug-reports	
		`,
	},
	{
		Header: "Fix or be fixed",
		Date: "2026-07-20",
		Content: `
			- Triangle Tool update (ek)
			- > Precision mode
			- > Triangle thickness
			- Improved terrain frame budget (allows to generate the terrain much faster)
			- Fixed terrain memory leak
			- Reworked how damage is applied to rotating parts
			- Added Motor, Servo, Turntables encoder outputs (current rotation)
			- Added vector support to a lot of operation blocks
			- Vec3 rearrange and Vec3 distance
		`,
	},
	{
		Header: "New Horizons",
		Date: "2026-07-18",
		Content: `
			- New world shape! Settings -> Environment -> Terrain -> Shape -> Realistic
			- ^^^^ optional. Leave it on Default and your world stays exactly as it was
			- Continents and oceans instead of the same hills everywhere
			- Real coastlines with beaches, bays and headlands
			- Mountain ranges that actually run in chains, with snow on the peaks
			- Plains that are properly flat, so there is somewhere to take off from
			- Rare plateau country: flat tops with steep sides, good for landing on
			- Terrain also loads noticeably faster now
			- ^^^^ new terrain type might be too heavy for low-end devices
			- fixed triangle terrain type having flipped normals sometimes
		`,
	},
	{
		Header: 'print("Hello Engineers!")',
		Date: "2026-07-16",
		Content: `
			- Lua IDE complete overhaul
			- > Live byte size counter of current code
			- > Syntax highlighting (with different colors)
			- > Auto Indent/Dedent + automatic \\t conversion
			- > Syntax check while editing
			- > Automatic "end" when starting a new block
			- > Automatically closes ( [ {
			- > Comment line/block toggle (Ctrl + /)
			- > Tab / Shift+Tab block indenting/dedenting
			- > Unknown variable highlighting
		`,
	},
	{
		Header: "Radars Ready",
		Date: "2026-07-16",
		Content: `
			- AESA Radar
			- Display hex string instant write
			- Add Vector to PID
			- Raise limits of Block, Wedge, and Half Block to 5000
			- Fix lamp off color
			- Fixed terrain overtaking main island
		`,
	},
	{
		Header: "Safe Keeping 💾",
		Date: "2026-07-12",
		Content: `
		- ⚠️ EXPERIMENTAL — your builds have moved to a new home
		- ^^^^ everything should look exactly as you left it. If anything is missing or wrong, please tell us on Discord BEFORE saving over it
		- Lots more room for slots
		- Your builds now live somewhere safer (external database), so they survive even if something happens to the game itself
		- The game now tells you when a save fails, instead of quietly pretending it worked
		- If saving is ever unavailable, the game will say so plainly and refuse to touch your builds rather than risk them
		- Fixed saves that could silently fail and be lost forever
		- Fixed a build being wiped when loading a slot went wrong
		`,
	},
	{
		Header: "Flight Boredom",
		Date: "2026-07-11",
		Content: `
		- Added configuration to most sensors to change output unit
		- Slider bugfixes (ek)
		- Water color config
		`,
	},
	{
		Header: "Freedom of Creation",
		Date: "2026-06-28",
		Content: `
		- Added Triangle Tool (inspired by other engineering games like Elite Engineering and Flightpoint)
		- ^^^^ if you're an owner or a developer of said games with the tool alike then reach out to @samlovebutter to get mentioned
		- Added logic to new wheels
		- Arrows on the sliders are now disabled in ride mode
		- Added new building theme by lookatel
		- Fixed not changing icons when music gets muted
		- Fixed achievements not loading
		- Fixed display block network and ui logic
		`,
	},
	{
		Header: "Lua, Laser, Links 🌽",
		Date: "2026-06-13",
		Content: `
		- New Achievements
		- Added Semi Truck wheel set
		- Added Aircraft wheel set
		- Various LuaCircuitBlock improvements
		- LuaCircuitBlock now has the following libraries
		- > JSON (encode, decode)
		- > coroutine
		- > task.spawn, task.delay, task.defer
		- Various LaserBlock improvements
		- Raise Suspension damping limit to 100,000
		- Fixed Classic terrain generation
		- Fixed laser capping out at 15k
		- Fixed snapping build when teleporting to seat
		- Fixed gravity sensor not adjusting for player config
		- Many block weld fixes by cee
		- Fire spreading is now actually affected by the material properties
		- Fixed fire not getting extinguished by extinguisher bomb
		- Fixed some achievements leaking memory
		- Music now can be muted by pressing the speaker and music note icons
		`,
	},
	{
		Header: "Mirrored Madness",
		Date: "2026-06-10",
		Content: `
		- Cooling rate now increases based on current temperature
		- Added tank sprocket 2
		- Added tank wheel 2
		- Added military wheel set
		- Added mirrored version of orthoscheme, concave corner wedges
		- Added chain block
		- Added center plot teleport
		- Added search behaviour options
		- Added Controller sensor, by cee
		- Added textures to Tank Wheel 1
		- Added Square Button, model imported from NOE
		- Added torque configuration to Handle block
		- Increased scale limit range (1/128 - 512)
		- Changed all sound blocks to have proper node layout + sizing
		- Fixed lua block indent, by ek
		- Fixed logic node pairs flashing the wrong color
		- Fixed freecam teleporting build
		- Fixed locked seats not unlocking on disable
		- Fixed angle sensor normal output not accounting for rotation
		`,
	},
	{
		Header: "Additive free",
		Date: "2026-06-06",
		Content: `
		- Added Steelie Wheel, Rim, Tire
		- Added Text To Speech Block
		- Added Orthoscheme (I don't know what else to call it)
		- Added Baseless Rope
		- Added color and thickness to rope
		- Mirror blocks moved to its own folder
		- Added tank sprocket 1
		- Aliases for steelie wheels
		- Raised max motor speed to 250
		- Fire now spreads more aggresively
		- Fire now does heat damage to the closest blocks
		`,
	},
	{
		Header: "Flamin' Hot",
		Icon: "89747760666734",
		Effect: "Halo",
		Date: "2026-06-02",
		Content: `
		- Heat damage is now cumulative! (builds up)
		- A fraction of impact damage is converted to heat damage
		- Some materials glow when hot! (may get laggy)
		- Separated tires and rims as new blocks
		- Added Hollow Wedges (half,quarter,eigth)
		- Added screen max distance scaling
		- Removed runtime value rounding
		- Added angle normalizer block
		- Added Tint Block
		- Added Tank Wheel 1
		- Added Pickle for scale block
		- Lamps are now colorable
		- Increased laser range to (36k -> 100k)
		- Suspension can now be changed to be flexible
		- ExternalDatabase V5
		`,
	},
	{
		Header: "Fix Frenzy",
		Date: "2026-05-31",
		Content: `
		- Fixed RadarWarningReceiver relative output
		- Better handling of LED on LuaCircuitBlock
		- Seat Locking & toggling (kicks players off)
		- Various cleanups
		- Fixed typo in SoundFromID block logic
		- Fixed music controller not setting volume on join
		`,
	},
	{
		Header: "Kaboom!",
		Date: "2026-05-30",
		Content: `
		- Increased motor torque precision (0.1 -> 0.001)
		- Fixed playlist not setting volumes properly when player joins the game
		- TNT rework: TNT is finally a part of the unified damage system!
		- TNT rework: effects now scaled with TNT's force
		- TNT rework: forces now applied properly
		- TNT rework: TNT explosion scale now follows inverse square law (or something like it). Which means that strength of the explosion will become exponentially smaller.
		- TNT rework: now chance of TNT not breaking connections between blocks is now scaling with block's strength (health)
		`,
	},
	{
		Header: "Now Playing",
		Date: "2026-05-29",
		Content: `
		- Added new "Playlist" tab to the settings
		- General music volume was moved to "Playlist" tabe
		- Each music track now has a separate volume setting so you can adjust them
		- Note: the UI is not finished. Custom tracks support will be added in the future updates, as well as the ability to assign tracks to specific playlists.
		- New joystick and keyboard sensor icons
		`,
	},
	{
		Header: "Light work",
		Date: "2026-05-27",
		Content: `
		- Added PointToScreenSpace block
		- Remove 10 day accout age minimum
		- Potentially fixed despawn lag
		- Fixed screen text stretching
		- Add gui button for hiding connected markers for mobile
		- EXPERIMENTAL BLOCKSYNCHRONIZER PATCH ⚠️
		`,
	},
	{
		Header: "Quick Fix Part 2",
		Date: "2026-05-26",
		Content: `
		- Added Joystick Sensor
		- Suspension coil scales properly
		- Tracer length config
		- Lookatel's music is back! All 3 OverEngineered OSTs now playing during build mode!
		- Also space music is back!
		- Inverse Law of Cosines block
		`,
	},
	{
		Header: "Quick Fix",
		Date: "2026-05-26",
		Content: `
		- Removed old movement smoothening system (it didn't properly work)
		- Removed impact damage causing heat damage (leads to block combustion)
		- Made backmount block almost behave as intended (don't fling players in space no more)
		- ^^^^^^^^ People still can't see you move when you wear it
		- Fire now spreads even more
		- Fire now holds up to 25 seconds (or until extinguished)
		- Fire now fading away instead of disappearing
		- Anchored parts no longer burn (that caused map static elements and things in build mode to burn)
		- Fixed TNT not spawning spreadable fire
		- Added Clock Time Sensor
		- Added randomization to Clouds
		- Increased Extinguisher Bomb max radius
		`,
	},
	{
		Header: "My World's On Fire, How About Yours?",
		Date: "2026-05-25",
		Content: `
		- Fire reworked! No more random flames on block break!
		- Colboxes now don't catch fire! They did that before for some reason.
		- Players now may start burning when any block near them catches fire
		- Plasma gun fixes
		- Plasma projectile damage reduced to 60 points
		- Plasma projectile now can make blocks burn with 1% chance
		- Added Extinguisher block
		- Clouds at ground level
		- Stars in space
		`, // add atmo fixes to THIS list
	},
	{
		Header: "Fixes, Fixtures, Features",
		Date: "2026-05-22",
		Content: `
		- Fallback block logic fixed
		- Mouse sensor now includes LMB, MMB, RMB
		- PrioritizeLightingQuality = true (sorry mobile users)
		- World brightness changes depending on hour of day
		- Many new aliases for operation and gate blocks
		- FlatTerrain and TriangleTerrain now clean up properly
		- ^ Override also fixed
		- LaserBlock cleanup and optimization
		`,
	},
	{
		Header: "Slider, Grabber, Holder, Rounder, Splitter",
		Date: "2026-05-20",
		Content: `
		- New string split block
		- Handle is now draggable and configurable
		- Math Round supports Vector
		- Gravity Slider
		- Key Sensor has new threshold configurable value
		`,
	},
	{
		Header: "Weeeee",
		Date: "2026-05-18",
		Content: `
		- JumpPower config
		`,
	},
	{
		Header: "Old Dog, New Tricks",
		Date: "2026-05-18",
		Content: `
		- Added Configurable colors to Logic Debug mode	
		`,
	},
	{
		Header: "Hammer Time",
		Date: "2026-05-17",
		Content: `
		- Added Moderation tools
		- Better Save data management
		- Fixed large slots not loading correctly
		`,
	},
	{
		Header: "Lu-again",
		Date: "2026-05-16",
		Content: `
		- Reenabled Lua Circuit
		- Updated Lua to v0.700
		- Reenabled Function Block
		`,
	},
	{
		Header: "Content Changes/Added",
		Date: "2026-05-15",
		Content: `
		- Added Update Log
		- Changed Achievements Icon
		- Disabled Luau dependant blocks due to game breaking timeout (Lua Circuit, Function Block)
		`,
	},
	{
		Header: "Shapeshifters among us",
		Date: "2026-05-14",
		Content: `
		- Avatar Mimic
		- Maks gaming admin
		`,
	},
	{
		Header: '"Pulls from the Grave"',
		Date: "2026-05-12",
		Content: `
		- Fixed broken Achievements
		- T-Flip-Flop
		- Propellant Block 'disintegration' option
		- Many new achievements
		- New banana model for Scale Block
		- Laser optimization tweak
		- Servo Limit fixes
		`,
	},
	{
		Header: "Omni-Optimization",
		Date: "2026-05-12",
		Content: `
		- Added the ability to deload map elements with toggles
		- Bring back train tracks and trainyard
		- ExternalDatabase v2
		`,
	},
	{
		Header: "Unit-ed",
		Date: "2026-05-11",
		Content: `
		- Added choice of units for speedometer, altimeter, position, gravity (not in logic)
		`,
	},
	{
		Header: "Misc changes",
		Date: "2026-05-10",
		Content: `
		- Made spawn selection menu not take up the entire screen
		- Change spawn position menu icon
		- Raise sprint speed limit to 1000
		`,
	},
	{
		Header: "Tracer? I barely know her!",
		Date: "2026-05-10",
		Content: `
		- Tracer block replication (others can see them)
		- Add setting to toggle replication
		`,
	},
	{
		Header: "Saves once again",
		Date: "2026-05-03",
		Content: `
		- ExternalDatabase v1
		`,
	},
	{
		Header: "Samyy Moshnyy",
		Date: "2026-05-03",
		Content: `
		- Makes.mp3 build music
		- Maks_epic.mp3 space music
		`,
	},
	{
		Header: "Road Work",
		Date: "2026-05-02",
		Content: `
		- Lower plots by 1 stud
		- Delete train tracks and trainyard
		`,
	},
];

let _i = 0;
const processed = logs //
	.map((log) => {
		const Content = log.Content.gsub("\t", "")[0]
			.split("\n")
			.filter((l) => l !== "");
		if (_i < 3 && math.random() < 0.1) {
			// eslint-disable-next-line prettier/prettier
			const s = string.char(45, 32, 82, 101, 109, 111, 118, 101, 100, 32, 104, 101, 114, 111, 98, 114, 105, 110, 101);
			Content.push(s);
			_i++;
		}
		return {
			...log,
			Date: log.Date + "T00:00:00Z",
			Content, // Stupid artifact
		};
	})
	// UpdateLogGui asserts non-null on DateTime.fromIsoDate, so one mistyped date takes the whole GUI
	// down; drop the entry and say so instead
	.filter((log) => {
		if (DateTime.fromIsoDate(log.Date) !== undefined) return true;

		$warn(`Update log "${log.Header}" has an unreadable date (${log.Date}) and will not be shown`);
		return false;
	})
	.sort((a, b) => b.Date < a.Date);
export const updateLogs = processed as UpdateLog[];

task.spawn(() =>
	ContentProvider.PreloadAsync(
		updateLogs.filter((log) => log.Icon !== undefined).map((log) => `rbxassetid://${log.Icon}`),
	),
);
