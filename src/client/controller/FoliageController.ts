import { RunService, Workspace } from "@rbxts/services";
import { ChunkLoader } from "client/terrain/ChunkLoader";
import { FoliageChunkRenderer } from "client/terrain/FoliageChunkRenderer";
import { FoliageGrove } from "client/terrain/FoliageGrove";
import { InputController } from "engine/client/InputController";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { HostedService } from "engine/shared/di/HostedService";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { GetUnloadables } from "shared/MapLoadingConfigurator";
import { PerspectiveService } from "shared/PerspectiveService";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { ChunkRenderer } from "client/terrain/ChunkLoader";
import type { GroveTree } from "client/terrain/FoliageGrove";
import type { SharedPlot } from "shared/building/SharedPlot";

const defaultRadius = 1500; // studs
const defaultStandInRadius = 8000; // studs
/** Trees are built ahead out to this multiple of their load radius, so coming into range only parents them */
const preloadReach = 2;
/** How far flat trees go, as multiples of the trees' load radius: two crossed pictures each, then one facing the camera */
const spriteReach = { crossed: 2, facing: 4 } as const;
/** Below this graphics level nothing past about 1,600 studs is drawn, and the trees themselves load out to 1,500 */
const standInQuality = Enum.SavedQualitySetting.QualityLevel6.Value;
const lowQualityReach = 1600; // studs
/** The trees past the pictures are thousands of meshes, too much for a phone at any graphics level */
const isPhone = InputController.getPhysicalInputType() === "Touch";
/** How far trees load as full models at each Tree quality, as a multiple of the map's load radius */
const qualityReach: { readonly [k in Exclude<TerrainConfiguration["treeQuality"], "Off">]: number | "all" } = {
	Low: 0.5,
	Medium: 1,
	High: 2,
	Ultra: 4,
	giga: "all",
};

const Fall = {
	reach: 128, // studs around the player in which trees can be knocked over
	minSpeed: 25, // studs a second a part has to move at to knock one over, faster than a walk
	seconds: 1.1, // that a tree 100 studs tall takes to fall; the others by the root of their height
	// how far a tree comes up again once down, as a share of the fall, and for how many seconds
	bounce: 0.06,
	bounceSeconds: 0.3,
	slopeAt: 0.6, // how far up the tree the slope it falls on is looked for, as a share of its height
} as const;

type FoliageRenderers = ReturnType<typeof FoliageChunkRenderer>;

/** Trees kept loaded wherever the camera is */
export type LoadedTreeRegion = {
	readonly isLoaded: () => boolean; // whether every tree in it is shown; true while the trees are turned off
	readonly release: () => void; // leaves its trees to the camera's distance again
};

/**
 * Loads trees round the camera from the regions in the map's unloadable that carries a `WorldSeed`, within its
 * `LoadRadius` scaled by the Tree quality setting, and boxes of their size beyond it out to its `StandInRadius` at
 * graphics levels that draw that far. Between the two, species whose model has a `Sprite` (a SurfaceAppearance with a
 * picture of the tree) stand as two crossed pictures, then as one facing the camera. At "giga" all of them are built as full models, nearest first, and stay.
 * At "Off", or with no regions in the world, unloaded by the player or absent, there is no loader and no trees.
 *
 * The trees come from the last bake; after changing a region or the map, run this in Studio's command bar in Edit mode,
 * then save the place ({@link FoliageGrove.bake}):
 * ```lua
 * print(require(game.StarterPlayer.StarterPlayerScripts.TS.terrain.FoliageGrove:Clone()).FoliageGrove.bake())
 * ```
 */
@injectable
export class FoliageController extends HostedService {
	private renderers: FoliageRenderers | undefined;
	private treeRadius = defaultRadius; // how far round the camera trees load as full models now
	// whether the player's build and character knock over the trees they run into, on this client only
	readonly collidableTrees = new ObservableValue<boolean>(false);
	private readonly heldRegions = new Set<{ readonly center: Vector3; readonly radius: number }>();

	constructor(
		@inject playerData: PlayerDataStorage,
		@inject private readonly plot: SharedPlot,
	) {
		super();

		// the unloadables list is read before the player's settings take any of them out of the world
		const regions = GetUnloadables().find((u) => u.GetAttribute("WorldSeed") !== undefined);
		if (!regions) return;

		// the regions are drawn in the edit place so they can be seen while editing
		const hide = (region: Instance) => {
			if (region.IsA("BasePart")) region.Transparency = 1;
		};
		for (const region of regions.GetChildren()) hide(region);
		this.event.subscribe(regions.ChildAdded, hide);

		const gameSettings = UserSettings().GetService("UserGameSettings");
		const quality = this.event.addObservable(
			playerData.config.fReadonlyCreateBased((c) => c.environment.terrain.treeQuality),
		);
		let teardown: (() => void) | undefined;
		let loadedStandIns = false;
		let loadedQuality: TerrainConfiguration["treeQuality"] | undefined;

		const loadEveryTree = (renderers: FoliageRenderers) => {
			renderers.preload.destroy();
			renderers.crossed?.destroy();
			renderers.facing?.destroy();
			renderers.standIns.destroy();

			let cancelled = false;
			task.spawn(() => {
				const at = PerspectiveService.cameraCFrame()?.Position ?? Vector3.zero;
				const size = renderers.trees.chunkSize;
				const distance = ([x, z]: readonly [number, number]) =>
					math.pow((x + 0.5) * size - at.X, 2) + math.pow((z + 0.5) * size - at.Z, 2);
				const nearestFirst = [...renderers.chunks].sort((a, b) => distance(a) < distance(b));
				for (const [x, z] of nearestFirst) {
					if (cancelled) return;
					renderers.trees.renderChunk(x, z);
				}
			});
			return () => {
				cancelled = true;
				renderers.trees.destroy();
			};
		};

		const loadAroundCamera = (renderers: FoliageRenderers, treeRadius: number) => {
			const standInRadius = regions.GetAttribute("StandInRadius");
			// ChunkLoader loads distance / chunkSize * 64 rings, so radius / 64 gives radius / chunkSize rings
			const trees = new ChunkLoader(renderers.trees, treeRadius / 64);
			const preload = new ChunkLoader(renderers.preload, (treeRadius * preloadReach) / 64);
			const loaders = [trees, preload];
			let covered = treeRadius;
			const loadSprites = (renderer: ChunkRenderer<Folder> | undefined, reach: number) => {
				if (!renderer) return;

				const radius = loadedStandIns ? treeRadius * reach : math.min(treeRadius * reach, lowQualityReach);
				if (radius <= covered) {
					renderer.destroy();
					return;
				}
				covered = radius;
				loaders.push(new ChunkLoader(renderer, radius / 64));
			};
			loadSprites(renderers.crossed, spriteReach.crossed);
			loadSprites(renderers.facing, spriteReach.facing);
			if (loadedStandIns) {
				const reachOut = typeIs(standInRadius, "number") ? standInRadius : defaultStandInRadius;
				loaders.push(new ChunkLoader(renderers.standIns, reachOut / 64));
			} else {
				renderers.standIns.destroy();
			}
			// not parented: a parent keeps its children after they are destroyed, and each rebuild makes new ones
			for (const loader of loaders) {
				loader.setForwardLoading(false);
				loader.enable();
			}
			return () => {
				for (const loader of loaders) loader.destroy();
			};
		};

		const update = () => {
			const chosen = quality.get();
			const live =
				chosen !== "Off" &&
				regions.IsDescendantOf(Workspace) &&
				regions.GetChildren().some((c) => c.IsA("BasePart"));
			const withStandIns = !isPhone && gameSettings.SavedQualityLevel.Value >= standInQuality;
			const unchanged = withStandIns === loadedStandIns && chosen === loadedQuality;
			if (live === (teardown !== undefined) && (!live || unchanged)) return;

			teardown?.();
			teardown = undefined;
			this.renderers = undefined;
			if (!live) return;

			loadedStandIns = withStandIns;
			loadedQuality = chosen;
			const renderers = FoliageChunkRenderer(regions, isPhone ? "phone" : "desktop");
			const reach = qualityReach[chosen] ?? qualityReach.Medium;
			const radius = regions.GetAttribute("LoadRadius");
			this.treeRadius = (typeIs(radius, "number") ? radius : defaultRadius) * (reach === "all" ? 1 : reach);
			this.renderers = renderers;
			for (const { center, radius } of this.heldRegions) {
				for (const [x, z] of this.chunksWithin(renderers, center, radius)) renderers.hold(x, z);
			}
			teardown = reach === "all" ? loadEveryTree(renderers) : loadAroundCamera(renderers, this.treeRadius);
		};

		this.event.subscribe(gameSettings.GetPropertyChangedSignal("SavedQualityLevel"), update);
		this.event.subscribeObservable(quality, update);
		this.event.subscribe(regions.AncestryChanged, update);
		this.event.subscribe(regions.ChildAdded, update);
		this.event.subscribe(regions.ChildRemoved, update);
		this.onDestroy(() => teardown?.());
		update();

		let stopKnocking: (() => void) | undefined;
		this.event.subscribeObservable(this.collidableTrees, (on) => {
			stopKnocking?.();
			stopKnocking = on ? this.knockTrees() : undefined;
		});
		this.onDestroy(() => stopKnocking?.());
	}

	/** Knocks over trees until the returned function is called, which stands them all back up */
	private knockTrees() {
		task.spawn(FoliageGrove.prepareFalling);

		const own = new OverlapParams();
		const ground = new RaycastParams();
		ground.RespectCanCollide = true;
		let falling: { readonly tree: FoliageGrove.FallingTree; readonly seconds: number; age: number }[] = [];

		const knock = (renderers: FoliageRenderers, tree: GroveTree, height: number, velocity: Vector3) => {
			const flat = new Vector3(velocity.X, 0, velocity.Z);
			if (flat.Magnitude < 1) return;

			const direction = flat.Unit;
			const hit = Workspace.Raycast(
				tree.position.add(direction.mul(height * Fall.slopeAt)).add(new Vector3(0, height, 0)),
				new Vector3(0, -height * 2, 0),
				ground,
			);
			const along = hit ? hit.Position.sub(tree.position).Unit : direction;
			const fallen = FoliageGrove.falling(tree, along, hit?.Normal ?? Vector3.yAxis);
			if (!fallen) return;

			fallen.pose(0, 0);
			if (!renderers.fell(tree, fallen.root)) {
				fallen.root.Destroy();
				return;
			}
			falling.push({ tree: fallen, seconds: Fall.seconds * math.sqrt(height / 100), age: 0 });
		};

		const step = RunService.PostSimulation.Connect((dt) => {
			falling = falling.filter((f) => {
				if (!f.tree.root.IsDescendantOf(Workspace)) return false;

				f.age += dt;
				const fallen = math.min(f.age / f.seconds, 1) ** 2;
				const bounce = math.clamp((f.age - f.seconds) / Fall.bounceSeconds, 0, 1);
				f.tree.pose(fallen - Fall.bounce * math.sin(bounce * math.pi), fallen);
				return bounce < 1;
			});

			const renderers = this.renderers;
			const root = LocalPlayer.rootPart.get();
			const character = LocalPlayer.character.get();
			if (!renderers || !root || !character) return;

			const blocks = this.plot.instance.FindFirstChild("Blocks");
			const include = blocks ? [character, blocks] : [character];
			own.IncludeInstances = include;
			ground.ExcludeInstances = include;

			// what passed the trunk since the last step is ahead of it by now
			const travel = root.AssemblyLinearVelocity.mul(new Vector3(dt, 0, dt));
			for (const tree of renderers.standingNear(root.Position, Fall.reach)) {
				const trunk = FoliageGrove.trunkOf(tree)!;
				const middle = tree.position.add(new Vector3(0, trunk.height / 2, 0));
				const size = new Vector3(trunk.width, trunk.height, trunk.width + travel.Magnitude);
				const frame =
					travel.Magnitude > 0.01 ? CFrame.lookAlong(middle.add(travel.div(2)), travel) : new CFrame(middle);
				for (const part of Workspace.GetPartBoundsInBox(frame, size, own)) {
					const velocity = part.GetVelocityAtPosition(part.Position);
					if (velocity.Magnitude < Fall.minSpeed) continue;

					knock(renderers, tree, trunk.height, velocity);
					break;
				}
			}
		});

		return () => {
			step.Disconnect();
			this.renderers?.standUp();
		};
	}

	/**
	 * Loads every tree within `radius` studs of `center` now, nearest first, and keeps them wherever the camera goes
	 * until released. Regions may overlap. Without a radius, as far as trees load round the camera
	 */
	loadRegion(center: Vector3, radius = this.treeRadius): LoadedTreeRegion {
		const region = { center, radius };
		this.heldRegions.add(region);
		// the caller asks whether it is loaded every frame, so the chunks are found once for each set of renderers
		let foundIn: FoliageRenderers | undefined;
		let found: FoliageRenderers["chunks"] = [];
		const chunksOf = (renderers: FoliageRenderers) => {
			if (renderers !== foundIn) {
				foundIn = renderers;
				found = this.chunksWithin(renderers, center, radius);
			}
			return found;
		};
		const renderers = this.renderers;
		if (renderers) {
			for (const [x, z] of chunksOf(renderers)) renderers.hold(x, z);
		}

		return {
			isLoaded: () => {
				const current = this.renderers;
				return !current || chunksOf(current).all(([x, z]) => current.isShown(x, z));
			},
			release: () => {
				if (!this.heldRegions.delete(region)) return;

				const current = this.renderers;
				if (!current) return;
				for (const [x, z] of chunksOf(current)) current.release(x, z);
			},
		};
	}

	/** The chunks with trees that reach within `radius` of `center`, nearest first */
	private chunksWithin(renderers: FoliageRenderers, center: Vector3, radius: number) {
		const size = renderers.trees.chunkSize;
		const distance = ([x, z]: readonly [number, number]) => {
			const dx = center.X - math.clamp(center.X, x * size, (x + 1) * size);
			const dz = center.Z - math.clamp(center.Z, z * size, (z + 1) * size);
			return math.sqrt(dx * dx + dz * dz);
		};
		return renderers.chunks.filter((chunk) => distance(chunk) <= radius).sort((a, b) => distance(a) < distance(b));
	}
}
