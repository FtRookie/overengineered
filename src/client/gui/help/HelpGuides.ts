import { HelpArticle } from "client/gui/help/HelpArticle";
import { tipGroups } from "client/IngameTips";
import { rules } from "client/Rules";
import type { HelpArticleDefinition } from "client/gui/help/HelpArticle";

export class HelpGettingStarted extends HelpArticle {
	constructor(gui: HelpArticleDefinition) {
		super(gui);

		this.addPage("Welcome");
		{
			this.addHeader("Your plot");
			this.addBody(
				"You build machines out of blocks on your own plot. Wires between blocks make them move, and ride mode lets you try the machine out.",
			);
		}
		this.addPage("The top bar");
		{
			this.addHeader("Run and Save");
			this.addBody("Press {ui:Top.Run} to ride what you built. Leave the ride to come back and keep building.");
			this.addBody("Press {ui:Top.Save} to save your build to a slot, or to load one you saved before.");
			this.addBody("Press {key:help} any time to open this help again.");
		}
	}
}

export class HelpBuilding extends HelpArticle {
	constructor(gui: HelpArticleDefinition) {
		super(gui);

		this.addPage("Placing blocks");
		{
			this.addHeader("The block menu");
			this.addBody("With the Building tool, pick a block from the block menu. Search finds it by name.");
			this.addBody({
				Desktop:
					"Click to place it. {key:build_rotateX}, {key:build_rotateY} and {key:build_rotateZ} turn it. Hold {key:build_grid_hold_off} to place it off the grid.",
				Touch: "Tap where it should go, then press + to place it. X, Y and Z turn it.",
				Gamepad:
					"Press {key:build_place} to place it. {key:build_rotateX}, {key:build_rotateY} and {key:build_rotateZ} turn it.",
			});
		}
		this.addPage("Learning a block");
		{
			this.addHeader("See it in action");
			this.addBody("The following blocks have a demo. Hold the block in the block menu to watch it work.");
			this.addBody("AESA Radar, Radar Section, Radial Radar and Particle Emitter");
		}
	}
}

export class HelpAboutGame extends HelpArticle {
	constructor(gui: HelpArticleDefinition) {
		super(gui);

		this.addPage("Where it came from");
		{
			this.addHeader("From Build A Plane To Crash to Underengineered");
			this.addBody(
				"<b>Maks_gaming</b> first made <b>Build A Plane To Crash</b>. Its successor, <b>Plane Engineers</b>, was made by <b>Maks_gaming</b>, <b>i3ym</b> and <b>samlovebutter</b>. The two games share no code: Build A Plane To Crash was written in Lua, and Plane Engineers in TypeScript.",
			);
			this.addBody(
				"Plane Engineers became <b>Overengineered</b>, and its developers made the game open source, so its code is public on GitHub and players could contribute to it.",
			);
			this.addBody(
				"The developers later left Roblox and archived Overengineered. <b>Underengineered</b>, the game you are playing, is a fork of it.",
			);
		}
		this.addPage("The takedowns");
		{
			this.addHeader("What the claims said");
			this.addBody(
				"The developer of Plane Crazy filed DMCA takedown notices with Roblox against Plane Engineers and Overengineered. They claimed the wing physics, the interface and a mobile controller were copied, and that the game was being uploaded again on other accounts.",
			);
			this.addBody(
				"No evidence came with those claims, and the game's code is public. People on the Plane Crazy side searched it for stolen assets, and one of them later said they found none.",
			);
			this.addBody(
				"Roblox's copyright team reviewed the claim twice, and both times found the game to be original.",
			);
		}
		{
			this.addHeader("What happened next");
			this.addBody(
				"Disputing each claim took 14 days, and the game was down the whole time. <b>Test Engineers</b>, opened to the public in the meantime, was taken down by a claim as well. The developers' accounts were banned because of the claims, so the game was uploaded again from new ones.",
			);
			this.addBody(
				"The Plane Engineers side then struck videos by Plane Crazy YouTubers, saying the Plane Crazy developer had done the same to their creators first. They offered to lift the strikes if the creators agreed to a list of conditions on a recorded call. Nobody agreed, and several attempts at mediation failed.",
			);
			this.addBody(
				"Most of this record comes from the original developers' own messages and screenshots. Roblox's two reviews and the admission that no stolen assets were found are the parts that do not rest on their word.",
			);
		}
	}
}

export class HelpRules extends HelpArticle {
	constructor(gui: HelpArticleDefinition) {
		super(gui);

		this.addPage("Rules");
		rules.forEach(({ header, text }, i) => {
			this.addHeader(`${i + 1}. ${header}`);
			this.addBody(text);
		});
	}
}

export class HelpTips extends HelpArticle {
	constructor(gui: HelpArticleDefinition) {
		super(gui);

		for (const group of tipGroups) {
			this.addPage(group.name);
			for (const tip of group.tips) this.addBody(`- ${tip}`);
		}
	}
}

export class HelpBuildingTool extends HelpArticle {
	constructor(gui: HelpArticleDefinition) {
		super(gui);

		this.addPage("Finding blocks");
		{
			this.addHeader("Search, favorites and the pipette");
			this.addBody({
				Desktop: "Press {key:build_block_search} to jump to the search box in the block menu.",
				Touch: "Tap the search box at the top of the block menu to find a block by name.",
				Gamepad: "Use the search box at the top of the block menu to find a block by name.",
			});
			this.addBody(
				"Press the star next to a block's name to make it a favorite. Favorites get their own group at the top of the menu.",
			);
			this.addBody(
				"Press the pipette at the top of the block menu, then point at a block in the world to select that type.",
			);
			this.addBody(
				"Each block button shows how many you have placed and how many you can place, like <b>3/10</b>. A lock means you can't use that block yet. Press it to see why.",
			);
		}
		this.addPage("Turning and the grid");
		{
			this.addHeader("Lining blocks up");
			this.addBody({
				Desktop:
					"Each press of {key:build_rotateX}, {key:build_rotateY} or {key:build_rotateZ} turns the block a quarter turn (90 degrees).",
				Touch: "Each press of the X, Y or Z button turns the block a quarter turn (90 degrees).",
				Gamepad:
					"Each press of {key:build_rotateX}, {key:build_rotateY} or {key:build_rotateZ} turns the block a quarter turn (90 degrees).",
			});
			this.addBody(
				"The new block sits against the face you point at. Choosing a different block resets its rotation.",
			);
			this.addBody({
				Desktop:
					"The grid is the step blocks snap to. {key:build_grid_size_down} makes it half as big, and {key:build_grid_size_up} makes it twice as big.",
				Touch: "The grid is the step blocks snap to. Change it with {ui:TopRight.Grid}.",
				Gamepad: "The grid is the step blocks snap to. Change it with {ui:TopRight.Grid}.",
			});
		}
		this.addPage("Copying a block");
		{
			this.addHeader("Pick from the world");
			this.addBody({
				Desktop:
					"Point at a placed block and press {key:build_pick} or the middle mouse button. The tool selects that block with its color and material.",
				Touch: "Use the pipette in the block menu to select a block you can see.",
				Gamepad: "Use the pipette in the block menu to select a block you can see.",
			});
			this.addBody({
				Desktop:
					"If the block is on your plot, you also copy its rotation and size. This is how to place more blocks at a size you set with the Editing tool.",
				Touch: "The color and material bar at the bottom has its own pipettes. They copy only the color or only the material.",
				Gamepad:
					"The color and material bar at the bottom has its own pipettes. They copy only the color or only the material.",
			});
		}
		this.addPage("Placing many at once");
		{
			this.addHeader("Fill a line or an area");
			this.addBody({
				Desktop:
					"Hold Shift, press the mouse button and drag. Ghost blocks fill the space, and a number shows how many go each way. Let go to place them all.",
				Touch: "Tap where the fill starts and press ++. Tap where it should end, then press ++ again to place them all.",
				Gamepad:
					"Hold {key:build_multiplace} and aim. Ghost blocks fill the space, and {key:build_fillAxis} turns the way they go. Let go to place them all.",
			});
			this.addBody({
				Desktop:
					"The fill starts on a flat, level surface. While you drag, press {key:build_fillAxis} to switch to a standing surface.",
				Touch: "While filling, the X, Y and Z buttons switch the fill between a flat, level surface and a standing one.",
				Gamepad:
					"The fill starts on a flat, level surface. While you fill, press {key:build_fillAxis} to switch to a standing surface.",
			});
			this.addBody("A fill reaches at most 16 blocks in each direction.");
		}
		this.addPage("Mirror");
		{
			this.addHeader("Build both sides at once");
			this.addBody(
				"Press the mirror button at the top right. Turn on X, Y or Z and set where the mirror sits. Every block you place also appears on the other side.",
			);
			this.addBody(
				"Some blocks, such as a left part, are placed as their matching right part on the other side.",
			);
			this.addBody("You can turn on more than one mirror. Each one also copies the blocks the others made.");
		}
		this.addPage("When a block won't place");
		{
			this.addHeader("Blue and red");
			this.addBody(
				"The ghost block is blue when it can go there. It turns red if any part of it, or of a mirrored copy, is outside your plot.",
			);
			this.addBody(
				"If the game refuses a block, an error sound plays and a red message says why. For example, you may have reached the limit for that block.",
			);
			this.addBody(
				"To place blocks in their own colors, turn off <b>Paint placed blocks</b> in Settings. The color and material bar then hides.",
			);
		}
	}
}

export class HelpEditingTool extends HelpArticle {
	constructor(gui: HelpArticleDefinition) {
		super(gui);

		this.addPage("Selecting blocks");
		{
			this.addHeader("Pick what to edit");
			this.addBody({
				Desktop:
					"Click a block to select it. Hold Shift and click to add a block, or to remove one that is already selected. Hold the mouse button and sweep over blocks to select all of them.",
				Touch: "Tap a block to add it to your selection. Tap it again to remove it.",
				Gamepad:
					"Point at a block and press {key:selection_select} to add it. Press it on a selected block to remove it.",
			});
			this.addBody({
				Desktop:
					"Hold {key:selection_assembly} to select an assembly: every block stuck to the one you click. Hold {key:selection_machine} to select the whole machine. Hold {key:selection_box}, move the mouse to draw a box, and let go to select everything inside it.",
				Touch: "The selection buttons on the right pick one block, every block stuck to it, or the whole machine.",
				Gamepad:
					"The selection buttons on the right pick one block, every block stuck to it, or the whole machine.",
			});
			this.addBody(
				"SELECT ALL and DESELECT ALL are on the right. The selection clears when you put the tool away.",
			);
		}
		this.addPage("Moving, rotating and scaling");
		{
			this.addHeader("Handles");
			this.addBody(
				"Pick Move ({key:edit_move}), Rotate ({key:edit_rotate}) or Scale ({key:edit_scale}), then pull the handles. Press the same key again, or press Finish, to keep the change. Press Cancel to undo it.",
			);
			this.addBody({
				Desktop:
					"Hold {key:edit_move_sideways} while moving to slide flat instead of along the arrow. While scaling, hold {key:edit_scale_centerBased} to grow from the center, and hold {key:edit_scale_sameSize} to keep the shape.",
				Touch: "The SIDEWAYS, CENTERED and UNIFORM buttons change how the handles move. The camera stays still while you hold a handle.",
				Gamepad:
					"Press {key:edit_handleCursor} for a cursor that can pull the handles. The SIDEWAYS, CENTERED and UNIFORM buttons change how they move.",
			});
			this.addBody({
				Desktop:
					"Drag makes the blocks follow your cursor and sit on the surface under it. Left click to drop them. A quick right click cancels.",
				Touch: "Drag moves the blocks to where you tap, onto the surface there. Snap to grid lines them up with the grid.",
				Gamepad: "Snap to grid lines the blocks up with the grid.",
			});
			this.addBody(
				"The edit is refused if it leaves your plot, or if a block gets bigger than <b>512x</b> or smaller than <b>1/128x</b>. A red box shows the problem.",
			);
		}
		this.addPage("Copy, paste and flip");
		{
			this.addHeader("Making copies");
			this.addBody(
				"Press {key:edit_copy} to copy the selection. Press {key:edit_paste} to make blue copies, move them into place, then press {key:edit_paste} again or Finish to place them.",
			);
			this.addBody("Wires between the copied blocks are copied too. The new blocks stay selected.");
			this.addBody(
				"MIRROR X ({key:edit_mirrorX}), MIRROR Y ({key:edit_mirrorY}) and MIRROR Z ({key:edit_mirrorZ}) flip the selected blocks in place. Their wires are kept.",
			);
		}
		this.addPage("Paint, collision and delete");
		{
			this.addHeader("More buttons");
			this.addBody(
				"Paint ({key:edit_paint}) changes the color and material of the selection. Collider turns collision on or off for it. Press Confirm to keep the change or Cancel to undo it.",
			);
			this.addBody("Delete ({key:edit_delete}) removes the selected blocks.");
			this.addBody("When mirror planes are on, moving, pasting and deleting also change the mirrored copies.");
		}
	}
}

export class HelpDeletingTool extends HelpArticle {
	constructor(gui: HelpArticleDefinition) {
		super(gui);

		this.addPage("Deleting blocks");
		{
			this.addHeader("Remove what you point at");
			this.addBody({
				Desktop:
					"Click a block to delete it right away. Hold the mouse button and sweep over blocks to delete all of them.",
				Touch: "Tap a block to highlight it, then press the red delete button on the right.",
				Gamepad: "Point at a block and press {key:selection_select} to delete it right away.",
			});
			this.addBody({
				Desktop:
					"Hold {key:selection_assembly} to delete every block stuck to the one you click, {key:selection_machine} for the whole machine, or {key:selection_box} to draw a box.",
				Touch: "The selection buttons on the right pick every block stuck together, or the whole machine.",
				Gamepad: "The selection buttons on the right pick every block stuck together, or the whole machine.",
			});
			this.addBody("When mirror planes are on, the mirrored copies are deleted too.");
		}
		this.addPage("Clear plot");
		{
			this.addHeader("Start over");
			this.addBody({
				Desktop: "The clear plot button deletes every block on your plot. The game asks you to confirm first.",
				Touch: "The clear plot button deletes every block on your plot. The game asks you to confirm first.",
				Gamepad:
					"Press {key:delete_clearPlot} to delete every block on your plot. The game asks you to confirm first.",
			});
		}
	}
}

export class HelpConfiguringTool extends HelpArticle {
	constructor(gui: HelpArticleDefinition) {
		super(gui);

		this.addPage("Choosing blocks");
		{
			this.addHeader("What you can configure");
			this.addBody(
				"The Configuring tool changes a block's settings. Only blocks that have settings can be selected.",
			);
			this.addBody({
				Desktop: "Click a block to select it. Hold Shift and click to add more blocks, or to remove one.",
				Touch: "Tap a block to select it. Tap more blocks to add them. Tap a selected block again to remove it.",
				Gamepad:
					"Point at a block and press {key:selection_select} to select it. Do it again on more blocks to add them.",
			});
			this.addBody(
				"You can only select blocks of the same type together. A number like <b>x3</b> shows how many are selected.",
			);
		}
		this.addPage("Changing settings");
		{
			this.addHeader("The settings panel");
			this.addBody(
				"The panel on the left shows the selected blocks' settings. A change applies to every selected block.",
			);
			this.addBody(
				"An input that has a wire shows an arrow button instead of a value. With one block selected, press it to jump to the block the wire comes from.",
			);
			this.addBody(
				"Some number settings can be set to change with keys. Each key gets its own number, and in ride mode pressing the key moves the setting to that number.",
			);
			this.addBody("Some blocks have a <b>Preview</b> button that shows what the settings will do.");
		}
		this.addPage("Copy, paste and reset");
		{
			this.addHeader("Reusing settings");
			this.addBody({
				Desktop:
					"Press {key:config_copy} to copy the first selected block's settings. Select blocks of the same type and press {key:config_paste} to paste them. {key:config_reset} sets the selected blocks back to their defaults.",
				Touch: "Use the Copy, Paste and Reset buttons at the top of the settings panel. Paste works only on blocks of the same type as the copied one.",
				Gamepad:
					"Use the Copy, Paste and Reset buttons at the top of the settings panel. Paste works only on blocks of the same type as the copied one.",
			});
		}
	}
}

export class HelpPaintingTool extends HelpArticle {
	constructor(gui: HelpArticleDefinition) {
		super(gui);

		this.addPage("Painting blocks");
		{
			this.addHeader("Color and material");
			this.addBody(
				"The Painting tool gives blocks a color and a material. Pick both with the two buttons at the bottom of the screen.",
			);
			this.addBody({
				Desktop: "Click a block to paint it. Hold the mouse button and move over blocks to paint many at once.",
				Touch: "Tap a block to paint it.",
				Gamepad: "Point at a block and press {key:selection_select} to paint it.",
			});
			this.addBody(
				"The <b>Colors</b> and <b>Materials</b> switches at the top choose what gets painted. Turn one off to change only the other.",
			);
			this.addBody("<b>PAINT COLORS</b> and <b>PAINT MATERIALS</b> on the right paint every block on your plot.");
		}
		this.addPage("Materials");
		{
			this.addHeader("More than looks");
			this.addBody(
				"A material also changes how a block behaves: how heavy it is, how much it slides and how much it bounces.",
			);
			this.addBody("Search the material list to find a material by name.");
			this.addBody("The color picker can also make a color see-through. Type a hex code to get an exact color.");
		}
		this.addPage("Copying paint");
		{
			this.addHeader("Pick from a block");
			this.addBody({
				Desktop:
					"Point at a block and press {key:paint_pick} or the middle mouse button to copy its color and material.",
				Touch: "Press the pipette on the color or material button, then tap a block to copy that part of its paint.",
				Gamepad: "Point at a block and press {key:paint_pick} to copy its color and material.",
			});
			this.addBody("The pipette on each button copies only the color or only the material.");
		}
	}
}

export class HelpWeldingTool extends HelpArticle {
	constructor(gui: HelpArticleDefinition) {
		super(gui);

		this.addPage("What welds do");
		{
			this.addHeader("Blocks that touch");
			this.addBody(
				"Blocks that touch are welded, which means they are held together. The Welding tool lets you weld or unweld each pair.",
			);
			this.addBody(
				"Unweld blocks to let them come apart or move on their own. Weld them again to fix them in place.",
			);
			this.addBody(
				"Every welded part gets a marker. A line joins two markers: white means welded, red means unwelded. You can change these colors in Settings.",
			);
		}
		this.addPage("Switching a weld");
		{
			this.addHeader("Using the markers");
			this.addBody({
				Desktop:
					"Drag from one marker to another and let go to switch the weld between them. While you drag, right-click another marker to switch that one too.",
				Touch: "Tap one marker, then a second one, to switch the weld between them. Press Cancel to start over.",
				Gamepad:
					"Press {key:weld_markerSelection} to turn on marker selection. Select a first marker, then a second one, to switch the weld between them.",
			});
			this.addBody(
				"Choosing the same marker twice switches every weld on that part. If they are all welded, they all unweld. If not, they all weld.",
			);
		}
		this.addPage("The whole plot");
		{
			this.addHeader("Weld all and unweld all");
			this.addBody(
				"<b>WELD ALL</b> welds every pair of touching blocks. <b>UNWELD ALL</b> separates every block from the blocks it touches. Both ask first, and you can undo them.",
			);
			this.addBody({
				Desktop: "Hold {key:weld_hideWires} to hide the lines so you can see the markers.",
				Touch: "Undo takes back any weld change.",
				Gamepad: "Undo takes back any weld change.",
			});
		}
	}
}

export class HelpShapeTool extends HelpArticle {
	constructor(gui: HelpArticleDefinition) {
		super(gui);

		this.addPage("What it builds");
		{
			this.addHeader("Triangles, lines and polygons");
			this.addBody(
				"The Shape tool builds a shape between points you place. Pick Triangle, Line or Polygon from the row at the bottom.",
			);
			this.addBody(
				"Triangles and polygons are made of wedge or wing blocks. A line is one long block, such as a block, cylinder, rope or truss.",
			);
			this.addBody(
				"Pick the block from the tool's own block menu. Picking a line block switches to Line, and picking a wedge or wing switches to Triangle. Changing the shape clears the points you placed.",
			);
		}
		this.addPage("Placing points");
		{
			this.addHeader("Point by point");
			this.addBody({
				Desktop:
					"Click to place a point. Press Undo Point to take the last one back, or Cancel to clear them all.",
				Touch: "Tap where the point should go, then press + to place it. Undo Point takes the last one back.",
				Gamepad:
					"Press {key:polygon_addPoint} to place a point and {key:polygon_undoPoint} to take the last one back.",
			});
			this.addBody(
				"Points snap to block corners, to the middle of faces and edges, and to the middle of a cylinder's end.",
			);
			const placed =
				"A triangle is placed as soon as its third point is down. A line is placed on its second point.";
			this.addBody({
				Desktop: `${placed} Hold Shift while you click that point to start the next shape from there.`,
				Touch: placed,
				Gamepad: placed,
			});
			this.addBody(
				"A blue preview can be placed. A red one cannot, often because part of it is outside your plot. A point placed outside the plot clears all the points.",
			);
		}
		this.addPage("Finishing a polygon");
		{
			this.addHeader("Closing the shape");
			this.addBody(
				"A polygon can have as many points as you want. To finish it, place a point on the first point again, or press Confirm.",
			);
			this.addBody(
				"The outline must not cross itself. If the points are not flat, they are flattened, and a yellow message says by how much.",
			);
			this.addBody(
				"Polygons with only right-angle corners, like rectangles, are built from square blocks instead of wedges.",
			);
		}
		this.addPage("Editing what you built");
		{
			this.addHeader("Moving points");
			this.addBody(
				"Press Edit and point at a triangle, rectangle or line. Click a corner to pick it, an edge to pick both its ends, or the middle to pick all of it.",
			);
			this.addBody({
				Desktop: "Hold Shift while clicking to pick more. Pull an arrow to move what you picked.",
				Touch: "Turn on Pick Several to pick more. Pull an arrow to move what you picked.",
				Gamepad:
					"Turn on Pick Several to pick more. Press {key:edit_handleCursor} for a cursor, then pull an arrow to move what you picked.",
			});
			this.addBody(
				"Everything that shares a point moves with it. The Points window shows where it is on your plot, and you can type a new place there.",
			);
			this.addHeader("Building on");
			this.addBody(
				"Extend starts a triangle on the edge you picked, so each click adds one more. Press Cancel to stop. Fill covers the points you picked, going around them.",
			);
			this.addBody(
				"Flatten puts 4 or more points on one flat plane. Project puts them on the surface you click next.",
			);
		}
		this.addPage("Locks and folds");
		{
			this.addHeader("Staying level");
			this.addBody(
				"Lock Y keeps each new point at the height of the one before, even in mid-air. Lock X and Lock Z do the same for the other two directions. Locks also hold when you move points or flatten them.",
			);
			this.addHeader("Closing gaps");
			this.addBody(
				"Thick plates leave a gap on the outside of a fold. Seal Folds puts a cylinder along each fold you build, which counts as one more block.",
			);
		}
		this.addPage("Facing and thickness");
		{
			this.addHeader("Which way it faces");
			this.addBody("A red stick shows which way the shape faces. By default it faces you.");
			this.addBody(
				"Turn on Manual Winding to let the order of your points decide instead. Flip Normal turns the shape to face the other way.",
			);
			this.addBody(
				"Align Top, Align Center and Align Bottom set where the points sit in the shape's thickness: on the face the stick points out of, in the middle, or on the other face.",
			);
			this.addBody("Set <b>Shape Thickness</b> in {ui:TopRight.Grid}.");
			this.addBody({
				Desktop: "Press {key:polygon_rotate} to try a different way of building the same shape from blocks.",
				Touch: "Press Rotate to try a different way of building the same shape from blocks.",
				Gamepad:
					"Press {key:polygon_rotate} to try a different way of building the shape. {key:polygon_winding} switches Manual Winding, {key:polygon_flip} switches Flip Normal, and {key:polygon_alignment} changes the alignment.",
			});
		}
		this.addPage("Precision mode and more");
		{
			this.addHeader("Fixing points");
			this.addBody(
				"With Precision mode on, a finished shape waits instead of placing right away. Arrows appear on each point so you can move it. Press Confirm when it looks right.",
			);
			this.addBody({
				Desktop:
					"Press {key:polygon_pick} or the middle mouse button on a block to copy its color and material.",
				Touch: "Mirror mode works with this tool too.",
				Gamepad: "Mirror mode works with this tool too.",
			});
			this.addBody(
				"A rope is at most 50 studs long. A longer line stops at 50 studs, counted from the first point.",
			);
		}
	}
}

export class HelpGroupTool extends HelpArticle {
	constructor(gui: HelpArticleDefinition) {
		super(gui);

		this.addPage("Making a group");
		{
			this.addHeader("Name a set of blocks");
			this.addBody(
				"{ui:TopRight.Groups} opens the Groups window, and pressed again takes you back to your tool.",
			);
			this.addBody({
				Desktop:
					"Click blocks to select them. Hold {key:selection_assembly} to grab everything stuck to a block, {key:selection_machine} for the whole machine, or {key:selection_box} to draw a box.",
				Touch: "Tap blocks to select them. The selection buttons on the right pick every block stuck together, or the whole machine.",
				Gamepad: "Point at a block and press {key:selection_select} to select it.",
			});
			this.addBody(
				"Type a name in the Groups window and press +. With no name, the group is numbered. A block is in one group at most.",
			);
			this.addBody(
				"While a group is open, a new group goes inside it. Selected blocks that are already in a smaller group take that group along inside the new one.",
			);
		}
		this.addPage("Opening a group");
		{
			this.addHeader("Work on just those blocks");
			this.addBody(
				"Press the button next to a group's delete button to open it: every other block fades, and the groups inside it stay part of it. Press it again to go back to the whole build.",
			);
			this.addBody(
				"While a group is open, every tool works only on its blocks, and blocks you place join it. It stays open when you switch tools.",
			);
			this.addBody(
				"A key for Isolate open group, set in Settings, Keybinds, hides the other blocks instead of fading them.",
			);
			this.addBody("Group fade in Settings, Interface sets how see-through the other blocks are.");
		}
		this.addPage("Hiding and locking");
		{
			this.addBody(
				"The eye hides a group without opening it, and the lock keeps its blocks from being selected or changed. Both also cover the groups inside it, and both reset when you leave the game.",
			);
			this.addBody("The arrow folds the groups inside a group away in the list.");
			this.addBody(
				"Settings, Keybinds has keys to open or hide the group under the cursor, to close the open group and to isolate it. None is set until you pick one.",
			);
		}
		this.addPage("Renaming and removing");
		{
			this.addBody("Double-click a group's name to rename it.");
			this.addBody(
				"Drag a group by the dots on its left. Drop it on the top or bottom of another group to put it above or below, or on the middle to put it inside.",
			);
			this.addBody(
				"Type a name with a slash, like Car/Wheels, to move the group inside another one. Start it with a slash to move it out to the top.",
			);
			this.addBody("The delete button removes the group but keeps its blocks, which join the group around it.");
		}
	}
}

export class HelpWiring extends HelpArticle {
	constructor(gui: HelpArticleDefinition) {
		super(gui);

		this.addPage("Connecting blocks");
		{
			this.addHeader("Outputs go into inputs");
			this.addBody(
				"Logic blocks pass values to each other. With the Wiring tool, every block shows its markers. A wire always runs from an output to an input.",
			);
			this.addBody({
				Desktop:
					"Drag from an output marker and let go on an input marker. To wire one output to several inputs, right-click each input while you are still dragging.",
				Touch: "Tap an output marker, then an input marker. The selected output turns red. Tap it again, or press Cancel, to stop.",
				Gamepad:
					"Press {key:wire_markerSelection} to pick markers, then select an output marker and an input marker to connect them.",
			});
		}
		this.addPage("Marker colors");
		{
			this.addHeader("Types must match");
			this.addBody(
				"A marker's color shows the type of value it carries, such as a number or true/false. A marker that keeps changing color can take more than one type.",
			);
			this.addBody(
				"While you hold a wire, only the inputs it can connect to stay visible. Once you connect it, the block's other markers in the same group switch to the wire's type.",
			);
		}
		this.addPage("One wire per input");
		{
			this.addHeader("Inputs take one, outputs take many");
			this.addBody("An output can feed as many inputs as you like. An input takes only one wire.");
			this.addBody({
				Desktop: "Click an input to disconnect it.",
				Touch: "Tap an input on its own to disconnect it.",
				Gamepad: "Select an input on its own to disconnect it.",
			});
		}
		this.addPage("Inputs you don't wire");
		{
			this.addHeader("Settings and hiding");
			this.addBody(
				"An input with no wire uses the value set with the Configuring tool. Some settings have no marker and can only be set there.",
			);
			this.addBody({
				Desktop:
					"Hold {key:wire_hideConnected}, or press Hide Connected on the right, to hide inputs that already have a wire.",
				Touch: "Press Hide Connected on the right to hide inputs that already have a wire.",
				Gamepad: "Press Hide Connected on the right to hide inputs that already have a wire.",
			});
		}
	}
}
