import { ReplicatedStorage } from "@rbxts/services";
import { ServiceIntegrityChecker } from "client/integrity/ServiceIntegrityChecker";
import { Component } from "engine/shared/component/Component";
import { simpleShapesGroup } from "shared/blocks/BlockAssertions";
import { BuildingManager } from "shared/building/BuildingManager";
import { CustomRemotes } from "shared/Remotes";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { SharedPlot } from "shared/building/SharedPlot";

// @rbxts/services has no export for it
const GeometryService = game.GetService("GeometryService");

/**
 * `hub` is a block of the same welded lump that stays: whatever was welded to the merged blocks is welded to it. Each
 * member is welded to one before it or to the hub, though that one may since have been merged
 */
type Lump = { readonly root: BasePart; readonly hub: BasePart; readonly members: readonly Member[] };
/** `offset` is from the lump's hub, as everything here is */
type Member = { readonly part: BasePart; readonly block: BlockModel; readonly offset: CFrame };
type Piece = {
	readonly lump: Lump;
	readonly members: readonly Member[];
	readonly union: PartOperation;
	// Carries the blocks' weight exactly where they had it, which the union's own shape only comes close to
	readonly weight: Part;
	readonly unionOffset: CFrame;
	readonly weightOffset: CFrame;
};

/** Fewer than this in one body are not worth it */
const minMembers = 200;
/** Blocks in one union; an engine limit is 20,000 triangles */
const unionSize = 100;
const smallestUnion = 10;
/** More would finish little sooner, and freeze the game for seconds */
const unionsAtOnce = 8;
/** Seconds between looks for whether the server has let the build go, and for its welds to arrive after that */
const checkInterval = 0.25;
const settleTime = 1;
/** By number, as the engine works the whole build out again in every frame some come back in */
const restoredPerFrame = 300;

const partOf = (block: BlockModel): BasePart | undefined => {
	const part = block.PrimaryPart;
	if (!part || part.CollisionGroup !== simpleShapesGroup) return;
	if (part.Anchored || part.Massless) return;
	if (!part.GetChildren().all((child) => child.IsA("WeldConstraint"))) return;
	if (block.GetChildren().count((child) => child.IsA("BasePart")) !== 1) return;

	return part;
};
/** A union has one of each of these for all of its parts, unlike colors */
const lookOf = (part: BasePart) => {
	const { Friction, Elasticity } = part.CurrentPhysicalProperties;
	const look = `${part.Material.Name}|${part.MaterialVariant}|${part.Transparency}|${part.Reflectance}|${part.CastShadow}`;
	return `${look}|${part.CanCollide}|${part.CanTouch}|${Friction}|${Elasticity}`;
};

/**
 * Draws and simulates the plain blocks of the player's own ride as a few unions, on this client only: the engine's
 * physics and drawing pay for every moving part. The server and the other players keep the real blocks, and so does
 * this client once anything breaks one.
 */
@injectable
export class MergedShapes extends Component {
	private static current?: MergedShapes;
	/** Puts the real blocks back if `part` stands for some or holds them, for what acts on a block by touching it */
	static release(part: BasePart): boolean {
		for (const [union, { hub }] of BuildingManager.merged) {
			if (part !== union && part !== hub) continue;

			this.current?.finish();
			return true;
		}
		return false;
	}
	static currentFolder(): Folder | undefined {
		return this.current?.folder;
	}

	private folder?: Folder;
	private readonly pieces: Piece[] = [];
	// Goes up with every start and stop, for the work of the one before to end at its next wait
	private run = 0;
	private bench?: Folder;
	// Something broke: the real blocks stay for the rest of the ride
	private finished = false;

	constructor(
		@inject private readonly plot: SharedPlot,
		@inject playerData: PlayerDataStorage,
	) {
		super();

		const allowed = this.event.addObservable(
			playerData.config.fReadonlyCreateBased(
				({ environment: { physics } }) =>
					physics.mergeParts && !physics.impactDestruction.enabled && !physics.advanced_aerodynamics,
			),
		);
		this.onEnable(() => (MergedShapes.current = this));
		this.event.subscribeObservable(allowed, (allowed) => (allowed ? this.start() : this.putBack()), true);
		this.event.subscribe(CustomRemotes.damageSystem.broken.invoked, (block) => {
			if (block.IsDescendantOf(plot.instance)) this.finish();
		});
		this.onDisable(() => {
			if (MergedShapes.current === this) MergedShapes.current = undefined;
			this.cancel();
			this.clear();
		});
	}

	/** Puts the real blocks back for the rest of the ride */
	finish() {
		if (this.finished) return;

		this.finished = true;
		this.putBack();
	}
	/** The same in one go, however long the frame gets, for what acts on the blocks right after */
	private finishAtOnce() {
		this.finished = true;
		this.cancel();
		this.restore();
	}

	private cancel() {
		this.run++;
		this.bench?.Destroy();
		this.bench = undefined;
	}
	/** Runs `func` until {@link cancel}; `waitFor` never returns after that */
	private work(func: (waitFor: (seconds?: number) => void) => void) {
		this.cancel();
		const run = this.run;
		const check = () => {
			if (run !== this.run) coroutine.yield();
		};
		task.spawn(() =>
			func((seconds) => {
				if (seconds !== 0) task.wait(seconds);
				check();
			}),
		);
	}
	private clear() {
		for (const { union } of this.pieces) BuildingManager.merged.delete(union);
		this.pieces.clear();
		this.folder?.Destroy();
		this.folder = undefined;
	}

	private start() {
		if (this.finished) return;

		this.work((waitFor) => {
			// a setting turned off and on again may have left some merged
			this.restore(waitFor);

			// the server lets the build go after this client is already in ride mode
			for (let i = 0; !this.plot.getBlocks().any((block) => !!partOf(block)); i++) {
				if (i === 60) return;
				waitFor(checkInterval);
			}
			waitFor(settleTime);
			const lumps = this.findLumps();
			if (lumps.isEmpty()) return;

			// what the server moves a body by is its root, so both have to pick the same one, also once a body splits
			const roots = new Set(lumps.map((lump) => lump.root));
			const hubs = lumps.map((lump) => lump.hub).filter((hub) => !roots.has(hub));
			CustomRemotes.modes.ride.pinRoots.send({ roots: [...roots], hubs });

			// all swapped in one frame: the engine works the whole build out again after every swap, and one long frame
			// is better than a slow ride until the last of them
			this.bench = new Instance("Folder");
			this.bench.Name = "MergedShapesBench";
			this.bench.Parent = ReplicatedStorage;
			const pieces: Piece[] = [];
			const jobs = lumps.flatmap((lump) => this.divide(lump).map((members) => [lump, members] as const));
			const run = this.run;
			let working = unionsAtOnce;
			for (let i = 0; i < unionsAtOnce; i++) {
				task.spawn(() => {
					while (run === this.run) {
						const job = jobs.pop();
						if (!job) break;
						this.merge(job[0], job[1], pieces);
					}
					working--;
				});
			}
			while (working > 0) waitFor();
			this.bench.Destroy();

			// a body can be gone by now, having fallen off the map
			const waiting = [...roots, ...hubs];
			for (let i = 0; i < 100 && waiting.any((part) => !!part.Parent && part.RootPriority <= 0); i++) {
				waitFor(0.1);
			}
			this.swapIn(pieces);
		});
	}
	private putBack() {
		this.cancel();
		if (this.pieces.isEmpty()) return this.clear();

		this.work((waitFor) => this.restore(waitFor));
	}

	/** The plain blocks by what holds them together without any other block, so no union spans a joint that can part */
	private findLumps(): Lump[] {
		const blocks = new Map<BasePart, BlockModel>();
		for (const block of this.plot.getBlocks()) {
			const part = partOf(block);
			if (part) blocks.set(part, block);
		}

		// the root of a body has to stay, so its lump starts there
		const starts = new Set<BasePart>();
		for (const [part] of blocks) {
			const root = part.AssemblyRootPart;
			if (root && blocks.has(root)) starts.add(root);
		}
		const lumps: Lump[] = [];
		const seen = new Set<BasePart>();
		for (const first of [...starts, ...blocks.keys()]) {
			if (seen.has(first)) continue;
			seen.add(first);

			const parts: BasePart[] = [];
			const open = [first];
			while (!open.isEmpty()) {
				const part = open.pop()!;
				parts.push(part);
				for (const other of weldedTo(part)) {
					if (seen.has(other) || !blocks.has(other)) continue;
					seen.add(other);
					open.push(other);
				}
			}
			if (parts.size() < minMembers) continue;

			const root = first.AssemblyRootPart;
			if (!root) continue;
			const inverse = first.CFrame.Inverse();
			const members = parts
				.filter((part) => part !== first && part.AssemblyRootPart === root)
				.map((part): Member => ({ part, block: blocks.get(part)!, offset: inverse.mul(part.CFrame) }));
			lumps.push({ root, hub: first, members });
		}
		return lumps;
	}
	private divide({ members }: Lump): Member[][] {
		const looks = new Map<string, Member[]>();
		for (const member of members) looks.getOrSet(lookOf(member.part), () => []).push(member);

		const result: Member[][] = [];
		for (const [, alike] of looks) {
			// neighbours together, or every union would be as large as the build and never be left undrawn
			const rowOf = ({ offset }: Member) => math.floor(offset.X / 3);
			alike.sort((a, b) => {
				const [rowA, rowB] = [rowOf(a), rowOf(b)];
				return rowA === rowB ? a.offset.Z < b.offset.Z : rowA < rowB;
			});
			for (let i = 0; i < alike.size(); i += unionSize) {
				result.push(alike.filter((_, k) => k >= i && k < i + unionSize));
			}
		}
		return result;
	}

	private merge(lump: Lump, members: readonly Member[], pieces: Piece[]) {
		if (members.size() < smallestUnion) return;

		const piece = this.unite(lump, members);
		if (piece) {
			pieces.push(piece);
			return;
		}

		// one block the engine refuses should not cost the others
		const half = math.floor(members.size() / 2);
		this.merge(
			lump,
			members.filter((_, i) => i < half),
			pieces,
		);
		this.merge(
			lump,
			members.filter((_, i) => i >= half),
			pieces,
		);
	}
	private unite(lump: Lump, members: readonly Member[]): Piece | undefined {
		const bench = new Instance("Folder");
		// at the world's middle, where positions are the most exact
		const copies = members.map(({ part, offset }) => {
			const copy = part.Clone() as Part;
			copy.ClearAllChildren();
			copy.Anchored = true;
			copy.CFrame = offset;
			copy.Parent = bench;
			return copy;
		});
		bench.Parent = this.bench;

		const [ok, result] = pcall(() =>
			GeometryService.UnionAsync(
				copies[0],
				copies.filter((_, i) => i > 0),
				{
					SplitApart: false,
					CollisionFidelity: Enum.CollisionFidelity.PreciseConvexDecomposition,
					RenderFidelity: Enum.RenderFidelity.Precise,
				},
			),
		);
		bench.Destroy();
		const union = ok ? result[0] : undefined;
		if (!union) {
			$warn(`Could not merge ${members.size()} blocks: ${result}`);
			return;
		}

		const { part: look } = members[0];
		union.Name = "Merged";
		union.CanCollide = look.CanCollide;
		union.CanTouch = look.CanTouch;
		union.CustomPhysicalProperties = look.CustomPhysicalProperties;
		union.CastShadow = look.CastShadow;
		union.EnableFluidForces = false;
		union.Massless = true;
		union.RootPriority = -127;
		// not the blocks' own: a radar would take it for a block of someone else's
		union.CollisionGroup = "Blocks";

		let mass = 0;
		let middle = Vector3.zero;
		for (const { part, offset } of members) {
			mass += part.Mass;
			middle = middle.add(offset.mul(part.CenterOfMass).mul(part.Mass));
		}
		const weight = new Instance("Part");
		weight.Name = "Weight";
		weight.Transparency = 1;
		weight.CanCollide = false;
		weight.CanTouch = false;
		weight.CanQuery = false;
		weight.CastShadow = false;
		weight.EnableFluidForces = false;
		weight.RootPriority = -127;
		// 100 is the most a material may weigh
		const side = math.max((mass / 50) ** (1 / 3), 0.2);
		weight.Size = Vector3.one.mul(side);
		weight.CustomPhysicalProperties = new PhysicalProperties(math.clamp(mass / side ** 3, 0.0001, 100), 0.3, 0.5);

		return {
			lump,
			members,
			union,
			weight,
			unionOffset: union.CFrame,
			weightOffset: new CFrame(middle.div(mass)),
		};
	}

	/** In one frame, so the blocks are neither missing nor there twice */
	private swapIn(made: readonly Piece[]) {
		// what came off while the unions were made stays as it is
		const pieces = made.filter(
			({ lump: { root }, members }) =>
				root.RootPriority > 0 && members.all(({ part }) => part.AssemblyRootPart === root),
		);
		if (pieces.isEmpty()) return;

		const taken = new Set<BasePart>();
		for (const { members } of pieces) {
			for (const { part } of members) taken.add(part);
		}
		// a block between two lumps is joined to the hub of each, or the body comes apart there
		const neighbours = new Map<BasePart, Set<BasePart>>();
		const speeds = new Map<BasePart, readonly [linear: Vector3, angular: Vector3]>();
		for (const { lump, members } of pieces) {
			const { root, hub } = lump;
			speeds.set(root, [root.AssemblyLinearVelocity, root.AssemblyAngularVelocity]);
			for (const { part } of members) {
				for (const other of weldedTo(part)) {
					if (other === hub || taken.has(other)) continue;
					neighbours.getOrSet(other, () => new Set<BasePart>()).add(hub);
				}
			}
		}

		const folder = (this.folder = new Instance("Folder"));
		folder.Name = "MergedShapes";
		ServiceIntegrityChecker.whitelistInstance(folder);
		const join = (hub: BasePart, part: BasePart) => {
			const weld = new Instance("WeldConstraint");
			weld.Part0 = hub;
			weld.Part1 = part;
			weld.Parent = folder;
		};
		for (const { lump, union, weight, unionOffset, weightOffset } of pieces) {
			union.Anchored = false;
			union.CFrame = lump.hub.CFrame.mul(unionOffset);
			weight.CFrame = lump.hub.CFrame.mul(weightOffset);
			for (const part of [union, weight]) {
				part.Parent = folder;
				join(lump.hub, part);
			}
		}
		for (const [other, hubs] of neighbours) {
			for (const hub of hubs) join(hub, other);
		}
		folder.Parent = this.plot.instance;

		for (const piece of pieces) {
			const { lump, union, members, weight } = piece;
			for (const { part } of members) part.Parent = undefined;
			this.pieces.push(piece);
			BuildingManager.merged.set(union, {
				blocks: members.map((m) => m.block),
				weight,
				hub: lump.hub,
				release: () => this.finishAtOnce(),
			});
		}
		for (const [root, [linear, angular]] of speeds) {
			root.AssemblyLinearVelocity = linear;
			root.AssemblyAngularVelocity = angular;
		}
	}

	private restore(waitFor?: (seconds?: number) => void) {
		const merged = new Set<BasePart>();
		const lumps = new Set<Lump>();
		for (const { lump, members } of this.pieces) {
			lumps.add(lump);
			for (const { part } of members) merged.add(part);
		}

		const back: BasePart[] = [];
		for (const { root, hub, members } of lumps) {
			for (const { part, block, offset } of members) {
				if (!merged.has(part)) continue;
				// ignore if the server deleted it meanwhile
				if (!block.Parent || !hub.Parent) continue;

				back.push(part);
				if (part.Parent) continue;
				// until all are back the unions' weights stand for them
				part.Massless = true;
				// its welds take the place it is put at as the right one
				part.CFrame = hub.CFrame.mul(offset);
				part.AssemblyLinearVelocity = root.AssemblyLinearVelocity;
				part.Parent = block;
				block.PrimaryPart = part;
				if (back.size() % restoredPerFrame === 0) waitFor?.();
			}
		}
		for (const part of back) part.Massless = false;
		this.clear();
	}
}

const weldedTo = (part: BasePart): BasePart[] => {
	const result: BasePart[] = [];
	for (const joint of part.GetJoints()) {
		if (!joint.IsA("WeldConstraint") || !joint.Enabled) continue;

		const other = joint.Part0 === part ? joint.Part1 : joint.Part0;
		if (other) result.push(other);
	}
	return result;
};
