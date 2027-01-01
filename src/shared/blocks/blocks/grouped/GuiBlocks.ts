import { RunService, TweenService, UserInputService } from "@rbxts/services";
import { Colors } from "engine/shared/Colors";
import { Element } from "engine/shared/Element";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { inferEnumLogicType } from "shared/blockLogic/BlockLogicTypes";
import { isCustomBlockLogicValueResult } from "shared/blockLogic/BlockLogicValueStorage";
import { ConfigSequences } from "shared/blockLogic/ConfigSequences";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { dataToString } from "shared/blocks/blocks/ScreenBlock";
import type { MainScreenLayout } from "client/gui/MainScreenLayout";
import type { BlockConfigPart } from "shared/blockLogic/BlockConfig";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { BlockBuilder } from "shared/blocks/Block";

const definitionText = {
	inputOrder: [
		"visible",
		"rounding",
		"text",
		"fontSize",
		"position",
		"anchor",
		"rotation",
		"textColor",
		"textTransparency",
		"backgroundColor",
		"backgroundTransparency",
		"format",
		"zIndex",
	],
	input: {
		visible: {
			displayName: "Visible",
			types: {
				bool: { config: true },
			},
		},
		rounding: {
			displayName: "Rounding",
			tooltip: "How round the corners are; 0.5 is fully round.",
			types: {
				number: { config: 0, clamp: { showAsSlider: true, min: 0, max: 0.5, step: 0.01 } },
			},
		},
		text: {
			displayName: "Text",
			types: {
				...BlockConfigDefinitions.string,
				...BlockConfigDefinitions.number,
				...BlockConfigDefinitions.bool,
				...BlockConfigDefinitions.byte,
				...BlockConfigDefinitions.vector3,
				...BlockConfigDefinitions.color,
			},
		},
		fontSize: {
			displayName: "Font Size",
			unit: "pt",
			types: {
				number: { config: 14 },
			},
		},
		position: {
			displayName: "Position",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		anchor: {
			displayName: "Anchor",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		rotation: {
			displayName: "Rotation",
			unit: "degrees",
			types: {
				number: { config: 0 },
			},
		},
		textColor: {
			displayName: "Text Color",
			types: {
				color: { config: Colors.white },
			},
		},
		textTransparency: {
			displayName: "Text Transparency",
			types: {
				number: { config: 0 },
			},
		},
		backgroundColor: {
			displayName: "Background Color",
			types: {
				color: { config: Colors.black },
			},
		},
		backgroundTransparency: {
			displayName: "Background Transparency",
			types: {
				number: { config: 1 },
			},
		},
		format: {
			displayName: "Format",
			types: {
				string: { config: "{}" },
			},
		},
		zIndex: {
			displayName: "Z Index",
			types: {
				number: { config: 0 },
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

const definitionImage = {
	inputOrder: [
		"visible",
		"rounding",
		"image",
		"position",
		"size",
		"anchor",
		"rotation",
		"backgroundColor",
		"backgroundTransparency",
		"zIndex",
	],
	input: {
		visible: {
			displayName: "Visible",
			types: {
				bool: { config: true },
			},
		},
		rounding: {
			displayName: "Rounding",
			tooltip: "How round the corners are; 0.5 is fully round.",
			types: {
				number: { config: 0, clamp: { showAsSlider: true, min: 0, max: 0.5, step: 0.01 } },
			},
		},
		image: {
			displayName: "Image ID",
			types: {
				string: { config: "17407819496", imageId: true },
			},
		},
		position: {
			displayName: "Position",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		size: {
			displayName: "Size",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		anchor: {
			displayName: "Anchor",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		rotation: {
			displayName: "Rotation",
			unit: "degrees",
			types: {
				number: { config: 0 },
			},
		},
		backgroundColor: {
			displayName: "Background Color",
			types: {
				color: { config: Colors.black },
			},
		},
		backgroundTransparency: {
			displayName: "Background Transparency",
			types: {
				number: { config: 1 },
			},
		},
		zIndex: {
			displayName: "Z Index",
			types: {
				number: { config: 0 },
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

const definitionButton = {
	inputOrder: [
		"visible",
		"rounding",
		"text",
		"position",
		"size",
		"anchor",
		"rotation",
		"textColor",
		"textTransparency",
		"backgroundColor",
		"backgroundTransparency",
		"zIndex",
	],
	input: {
		visible: {
			displayName: "Visible",
			types: {
				bool: { config: true },
			},
		},
		rounding: {
			displayName: "Rounding",
			tooltip: "How round the corners are; 0.5 is fully round.",
			types: {
				number: { config: 0, clamp: { showAsSlider: true, min: 0, max: 0.5, step: 0.01 } },
			},
		},
		text: {
			displayName: "Text",
			types: {
				...BlockConfigDefinitions.string,
				...BlockConfigDefinitions.number,
				...BlockConfigDefinitions.bool,
				...BlockConfigDefinitions.byte,
				...BlockConfigDefinitions.vector3,
				...BlockConfigDefinitions.color,
			},
		},
		position: {
			displayName: "Position",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		size: {
			displayName: "Size",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.1, 0.2) },
			},
		},
		anchor: {
			displayName: "Anchor",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		rotation: {
			displayName: "Rotation",
			unit: "degrees",
			types: {
				number: { config: 0 },
			},
		},
		textColor: {
			displayName: "Text Color",
			types: {
				color: { config: Colors.white },
			},
		},
		textTransparency: {
			displayName: "Text Transparency",
			types: {
				number: { config: 0 },
			},
		},
		backgroundColor: {
			displayName: "Background Color",
			types: {
				color: { config: Colors.black },
			},
		},
		backgroundTransparency: {
			displayName: "Background Transparency",
			types: {
				number: { config: 0 },
			},
		},
		zIndex: {
			displayName: "Z Index",
			types: {
				number: { config: 0 },
			},
		},
	},
	output: {
		pressed: {
			displayName: "Pressed",
			types: ["bool"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

const definitionTextBox = {
	inputOrder: [
		"visible",
		"rounding",
		"placeholder",
		"position",
		"size",
		"anchor",
		"rotation",
		"textColor",
		"textTransparency",
		"backgroundColor",
		"backgroundTransparency",
		"zIndex",
	],
	input: {
		visible: {
			displayName: "Visible",
			types: {
				bool: { config: true },
			},
		},
		rounding: {
			displayName: "Rounding",
			tooltip: "How round the corners are; 0.5 is fully round.",
			types: {
				number: { config: 0, clamp: { showAsSlider: true, min: 0, max: 0.5, step: 0.01 } },
			},
		},
		placeholder: {
			displayName: "Placeholder",
			tooltip: "Shown in the box while it is empty",
			types: {
				string: { config: "Type here" },
			},
		},
		position: {
			displayName: "Position",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		size: {
			displayName: "Size",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.2, 0.06) },
			},
		},
		anchor: {
			displayName: "Anchor",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		rotation: {
			displayName: "Rotation",
			unit: "degrees",
			types: {
				number: { config: 0 },
			},
		},
		textColor: {
			displayName: "Text Color",
			types: {
				color: { config: Colors.white },
			},
		},
		textTransparency: {
			displayName: "Text Transparency",
			types: {
				number: { config: 0 },
			},
		},
		backgroundColor: {
			displayName: "Background Color",
			types: {
				color: { config: Colors.black },
			},
		},
		backgroundTransparency: {
			displayName: "Background Transparency",
			types: {
				number: { config: 0 },
			},
		},
		zIndex: {
			displayName: "Z Index",
			types: {
				number: { config: 0 },
			},
		},
	},
	output: {
		text: {
			displayName: "Text",
			tooltip: "What was typed, sent when you press Enter or click away from the box",
			types: ["string"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

const definitionSwitch = {
	inputOrder: [
		"visible",
		"startState",
		"override",
		"rounding",
		"position",
		"size",
		"anchor",
		"rotation",
		"thumbColor",
		"thumbTransparency",
		"trackColor",
		"trackTransparency",
		"zIndex",
	],
	input: {
		visible: {
			displayName: "Visible",
			types: {
				bool: { config: true },
			},
		},
		startState: {
			displayName: "Start State",
			tooltip: "Whether the switch is on when the ride starts.",
			types: {
				bool: { config: false },
			},
			connectorHidden: true,
		},
		override: {
			displayName: "Override",
			tooltip: "True or false holds the switch there. Without a value, it works normally.",
			types: BlockConfigDefinitions.any,
			configHidden: true,
		},
		rounding: {
			displayName: "Rounding",
			tooltip: "How round the corners are; 0.5 is fully round.",
			types: {
				number: { config: 0, clamp: { showAsSlider: true, min: 0, max: 0.5, step: 0.01 } },
			},
		},
		position: {
			displayName: "Position",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		size: {
			displayName: "Size",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.08, 0.06) },
			},
		},
		anchor: {
			displayName: "Anchor",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		rotation: {
			displayName: "Rotation",
			unit: "degrees",
			types: {
				number: { config: 0 },
			},
		},
		thumbColor: {
			displayName: "Thumb Color",
			tooltip: "Add a second color to tell the states apart: @ 0 is off, @ 1 is on.",
			types: {
				color: { config: Colors.white, sequence: "range" },
			},
		},
		thumbTransparency: {
			displayName: "Thumb Transparency",
			types: {
				number: { config: 0 },
			},
		},
		trackColor: {
			displayName: "Track Color",
			tooltip: "Add a second color to tell the states apart: @ 0 is off, @ 1 is on.",
			types: {
				color: { config: Colors.black, sequence: "range" },
			},
		},
		trackTransparency: {
			displayName: "Track Transparency",
			types: {
				number: { config: 0 },
			},
		},
		zIndex: {
			displayName: "Z Index",
			types: {
				number: { config: 0 },
			},
		},
	},
	output: {
		state: {
			displayName: "State",
			types: ["bool"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

const definitionBar = {
	inputOrder: [
		"visible",
		"value",
		"min",
		"max",
		"direction",
		"rounding",
		"position",
		"size",
		"anchor",
		"rotation",
		"fillColor",
		"fillTransparency",
		"backgroundColor",
		"backgroundTransparency",
		"zIndex",
	],
	input: {
		visible: {
			displayName: "Visible",
			types: {
				bool: { config: true },
			},
		},
		value: {
			displayName: "Value",
			types: BlockConfigDefinitions.number,
		},
		min: {
			displayName: "Min",
			types: {
				number: { config: 0 },
			},
		},
		max: {
			displayName: "Max",
			types: {
				number: { config: 1 },
			},
		},
		direction: {
			displayName: "Direction",
			types: {
				enum: inferEnumLogicType({
					config: "right",
					elementOrder: ["right", "left", "up", "down"],
					elements: {
						right: { displayName: "Right", tooltip: "Fills from the left edge" },
						left: { displayName: "Left", tooltip: "Fills from the right edge" },
						up: { displayName: "Up", tooltip: "Fills from the bottom edge" },
						down: { displayName: "Down", tooltip: "Fills from the top edge" },
					},
				}),
			},
			connectorHidden: true,
		},
		rounding: {
			displayName: "Rounding",
			tooltip: "How round the corners are; 0.5 is fully round.",
			types: {
				number: { config: 0, clamp: { showAsSlider: true, min: 0, max: 0.5, step: 0.01 } },
			},
		},
		position: {
			displayName: "Position",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		size: {
			displayName: "Size",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.1, 0.02) },
			},
		},
		anchor: {
			displayName: "Anchor",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		rotation: {
			displayName: "Rotation",
			unit: "degrees",
			types: {
				number: { config: 0 },
			},
		},
		fillColor: {
			displayName: "Fill Color",
			types: {
				color: { config: Colors.white },
			},
		},
		fillTransparency: {
			displayName: "Fill Transparency",
			types: {
				number: { config: 0 },
			},
		},
		backgroundColor: {
			displayName: "Background Color",
			types: {
				color: { config: Colors.black },
			},
		},
		backgroundTransparency: {
			displayName: "Background Transparency",
			types: {
				number: { config: 0 },
			},
		},
		zIndex: {
			displayName: "Z Index",
			types: {
				number: { config: 0 },
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

const definitionSlider = {
	inputOrder: [
		"visible",
		"min",
		"max",
		"step",
		"startValue",
		"springBack",
		"vertical",
		"thumbInside",
		"text",
		"rounding",
		"position",
		"size",
		"anchor",
		"thumbColor",
		"thumbTransparency",
		"trackColor",
		"trackTransparency",
		"textColor",
		"textTransparency",
		"zIndex",
	],
	input: {
		visible: {
			displayName: "Visible",
			types: {
				bool: { config: true },
			},
		},
		text: {
			displayName: "Slider Text",
			tooltip: "Shown over the track.",
			types: BlockConfigDefinitions.string,
		},
		textColor: {
			displayName: "Text Color",
			types: {
				color: { config: Colors.white },
			},
		},
		textTransparency: {
			displayName: "Text Transparency",
			types: {
				number: { config: 0 },
			},
		},
		min: {
			displayName: "Min",
			types: {
				number: { config: 0 },
			},
		},
		max: {
			displayName: "Max",
			types: {
				number: { config: 1 },
			},
		},
		step: {
			displayName: "Step",
			tooltip: "Snaps the value to multiples of this; 0 slides freely.",
			types: {
				number: { config: 0 },
			},
		},
		startValue: {
			displayName: "Start Value",
			tooltip: "The value when the ride starts, and the one it springs back to.",
			types: {
				number: { config: 0 },
			},
			connectorHidden: true,
		},
		springBack: {
			displayName: "Spring Back",
			tooltip: "Returns to the start value when released.",
			types: BlockConfigDefinitions.bool,
			connectorHidden: true,
		},
		vertical: {
			displayName: "Vertical",
			tooltip: "Slides up and down instead, with the minimum at the bottom.",
			types: BlockConfigDefinitions.bool,
			connectorHidden: true,
		},
		thumbInside: {
			displayName: "Thumb Inside Track",
			tooltip: "Keeps the whole thumb inside the track, not just its middle.",
			types: BlockConfigDefinitions.bool,
			connectorHidden: true,
		},
		rounding: {
			displayName: "Rounding",
			tooltip: "How round the corners are; 0.5 is fully round.",
			types: {
				number: { config: 0, clamp: { showAsSlider: true, min: 0, max: 0.5, step: 0.01 } },
			},
		},
		position: {
			displayName: "Position",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		size: {
			displayName: "Size",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.15, 0.03) },
			},
		},
		anchor: {
			displayName: "Anchor",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		thumbColor: {
			displayName: "Thumb Color",
			types: {
				color: { config: Colors.white },
			},
		},
		thumbTransparency: {
			displayName: "Thumb Transparency",
			types: {
				number: { config: 0 },
			},
		},
		trackColor: {
			displayName: "Track Color",
			types: {
				color: { config: Colors.black },
			},
		},
		trackTransparency: {
			displayName: "Track Transparency",
			types: {
				number: { config: 0 },
			},
		},
		zIndex: {
			displayName: "Z Index",
			types: {
				number: { config: 0 },
			},
		},
	},
	output: {
		value: {
			displayName: "Value",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

const definitionDial = {
	inputOrder: [
		"visible",
		"min",
		"max",
		"step",
		"startValue",
		"springBack",
		"sweep",
		"position",
		"size",
		"anchor",
		"notchWidth",
		"notchColor",
		"notchTransparency",
		"image",
		"dialColor",
		"dialTransparency",
		"zIndex",
	],
	input: {
		visible: {
			displayName: "Visible",
			types: {
				bool: { config: true },
			},
		},
		min: {
			displayName: "Min",
			types: {
				number: { config: 0 },
			},
		},
		max: {
			displayName: "Max",
			types: {
				number: { config: 1 },
			},
		},
		step: {
			displayName: "Step",
			tooltip: "Snaps the value to multiples of this; 0 turns freely.",
			types: {
				number: { config: 0 },
			},
		},
		startValue: {
			displayName: "Start Value",
			tooltip: "The value when the ride starts, and the one it springs back to.",
			types: {
				number: { config: 0 },
			},
			connectorHidden: true,
		},
		springBack: {
			displayName: "Spring Back",
			tooltip: "Returns to the start value when released.",
			types: BlockConfigDefinitions.bool,
			connectorHidden: true,
		},
		sweep: {
			displayName: "Sweep",
			tooltip: "How far it turns from the minimum to the maximum, centered on up.",
			unit: "degrees",
			types: {
				number: { config: 270, clamp: { showAsSlider: true, min: 10, max: 360, step: 1 } },
			},
		},
		position: {
			displayName: "Position",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		size: {
			displayName: "Size",
			tooltip: "The dial's diameter.",
			unit: "relative to screen height",
			types: {
				number: { config: 0.2 },
			},
		},
		anchor: {
			displayName: "Anchor",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		notchWidth: {
			displayName: "Notch Width",
			unit: "relative to the diameter",
			types: {
				number: { config: 0.06, clamp: { showAsSlider: true, min: 0, max: 1, step: 0.01 } },
			},
		},
		notchColor: {
			displayName: "Notch Color",
			types: {
				color: { config: Colors.white },
			},
		},
		notchTransparency: {
			displayName: "Notch Transparency",
			types: {
				number: { config: 0 },
			},
		},
		image: {
			displayName: "Image",
			tooltip: "Image ID that turns in place of the notch. Leave empty for the notch.",
			types: {
				string: { config: "", imageId: true },
			},
		},
		dialColor: {
			displayName: "Dial Color",
			types: {
				color: { config: Colors.black },
			},
		},
		dialTransparency: {
			displayName: "Dial Transparency",
			types: {
				number: { config: 0 },
			},
		},
		zIndex: {
			displayName: "Z Index",
			types: {
				number: { config: 0 },
			},
		},
	},
	output: {
		value: {
			displayName: "Value",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

const definitionJoystick = {
	inputOrder: [
		"visible",
		"position",
		"size",
		"anchor",
		"knobColor",
		"knobTransparency",
		"knobImage",
		"baseColor",
		"baseTransparency",
		"zIndex",
	],
	input: {
		visible: {
			displayName: "Visible",
			types: {
				bool: { config: true },
			},
		},
		position: {
			displayName: "Position",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.15, 0.75) },
			},
		},
		size: {
			displayName: "Size",
			unit: "relative to screen height",
			types: {
				number: { config: 0.24 },
			},
		},
		anchor: {
			displayName: "Anchor",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		knobColor: {
			displayName: "Knob Color",
			types: {
				color: { config: Colors.white },
			},
		},
		knobTransparency: {
			displayName: "Knob Transparency",
			types: {
				number: { config: 0 },
			},
		},
		knobImage: {
			displayName: "Knob Image",
			tooltip: "Image ID drawn on the knob, over its color. Leave empty for none.",
			types: {
				string: { config: "", imageId: true },
			},
		},
		baseColor: {
			displayName: "Base Color",
			types: {
				color: { config: Colors.black },
			},
		},
		baseTransparency: {
			displayName: "Base Transparency",
			types: {
				number: { config: 0.5 },
			},
		},
		zIndex: {
			displayName: "Z Index",
			types: {
				number: { config: 0 },
			},
		},
	},
	outputOrder: ["x", "y", "angle"],
	output: {
		x: {
			displayName: "X",
			types: ["number"],
		},
		y: {
			displayName: "Y",
			types: ["number"],
		},
		angle: {
			displayName: "Angle around Center",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

const definitionPanel = {
	inputOrder: ["visible", "rounding", "position", "size", "anchor", "rotation", "color", "transparency", "zIndex"],
	input: {
		visible: {
			displayName: "Visible",
			types: {
				bool: { config: true },
			},
		},
		rounding: {
			displayName: "Rounding",
			tooltip: "How round the corners are; 0.5 is fully round.",
			types: {
				number: { config: 0, clamp: { showAsSlider: true, min: 0, max: 0.5, step: 0.01 } },
			},
		},
		position: {
			displayName: "Position",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		size: {
			displayName: "Size",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.1, 0.1) },
			},
		},
		anchor: {
			displayName: "Anchor",
			unit: "Relative Vector3 (0-1)",
			types: {
				vector3: { config: new Vector3(0.5, 0.5) },
			},
		},
		rotation: {
			displayName: "Rotation",
			unit: "degrees",
			types: {
				number: { config: 0 },
			},
		},
		color: {
			displayName: "Color",
			types: {
				color: { config: Colors.black },
			},
		},
		transparency: {
			displayName: "Transparency",
			types: {
				number: { config: 0.5 },
			},
		},
		zIndex: {
			displayName: "Z Index",
			types: {
				number: { config: 0 },
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

/** A `list` input's default; the vector3 type declares one Vector3, and a list input's config holds them all */
const pointList = (...points: Vector3[]) => points as unknown as Vector3;

const definitionLine = {
	inputOrder: ["visible", "points", "curve", "thickness", "color", "zIndex"],
	input: {
		visible: {
			displayName: "Visible",
			types: {
				bool: { config: true },
			},
		},
		points: {
			displayName: "Points",
			tooltip: "Screen positions from 0 to 1. Three or more points draw a curve.",
			types: {
				vector3: { config: pointList(new Vector3(0.4, 0.5, 0), new Vector3(0.6, 0.5, 0)), list: true },
			},
			connectorHidden: true,
		},
		curve: {
			displayName: "Curve",
			tooltip: "How smoothly the line bends; 0 is sharp. Needs three or more points.",
			types: {
				number: { config: 0.5, clamp: { showAsSlider: true, min: 0, max: 1, step: 0.01 } },
			},
		},
		thickness: {
			displayName: "Thickness",
			unit: "pixels",
			types: {
				number: { config: 3, clamp: { showAsSlider: true, min: 0, max: 100, step: 1 } },
			},
		},
		color: {
			displayName: "Color",
			types: {
				color: { config: Colors.white },
			},
		},
		zIndex: {
			displayName: "Z Index",
			types: {
				number: { config: 0 },
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

//

/** Every UICorner in the block's GUI, so a thumb or fill rounds with its track */
const setRounding = (gui: GuiObject, rounding: number) => {
	for (const corner of gui.GetDescendants()) {
		if (corner.IsA("UICorner")) corner.CornerRadius = new UDim(rounding, 0);
	}
};
/** Parts inside the block's GUI (a thumb, a fill, a knob) draw one level above it */
const setZIndex = (gui: GuiObject, zIndex: number) => {
	gui.ZIndex = zIndex;
	for (const part of gui.GetDescendants()) {
		if (part.IsA("GuiObject")) part.ZIndex = zIndex + 1;
	}
};
const relative = (v: Vector3) => new UDim2(v.X, 0, v.Y, 0);

/**
 * The inputs most GUI blocks share, applied to the block's root: Visible, Position, Anchor and Z Index always, and
 * Size (a Vector3 one), Rotation and Rounding where the definition has them. Returns a setter per input it handled.
 */
const sharedSetters = (gui: GuiObject, definition: BlockLogicFullBothDefinitions) => {
	const all: { readonly [k in string]: (value: unknown) => void } = {
		visible: (v) => (gui.Visible = v as boolean),
		position: (v) => (gui.Position = relative(v as Vector3)),
		anchor: (v) => (gui.AnchorPoint = new Vector2((v as Vector3).X, (v as Vector3).Y)),
		zIndex: (v) => setZIndex(gui, v as number),
		rotation: (v) => (gui.Rotation = v as number),
		rounding: (v) => setRounding(gui, v as number),
		size: (v) => (gui.Size = relative(v as Vector3)),
	};

	const setters = new Map<string, (value: unknown) => void>();
	for (const [key, set] of pairs(all)) {
		const def = definition.input[key];
		if (!def) continue;
		// the Joystick's and the Dial's size is a diameter they apply themselves
		if (key === "size" && !def.types.vector3) continue;

		setters.set(key, set);
	}
	return setters;
};

/**
 * Draws a block's GUI on the screen and keeps its shared inputs applied. A subclass adds the inputs and outputs of
 * its own; `gui` is only created on the client, which is the only side that draws, so it reads `gui` past the same
 * `RunService.IsClient()` return.
 */
abstract class GuiLogic<T extends BlockLogicFullBothDefinitions, TGui extends GuiObject> extends BlockLogic<T> {
	protected readonly gui!: TGui;

	constructor(
		definition: T,
		block: BlockLogicArgs,
		screen: MainScreenLayout,
		create: (name: string, parent: Instance) => TGui,
	) {
		super(definition, block);
		if (!RunService.IsClient()) return;

		const gui = create(`BlockGui${block.instance?.Name}`, screen.fullScreenScaled8);
		this.gui = gui;
		// also on destroy: a machine that fails to start is destroyed without ever being enabled, so never disabled
		this.onDisable(() => gui.Destroy());
		this.onDestroy(() => gui.Destroy());

		// the definition is generic here, so each value arrives untyped and its setter knows what it is
		for (const [key, set] of sharedSetters(gui, definition)) {
			this.onk([key as keyof T["input"]], (inputs) =>
				set((inputs as unknown as { [k in string]: unknown })[key]),
			);
		}
	}
}

/** The shared inputs of a preview, read with the same fallbacks the config panel shows */
const previewShared = <TDef extends BlockLogicFullBothDefinitions>(
	gui: GuiObject,
	config: BlockCreation.DefinitionToConfig<TDef>,
	definition: TDef,
) => {
	const parts = config as unknown as { readonly [k in string]?: BlockConfigPart<keyof BlockLogicTypes.Primitives> };
	for (const [key, set] of sharedSetters(gui, definition)) {
		const types = definition.input[key].types as { readonly [k in string]?: { readonly config: unknown } };
		set(BlockCreation.defaultIfWiredUnset(parts[key] as never, types[firstKey(types)!]!.config as never));
	}
};

/**
 * Calls `moved` with the pointer from a press on `gui` until its release, then `released`; returns a disconnect, which
 * does not call `released`: it runs on disable, after the block's GUI is destroyed
 */
const bindDrag = (gui: GuiObject, moved: (position: Vector2) => void, released: () => void) => {
	const isPress = (input: InputObject) =>
		input.UserInputType === Enum.UserInputType.MouseButton1 || input.UserInputType === Enum.UserInputType.Touch;

	// the move and release listeners exist only while a drag is in progress
	let drag: RBXScriptConnection[] | undefined;
	const stop = () => {
		if (!drag) return;

		for (const c of drag) c.Disconnect();
		drag = undefined;
		released();
	};

	const began = gui.InputBegan.Connect((press) => {
		if (drag || !isPress(press)) return;

		const isTouch = press.UserInputType === Enum.UserInputType.Touch;
		moved(new Vector2(press.Position.X, press.Position.Y));
		drag = [
			UserInputService.InputChanged.Connect((input) => {
				// a touch keeps its own InputObject for the whole gesture; a mouse reports movement separately
				const follows = isTouch ? input === press : input.UserInputType === Enum.UserInputType.MouseMovement;
				if (!follows) return;

				moved(new Vector2(input.Position.X, input.Position.Y));
			}),
			UserInputService.InputEnded.Connect((input) => {
				const ends = isTouch ? input === press : input.UserInputType === Enum.UserInputType.MouseButton1;
				if (ends) stop();
			}),
		];
	});

	return () => {
		began.Disconnect();
		if (drag) for (const c of drag) c.Disconnect();
		drag = undefined;
	};
};

/** Shares of the range a D-pad press moves by where there is no step */
const dpadSteps = 20;
/**
 * Lets a gamepad select `gui` and turn it with the D-pad: `moved` gets 1 or -1 for each press, and `released` runs once
 * it is no longer selected; returns a disconnect
 */
const bindDpad = (gui: GuiObject, moved: (direction: number) => void, released: () => void) => {
	gui.Selectable = true;
	gui.SelectionBehaviorLeft = Enum.SelectionBehavior.Stop;
	gui.SelectionBehaviorRight = Enum.SelectionBehavior.Stop;

	let pressed: RBXScriptConnection | undefined;
	const gained = gui.SelectionGained.Connect(() => {
		pressed?.Disconnect();
		pressed = UserInputService.InputBegan.Connect(({ KeyCode }) => {
			if (KeyCode === Enum.KeyCode.DPadRight) moved(1);
			else if (KeyCode === Enum.KeyCode.DPadLeft) moved(-1);
		});
	});
	const lost = gui.SelectionLost.Connect(() => {
		pressed?.Disconnect();
		pressed = undefined;
		released();
	});

	return () => {
		for (const connection of [gained, lost, pressed]) connection?.Disconnect();
	};
};

const fractionOf = (value: number, min: number, max: number) => (max === min ? 0 : (value - min) / (max - min));
/** `value` held between `min` and `max`, either way round, and on a multiple of `step` from `min` */
const snap = (value: number, min: number, max: number, step: number) => {
	const low = math.min(min, max);
	const high = math.max(min, max);
	const held = math.clamp(value, low, high);
	return step > 0 ? math.clamp(min + math.round((held - min) / step) * step, low, high) : held;
};

//

const replace = (text: string, str: string, newstr: string) => {
	const idx = text.find(str)[0];
	if (idx) {
		return `${text.sub(1, idx - 1)}${newstr}${text.sub(idx + str.size())}`;
	}

	return text;
};

const createText = (Name: string, Parent: Instance) => {
	const label = Element.create("TextLabel", {
		Name,
		Font: Enum.Font.Ubuntu,
		TextColor3: Colors.white,
		AutomaticSize: Enum.AutomaticSize.XY,
		BackgroundTransparency: 1,
		Text: "",
		BorderSizePixel: 0,
		Parent,
	});
	Element.create("UICorner", { CornerRadius: new UDim(0, 0), Parent: label });
	return label;
};
@injectable
class GuiTextLogic extends GuiLogic<typeof definitionText, TextLabel> {
	constructor(block: BlockLogicArgs, @inject screen: MainScreenLayout) {
		super(definitionText, block, screen, createText);
		if (!RunService.IsClient()) return;

		const label = this.gui;
		const format = this.initializeInputCache("format");
		this.onk(["text"], ({ text }) => (label.Text = replace(format.tryGet() ?? "{}", "{}", dataToString(text))));
		this.onk(["fontSize"], ({ fontSize }) => (label.TextSize = fontSize));
		this.onk(["textColor"], ({ textColor }) => (label.TextColor3 = textColor));
		this.onk(["textTransparency"], ({ textTransparency }) => (label.TextTransparency = textTransparency));
		this.onk(["backgroundColor"], ({ backgroundColor }) => (label.BackgroundColor3 = backgroundColor));
		this.onk(
			["backgroundTransparency"],
			({ backgroundTransparency }) => (label.BackgroundTransparency = backgroundTransparency),
		);
	}
}
const previewText = BlockCreation.preview(
	definitionText,
	(parent) => createText("BlockGuiPreview", parent),
	(label, config) => {
		const def = definitionText.input;
		previewShared(label, config, definitionText);
		label.Text = replace(
			BlockCreation.defaultIfWiredUnset(config.format, def.format.types.string.config),
			"{}",
			dataToString(BlockCreation.defaultIfWiredUnset(config.text, def.text.types.string.config)),
		);
		label.TextSize = BlockCreation.defaultIfWiredUnset(config.fontSize, def.fontSize.types.number.config);
		label.TextColor3 = BlockCreation.defaultIfWiredUnset(config.textColor, def.textColor.types.color.config);
		label.TextTransparency = BlockCreation.defaultIfWiredUnset(
			config.textTransparency,
			def.textTransparency.types.number.config,
		);
		label.BackgroundColor3 = BlockCreation.defaultIfWiredUnset(
			config.backgroundColor,
			def.backgroundColor.types.color.config,
		);
		label.BackgroundTransparency = BlockCreation.defaultIfWiredUnset(
			config.backgroundTransparency,
			def.backgroundTransparency.types.number.config,
		);
	},
);

//

const createImage = (Name: string, Parent: Instance) => {
	const label = Element.create("ImageLabel", { Name, BackgroundTransparency: 1, BorderSizePixel: 0, Parent });
	Element.create("UICorner", { CornerRadius: new UDim(0, 0), Parent: label });
	return label;
};
@injectable
class GuiImageLogic extends GuiLogic<typeof definitionImage, ImageLabel> {
	constructor(block: BlockLogicArgs, @inject screen: MainScreenLayout) {
		super(definitionImage, block, screen, createImage);
		if (!RunService.IsClient()) return;

		const label = this.gui;
		this.onk(["image"], ({ image }) => (label.Image = `rbxassetid://${image}`));
		this.onk(["backgroundColor"], ({ backgroundColor }) => (label.BackgroundColor3 = backgroundColor));
		this.onk(
			["backgroundTransparency"],
			({ backgroundTransparency }) => (label.BackgroundTransparency = backgroundTransparency),
		);
	}
}
const previewImage = BlockCreation.preview(
	definitionImage,
	(parent) => createImage("BlockGuiPreview", parent),
	(label, config) => {
		const def = definitionImage.input;
		previewShared(label, config, definitionImage);
		label.Image = `rbxassetid://${BlockCreation.defaultIfWiredUnset(config.image, def.image.types.string.config)}`;
		label.BackgroundColor3 = BlockCreation.defaultIfWiredUnset(
			config.backgroundColor,
			def.backgroundColor.types.color.config,
		);
		label.BackgroundTransparency = BlockCreation.defaultIfWiredUnset(
			config.backgroundTransparency,
			def.backgroundTransparency.types.number.config,
		);
	},
);

//

const createButton = (Name: string, Parent: Instance) => {
	const button = Element.create("TextButton", {
		Name,
		Font: Enum.Font.Ubuntu,
		TextColor3: Colors.white,
		TextScaled: true,
		BackgroundTransparency: 0,
		Text: "",
		BorderSizePixel: 0,
		Parent,
	});
	Element.create("UICorner", { CornerRadius: new UDim(0, 0), Parent: button });
	return button;
};
@injectable
class GuiButtonLogic extends GuiLogic<typeof definitionButton, TextButton> {
	constructor(block: BlockLogicArgs, @inject screen: MainScreenLayout) {
		super(definitionButton, block, screen, createButton);
		if (!RunService.IsClient()) return;

		const button = this.gui;
		this.onk(["text"], ({ text }) => (button.Text = dataToString(text)));
		this.onk(["textColor"], ({ textColor }) => (button.TextColor3 = textColor));
		this.onk(["textTransparency"], ({ textTransparency }) => (button.TextTransparency = textTransparency));
		this.onk(["backgroundColor"], ({ backgroundColor }) => (button.BackgroundColor3 = backgroundColor));
		this.onk(
			["backgroundTransparency"],
			({ backgroundTransparency }) => (button.BackgroundTransparency = backgroundTransparency),
		);

		button.MouseButton1Down.Connect(() => this.output.pressed.set("bool", true));
		button.MouseButton1Up.Connect(() => this.output.pressed.set("bool", false));
		button.MouseLeave.Connect(() => this.output.pressed.set("bool", false));

		this.output.pressed.set("bool", false);
	}
}
const previewButton = BlockCreation.preview(
	definitionButton,
	(parent) => createButton("BlockGuiPreview", parent),
	(button, config) => {
		const def = definitionButton.input;
		previewShared(button, config, definitionButton);
		button.Text = dataToString(BlockCreation.defaultIfWiredUnset(config.text, def.text.types.string.config));
		button.TextColor3 = BlockCreation.defaultIfWiredUnset(config.textColor, def.textColor.types.color.config);
		button.TextTransparency = BlockCreation.defaultIfWiredUnset(
			config.textTransparency,
			def.textTransparency.types.number.config,
		);
		button.BackgroundColor3 = BlockCreation.defaultIfWiredUnset(
			config.backgroundColor,
			def.backgroundColor.types.color.config,
		);
		button.BackgroundTransparency = BlockCreation.defaultIfWiredUnset(
			config.backgroundTransparency,
			def.backgroundTransparency.types.number.config,
		);
	},
);

//

const createTextBox = (Name: string, Parent: Instance) => {
	const box = Element.create("TextBox", {
		Name,
		Font: Enum.Font.Ubuntu,
		TextColor3: Colors.white,
		PlaceholderColor3: Color3.fromRGB(150, 150, 150),
		TextScaled: true,
		ClearTextOnFocus: false,
		BackgroundTransparency: 0,
		Text: "",
		BorderSizePixel: 0,
		Parent,
	});
	Element.create("UICorner", { CornerRadius: new UDim(0, 0), Parent: box });
	return box;
};
@injectable
class GuiTextBoxLogic extends GuiLogic<typeof definitionTextBox, TextBox> {
	constructor(block: BlockLogicArgs, @inject screen: MainScreenLayout) {
		super(definitionTextBox, block, screen, createTextBox);
		if (!RunService.IsClient()) return;

		const box = this.gui;
		this.onk(["placeholder"], ({ placeholder }) => (box.PlaceholderText = placeholder));
		this.onk(["textColor"], ({ textColor }) => (box.TextColor3 = textColor));
		this.onk(["textTransparency"], ({ textTransparency }) => (box.TextTransparency = textTransparency));
		this.onk(["backgroundColor"], ({ backgroundColor }) => (box.BackgroundColor3 = backgroundColor));
		this.onk(
			["backgroundTransparency"],
			({ backgroundTransparency }) => (box.BackgroundTransparency = backgroundTransparency),
		);

		box.FocusLost.Connect(() => this.output.text.set("string", box.Text));
		this.output.text.set("string", "");
	}
}
const previewTextBox = BlockCreation.preview(
	definitionTextBox,
	(parent) => createTextBox("BlockGuiPreview", parent),
	(box, config) => {
		const def = definitionTextBox.input;
		previewShared(box, config, definitionTextBox);
		box.PlaceholderText = BlockCreation.defaultIfWiredUnset(
			config.placeholder,
			def.placeholder.types.string.config,
		);
		box.TextEditable = false;
		box.TextColor3 = BlockCreation.defaultIfWiredUnset(config.textColor, def.textColor.types.color.config);
		box.TextTransparency = BlockCreation.defaultIfWiredUnset(
			config.textTransparency,
			def.textTransparency.types.number.config,
		);
		box.BackgroundColor3 = BlockCreation.defaultIfWiredUnset(
			config.backgroundColor,
			def.backgroundColor.types.color.config,
		);
		box.BackgroundTransparency = BlockCreation.defaultIfWiredUnset(
			config.backgroundTransparency,
			def.backgroundTransparency.types.number.config,
		);
	},
);

//

type SwitchGui = TextButton & { Thumb: Frame };

const createSwitch = (Name: string, Parent: Instance): SwitchGui => {
	const track = Element.create("TextButton", { Name, Text: "", AutoButtonColor: false, BorderSizePixel: 0, Parent });
	const thumb = Element.create("Frame", {
		Name: "Thumb",
		SizeConstraint: Enum.SizeConstraint.RelativeYY,
		Size: new UDim2(1, 0, 1, 0),
		BorderSizePixel: 0,
		Parent: track,
	});
	Element.create("UICorner", { CornerRadius: new UDim(0, 0), Parent: track });
	Element.create("UICorner", { CornerRadius: new UDim(0, 0), Parent: thumb });

	return track as SwitchGui;
};
const switchTween = new TweenInfo(0.2, Enum.EasingStyle.Quad, Enum.EasingDirection.Out);
/** Each color is a config range whose color @ 0 shows off and @ 1 shows on; a single color shows both */
const setSwitchState = (
	gui: SwitchGui,
	on: boolean,
	thumbColor: ConfigSequences.ColorValue,
	trackColor: ConfigSequences.ColorValue,
	animate = false,
): readonly Tween[] => {
	const pick = on ? ConfigSequences.lastColor : ConfigSequences.firstColor;
	const thumb = {
		AnchorPoint: new Vector2(on ? 1 : 0, 0.5),
		Position: new UDim2(on ? 1 : 0, 0, 0.5, 0),
		BackgroundColor3: pick(thumbColor),
	};
	const track = { BackgroundColor3: pick(trackColor) };

	if (animate) {
		const tweens = [
			TweenService.Create(gui.Thumb, switchTween, thumb),
			TweenService.Create(gui, switchTween, track),
		];
		for (const tween of tweens) tween.Play();
		return tweens;
	}

	gui.Thumb.AnchorPoint = thumb.AnchorPoint;
	gui.Thumb.Position = thumb.Position;
	gui.Thumb.BackgroundColor3 = thumb.BackgroundColor3;
	gui.BackgroundColor3 = track.BackgroundColor3;
	return [];
};
@injectable
class GuiSwitchLogic extends GuiLogic<typeof definitionSwitch, SwitchGui> {
	constructor(block: BlockLogicArgs, @inject screen: MainScreenLayout) {
		super(definitionSwitch, block, screen, createSwitch);
		if (!RunService.IsClient()) return;

		const track = this.gui;
		/** Kept while overridden, to return to afterwards */
		let state = false;
		let override: boolean | undefined;
		let thumbColor: ConfigSequences.ColorValue = definitionSwitch.input.thumbColor.types.color.config;
		let trackColor: ConfigSequences.ColorValue = definitionSwitch.input.trackColor.types.color.config;
		let tweens: readonly Tween[] = [];
		const paint = (animate = false) => {
			for (const tween of tweens) tween.Cancel();
			tweens = setSwitchState(track, override ?? state, thumbColor, trackColor, animate);
		};
		const apply = (animate = false) => {
			paint(animate);
			this.output.state.set("bool", override ?? state);
		};

		// registered before the start state so its first paint uses the configured colors
		this.onk(["thumbColor", "trackColor"], (inputs) => {
			thumbColor = inputs.thumbColor;
			trackColor = inputs.trackColor;
			paint();
		});
		// not onk, which does not report an input losing its value
		this.onTicc((ctx) => {
			const input = this.input.override.get(ctx);
			const value =
				!isCustomBlockLogicValueResult(input) && typeIs(input.value, "boolean") ? input.value : undefined;
			if (value === override) return;

			override = value;
			apply(true);
		});
		// after the override, so that a switch overridden from the start does not slide there
		this.onkFirstInputs(["startState"], ({ startState }) => {
			state = startState;
			apply();
		});
		this.onk(
			["thumbTransparency"],
			({ thumbTransparency }) => (track.Thumb.BackgroundTransparency = thumbTransparency),
		);
		this.onk(["trackTransparency"], ({ trackTransparency }) => (track.BackgroundTransparency = trackTransparency));

		track.Activated.Connect(() => {
			if (override !== undefined) return;

			state = !state;
			apply(true);
		});
	}
}
const previewSwitch = BlockCreation.preview(
	definitionSwitch,
	(parent) => createSwitch("BlockGuiPreview", parent),
	(gui, config) => {
		const def = definitionSwitch.input;
		previewShared(gui, config, definitionSwitch);
		setSwitchState(
			gui,
			BlockCreation.defaultIfWiredUnset(config.startState, def.startState.types.bool.config),
			BlockCreation.defaultIfWiredUnset(config.thumbColor, def.thumbColor.types.color.config),
			BlockCreation.defaultIfWiredUnset(config.trackColor, def.trackColor.types.color.config),
		);
		gui.Thumb.BackgroundTransparency = BlockCreation.defaultIfWiredUnset(
			config.thumbTransparency,
			def.thumbTransparency.types.number.config,
		);
		gui.BackgroundTransparency = BlockCreation.defaultIfWiredUnset(
			config.trackTransparency,
			def.trackTransparency.types.number.config,
		);
	},
);

//

type BarDirection = (typeof definitionBar.input.direction.types.enum.elementOrder)[number];
type BarGui = Frame & { Fill: Frame };

const createBar = (Name: string, Parent: Instance): BarGui => {
	const background = Element.create("Frame", { Name, BorderSizePixel: 0, Parent });
	const fill = Element.create("Frame", { Name: "Fill", BorderSizePixel: 0, Parent: background });
	Element.create("UICorner", { CornerRadius: new UDim(0, 0), Parent: background });
	Element.create("UICorner", { CornerRadius: new UDim(0, 0), Parent: fill });

	return background as BarGui;
};
/** `fraction` is clamped to 0-1; the fill grows away from the edge `direction` names as its start */
const setBarFill = (gui: BarGui, fraction: number, direction: BarDirection) => {
	const f = math.clamp(fraction, 0, 1);
	const horizontal = direction === "right" || direction === "left";
	const fromEnd = direction === "left" || direction === "up";

	gui.Fill.AnchorPoint = horizontal ? new Vector2(fromEnd ? 1 : 0, 0) : new Vector2(0, fromEnd ? 1 : 0);
	gui.Fill.Position = horizontal ? new UDim2(fromEnd ? 1 : 0, 0, 0, 0) : new UDim2(0, 0, fromEnd ? 1 : 0, 0);
	gui.Fill.Size = horizontal ? new UDim2(f, 0, 1, 0) : new UDim2(1, 0, f, 0);
};
@injectable
class GuiBarLogic extends GuiLogic<typeof definitionBar, BarGui> {
	constructor(block: BlockLogicArgs, @inject screen: MainScreenLayout) {
		super(definitionBar, block, screen, createBar);
		if (!RunService.IsClient()) return;

		const bar = this.gui;
		this.onk(["value", "min", "max", "direction"], ({ value, min, max, direction }) =>
			setBarFill(bar, fractionOf(value, min, max), direction),
		);
		this.onk(["fillColor"], ({ fillColor }) => (bar.Fill.BackgroundColor3 = fillColor));
		this.onk(["fillTransparency"], ({ fillTransparency }) => (bar.Fill.BackgroundTransparency = fillTransparency));
		this.onk(["backgroundColor"], ({ backgroundColor }) => (bar.BackgroundColor3 = backgroundColor));
		this.onk(
			["backgroundTransparency"],
			({ backgroundTransparency }) => (bar.BackgroundTransparency = backgroundTransparency),
		);
	}
}
const previewBar = BlockCreation.preview(
	definitionBar,
	(parent) => createBar("BlockGuiPreview", parent),
	(bar, config) => {
		const def = definitionBar.input;
		previewShared(bar, config, definitionBar);

		// a wired value has nothing to show before the ride, so the preview draws the bar half full
		const min = BlockCreation.defaultIfWiredUnset(config.min, def.min.types.number.config);
		const max = BlockCreation.defaultIfWiredUnset(config.max, def.max.types.number.config);
		const value =
			config.value?.type === "wire"
				? (min + max) / 2
				: BlockCreation.defaultIfWiredUnset(config.value, def.value.types.number.config);
		setBarFill(
			bar,
			fractionOf(value, min, max),
			BlockCreation.defaultIfWiredUnset(config.direction, def.direction.types.enum.config) as BarDirection,
		);
		bar.Fill.BackgroundColor3 = BlockCreation.defaultIfWiredUnset(
			config.fillColor,
			def.fillColor.types.color.config,
		);
		bar.Fill.BackgroundTransparency = BlockCreation.defaultIfWiredUnset(
			config.fillTransparency,
			def.fillTransparency.types.number.config,
		);
		bar.BackgroundColor3 = BlockCreation.defaultIfWiredUnset(
			config.backgroundColor,
			def.backgroundColor.types.color.config,
		);
		bar.BackgroundTransparency = BlockCreation.defaultIfWiredUnset(
			config.backgroundTransparency,
			def.backgroundTransparency.types.number.config,
		);
	},
);

//

type SliderGui = Frame & { Label: TextLabel; Thumb: Frame };

const createSlider = (Name: string, Parent: Instance): SliderGui => {
	const track = Element.create("Frame", { Name, Active: true, BorderSizePixel: 0, Parent });
	Element.create("TextLabel", {
		Name: "Label",
		Font: Enum.Font.Ubuntu,
		TextColor3: Colors.white,
		TextScaled: true,
		BackgroundTransparency: 1,
		Size: new UDim2(1, 0, 1, 0),
		Text: "",
		Parent: track,
	});
	const thumb = Element.create("Frame", { Name: "Thumb", BorderSizePixel: 0, Parent: track });
	Element.create("UICorner", { CornerRadius: new UDim(0, 0), Parent: track });
	Element.create("UICorner", { CornerRadius: new UDim(0, 0), Parent: thumb });

	return track as SliderGui;
};
/** `fraction` 0-1 along the track; the thumb is a square as wide as the track is thick */
const setSliderThumb = (gui: SliderGui, fraction: number, vertical: boolean, inside: boolean) => {
	const f = math.clamp(fraction, 0, 1);
	const along = vertical ? 1 - f : f;
	const anchor = inside ? along : 0.5;
	gui.Thumb.SizeConstraint = vertical ? Enum.SizeConstraint.RelativeXX : Enum.SizeConstraint.RelativeYY;
	gui.Thumb.Size = new UDim2(1, 0, 1, 0);
	gui.Thumb.AnchorPoint = vertical ? new Vector2(0.5, anchor) : new Vector2(anchor, 0.5);
	gui.Thumb.Position = vertical ? new UDim2(0.5, 0, along, 0) : new UDim2(along, 0, 0.5, 0);
};
@injectable
class GuiSliderLogic extends GuiLogic<typeof definitionSlider, SliderGui> {
	constructor(block: BlockLogicArgs, @inject screen: MainScreenLayout) {
		super(definitionSlider, block, screen, createSlider);
		if (!RunService.IsClient()) return;

		const track = this.gui;
		let min = definitionSlider.input.min.types.number.config;
		let max = definitionSlider.input.max.types.number.config;
		let step = definitionSlider.input.step.types.number.config;
		let startValue = definitionSlider.input.startValue.types.number.config;
		let springBack = false;
		let vertical = false;
		let inside = false;
		let value = startValue;

		const set = (v: number) => {
			value = snap(v, min, max, step);
			setSliderThumb(track, fractionOf(value, min, max), vertical, inside);
			this.output.value.set("number", value);
		};

		this.onk(["min", "max", "step"], (inputs) => {
			min = inputs.min;
			max = inputs.max;
			step = inputs.step;
			set(value);
		});
		// after the range, which holds the start value within it
		this.onkFirstInputs(["startValue", "springBack", "vertical", "thumbInside"], (inputs) => {
			startValue = inputs.startValue;
			springBack = inputs.springBack;
			vertical = inputs.vertical;
			inside = inputs.thumbInside;
			set(startValue);
		});
		this.onk(["thumbColor"], ({ thumbColor }) => (track.Thumb.BackgroundColor3 = thumbColor));
		this.onk(
			["thumbTransparency"],
			({ thumbTransparency }) => (track.Thumb.BackgroundTransparency = thumbTransparency),
		);
		this.onk(["trackColor"], ({ trackColor }) => (track.BackgroundColor3 = trackColor));
		this.onk(["trackTransparency"], ({ trackTransparency }) => (track.BackgroundTransparency = trackTransparency));
		this.onk(["text"], ({ text }) => (track.Label.Text = dataToString(text)));
		this.onk(["textColor"], ({ textColor }) => (track.Label.TextColor3 = textColor));
		this.onk(["textTransparency"], ({ textTransparency }) => (track.Label.TextTransparency = textTransparency));

		const release = () => {
			if (springBack) set(startValue);
		};
		const unbind = bindDrag(
			track,
			(pointer) => {
				const origin = track.AbsolutePosition;
				const size = track.AbsoluteSize;
				const fraction = vertical ? 1 - (pointer.Y - origin.Y) / size.Y : (pointer.X - origin.X) / size.X;
				set(min + math.clamp(fraction, 0, 1) * (max - min));
			},
			release,
		);
		this.onDisable(unbind);
		this.onDisable(
			bindDpad(
				track,
				(direction) => set(value + direction * (step > 0 ? step : (max - min) / dpadSteps)),
				release,
			),
		);
	}
}
const previewSlider = BlockCreation.preview(
	definitionSlider,
	(parent) => createSlider("BlockGuiPreview", parent),
	(gui, config) => {
		const def = definitionSlider.input;
		previewShared(gui, config, definitionSlider);
		setSliderThumb(
			gui,
			fractionOf(
				BlockCreation.defaultIfWiredUnset(config.startValue, def.startValue.types.number.config),
				BlockCreation.defaultIfWiredUnset(config.min, def.min.types.number.config),
				BlockCreation.defaultIfWiredUnset(config.max, def.max.types.number.config),
			),
			BlockCreation.defaultIfWiredUnset(config.vertical, def.vertical.types.bool.config),
			BlockCreation.defaultIfWiredUnset(config.thumbInside, def.thumbInside.types.bool.config),
		);
		gui.Thumb.BackgroundColor3 = BlockCreation.defaultIfWiredUnset(
			config.thumbColor,
			def.thumbColor.types.color.config,
		);
		gui.Thumb.BackgroundTransparency = BlockCreation.defaultIfWiredUnset(
			config.thumbTransparency,
			def.thumbTransparency.types.number.config,
		);
		gui.BackgroundColor3 = BlockCreation.defaultIfWiredUnset(config.trackColor, def.trackColor.types.color.config);
		gui.BackgroundTransparency = BlockCreation.defaultIfWiredUnset(
			config.trackTransparency,
			def.trackTransparency.types.number.config,
		);
		gui.Label.Text = dataToString(BlockCreation.defaultIfWiredUnset(config.text, def.text.types.string.config));
		gui.Label.TextColor3 = BlockCreation.defaultIfWiredUnset(config.textColor, def.textColor.types.color.config);
		gui.Label.TextTransparency = BlockCreation.defaultIfWiredUnset(
			config.textTransparency,
			def.textTransparency.types.number.config,
		);
	},
);

//

type DialGui = Frame & { Face: ImageLabel & { Notch: Frame } };

const imageOf = (id: string) => (id === "" ? "" : `rbxassetid://${id}`);
/**
 * `size` as a share of the screen's height. Measured in Studio: the screen's UIScale multiplies a RelativeYY size, so
 * it is divided back out
 */
const setDiameter = (gui: GuiObject, size: number) => {
	const scale = gui.FindFirstAncestorWhichIsA("LayerCollector")?.FindFirstChildOfClass("UIScale")?.Scale ?? 1;
	gui.Size = new UDim2(size / scale, 0, size / scale, 0);
};

const createDial = (Name: string, Parent: Instance): DialGui => {
	const dial = Element.create("Frame", {
		Name,
		Active: true,
		SizeConstraint: Enum.SizeConstraint.RelativeYY,
		BorderSizePixel: 0,
		Parent,
	});
	const face = Element.create("ImageLabel", {
		Name: "Face",
		ScaleType: Enum.ScaleType.Fit,
		Size: new UDim2(1, 0, 1, 0),
		BackgroundTransparency: 1,
		BorderSizePixel: 0,
		Parent: dial,
	});
	const notch = Element.create("Frame", {
		Name: "Notch",
		AnchorPoint: new Vector2(0.5, 0),
		Position: new UDim2(0.5, 0, 0.06, 0),
		BorderSizePixel: 0,
		Parent: face,
	});
	for (const round of [dial, face, notch]) {
		Element.create("UICorner", { CornerRadius: new UDim(0.5, 0), Parent: round });
	}

	return dial as DialGui;
};
/** `fraction` 0-1 of the way through `sweep` degrees, the middle pointing up */
const setDialTurn = (gui: DialGui, fraction: number, sweep: number) =>
	(gui.Face.Rotation = (math.clamp(fraction, 0, 1) - 0.5) * sweep);
const setNotchWidth = (gui: DialGui, width: number) => (gui.Face.Notch.Size = new UDim2(width, 0, 0.3, 0));
const setDialImage = (gui: DialGui, id: string) => {
	gui.Face.Image = imageOf(id);
	gui.Face.Notch.Visible = id === "";
};
@injectable
class GuiDialLogic extends GuiLogic<typeof definitionDial, DialGui> {
	constructor(block: BlockLogicArgs, @inject screen: MainScreenLayout) {
		super(definitionDial, block, screen, createDial);
		if (!RunService.IsClient()) return;

		const dial = this.gui;
		let min = definitionDial.input.min.types.number.config;
		let max = definitionDial.input.max.types.number.config;
		let step = definitionDial.input.step.types.number.config;
		let sweep = definitionDial.input.sweep.types.number.config;
		let startValue = definitionDial.input.startValue.types.number.config;
		let springBack = false;
		let value = startValue;

		const set = (v: number) => {
			value = snap(v, min, max, step);
			setDialTurn(dial, fractionOf(value, min, max), sweep);
			this.output.value.set("number", value);
		};

		this.onk(["min", "max", "step", "sweep"], (inputs) => {
			min = inputs.min;
			max = inputs.max;
			step = inputs.step;
			sweep = inputs.sweep;
			set(value);
		});
		// after the range, which holds the start value within it
		this.onkFirstInputs(["startValue", "springBack"], (inputs) => {
			startValue = inputs.startValue;
			springBack = inputs.springBack;
			set(startValue);
		});
		this.onk(["size"], ({ size }) => setDiameter(dial, size));
		this.onk(["notchWidth"], ({ notchWidth }) => setNotchWidth(dial, notchWidth));
		this.onk(["notchColor"], ({ notchColor }) => (dial.Face.Notch.BackgroundColor3 = notchColor));
		this.onk(
			["notchTransparency"],
			({ notchTransparency }) => (dial.Face.Notch.BackgroundTransparency = notchTransparency),
		);
		this.onk(["image"], ({ image }) => setDialImage(dial, image));
		this.onk(["dialColor"], ({ dialColor }) => (dial.BackgroundColor3 = dialColor));
		this.onk(["dialTransparency"], ({ dialTransparency }) => (dial.BackgroundTransparency = dialTransparency));

		/** The pointer's angle around the center when it last moved; undefined between drags */
		let lastAngle: number | undefined;
		/** 0-1 through the sweep, before the step snaps it, so that slow turns add up */
		let turned = 0;
		const release = () => {
			lastAngle = undefined;
			if (springBack) set(startValue);
		};
		const unbind = bindDrag(
			dial,
			(pointer) => {
				const offset = pointer.sub(dial.AbsolutePosition.add(dial.AbsoluteSize.div(2)));
				// this close to the center, a pixel swings the angle
				if (offset.Magnitude < dial.AbsoluteSize.X * 0.05) return;

				const angle = math.deg(math.atan2(offset.X, -offset.Y));
				if (lastAngle === undefined) {
					lastAngle = angle;
					turned = fractionOf(value, min, max);
					return;
				}

				// the short way round, as the angle jumps from 180 to -180 at the bottom
				const delta = ((angle - lastAngle + 180) % 360) - 180;
				lastAngle = angle;
				turned = math.clamp(turned + delta / sweep, 0, 1);
				set(min + turned * (max - min));
			},
			release,
		);
		this.onDisable(unbind);
		this.onDisable(
			bindDpad(
				dial,
				(direction) => set(value + direction * (step > 0 ? step : (max - min) / dpadSteps)),
				release,
			),
		);
	}
}
const previewDial = BlockCreation.preview(
	definitionDial,
	(parent) => createDial("BlockGuiPreview", parent),
	(gui, config) => {
		const def = definitionDial.input;
		previewShared(gui, config, definitionDial);
		setDiameter(gui, BlockCreation.defaultIfWiredUnset(config.size, def.size.types.number.config));
		setDialTurn(
			gui,
			fractionOf(
				BlockCreation.defaultIfWiredUnset(config.startValue, def.startValue.types.number.config),
				BlockCreation.defaultIfWiredUnset(config.min, def.min.types.number.config),
				BlockCreation.defaultIfWiredUnset(config.max, def.max.types.number.config),
			),
			BlockCreation.defaultIfWiredUnset(config.sweep, def.sweep.types.number.config),
		);
		setNotchWidth(gui, BlockCreation.defaultIfWiredUnset(config.notchWidth, def.notchWidth.types.number.config));
		gui.Face.Notch.BackgroundColor3 = BlockCreation.defaultIfWiredUnset(
			config.notchColor,
			def.notchColor.types.color.config,
		);
		gui.Face.Notch.BackgroundTransparency = BlockCreation.defaultIfWiredUnset(
			config.notchTransparency,
			def.notchTransparency.types.number.config,
		);
		setDialImage(gui, BlockCreation.defaultIfWiredUnset(config.image, def.image.types.string.config));
		gui.BackgroundColor3 = BlockCreation.defaultIfWiredUnset(config.dialColor, def.dialColor.types.color.config);
		gui.BackgroundTransparency = BlockCreation.defaultIfWiredUnset(
			config.dialTransparency,
			def.dialTransparency.types.number.config,
		);
	},
);

//

type JoystickGui = Frame & { Knob: ImageLabel };

/** The knob's diameter as a share of the base's */
const knobShare = 0.45;

/** `direction` within the unit circle, Y up; the knob travels until its edge meets the base's */
const setJoystickKnob = (gui: JoystickGui, direction: Vector2) => {
	const reach = (1 - knobShare) / 2;
	gui.Knob.Position = new UDim2(0.5 + direction.X * reach, 0, 0.5 - direction.Y * reach, 0);
};
const createJoystick = (Name: string, Parent: Instance): JoystickGui => {
	const base = Element.create("Frame", {
		Name,
		Active: true,
		SizeConstraint: Enum.SizeConstraint.RelativeYY,
		BorderSizePixel: 0,
		Parent,
	});
	const knob = Element.create("ImageLabel", {
		Name: "Knob",
		ScaleType: Enum.ScaleType.Fit,
		AnchorPoint: new Vector2(0.5, 0.5),
		Size: new UDim2(knobShare, 0, knobShare, 0),
		BorderSizePixel: 0,
		Parent: base,
	});
	Element.create("UICorner", { CornerRadius: new UDim(0.5, 0), Parent: base });
	Element.create("UICorner", { CornerRadius: new UDim(0.5, 0), Parent: knob });
	setJoystickKnob(base as JoystickGui, Vector2.zero);

	return base as JoystickGui;
};
@injectable
class GuiJoystickLogic extends GuiLogic<typeof definitionJoystick, JoystickGui> {
	constructor(block: BlockLogicArgs, @inject screen: MainScreenLayout) {
		super(definitionJoystick, block, screen, createJoystick);
		if (!RunService.IsClient()) return;

		const base = this.gui;
		const set = (direction: Vector2) => {
			setJoystickKnob(base, direction);
			// same outputs as the Joystick Sensor: angle 0 is up and grows clockwise
			this.output.x.set("number", direction.X);
			this.output.y.set("number", direction.Y);
			this.output.angle.set(
				"number",
				direction.Magnitude > 0 ? math.deg(math.atan2(direction.X, direction.Y)) : 0,
			);
		};
		set(Vector2.zero);

		this.onk(["size"], ({ size }) => setDiameter(base, size));
		this.onk(["knobColor"], ({ knobColor }) => (base.Knob.BackgroundColor3 = knobColor));
		this.onk(["knobTransparency"], ({ knobTransparency }) => (base.Knob.BackgroundTransparency = knobTransparency));
		this.onk(["knobImage"], ({ knobImage }) => (base.Knob.Image = imageOf(knobImage)));
		this.onk(["baseColor"], ({ baseColor }) => (base.BackgroundColor3 = baseColor));
		this.onk(["baseTransparency"], ({ baseTransparency }) => (base.BackgroundTransparency = baseTransparency));

		const unbind = bindDrag(
			base,
			(pointer) => {
				const radius = base.AbsoluteSize.X / 2;
				if (radius <= 0) return;

				const center = base.AbsolutePosition.add(base.AbsoluteSize.div(2));
				const offset = pointer.sub(center).div(radius);
				const flipped = new Vector2(offset.X, -offset.Y);
				set(flipped.Magnitude > 1 ? flipped.Unit : flipped);
			},
			() => set(Vector2.zero),
		);
		this.onDisable(unbind);
	}
}
const previewJoystick = BlockCreation.preview(
	definitionJoystick,
	(parent) => createJoystick("BlockGuiPreview", parent),
	(gui, config) => {
		const def = definitionJoystick.input;
		previewShared(gui, config, definitionJoystick);
		setDiameter(gui, BlockCreation.defaultIfWiredUnset(config.size, def.size.types.number.config));
		gui.Knob.BackgroundColor3 = BlockCreation.defaultIfWiredUnset(
			config.knobColor,
			def.knobColor.types.color.config,
		);
		gui.Knob.BackgroundTransparency = BlockCreation.defaultIfWiredUnset(
			config.knobTransparency,
			def.knobTransparency.types.number.config,
		);
		gui.Knob.Image = imageOf(
			BlockCreation.defaultIfWiredUnset(config.knobImage, def.knobImage.types.string.config),
		);
		gui.BackgroundColor3 = BlockCreation.defaultIfWiredUnset(config.baseColor, def.baseColor.types.color.config);
		gui.BackgroundTransparency = BlockCreation.defaultIfWiredUnset(
			config.baseTransparency,
			def.baseTransparency.types.number.config,
		);
	},
);

//

const createPanel = (Name: string, Parent: Instance) => {
	const panel = Element.create("Frame", { Name, BorderSizePixel: 0, Parent });
	Element.create("UICorner", { CornerRadius: new UDim(0, 0), Parent: panel });
	return panel;
};
@injectable
class GuiPanelLogic extends GuiLogic<typeof definitionPanel, Frame> {
	constructor(block: BlockLogicArgs, @inject screen: MainScreenLayout) {
		super(definitionPanel, block, screen, createPanel);
		if (!RunService.IsClient()) return;

		const panel = this.gui;
		this.onk(["color"], ({ color }) => (panel.BackgroundColor3 = color));
		this.onk(["transparency"], ({ transparency }) => (panel.BackgroundTransparency = transparency));
	}
}
const previewPanel = BlockCreation.preview(
	definitionPanel,
	(parent) => createPanel("BlockGuiPreview", parent),
	(panel, config) => {
		const def = definitionPanel.input;
		previewShared(panel, config, definitionPanel);
		panel.BackgroundColor3 = BlockCreation.defaultIfWiredUnset(config.color, def.color.types.color.config);
		panel.BackgroundTransparency = BlockCreation.defaultIfWiredUnset(
			config.transparency,
			def.transparency.types.number.config,
		);
	},
);

//

/**
 * Path2D control points through `points`. Tangents follow the Catmull-Rom spline, scaled by `curve`: 0.5 is the
 * standard spline and 0 leaves sharp corners. Two points get no tangents, so they draw a straight line. A tangent is
 * relative to its point (measured in Studio), and the spline is the same in screen-relative units as in pixels.
 */
const controlPointsOf = (points: readonly Vector3[], curve: number) => {
	const straight = points.size() < 3;
	return points.map((point, i) => {
		const position = UDim2.fromScale(point.X, point.Y);
		if (straight) return new Path2DControlPoint(position);

		const previous = points[i - 1] ?? point;
		const following = points[i + 1] ?? point;
		const handle = following.sub(previous).mul(curve / 3);
		return new Path2DControlPoint(
			position,
			UDim2.fromScale(-handle.X, -handle.Y),
			UDim2.fromScale(handle.X, handle.Y),
		);
	});
};
const pointsOf = (value: Vector3 | readonly Vector3[]): readonly Vector3[] =>
	typeIs(value, "Vector3") ? [value] : value;

/** Not a {@link GuiLogic}: a Path2D is not a GuiObject, and a line has points rather than a position and size */
@injectable
class GuiLineLogic extends BlockLogic<typeof definitionLine> {
	constructor(block: BlockLogicArgs, @inject screen: MainScreenLayout) {
		super(definitionLine, block);
		if (!RunService.IsClient()) return;

		const path = Element.create("Path2D", {
			Name: `BlockLine${block.instance?.Name}`,
			Parent: screen.fullScreenScaled8,
		});
		this.onDisable(() => path.Destroy());
		this.onDestroy(() => path.Destroy());

		let points = pointsOf(definitionLine.input.points.types.vector3.config);
		this.onkFirstInputs(["points"], (inputs) => {
			points = pointsOf(inputs.points);
			path.SetControlPoints(controlPointsOf(points, definitionLine.input.curve.types.number.config));
		});
		this.onk(["curve"], ({ curve }) => path.SetControlPoints(controlPointsOf(points, curve)));
		this.onk(["visible"], ({ visible }) => (path.Visible = visible));
		this.onk(["thickness"], ({ thickness }) => (path.Thickness = thickness));
		this.onk(["color"], ({ color }) => (path.Color3 = color));
		this.onk(["zIndex"], ({ zIndex }) => (path.ZIndex = zIndex));
	}
}
const previewLine = BlockCreation.preview(
	definitionLine,
	(Parent) => Element.create("Path2D", { Name: "BlockGuiPreview", Parent }),
	(path, config) => {
		const def = definitionLine.input;
		const points = pointsOf(
			(config.points?.type === "vector3" ? config.points.config : def.points.types.vector3.config) as
				Vector3 | readonly Vector3[],
		);
		path.SetControlPoints(
			controlPointsOf(points, BlockCreation.defaultIfWiredUnset(config.curve, def.curve.types.number.config)),
		);
		path.Thickness = BlockCreation.defaultIfWiredUnset(config.thickness, def.thickness.types.number.config);
		path.Color3 = BlockCreation.defaultIfWiredUnset(config.color, def.color.types.color.config);
		path.ZIndex = BlockCreation.defaultIfWiredUnset(config.zIndex, def.zIndex.types.number.config);
	},
);

//

const model = (label: string) => ({
	model: BlockCreation.Model.fAutoCreated("x4GuiLogicBlockPrefab", label),
	category: () => BlockCreation.Categories.gui,
});

export const GuiBlocks = [
	{
		...BlockCreation.defaults,
		id: "guitext",
		logicPriority: BlockCreation.priority.Output,
		displayName: "GUI Text",
		description: "Writes text on your screen",
		logic: { definition: definitionText, ctor: GuiTextLogic, preview: previewText },
		modelSource: model("TEXT"),
	},
	{
		...BlockCreation.defaults,
		id: "guiimage",
		logicPriority: BlockCreation.priority.Output,
		displayName: "GUI Image",
		description: "Draws an image on your screen",
		logic: { definition: definitionImage, ctor: GuiImageLogic, preview: previewImage },
		modelSource: model("IMAGE"),
	},
	{
		...BlockCreation.defaults,
		id: "guibutton",
		displayName: "GUI Button",
		description: "Places a button on your screen",
		logic: { definition: definitionButton, ctor: GuiButtonLogic, preview: previewButton },
		modelSource: model("BUTTON"),
	},
	{
		...BlockCreation.defaults,
		id: "guitextbox",
		displayName: "GUI Text Box",
		description: "Places a box on your screen that outputs the text you type into it",
		logic: { definition: definitionTextBox, ctor: GuiTextBoxLogic, preview: previewTextBox },
		modelSource: model("INPUT"),
	},
	{
		...BlockCreation.defaults,
		id: "guiswitch",
		displayName: "GUI Switch",
		description: "Places a switch on your screen",
		logic: { definition: definitionSwitch, ctor: GuiSwitchLogic, preview: previewSwitch },
		modelSource: model("SWITCH"),
	},
	{
		...BlockCreation.defaults,
		id: "guibar",
		logicPriority: BlockCreation.priority.Output,
		displayName: "GUI Bar",
		description: "Places a bar on your screen that fills with a value",
		logic: { definition: definitionBar, ctor: GuiBarLogic, preview: previewBar },
		modelSource: model("BAR"),
	},
	{
		...BlockCreation.defaults,
		id: "guislider",
		displayName: "GUI Slider",
		description: "Places a slider on your screen that outputs a number",
		logic: { definition: definitionSlider, ctor: GuiSliderLogic, preview: previewSlider },
		modelSource: model("SLIDER"),
	},
	{
		...BlockCreation.defaults,
		id: "guidial",
		displayName: "GUI Dial",
		description: "Places a dial on your screen that you turn to output a number",
		logic: { definition: definitionDial, ctor: GuiDialLogic, preview: previewDial },
		modelSource: model("DIAL"),
	},
	{
		...BlockCreation.defaults,
		id: "guijoystick",
		displayName: "GUI Joystick",
		description: "Places a joystick on your screen that outputs a direction",
		logic: { definition: definitionJoystick, ctor: GuiJoystickLogic, preview: previewJoystick },
		modelSource: model("STICK"),
	},
	{
		...BlockCreation.defaults,
		id: "guipanel",
		logicPriority: BlockCreation.priority.Output,
		displayName: "GUI Panel",
		description: "Places a plain frame on your screen",
		logic: { definition: definitionPanel, ctor: GuiPanelLogic, preview: previewPanel },
		modelSource: model("PANEL"),
	},
	{
		...BlockCreation.defaults,
		id: "guiline",
		logicPriority: BlockCreation.priority.Output,
		displayName: "GUI Line",
		description: "Draws a line between two or more points on your screen",
		logic: { definition: definitionLine, ctor: GuiLineLogic, preview: previewLine },
		modelSource: model("LINE"),
	},
] as const satisfies BlockBuilder[];
