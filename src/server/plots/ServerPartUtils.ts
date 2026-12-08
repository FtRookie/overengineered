import { CustomDebrisService } from "shared/service/CustomDebrisService";
import { PartUtils } from "shared/utils/PartUtils";
import { TagUtils } from "shared/utils/TagUtils";

/** Methods to edit block part information */
export namespace ServerPartUtils {
	export function switchDescendantsAnchor(model: Instance, isAnchored: boolean) {
		PartUtils.applyToAllDescendantsOfType("BasePart", model, (part) => {
			if (part.HasTag(TagUtils.allTags.ANCHORED)) return;
			part.Anchored = isAnchored;
		});
	}

	/** Removes the parts that only mark something while building, such as a seat's direction arrow */
	export function destroyBuildOnly(model: Instance) {
		PartUtils.applyToAllDescendantsOfType("BasePart", model, (part) => {
			if (part.HasTag(TagUtils.allTags.BUILD_ONLY)) part.Destroy();
		});
	}

	export function switchDescendantsAero(model: Instance, enabled: boolean) {
		PartUtils.applyToAllDescendantsOfType("BasePart", model, (part) => {
			part.EnableFluidForces = enabled;
		});
	}

	export function switchDescendantsNetworkOwner(model: Instance, owner: Player | undefined) {
		PartUtils.applyToAllDescendantsOfType("BasePart", model, (part) => {
			if (!part.CanSetNetworkOwnership()[0]) return;
			part.SetNetworkOwner(owner);
		});
	}

	export function BreakJoints(part: BasePart) {
		PartUtils.BreakJoints(part);

		if (part.IsA("VehicleSeat")) return;

		CustomDebrisService.set(part, math.random(20, 60));
	}

	/** `swing` is the part's distance from the piece's centre of mass, which the push moves: a tumbling piece swings the part around it by up to twice that */
	export type Release = {
		readonly at: number;
		readonly from: Vector3;
		readonly velocity: Vector3;
		readonly swing: number;
	};
	/** past this the server's copy of a released piece carries the sender's motion again */
	export const releaseWindow = 2;
	const releases = new Map<BasePart, Release>();

	/**
	 * Records every part of `part`'s assembly as set loose at `velocity`, from where the server sees it now. The sender
	 * pins and pushes the piece before the server hears of it, so the server's copy reads still at the release point
	 * until replication catches up, and a fast piece can land within that.
	 */
	export function recordRelease(part: BasePart, velocity: Vector3) {
		const now = os.clock();
		for (const [p, release] of releases) {
			if (now - release.at > releaseWindow) releases.delete(p);
		}

		const centre = part.AssemblyCenterOfMass;
		for (const p of part.GetConnectedParts(true)) {
			releases.set(p, { at: now, from: p.Position, velocity, swing: p.Position.sub(centre).Magnitude });
		}
	}

	export function getRelease(part: BasePart): Release | undefined {
		const release = releases.get(part);
		if (!release || os.clock() - release.at > releaseWindow) return undefined;

		return release;
	}
}
