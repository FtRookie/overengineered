import { RunService, Workspace } from "@rbxts/services";
import { Instances } from "engine/shared/fixes/Instances";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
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

type Beams = {
	readonly threshold: Vector3;
	/** Unit, the direction of landing */
	readonly landing: Vector3;
	/** Unit, to the left of a plane landing */
	readonly left: Vector3;
	readonly localizer: Vector3;
	readonly touchdown: Vector3;
};
/** A runway end's ILS markers: Threshold, the Touchdown point beside the PAPI, and the Localizer beyond the far end */
const beamsOf = (markers: Instance): Beams | undefined => {
	const threshold = markers.FindFirstChild("Threshold");
	const touchdown = markers.FindFirstChild("Touchdown");
	const localizer = markers.FindFirstChild("Localizer");
	if (!threshold?.IsA("BasePart") || !touchdown?.IsA("BasePart") || !localizer?.IsA("BasePart")) return;

	const landing = touchdown.Position.sub(threshold.Position).mul(new Vector3(1, 0, 1)).Unit;
	return {
		threshold: threshold.Position,
		landing,
		left: new Vector3(landing.Z, 0, -landing.X),
		localizer: localizer.Position,
		touchdown: touchdown.Position,
	};
};

type RunwayEnd = { readonly name: string; readonly beams: Beams };
/** Every runway end with ILS markers (Map.Airport.Runways.<runway>.ILS.<end>), by number and then side, as 9L, 9R, 20 */
const runwayEnds = (): RunwayEnd[] => {
	const ends: RunwayEnd[] = [];
	for (const runway of Instances.findChild<Folder>(Workspace, "Map", "Airport", "Runways")?.GetChildren() ?? []) {
		for (const markers of runway.FindFirstChild("ILS")?.GetChildren() ?? []) {
			const beams = beamsOf(markers);
			if (beams) ends.push({ name: markers.Name, beams });
		}
	}
	const sortKey = (name: string) => {
		const [num, side] = string.match(name, "^(%d+)(.*)$");
		return [tonumber(num) ?? math.huge, (side as string | undefined) ?? name] as const;
	};
	ends.sort((a, b) => {
		const [an, as] = sortKey(a.name);
		const [bn, bs] = sortKey(b.name);
		return an !== bn ? an < bn : as < bs;
	});
	return ends;
};

const definition = {
	inputOrder: ["index"],
	input: {
		index: {
			displayName: "Index",
			tooltip: "Which runway, from 0; it wraps round, so it keeps working when runways are added",
			types: BlockConfigDefinitions.number,
		},
	},
	outputOrder: ["runway", "localizer", "glideslope", "distance", "localizerValid", "glideslopeValid"],
	output: {
		runway: {
			displayName: "Runway",
			tooltip: "The runway the Index picks, such as 27L",
			types: ["string"],
		},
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

		const ends = runwayEnds();
		const index = this.initializeInputCache("index");

		this.event.subscribe(RunService.PostSimulation, () => {
			const selected = ends.isEmpty() ? undefined : ends[math.floor(index.tryGet() ?? 0) % ends.size()];
			this.output.runway.set("string", selected?.name ?? "");
			const beams = selected?.beams;
			if (!beams) {
				this.output.localizer.set("number", 0);
				this.output.glideslope.set("number", 0);
				this.output.distance.unset();
				this.output.localizerValid.set("bool", false);
				this.output.glideslopeValid.set("bool", false);
				return;
			}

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
			"Index picks the runway to land on, counting from 0 through the airport's runways in order of their number, and Runway says which one it is. An Index past the last runway wraps round to the first. Localizer is how far off the runway's centreline the block is, in degrees: positive means the runway is to the right, so steer right. Glideslope is how far off the 3° glide path down to the touchdown point it is: positive means the path is above, so climb.",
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
	limit: 200,
	description: "Guides a plane down to a runway: how far off the centreline and the glide path it is",
	search: { partialAliases: ["instrument landing", "localizer", "glideslope", "autoland"] },
	logic: { definition, ctor: Logic },
	page,
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("x4GenericLogicBlockPrefab", "ILS"),
		category: () => BlockCreation.Categories.sensor,
	},
} as const satisfies BlockBuilder;
