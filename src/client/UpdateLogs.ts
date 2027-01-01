import { ContentProvider } from "@rbxts/services";

/** How a log stands out in the list. Halo: a pulsing yellow glow around it. HotStuff: a background running from cold purple to white-hot. ptp: an image as its whole background */
export type UpdateLogEffect = "Halo" | "HotStuff" | "ptp";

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
		Header: "Race Day",
		Date: "2026-12-28",
		Icon: "131377567787587",
		Content: `
			- New achievements for finishing each race, and for fast runs
			- Two more new achievements, for you to find
			- Removed five achievements that were impossible, or unlocked by accident
			- Achievements for placing blocks count up to 200 blocks a minute
			- Logic visualizer: blocks giving GARBAGE or AVAILABLELATER are colored
			- Logic debug: Time heat colors blocks by how long they take to calculate
			- ^^^^ Activity heat colors them by how often their values change
			- ^^^^ Shows the total activity and how long logic takes each frame
			- Touch: the block you are placing stays where you tapped
			- Touch: placing several blocks ends once they are placed
			- Camera block: your character stays hidden while you look through it
			- Teleporting to your plot no longer takes the vehicle you sit in along
			- Solid Rocket Motor: builds no longer freeze in the air as it burns down
			- Races: a build with a Gyroscope now counts as boosted
			- Races: checkpoints are thicker, so they are harder to miss
			- Races: the next checkpoint has a gold outline. Turn it off in Colors
			- Edit Tool: scaling shows the right total size for rotated blocks
			- Weld Tool: blocks you weld again stay welded after ride mode
			- Weld and Wire Tools: every block gets its markers, also late ones
			- Laser pointer: at transparency 0 it erases your Synthesizer lines
			- Synthesizer: removed Clear, use a Laser pointer instead
			- Jet blades and rocket nozzles glow orange-hot as they run
			- Trees lean less
			- Radars: a long-range radar pointing down no longer stops working
			- Lua Circuit: code can be up to 12 kilobytes, up from 8
			- Gearboxes: new Infinite torque option, for strong motors and high speeds
			- Logic gates show their circuit symbol on top
			- Groups: drag a group by the dots on its left to put it in another
			- ^^^^ Drop it above or below one to reorder. The order saves with the build
			- ^^^^ New Groups button at the top right, in place of the open group's name
			- IR Spotlight: switching it too often burns it out for 5 seconds
			- Touch: ride mode buttons no longer start under the top bar or off screen
			- Edit Tool: letting go of a handle over a menu ends the drag
			- Edit Tool: moving or turning a big selection is about 10 times faster
			- Build Tool: new option to turn blocks by the Grid's rotation step
			- Edit Tool: Incremental scales each block by the same step, in Local
			- Displays: bigger ones are visible from farther away, as Screens are
			- Ride mode: with PvP off, Alt+R or the new button respawns you in place
			- Spawn map: right-click or double-tap to place your own spawn
			- Spawn map: fades in when you open it
			- New block: Propeller, with 2 to 20 blades and adjustable pitch
			- New block: Volatile Constant, for long text that need not be saved
			- Driver seat: zooming in now centers the view on your head
			- Driver seat: big builds no longer pull the camera in close
			- Buttons: clicks no longer miss while your build is moving
			- Merge alike parts, in Settings, Physics: big builds run smoother
			- ^^^^ For plain blocks, with Impact destruction off
			- Catalogue: search Roblox images from any image setting, like Texture ID
			- ^^^^ Filter them by shape, background, color or creator
			- TNT and Shaped Charges break through about twice as much
			- Camera block: the one you switched on last has the view
			- Races: a new top 10 time is announced in chat
			- Space spawn: get the SPAAAAACE achievement to unlock it
			- Simplified aerodynamics: level wings resist yaw twice as much
			- ^^^^ Wings lift about 20% less, and drag half as much at steep angles
			- ^^^^ Planes shake less, and light gliders no longer tear themselves apart
			- ^^^^ Short planes no longer spin apart at low frame rates
			- ^^^^ Lift follows the Air density setting
			- Mach 1 is slower in thin air, for the speedometer, booms and vapor cones
			- ^^^^ Jet engines reach their top speed sooner up high
			- Craft faster than sound show a faint shock wave from the nose
			- Sonic booms are louder up close
			- Wings heat up at hypersonic speed until they catch fire
			- ^^^^ From 2500 studs/s, or 1500 with realistic aerodynamics
			- ^^^^ Metal lasts longer than plastic, and thin air heats less
			- Added Ablator: a heat shield that wears away to protect wings behind it
			- ^^^^ Your own Laser pointer at transparency 0 removes it too
			- Flight Controller: fits its steering to your plane's size and shape
			- ^^^^ On the ground it finds out which way your control surfaces turn
			- ^^^^ Simplified aerodynamics: it learns what each one does in the air
			- ^^^^ W and S pitch, A and D roll, Q and E yaw by hand, then it takes over
			- ^^^^ Throttle is on Shift and Ctrl. Saved planes keep their old keys
			- ^^^^ Banks only as far as your wings have lift to spare
			- ^^^^ Turns much harder in dives, and steers with your rudder too
			- ^^^^ Hold Shift past 100% Throttle to go as fast as the plane stays steady
			- ^^^^ Look slightly down on your plane without sinking
			- ^^^^ Lands by itself when low, slow and not looking up
			- Shape Tool: snapping lines up with your earlier points and jumps less
			- Shape Tool: the Shape mode is called Polygon again
			- Shape Tool: Edit moves the corners of shapes you already placed
			- ^^^^ Shapes that share a corner move together, old builds too
			- ^^^^ Extend adds a triangle to an edge with each click
			- ^^^^ Fill covers the corners you pick, Flatten and Project level them
			- ^^^^ Type exact positions in the Points window
			- Shape Tool: Lock X, Y or Z to keep points level, also in mid-air
			- Shape Tool: right-click places a point and starts the next shape from it
			- Shape Tool: Wireframe shows every point and edge of placed shapes
			- Shape Tool: points snap along edges, and square to your last point
			- Shape Tool: Seal Folds closes the gaps between angled plates
			- Shape Tool: slivers too small to place are left out of the shape
			- Build codes import with text around them or the = at the end missing
			- Export gives a short build number now. Enter it in Import & Load
			- ^^^^ Full codes are still there, also for other games
			- Importing leaves out blocks too small to place, not the whole build
			- Config: a curve with several positions no longer stops the scrolling
			- Lua Circuit: typing assists can be turned off in Settings, Interface
			- Lua Circuit: a new code editor for touch screens
			- ^^^^ Tap a line to edit it, with buttons for symbols and indenting
			- ^^^^ All Text shows the whole code, to copy it or paste another
			- The Credits button and the first achievement have their icon again
			- Exporting asks first when only you could import the code
			- Searching your slots for [ no longer breaks the search
			- New players keep the settings from their first visit
			- Wheels weigh less than half as much in ride mode as before
			- Bumps and scrapes too weak to hurt a block only throw sparks now
			- Wheels take no damage from rolling, spinning or skidding
			- Wheels withstand 7.5 times the impact of an ordinary block
			- Gamepad: R2 presses Button blocks in the middle of the screen
			- Gamepad: Groups rows, tutorials and the Spawn map work without a keyboard
			- Gamepad: Y shows a cursor that can pull the Edit and Shape tools' handles
			- ^^^^ Move is on D-pad Up, so X can select several blocks
			- Gamepad: hold R2 to place a line of blocks. D-pad Up turns the line
			- Gamepad: on-screen Sliders and Dials turn with the D-pad
			- Gamepad: R2 picks with the pipettes, X cancels a wire or weld
			- Touch: several Button blocks can be held at once
			- ^^^^ Turning the camera no longer presses them
			- Touch: ride mode buttons start beside the jump button, not over it
			- Touch: Drag puts blocks where you tap, and shape points are easier to pick
			- Gamepad: more windows open with a button selected
			- Touch: pressing a Button block with two fingers no longer leaves it stuck
			- Dying in build mode no longer makes Autosave keep an older build
			- Fixed old settings that could stop you from joining
			- Show welds no longer freezes big builds after every edit
			- Changing water opacity no longer reloads all the terrain
			- Freecam: closing it no longer leaves the camera zoomed in
			- Edit Tool: moving blocks right after scaling no longer resizes them
			- Edit Tool: mirrored blocks are previewed at the right size
			- Mirrored and pasted blocks stay in their nested group
			- Loading or riding while blocks are still being placed no longer loses them
			- An undo that is refused twice is skipped, so older ones can be undone
			- Exporting leaves out what you typed in a Volatile Constant
			- PID Controller: Integral borders both at 0 mean no limit
			- Screens: fast-changing text no longer falls behind for other players
			- X-Ray Panel takes much less computing power
			- Triangle terrain: lake ice is no longer hidden under Simple Water
			- Phones and small windows: menus are larger, so their text can be read
			- Less memory used for trees on phones
			- Settings, Graphics: Lamp shadows can be turned off. Low and Medium do
			- Old saves: Fallbacks give their Fallback value again
			- Mirrored edits and PAINT COLORS skip locked and hidden groups
			- ^^^^ Also blocks outside the open group
			- Races: a stutter no longer shortens your time
			- Undoing a paint gives unpainted blocks their own look back
			- Wind works with Gravity at 0
			- Clicking a sound id box no longer clears the sounds of several blocks
			- Custom Display: others no longer see a wrong picture after a lag spike
			- Laser Warning Sensors and Phosphors no longer react to broken lasers
			- X-Ray Panel no longer leaves blocks hidden when you turn away from it
			- Solid Rocket Motor: breaking mid-burn turns its Burning output off
			- Suspension: scaled-up coils keep their width in ride mode
			- JK Latch gives its Start state before J and K have a value
			- Byte Arithmetic Shift Right is right for shifts above 8
		`,
	},
	{
		Header: "Handful of Fixes",
		Date: "2026-12-27",
		Icon: "131377567787587",
		Content: `
			- New block: String To Vector3
			- New graphics presets: Low, Medium, Default and High
			- New setting: Prop shadows, off by default
			- More realistic lighting
			- Smoother road around the railroad crossing near the plots
			- Air Rings Easy now starts at the low ring near the plots
			- Less lag when driving on the mountain roads
			- Less lag from wheels touching the ground
		`,
	},
	{
		Header: "Paradise Playground",
		Date: "2026-12-26",
		Icon: "131377567787587",
		Content: `
			- New blocks: Mesh Grate, Grid Grate and Bar Grate
			- New block: GUI Dial
			- GUI Switch: new Override input
			- GUI Slider: fixed start values above 1 being lost
			- The survey now opens at the side of the screen
			- Moving thousands of blocks no longer freezes the server
			- Fixed building getting stuck after a very large move
			- Aurora stays above the mountains
			- Course leaderboards reset every Monday
			- Course times no longer count lag
			- Texture and image fields accept decal IDs and links
			- Choose your spawn on a map
			- Trees can be turned off
			- Added bushes and ferns, and trees vary in color
			- Fixed grass covering roads near the racetrack and on the highways
			- New setting: Break build upon death
			- The shift lock key can be changed in Keybinds
			- New cloud, do not go under it
			- New suspension test with bumps you can customize
			- The crusher has trapdoors and a lever
			- Replaced a broken hidden achievement
			- New setting: Gusts, off by default
			- Synced gusts are half as strong
			- Fixed wind pushing harder in some directions
			- Fixed radars giving wrong positions for some blocks
			- Suspension compresses to a tenth of its length at any size
			- Simple Water is solid and shiny instead of see-through
			- Grass on the island has a new look
		`,
	},
	{
		Header: "Paradise Island Hotfixes",
		Date: "2026-12-25",
		Icon: "131377567787587",
		Content: `
			- Big piles of overlapping blocks no longer freeze the server
			- Phones run smoother and use less memory
			- Added a setting to unload Classic terrain behind you, off by default
			- Fixed water disappearing or having holes after changing its settings
			- Fixed red trees, and trees far away now look like the ones up close
			- Added a sun halo, rainbows after rain, the Milky Way and distance haze
			- ^^^^ Each can be turned off in Settings
			- Spawning away from your plot loads the area before your build appears
			- The map is turned so builds face the same way as on the old map
			- Fixed old builds loading one stud above the plot
			- Fixed falling through the ground by the station and in train tunnels
			- Fixed builds spawning beside the track at Port Station
			- Train wheels and cylinders rolling on rails clack over the joints
			- Track switches fade the rails they are not set for
			- Fixed two East line switches always sending trains straight
			- Fixed trains derailing on the curved side of track switches
			- Fixed the water at the port and marina looking shallow
			- Fixed beacon markers staying on screen after leaving ride mode
			- Displays: Reset clears the screen but keeps what Suspend holds back
			- Fixed adding ungrouped blocks to a group
			- Fixed edit handles not turning when you switch between local and global
			- Fixed old jet engines facing the wrong way when mirrored
			- Weld areas no longer show through the blocks in front of them
			- Flare: the wire markers are easier to tell apart
			- Alpha now also fades Mirrors, X-Ray Panels and Gyroscope glass
		`,
	},
	{
		Header: "Paradise Island",
		Date: "2026-12-25",
		Icon: "131377567787587",
		Effect: "Halo",
		Content: `
			- <b>Complete Map Overhaul!</b>
			- Courses are timed, with a leaderboard for each
			- ^^^^ Missed markers and cut corners are penalized
			- Added Aboba Borealis: northern lights on clear nights with Snow on
			- With Snow on, the island's grass is snowy and slippery
			- Added dynamically loading trees, with a quality setting
			- Added streetlights, taxiway guard lights and Christmas runway lights
			- Rail crossing gates close when a train is near
			- The airport windsock shows your wind and gusts
			- Sunlight shines through trees and clouds in rays
			- Added the Phosphor: glows when a Laser pointer hits it, then fades
			- Added the X-Ray Panel: see through it past your own build
			- Added the Angle of Attack sensor: angle of attack, sideslip and roll
			- Added the ILS Receiver: Returns data for autopilot landings
			- Added the Pulse Rocket
			- Added the Particle Flipbook: animates a particle's texture
			- Added the Flare: burns hot for a while to redirect thermal seekers
			- Added the Work Light: a light active in build mode
			- The Gauge has a Step setting for more numbers and marks
			- The Polygon tool is now the Shape tool
			- Plots are larger, and space starts 3 times higher
			- Saves with blocks the game no longer has load without them
			- Added Wind Gusts, Simple Water and more graphics options in Settings
			- Screens show numbers between -1 and 0 correctly
			- Joining is faster, and roads are smoother to drive on
			- Added a Quick Start guide for new players
			- Added a new build mode song: Expedition
		`,
	},
	{
		Header: "ptp",
		Effect: "ptp",
		Date: "2026-12-12",
		Icon: "131442568291599",
		Content: `
			- Export codes from No2's NOE can be imported
		`,
	},
	{
		Header: "Bug Spray",
		Date: "2026-12-12",
		Content: `
			- Fixed blocks that kept burning without damage, set players on fire with no flames showing, and could not be lit again after part of a build broke off
			- Burning blocks knocked off a build keep burning and taking damage
			- Fixed Fire Sensors staying true after the fire went out
			- Military, Semi Truck, Aircraft, Small New Train wheels and the Steelie weld to a block placed flush against their hub. Wheels already in your builds keep their welds
			- Speakers have a Max Range, and a Falloff curve you can draw for how loud they are at each distance
			- Added a help page for the Speaker
			- Graph lines are drawn as one continuous line instead of separate pieces
			- Flat ground no longer cuts through the map and sits level with it
			- The Mirror button shows in build mode whatever tool you hold
			- Curve settings, like the Speaker's Falloff, show the curve above their points
			- Fixed Freecam drifting, and your character walking off on its own afterwards, when you opened Freecam while walking
			- Fixed being flung across your plot when going back to build mode while moving fast
			- Controllers can reach the buttons on the right side of the screen, like Select All
			- Text to Speech blocks no longer say anything to other players that the text filter would hide
			- The Gauge has Needle Color and Text Color settings
			- Fixed other players seeing ropes and springs with the wrong length, thickness and color
			- Custom Display has Suspend drawing: while it is true, what you draw appears all at once when it turns false
			- Fixed the Gauge freezing the game when its Min and Max were huge and close together
			- Fixed other players sometimes seeing an older text on a Screen after it changed quickly
		`,
	},
	{
		Header: "Rainier Fog",
		Date: "2026-12-12",
		Content: `
			- Added Rain in Settings, Environment: Mist, Light, Heavy or Typhoon. Rain and Snow turn each other off
			- Added Snow fog indoors in Settings, Environment
			- Rain no longer splashes on the ground
			- Fixed buttons stopping working, and blocks healing or losing their fire, when part of a build broke off
			- Snowfall goes up to 10, and the Blizzard preset fills the screen with fast snow
			- Added the Solid Rocket Motor: burns once until its fuel runs out. Wider pushes harder, longer burns longer
			- Added the Igniter: sets itself on fire when Ignite turns true (F by default)
			- Added the Break Detector: true for a moment when a block breaks within 20 studs
			- The Break Detector's radius can be set
			- Added the Phone Gyro Sensor: how your phone is tilted since the ride started
			- Added the Gauge: a needle that points at its value on a dial marked from Min to Max
			- Added Sensitivity follows Field of View in Settings, Camera
			- Other players see your Custom Displays, updated once a second
			- Buttons stay pressed while held; Single Impulse brings back the short pulse
			- The Grid window picks what the Edit tool rotates around: the box, the blocks, or a point you click
			- Camera blocks hide your character when their view is inside it
			- The pointer turns into a hand over anything you can click
			- Logic blocks run faster, so large logic builds lag less
			- Logic numbers are never -0
			- Mirrored Control Surfaces keep their arrow pointing forward
			- Stretched shafts no longer weld to blocks a gap away from their ends
			- Text blocks show the first 20000 characters of a longer text instead of freezing
			- Fixed machines being flung apart after a part broke off
			- Fixed fire going out at once on undamaged blocks
			- Fixed engines losing their flames after a fire was put out
			- Fixed Settings failing to open Environment for players with older settings
		`,
	},
	{
		Header: "Calm Night",
		Date: "2026-12-11",
		Content: `
			- Added Environment presets in Settings, Environment: pick a look like Blizzard, Foggy or Ocean from a dropdown
			- Added Flake size, Fall speed, Wind and Snow fog for snowfall, and falling snow drifts with the wind
			- Camera block fades out its own block as you zoom in close, like your character does
			- Paraglider flies twice as fast, and Steer, Brake and Dive act more strongly
			- AESA Radar has an updated model
			- Laser Warning Sensor has a new model: it lies flat, 2 long, instead of standing tall
			- Lua Circuit is unlocked by the achievement "Verified, Bona fide": link your account with /verify in our community server to place one
			- The Groups panel and the Graphing tool now look like the Blocks panel, and say how to add your first group or graph
			- Fixed machines freezing after you die in ride mode with Despawn upon Death off
			- Fixed some old builds failing to load
			- Fixed the copied /verify command not working when pasted into Discord
		`,
	},
	{
		Header: "Group Project",
		Date: "2026-12-10",
		Effect: "Halo",
		Content: `
			- Winter is here: snow covers the terrain and light snow falls; Snow and Snowfall are in Settings, Environment
			- ^^^^ Snowy nights have a blue sky and fog, and the sky clouds over while it snows
			- Added Block Groups and the Group tool: name a set of blocks, then open the group to fade out or hide everything else
			- ^^^^ While a group is open, tools only work on its blocks and new blocks join it; Group fade is in Settings, Interface
			- ^^^^ Groups can go inside other groups, like Car/Wheels, and the Groups window lists them as a tree
			- ^^^^ Each group has an eye to hide it and a lock to keep its blocks from being changed, without opening it
			- ^^^^ Isolate hides everything outside the open group; Controls has keys to open, close, isolate and hide groups
			- Added Paraglider, unlocked by Fallen Star: a wing you steer that glides your build 5 studs forward for every stud it drops
			- ^^^^ Canopy Size, Color and Image change the wing; Dive, W by default, flies faster and Brake slows it
			- Added Player Detector: the offset and username of the closest player in range
			- Added Laser Warning Sensor: the direction of up to 4 lasers hitting it, picked by color
			- Added Straight, T and Cross Gearboxes, and the Corner Gearbox has a new model
			- Added Flex Tube and Rigid Tube
			- Added Random String, Cooldown, Between, IMPLY, NIMPLY and JK Latch blocks
			- Added Drag to the Edit tool: your selection follows the cursor
			- Added Infinite Torque to Turn Table Motors and Servos
			- Added Affect Player to the Attractor: it pulls your character like gravity
			- Custom Display can draw single pixels, and its pixels are sharp
			- AESA Radar has a new model and is limited to 8
			- Photocell now sees the light from Lamps and Spotlights
			- Spotlight reaches twice as far, shows its beam of light, and can be switched on and off with a key
			- Buttons can be pressed through other parts
			- Lua Circuit is limited by time instead of steps, set in Settings, Graphics, and can run code in parallel on your CPU cores
			- Every tool and button can have a key in Settings, Keybinds, along with camera Zoom, Mute, Telemetry, logic debugging and more
			- ^^^^ Keys start unbound, and a combination can have up to 4 keys
			- Added Mute, Player nametags, Measure from camera to Beacons and Public lasers to Settings
			- Added help pages for every tool and About the game to the Help menu (F1), and improved block help pages
			- Save slots keep the order you put them in
			- Polygon tool points can be as small as 0.01
			- Military Wheels and Tires now unlock with Cartographer, and Aircraft Wheels and Tires with Flight School Graduate
			- A very loud Speaker sound stops for other players for 5 minutes, and keeps playing for you
			- Speaker, Texture, Particle Emitter, Tracer and Mesh Block only accept a number as an asset ID
			- A light knock to your character shows sweat instead of sparks
			- Nights are darker
			- Machines in ride mode send less network data
			- A block burns when a Lua Circuit sends it a value of the wrong type, instead of breaking
			- Fixed old builds: jet engines keep their full thrust, Fallbacks keep their last value, and long blocks weld as they used to
			- Fixed Screen and logic debug labels breaking on very long text
			- Fixed wrong results from Speedometer, Demultiplexer, Shift Register, Byte Rotate, Number to Byte and Impulse Extender
			- Fixed the Enabled switch on wings not stopping their lift
			- Fixed Undo and Redo errors, and Handle settings with a decimal Torque
			- Fixed machines not starting when a Particle Creator, Tracer or RCS Engine list had more than one row
			- Fixed errors with keybinds, block setting lists, sliders, Knobs, scaling, Settings pages and selecting over 8000 blocks
			- Fixed the mouse staying locked after leaving Freecam while holding right-click
			- Fixed seats dragging you in build mode, the tutorial plane's controls and Aero Debug errors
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
			const s = string.char(
				45,
				32,
				82,
				101,
				109,
				111,
				118,
				101,
				100,
				32,
				104,
				101,
				114,
				111,
				98,
				114,
				105,
				110,
				101,
			);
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
