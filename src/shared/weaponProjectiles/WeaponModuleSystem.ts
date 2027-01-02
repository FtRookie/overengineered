import { Players, RunService, Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { BlockManager } from "shared/building/BlockManager";
import { WeaponProjectile } from "shared/weaponProjectiles/BaseProjectileLogic";
import type { PlayModeController } from "client/modes/PlayModeController";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { SharedPlot } from "shared/building/SharedPlot";
import type { SharedPlots } from "shared/building/SharedPlots";
import type { PlayerDataStorageRemotes } from "shared/remotes/PlayerDataRemotes";
import type { ProjectileModifier } from "shared/weaponProjectiles/BaseProjectileLogic";

type WeaponMarker = {
	markerInstance: BasePart;
	occupiedWith: {
		module: WeaponModule | undefined;
		block: BlockModel | undefined;
	};
};

type MarkerName = string;
/** The free muzzles of one block, and what everything between it and the firing block does to the shot */
export type WeaponOutput = {
	readonly module: WeaponModule;
	readonly outputs: readonly WeaponMarker[];
	readonly modifiers: readonly ProjectileModifier[];
};

const noOutputs: readonly WeaponOutput[] = [];

const splits = new Map<number, ProjectileModifier>();
/** One object per count, so that outputs worked out again compare as the same */
const splitBetween = (outputs: number): ProjectileModifier =>
	splits.getOrSet(outputs, () => {
		const share = { value: 1 / outputs, isRelative: true };
		return { speedModifier: share, lifetimeModifier: share, heatDamage: share, explosiveDamage: share };
	});

const shares = new Map<number, ProjectileModifier>();
/** The same for muzzles of one block that a shot leaves through all at once: each is as fast, and does its part of the damage */
const shareBetween = (outputs: number): ProjectileModifier =>
	shares.getOrSet(outputs, () => {
		const share = { value: 1 / outputs, isRelative: true };
		return { impactDamage: share, heatDamage: share, explosiveDamage: share };
	});

/** Of a muzzle in build mode, by what it leads to. Red is taken: the models color the side a shot comes in by */
const markerColors = {
	free: Color3.fromRGB(255, 200, 60),
	connected: Color3.fromRGB(80, 220, 110),
	blocked: Color3.fromRGB(190, 60, 255),
} as const;
const ROTATION_ALIGNMENT_DEGREES = 5;
const ROTATION_ALIGNMENT_COS = math.cos(math.rad(ROTATION_ALIGNMENT_DEGREES));
const UPDATE_PASS_SECONDS = 0.1; // for one read of every local module's markers in ride mode

const createModuleOverlapParams = () => {
	const params = new OverlapParams();
	params.CollisionGroup = "Blocks";
	return params;
};
const collidedCollections = new Set<ModuleCollection>();

@injectable
export class WeaponModule {
	static readonly allModules = new Map<BlockModel, WeaponModule>();

	static forBlock(instance: BlockModel): WeaponModule | undefined {
		return WeaponModule.allModules.get(instance);
	}

	readonly block: Block;
	readonly instance: BlockModel;
	readonly uuid: BlockUuid;
	readonly plot: SharedPlot;

	readonly allMarkers = new Map<MarkerName, WeaponMarker>();
	private readonly pinned: BasePart[] = [];
	private readonly assetOffsets: CFrame[] = []; // each pinned marker from the block's pivot, in the unscaled asset
	private offsets?: CFrame[]; // the same at the block's current scale
	private pinnedAt?: CFrame;

	// what this block fires from, for a firing block of the local player. A new array only when something in it changed
	outputs: readonly WeaponOutput[] = noOutputs;

	/** What the ammunition chosen for a firing block does to its shots */
	ammo?: ProjectileModifier;

	pregeneratedCollection: ModuleCollection = new ModuleCollection(this);
	parentCollection: ModuleCollection = this.pregeneratedCollection;

	constructor(placedBlock: PlacedBlockData, @inject blockList: BlockList, @inject plots: SharedPlots) {
		this.block = blockList.blocks[placedBlock.id]!;
		this.instance = placedBlock.instance;
		this.uuid = placedBlock.uuid;
		this.plot = plots.getPlotComponent(this.instance.Parent!.Parent as PlotModel);

		const fm = (placedBlock.instance.WaitForChild("moduleMarkers")?.GetChildren() ?? []) as BasePart[];
		const configMarkers = new Set();
		for (const [k, v] of pairs(this.block.weaponConfig!.markers)) {
			configMarkers.add(k);
		}

		for (const m of fm) {
			// A model carrying a marker its config never declares is a build error, but throwing takes the
			// ChildAdded handler down with it and the block never registers at all. Reporting and skipping
			// leaves the rest of the weapon working, which is how a bad input is handled elsewhere.
			if (!configMarkers.has(m.Name)) {
				$err(`Weapon marker "${m.Name}" on block '${this.block.id}' is not declared in its weaponConfig`);
				continue;
			}

			this.allMarkers.set(m.Name, {
				markerInstance: m,
				occupiedWith: {
					block: undefined,
					module: undefined,
				},
			});
		}

		// Where a marker belongs is read from the asset, not from the placed block: a block that arrives
		// mid-ride has its markers wherever they were when the ride began.
		const asset = this.block.model;
		const assetPivot = asset.GetPivot();
		const assetMarkers = asset.FindFirstChild("moduleMarkers");
		for (const [name, marker] of this.allMarkers) {
			const assetMarker = assetMarkers?.FindFirstChild(name);
			if (!assetMarker?.IsA("BasePart")) continue;

			this.pinned.push(marker.markerInstance);
			this.assetOffsets.push(assetPivot.ToObjectSpace(assetMarker.CFrame));
		}
		this.instance.GetAttributeChangedSignal("scale").Connect(() => {
			this.offsets = undefined;
			this.pinnedAt = undefined;
		});

		if (this.block.weaponConfig) WeaponModule.allModules.set(this.instance, this);
		this.parentCollection.init();
		this.readAmmo();
	}

	/** Takes the ammunition from the block's settings, which can change up to the ride */
	readAmmo() {
		const ammo = this.block.weaponConfig!.ammo;
		const chosen = BlockManager.manager.config.get(this.instance)?.["ammo"]?.config;
		this.ammo = typeIs(chosen, "string") ? ammo?.[chosen] : undefined;
	}

	/**
	 * Adds the markers that have to move to stay on the block, and where to, for one BulkMoveTo.
	 *
	 * Not gated on the markers being anchored: anchoring happens in setMarkersVisibility, which only runs for the
	 * LOCAL owner's collections, and a client-side Anchored write does not replicate. Nothing but this moves a
	 * marker apart from its block (physics does not: on the server and for other players they stay where the ride
	 * began), so a block that has not moved since the last call has its markers in place.
	 */
	repinMarkers(parts: BasePart[], cframes: CFrame[]) {
		const pivot = this.instance.GetPivot();
		if (pivot === this.pinnedAt) return;
		this.pinnedAt = pivot;

		let offsets = this.offsets;
		if (!offsets) {
			// scaling a block moves each part out from the pivot and leaves its rotation
			const scale = BlockManager.manager.scale.get(this.instance) ?? Vector3.one;
			offsets = this.offsets = this.assetOffsets.map((offset) => offset.Rotation.add(offset.Position.mul(scale)));
		}

		for (let i = 0; i < offsets.size(); i++) {
			parts.push(this.pinned[i]);
			cframes.push(pivot.ToWorldSpace(offsets[i]));
		}
	}

	getModuleMarkers() {
		return this.allMarkers.values();
	}

	static readonly shownMarkerTransparency = 0.8;

	/** Colors the muzzles by whether they are free to fire, lead into the next block or have something in front */
	paintMarkers() {
		for (const [name, { markerInstance, occupiedWith }] of this.allMarkers) {
			if (!this.block.weaponConfig!.markers[name].emitsProjectiles) continue;

			const state = occupiedWith.module ? "connected" : occupiedWith.block ? "blocked" : "free";
			markerInstance.Color = markerColors[state];
		}
	}

	setOwnMarkersShown(shown: boolean) {
		for (const m of this.getModuleMarkers()) {
			m.markerInstance.Transparency = shown ? WeaponModule.shownMarkerTransparency : 1;
		}
	}

	private overlapParams?: OverlapParams;
	private overlapPrimary?: BasePart;
	private getOverlapParams(): OverlapParams {
		const primary = this.instance.PrimaryPart;
		if (this.overlapParams && primary === this.overlapPrimary) return this.overlapParams;

		const params = (this.overlapParams ??= createModuleOverlapParams());
		this.overlapPrimary = primary;
		params.ExcludeInstances = primary ? [this.instance, primary] : [this.instance];
		return params;
	}

	private body?: BasePart;
	/** The part recoil pushes. Not every model names it MainPart */
	getBody(): BasePart | undefined {
		const main = (this.body ??= this.instance.FindFirstChild("MainPart") as BasePart | undefined);
		return main ?? this.instance.PrimaryPart;
	}

	/** The slowest fire rate among what it fires from, as the calibre is in the barrels; its own without any */
	fireRate(): number | undefined {
		let slowest: number | undefined;
		for (const { module } of this.outputs) {
			const rate = module.block.weaponConfig?.fireRate;
			if (rate !== undefined && (slowest === undefined || rate < slowest)) slowest = rate;
		}
		return slowest ?? this.block.weaponConfig?.fireRate;
	}

	/** Whether a shot leaving through a marker of this block carries on through the bore of another */
	private continuesInto(marker: BasePart, other: WeaponModule): boolean {
		// Only the bore has to line up: shots leave along the marker's RightVector, so a module turned
		// any amount about its own length still carries them the same way.
		return marker.CFrame.RightVector.Dot(other.instance.GetPivot().RightVector) >= ROTATION_ALIGNMENT_COS;
	}

	/** Reads what each marker touches, and joins the collections of the modules it connects to */
	update() {
		const params = this.getOverlapParams();
		const config = this.block.weaponConfig!;

		collidedCollections.clear();
		for (const [name, marker] of this.allMarkers) {
			const { occupiedWith, markerInstance } = marker;
			occupiedWith.block = undefined;
			occupiedWith.module = undefined;

			const { allowedBlockIds } = config.markers[name];
			for (const part of Workspace.GetPartsInPart(markerInstance, params)) {
				const block = BlockManager.tryGetBlockModelByPart(part);
				if (!block) continue;
				occupiedWith.block = block;

				const other = WeaponModule.forBlock(block);
				if (!other || other.plot !== this.plot || !allowedBlockIds?.includes(other.block.id)) continue;
				const otherType = other.block.weaponConfig!.type;
				// ammunition feeds in from any side
				const feeds = config.type === "UPGRADE" || otherType === "UPGRADE";
				// into another gun from behind is into a wall: its own shots leave through its muzzles
				if (!feeds && (otherType === "CORE" || !this.continuesInto(markerInstance, other))) continue;

				occupiedWith.module = other;
				if (other.parentCollection !== this.parentCollection) collidedCollections.add(other.parentCollection);
				break;
			}
		}

		this.parentCollection.combineWithModuleCollections(...collidedCollections);
	}
}

export class ModuleCollection {
	readonly modules: Set<WeaponModule> = new Set();
	readonly emitters: Set<WeaponModule> = new Set();

	markersFrozen = false;

	constructor(readonly mainModule: WeaponModule) {
		this.modules.add(mainModule);
	}

	init() {
		if (this.mainModule.block.weaponConfig!.type === "CORE") this.emitters.add(this.mainModule);
	}

	combineWithModules(...another: WeaponModule[]) {
		const parentCollections = new Set<ModuleCollection>();
		for (const k of another) parentCollections.add(k.parentCollection);

		this.combineWithModuleCollections(...parentCollections);
	}

	combineWithModuleCollections(...collections: ModuleCollection[]) {
		for (const c of collections) {
			if (c === this) continue;
			for (const k of c.modules) {
				k.parentCollection = this;
				this.modules.add(k);
				if (k.block.weaponConfig!.type === "CORE") this.emitters.add(k);
			}
		}
	}

	/**
	 * Back to holding only its own module.
	 *
	 * A rebuild resets every collection first and lets `update` re-merge from the geometry as it currently
	 * stands, so two assemblies pulled apart in build mode separate.
	 */
	reset() {
		this.modules.clear();
		this.emitters.clear();
		this.modules.add(this.mainModule);
		this.init();
	}

	removeModules(...another: WeaponModule[]) {
		for (const m of another) {
			m.parentCollection = m.pregeneratedCollection;
			this.modules.delete(m);
			this.emitters.delete(m);
			m.outputs = noOutputs;
		}
	}

	setMarkersVisibility(isVisible: boolean) {
		this.markersFrozen = !isVisible;
		isVisible = !isVisible;
		for (const m of this.modules) {
			for (const o of m.getModuleMarkers()) {
				o.markerInstance.Anchored = isVisible;
				o.markerInstance.Transparency = isVisible ? 1 : 0;
			}
		}
	}

	/** Works out what each firing block fires from, by following its muzzles from block to block */
	recalc() {
		if (this.emitters.isEmpty()) return;

		const upgrades = this.findUpgrades();
		for (const emitter of this.emitters) {
			const outputs = this.outputsFrom(emitter, upgrades);
			if (!sameOutputs(emitter.outputs, outputs)) emitter.outputs = outputs;
		}
	}

	/** The upgrades feeding each module, whichever of the two has the marker that touches the other */
	private findUpgrades(): ReadonlyMap<WeaponModule, ReadonlySet<WeaponModule>> {
		const upgrades = new Map<WeaponModule, Set<WeaponModule>>();
		for (const module of this.modules) {
			for (const [, { occupiedWith }] of module.allMarkers) {
				const other = occupiedWith.module;
				if (!other) continue;

				const isUpgrade = module.block.weaponConfig!.type === "UPGRADE";
				if (isUpgrade === (other.block.weaponConfig!.type === "UPGRADE")) continue;

				const [upgrade, fed] = isUpgrade ? [module, other] : [other, module];
				upgrades.getOrSet(fed, () => new Set()).add(upgrade);
			}
		}
		return upgrades;
	}

	private outputsFrom(
		emitter: WeaponModule,
		upgrades: ReadonlyMap<WeaponModule, ReadonlySet<WeaponModule>>,
	): readonly WeaponOutput[] {
		const result: WeaponOutput[] = [];
		const visited = new Set<WeaponModule>();

		// a module reached by two routes still has its muzzles once
		const visit = (module: WeaponModule, before: readonly ProjectileModifier[]) => {
			visited.add(module);

			const config = module.block.weaponConfig!;
			const modifiers = [...before];
			const add = ({ modifier, maxStacked }: NonNullable<Block["weaponConfig"]>) => {
				if (maxStacked !== undefined && modifiers.count((m) => m === modifier) >= maxStacked) return;
				modifiers.push(modifier);
			};
			add(config);
			if (module.ammo) modifiers.push(module.ammo);
			for (const upgrade of upgrades.get(module) ?? new Set<WeaponModule>()) add(upgrade.block.weaponConfig!);

			const connected: WeaponModule[] = [];
			const outputs: WeaponMarker[] = [];
			for (const [name, marker] of module.allMarkers) {
				const { module: following, block } = marker.occupiedWith;
				if (!following) {
					// fixme: ANY block touching the marker closes the muzzle, armour or a fairing in front of it included.
					// Build mode shows it by the marker's color; in ride mode nothing tells.
					if (!block && config.markers[name].emitsProjectiles) outputs.push(marker);
					continue;
				}

				if (following.block.weaponConfig!.type !== "UPGRADE" && !visited.has(following)) {
					connected.push(following);
				}
			}

			if (outputs.size() > 0) {
				// the outputs split the shot between them, when some of it also goes on into other blocks
				if (connected.size() > 0) {
					modifiers.push(splitBetween(outputs.size()));
				} else if (outputs.size() > 1) {
					modifiers.push(shareBetween(outputs.size()));
				}
				result.push({ module, outputs, modifiers: [...modifiers] });
			}
			for (const following of connected) {
				if (!visited.has(following)) visit(following, modifiers);
			}
		};
		visit(emitter, []);

		return result;
	}
}

const sameList = <T extends defined>(left: readonly T[], right: readonly T[]) =>
	left.size() === right.size() && left.every((item, i) => item === right[i]);

const sameOutputs = (left: readonly WeaponOutput[], right: readonly WeaponOutput[]) =>
	left.size() === right.size() &&
	left.every(
		({ module, outputs, modifiers }, i) =>
			module === right[i].module &&
			sameList(outputs, right[i].outputs) &&
			sameList(modifiers, right[i].modifiers),
	);

@injectable
export class WeaponModuleSystem extends HostedService {
	constructor(
		@inject blockList: BlockList,
		@inject plots: SharedPlots,
		@inject di: DIContainer,
		// client-only services (registered in client/SandboxGame only), so a plain @inject is safe
		@inject playerData: PlayerDataStorage,
		@inject playModeController: PlayModeController,
		@inject remotes: PlayerDataStorageRemotes,
	) {
		super();

		// the projectile visibility setting, read by WeaponProjectile.shouldSpawnFor
		WeaponProjectile.playerData = playerData;

		const localUserId = Players.LocalPlayer.UserId;
		// the graph is only ever read for the local player's own weapons
		const isLocalPlot = (plot: SharedPlot) => plot.ownerId.get() === localUserId;
		const isLocalModule = (m: WeaponModule) => isLocalPlot(m.plot);

		// Merging alone cannot undo itself, so every collection first drops back to its own module and merges again from
		// the geometry as it now stands
		const rebuild = () => {
			const modules: WeaponModule[] = [];
			for (const [, m] of WeaponModule.allModules) {
				if (isLocalModule(m) && !m.parentCollection.markersFrozen) modules.push(m);
			}
			for (const m of modules) {
				m.parentCollection = m.pregeneratedCollection;
				m.pregeneratedCollection.reset();
			}

			const collections = new Set<ModuleCollection>();
			for (const m of modules) m.update();
			for (const m of modules) {
				m.paintMarkers();
				collections.add(m.parentCollection);
			}
			for (const collection of collections) collection.recalc();
		};

		/** Whether the local build changed since the last rebuild. Loading a slot adds its blocks one by one */
		let changed = false;
		const markChanged = (plot: SharedPlot) => {
			if (isLocalPlot(plot)) changed = true;
		};

		const remove = (module: WeaponModule) => {
			module.parentCollection.removeModules(module);
			WeaponModule.allModules.delete(module.instance);
		};
		const add = (plot: SharedPlot, block: Instance) => {
			// a block that is not a weapon can close a muzzle
			markChanged(plot);

			const info = BlockManager.getBlockDataByBlockModel(block as BlockModel);
			const definition = blockList.blocks[info.id];
			if (!definition?.weaponConfig) return;

			// a block can arrive ahead of what is in it, and a marker missed here would never fire
			const markers = block.WaitForChild("moduleMarkers", 10);
			for (const marker of definition.model.FindFirstChild("moduleMarkers")?.GetChildren() ?? []) {
				markers?.WaitForChild(marker.Name, 10);
			}
			if (!block.Parent) return;

			const module = di.resolveForeignClass(WeaponModule, [info]);
			// Markers default hidden (replicated) so other players never see them; reveal them
			// only on the local owner's own plot as a build-time connection guide. In ride mode
			// they're anchored+hidden again on ride enter (below); on ride→build the block
			// regenerates and re-fires ChildAdded, re-revealing them.
			if (isLocalPlot(plot)) module.setOwnMarkersShown(true);
			markChanged(plot);
		};

		const watch = (plot: SharedPlot, blocks: Instance) => {
			// connected directly: a folder and its connections go with the player who claimed the plot
			blocks.ChildAdded.Connect((block) => add(plot, block));
			blocks.ChildRemoved.Connect((block) => {
				markChanged(plot);
				const module = WeaponModule.forBlock(block as BlockModel);
				if (module?.instance === block) remove(module);
			});
			blocks.Destroying.Connect(() => {
				for (const [, m] of WeaponModule.allModules) {
					if (m.plot === plot && !m.instance.IsDescendantOf(Workspace)) remove(m);
				}
			});
			for (const block of blocks.GetChildren()) task.spawn(add, plot, block);
		};
		for (const plot of plots.plots) {
			const blocks = plot.instance.FindFirstChild("Blocks");
			if (blocks) watch(plot, blocks);
			// made anew each time a player claims the plot
			this.event.subscribe(plot.instance.ChildAdded, (child) => {
				if (child.Name === "Blocks") watch(plot, child);
			});
		}

		// Moving a block has no ChildAdded/ChildRemoved
		this.event.subscribe(remotes.building.editBlocks.completed, () => (changed = true));

		// On ride enter, anchor+hide markers of EVERY local collection — including coreless ones (a lone
		// lens), which have no emitter block and so were never anchored before and dropped to the floor.
		this.event.subscribeObservable(playModeController.playmode, (mode) => {
			if (mode !== "ride") return;

			const seen = new Set<ModuleCollection>();
			for (const [, m] of WeaponModule.allModules) {
				if (!isLocalModule(m)) continue;
				m.readAmmo();
				if (seen.has(m.parentCollection)) continue;

				seen.add(m.parentCollection);
				m.parentCollection.setMarkersVisibility(false);
			}
		});

		const pinParts: BasePart[] = [];
		const pinCFrames: CFrame[] = [];
		const liveCollections = new Set<ModuleCollection>();
		const pass: WeaponModule[] = []; // local modules still to read in the current pass
		let passSize = 0;
		let due = 0;
		this.event.subscribe(RunService.PostSimulation, (dt) => {
			// An anchored part's CFrame set by a client doesn't replicate, so the owner's per-frame move
			// is local-only. EVERY client must re-pin anchored markers to its own replicated block, or
			// remote players see lasers/effects frozen at the ride-start position.
			pinParts.clear();
			pinCFrames.clear();
			for (const [, m] of WeaponModule.allModules) {
				m.repinMarkers(pinParts, pinCFrames);
			}
			if (pinParts.size() !== 0) {
				Workspace.BulkMoveTo(pinParts, pinCFrames, Enum.BulkMoveMode.FireCFrameChanged);
			}

			// The firing graph (outputs + recalc) is computed only by the local owner in ride mode, live so
			// a lens/barrel added or shot off mid-ride takes effect. What a marker touches changes far slower
			// than the frame rate, so the modules are read a few each frame, all of them once per pass, and the
			// graph is recalculated when a pass ends.
			if (playModeController.get() !== "ride") {
				pass.clear();
				if (changed) rebuild();
				changed = false;
				return;
			}

			if (pass.size() === 0) {
				for (const [, m] of WeaponModule.allModules) {
					if (isLocalModule(m)) pass.push(m);
				}

				passSize = pass.size();
				due = 0;
				if (passSize === 0) return;
			}

			due += (passSize * dt) / UPDATE_PASS_SECONDS;
			while (due >= 1 && pass.size() !== 0) {
				due--;

				const m = pass.pop()!;
				if (WeaponModule.allModules.get(m.instance) === m) m.update(); // unless removed during the pass
			}
			if (pass.size() !== 0) return;

			liveCollections.clear();
			for (const [, m] of WeaponModule.allModules) {
				if (isLocalModule(m)) liveCollections.add(m.parentCollection);
			}
			for (const c of liveCollections) c.recalc();
		});
	}
}
