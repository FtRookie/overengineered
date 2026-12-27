/** Names a crusher in the map and its controllers agree on */
export const MapCrusher = {
	/** On the folder or model of a crusher */
	tag: "MapCrusher",
	/** Its anchored rollers, side by side, which turn about their own X */
	roller: "Roller",
	/** The doors over the rollers, side by side, which slide apart along their own Z */
	trapdoor: "Trapdoor",
	/** The lever's hinge: a cylinder, so its axis is its own X */
	base: "Base",
	/** The parts of the lever that swing about the base; the handle holds the prompt that works it */
	handle: "Handle",
	knob: "Knob",
	/** Set by the server on the crusher while its lever is down and its doors are open */
	open: "Open",
	/** Seconds the lever and the doors take to open or close */
	duration: 4,
} as const;
