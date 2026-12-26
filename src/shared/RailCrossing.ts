/** Names a crossing in the map and both controllers agree on */
export const RailCrossing = {
	/** On the model holding a crossing's gates, whose pivot is where the road meets the track */
	tag: "RailCrossing",
	/** On each line's folder of track pieces */
	railsTag: "RailLine",
	/** Set by the server on the crossing's model while its booms are down */
	closed: "Closed",
	/** The part of a gate that swings, placed upright, with its pivot on the hinge and X along the boom */
	boom: "Boom",
	/** The part of a gate that stands still, and rings */
	post: "Post",
	/** Whether a part of a line is the drawn rails of a track piece */
	isRails: (part: Instance): part is BasePart => part.IsA("BasePart") && part.Name.find("_Rails")[0] !== undefined,
} as const;
