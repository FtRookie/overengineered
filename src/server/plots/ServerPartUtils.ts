import { BlockManager } from "shared/building/BlockManager";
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

	const findRoot = <T>(links: Map<T, T>, item: T): T => {
		let current = item;
		let up = links.get(current)!;
		while (up !== current) {
			const grandparent = links.get(up)!;
			links.set(current, grandparent);
			current = grandparent;
			up = links.get(current)!;
		}

		return current;
	};
	const join = <T>(links: Map<T, T>, a: T, b: T) => {
		const ra = findRoot(links, a);
		const rb = findRoot(links, b);
		if (ra !== rb) links.set(ra, rb);
	};

	/**
	 * In a closed loop of constraints the server and the owner's client can root the same rigid piece differently, and
	 * the server's copy of such a piece stops following the owner. An invisible rope too long to pull, from the
	 * heaviest part of each mechanism to the heaviest part of its every other rigid piece, made both sides agree.
	 * The ropes go in `folder` because a block's logic disables itself when a constraint inside the block is destroyed.
	 * A mechanism is tied again once a weld in it breaks or a constraint joining it goes, so a piece that broke off,
	 * such as a launched missile, is not left on a rope that yanks the rest when it runs out.
	 */
	export const mechanismRopesName = "MechanismRopes";
	/**
	 * Seconds; a crash breaks joints over many frames, and tying walks the whole mechanism, so they share one. Doubles
	 * up to the maximum while the mechanism keeps breaking
	 */
	const RETIE_DELAY = 0.5;
	const MAX_RETIE_DELAY = 4;
	export function tieMechanisms(blocks: readonly BlockModel[], folder: Instance, retieDelay = RETIE_DELAY) {
		const rigid = new Map<BasePart, BasePart>();
		const pinned = new Set<BasePart>();
		const joints: Instance[] = [];
		const blockOf = new Map<BasePart, BlockModel>();
		for (const block of blocks) {
			const anchorBlock = BlockManager.manager.id.get(block) === "anchorblock";
			for (const child of block.GetDescendants()) {
				if (child.IsA("BasePart")) {
					rigid.set(child, child);
					blockOf.set(child, block);
					if (anchorBlock || child.HasTag(TagUtils.allTags.ANCHORED)) pinned.add(child);
				} else if (child.IsA("Constraint") || child.IsA("WeldConstraint") || child.IsA("JointInstance")) {
					joints.push(child);
				}
			}
		}

		const welds: (WeldConstraint | JointInstance)[] = [];
		for (const joint of joints) {
			if (!joint.IsA("WeldConstraint") && !joint.IsA("JointInstance")) continue;
			if (!joint.Enabled || !joint.Part0 || !joint.Part1) continue;
			if (!rigid.has(joint.Part0) || !rigid.has(joint.Part1)) continue;

			join(rigid, joint.Part0, joint.Part1);
			welds.push(joint);
		}

		const heaviest = new Map<BasePart, BasePart>();
		const pinnedPieces = new Set<BasePart>();
		for (const [part] of rigid) {
			const piece = findRoot(rigid, part);
			if (pinned.has(part)) pinnedPieces.add(piece);
			if (part.Massless) continue;

			const current = heaviest.get(piece);
			if (!current || part.Mass > current.Mass) heaviest.set(piece, part);
		}

		const mechanisms = new Map<BasePart, BasePart>();
		for (const [piece] of heaviest) mechanisms.set(piece, piece);
		const links: [Constraint, BasePart][] = [];
		for (const joint of joints) {
			if (!joint.IsA("Constraint") || !joint.Enabled) continue;

			const a = joint.Attachment0?.Parent;
			const b = joint.Attachment1?.Parent;
			if (!a?.IsA("BasePart") || !b?.IsA("BasePart") || !rigid.has(a) || !rigid.has(b)) continue;

			const pa = findRoot(rigid, a);
			const pb = findRoot(rigid, b);
			if (!mechanisms.has(pa) || !mechanisms.has(pb)) continue;

			join(mechanisms, pa, pb);
			links.push([joint, pa]);
		}

		const members = new Map<BasePart, BasePart[]>();
		const skipped = new Set<BasePart>();
		for (const [piece] of mechanisms) {
			const mechanism = findRoot(mechanisms, piece);
			if (pinnedPieces.has(piece)) skipped.add(mechanism);

			const list = members.get(mechanism);
			if (list) list.push(piece);
			else members.set(mechanism, [piece]);
		}

		const tied = new Map<BasePart, Instance[]>();
		for (const [mechanism, pieces] of members) {
			if (pieces.size() < 2 || skipped.has(mechanism)) continue;

			const made: Instance[] = [];
			tied.set(mechanism, made);

			let hub = heaviest.get(pieces[0])!;
			for (const piece of pieces) {
				const part = heaviest.get(piece)!;
				if (part.Mass > hub.Mass) hub = part;
			}

			const hubAttachment = new Instance("Attachment");
			hubAttachment.Parent = hub;
			made.push(hubAttachment);
			for (const piece of pieces) {
				const part = heaviest.get(piece)!;
				if (part === hub) continue;

				const attachment = new Instance("Attachment");
				attachment.Parent = part;

				const rope = new Instance("RopeConstraint");
				rope.Attachment0 = hubAttachment;
				rope.Attachment1 = attachment;
				rope.Length = 10000;
				rope.Visible = false;
				rope.Parent = folder;
				made.push(attachment, rope);
			}
		}
		if (tied.isEmpty()) return;

		const mechanismOf = (part: BasePart) => {
			const piece = findRoot(rigid, part);
			return mechanisms.has(piece) ? findRoot(mechanisms, piece) : undefined;
		};

		const watched = new Map<BasePart, Instance[]>();
		const watch = (mechanism: BasePart | undefined, joint: Instance) => {
			if (!mechanism || !tied.has(mechanism)) return;
			watched.getOrSet(mechanism, () => []).push(joint);
		};
		for (const weld of welds) watch(mechanismOf(weld.Part0!), weld);
		for (const [link, piece] of links) watch(findRoot(mechanisms, piece), link);

		const tiedBlocks = new Map<BasePart, Set<BlockModel>>();
		for (const [part, block] of blockOf) {
			const mechanism = mechanismOf(part);
			if (!mechanism || !tied.has(mechanism)) continue;
			tiedBlocks.getOrSet(mechanism, () => new Set()).add(block);
		}

		for (const [mechanism, made] of tied) {
			retieOnBreak(made, watched.get(mechanism) ?? [], [...tiedBlocks.get(mechanism)!], folder, retieDelay);
		}
	}

	function retieOnBreak(
		made: readonly Instance[],
		joints: readonly Instance[],
		blocks: BlockModel[],
		folder: Instance,
		retieDelay: number,
	) {
		const tiedAt = os.clock();
		const connections: RBXScriptConnection[] = [];
		let broken = false;
		const retie = () => {
			if (broken) return;
			broken = true;

			for (const connection of connections) connection.Disconnect();
			for (const instance of made) instance.Destroy();

			task.delay(retieDelay, () => {
				if (!folder.Parent) return;
				const settled = os.clock() - tiedAt > MAX_RETIE_DELAY * 2;
				tieMechanisms(
					blocks.filter((block) => block.Parent !== undefined),
					folder,
					settled ? RETIE_DELAY : math.min(retieDelay * 2, MAX_RETIE_DELAY),
				);
			});
		};

		for (const joint of joints) {
			connections.push(joint.Destroying.Connect(retie));
			if (!joint.IsA("WeldConstraint") && !joint.IsA("JointInstance")) continue;

			connections.push(
				joint.GetPropertyChangedSignal("Enabled").Connect(() => {
					if (!joint.Enabled) retie();
				}),
			);
		}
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
