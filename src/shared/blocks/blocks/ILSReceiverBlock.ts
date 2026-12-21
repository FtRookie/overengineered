import { RunService } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { GameDefinitions } from "shared/data/GameDefinitions";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const NAUTICAL_MILE = 1852 * GameDefinitions.METERS_TO_STUDS;

const ILS = {
	/** Degrees; the PAPI lamps are set for the same path */
	glidePath: 3,
	localizerRange: 18 * NAUTICAL_MILE,
	/** Degrees either side of the centreline */
	localizerWidth: 35,
	glideslopeRange: 10 * NAUTICAL_MILE,
	glideslopeWidth: 8,
	/** The glideslope is received between these multiples of the glide path angle */
	glideslopeLow: 0.45,
	glideslopeHigh: 1.75,
} as const;

type RunwayKey = "20" | "9R" | "27L" | "9L" | "27R";
type RunwayEnd = {
	readonly threshold: Vector3;
	readonly far: Vector3;
	/** Studs past the threshold where the glide path meets the runway */
	readonly touchdown: number;
	/** Studs the localizer stands beyond the far end */
	readonly localizerBeyond: number;
};

// Measured in place.rbxl on 2026-12-21: the ends of each runway's surface (Y -16347), the touchdown point abeam the
// runway's PAPI set, the localizer at the end of the 1071-stud blast pad. Runway 02 has no approach lights or PAPI
const surface = -16347;
const runwayEnds: { readonly [k in RunwayKey]: RunwayEnd } = {
	"20": {
		threshold: new Vector3(3776, surface, -12446),
		far: new Vector3(1126, surface, -2555),
		touchdown: 4290,
		localizerBeyond: 0,
	},
	"9R": {
		threshold: new Vector3(-11545, surface, -3292),
		far: new Vector3(2791, surface, -3292),
		touchdown: 4338,
		localizerBeyond: 1071,
	},
	"27L": {
		threshold: new Vector3(2791, surface, -3292),
		far: new Vector3(-11545, surface, -3292),
		touchdown: 4292,
		localizerBeyond: 1071,
	},
	"9L": {
		threshold: new Vector3(-11545, surface, -4572),
		far: new Vector3(2791, surface, -4572),
		touchdown: 4338,
		localizerBeyond: 1071,
	},
	"27R": {
		threshold: new Vector3(2791, surface, -4572),
		far: new Vector3(-11545, surface, -4572),
		touchdown: 4292,
		localizerBeyond: 1071,
	},
};

type Beams = {
	readonly threshold: Vector3;
	/** Unit, the direction of landing */
	readonly landing: Vector3;
	/** Unit, to the left of a plane landing */
	readonly left: Vector3;
	readonly localizer: Vector3;
	readonly touchdown: Vector3;
};
const beamsOf = (runway: RunwayEnd): Beams => {
	const landing = runway.far.sub(runway.threshold).mul(new Vector3(1, 0, 1)).Unit;
	return {
		threshold: runway.threshold,
		landing,
		left: new Vector3(landing.Z, 0, -landing.X),
		localizer: runway.far.add(landing.mul(runway.localizerBeyond)),
		touchdown: runway.threshold.add(landing.mul(runway.touchdown)),
	};
};

const definition = {
	inputOrder: ["runway"],
	input: {
		runway: {
			displayName: "Runway",
			types: {
				enum: {
					config: "27L",
					elementOrder: ["20", "9R", "27L", "9L", "27R"],
					elements: {
						"20": {
							displayName: "20",
							tooltip: "Landing south-southwest on the airport's diagonal runway",
						},
						"9R": { displayName: "9R", tooltip: "Landing east on the south runway" },
						"27L": { displayName: "27L", tooltip: "Landing west on the south runway" },
						"9L": { displayName: "9L", tooltip: "Landing east on the north runway" },
						"27R": { displayName: "27R", tooltip: "Landing west on the north runway" },
					},
				},
			},
			connectorHidden: true,
		},
	},
	outputOrder: ["localizer", "glideslope", "distance", "localizerValid", "glideslopeValid"],
	output: {
		localizer: {
			displayName: "Localizer",
			tooltip: "Degrees off the centreline; positive when the runway is to the right",
			unit: "Degrees",
			types: ["number"],
		},
		glideslope: {
			displayName: "Glideslope",
			tooltip: "Degrees off the 3° glide path; positive when the path is above",
			unit: "Degrees",
			types: ["number"],
		},
		distance: {
			displayName: "Distance",
			tooltip: "To the runway threshold",
			unit: "Studs",
			types: ["number"],
		},
		localizerValid: {
			displayName: "Localizer Signal",
			types: ["bool"],
		},
		glideslopeValid: {
			displayName: "Glideslope Signal",
			types: ["bool"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as ILSReceiverBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		let beams = beamsOf(runwayEnds["27L"]);
		this.onkFirstInputs(["runway"], ({ runway }) => (beams = beamsOf(runwayEnds[runway as RunwayKey])));

		this.event.subscribe(RunService.PostSimulation, () => {
			const at = this.instance.GetPivot().Position;
			const approach = beams.landing.mul(-1);

			const fromLocalizer = at.sub(beams.localizer);
			const along = fromLocalizer.Dot(approach);
			const localizer = math.deg(math.atan2(fromLocalizer.Dot(beams.left), along));
			const localizerValid =
				along > 0 &&
				math.abs(localizer) <= ILS.localizerWidth &&
				math.sqrt(along * along + fromLocalizer.Dot(beams.left) ** 2) <= ILS.localizerRange;

			const fromTouchdown = at.sub(beams.touchdown);
			const gsAlong = fromTouchdown.Dot(approach);
			const gsSide = fromTouchdown.Dot(beams.left);
			const ground = math.sqrt(gsAlong * gsAlong + gsSide * gsSide);
			const elevation = math.deg(math.atan2(fromTouchdown.Y, ground));
			const glideslopeValid =
				gsAlong > 0 &&
				math.abs(math.deg(math.atan2(gsSide, gsAlong))) <= ILS.glideslopeWidth &&
				ground <= ILS.glideslopeRange &&
				elevation >= ILS.glidePath * ILS.glideslopeLow &&
				elevation <= ILS.glidePath * ILS.glideslopeHigh;

			this.output.localizer.set("number", localizerValid ? localizer : 0);
			this.output.glideslope.set("number", glideslopeValid ? ILS.glidePath - elevation : 0);
			this.output.distance.set("number", at.sub(beams.threshold).Magnitude);
			this.output.localizerValid.set("bool", localizerValid);
			this.output.glideslopeValid.set("bool", glideslopeValid);
		});
		this.unsetOutputsOnDisable();
	}
}

const page = BlockCreation.page(
	(article) => {
		article.addPage("ILS Receiver");
		article.addHeader("Landing on instruments");
		article.addBody(
			"Pick the runway to land on. Localizer is how far off the runway's centreline the block is, in degrees: positive means the runway is to the right, so steer right. Glideslope is how far off the 3° glide path down to the touchdown point it is: positive means the path is above, so climb.",
		);
		article.addBody(
			`The localizer reaches 18 nautical miles out and ${ILS.localizerWidth}° either side of the centreline; the glideslope reaches 10 nautical miles, ${ILS.glideslopeWidth}° either side, between ${ILS.glidePath * ILS.glideslopeLow}° and ${ILS.glidePath * ILS.glideslopeHigh}° up. Outside that, the deviation reads 0 and its Signal is false.`,
		);
		article.addBody("Distance is the straight line to the start of the runway, in studs. It updates every frame.");
	},
	{ related: ["gpssensor", "altimeter"] },
);

export const ILSReceiverBlock = {
	...BlockCreation.defaults,
	id: "ilsreceiver",
	displayName: "ILS Receiver",
	description: "Guides a plane down to a runway: how far off the centreline and the glide path it is",
	search: { partialAliases: ["instrument landing", "localizer", "glideslope", "autoland"] },
	logic: { definition, ctor: Logic },
	page,
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("x4GenericLogicBlockPrefab", "ILS"),
		category: () => BlockCreation.Categories.sensor,
	},
} as const satisfies BlockBuilder;
