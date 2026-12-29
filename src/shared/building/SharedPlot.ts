import { RunService, Workspace } from "@rbxts/services";
import { InstanceComponent } from "engine/shared/component/InstanceComponent";
import { Signal } from "engine/shared/event/Signal";
import { BB } from "engine/shared/fixes/BB";
import { PlayerRank } from "engine/shared/PlayerRank";
import { BlockManager } from "shared/building/BlockManager";
import type { SpawnSpot } from "shared/SpawnPositions";

const getPlotBuildingRegion = (plot: PlotModel): BB => {
	const buildingPlane = plot.BuildingArea;

	return new BB(
		buildingPlane.GetPivot().add(new Vector3(0, SharedPlot.heightLimit / 2, 0)),
		buildingPlane.Size.add(new Vector3(0, SharedPlot.heightLimit, 0)).add(new Vector3(0.2, 0.2, 0.2)),
	);
};

export class SharedPlot extends InstanceComponent<PlotModel> {
	static readonly heightLimit = 512;
	/** @client */
	private static readonly _anyChanged = new Signal<(plot: SharedPlot) => void>();
	/** @client */
	static readonly anyChanged = this._anyChanged.asReadonly();

	/** @client */
	readonly changed = new Signal();

	readonly version;
	readonly ownerId;
	readonly blacklistedPlayers;
	readonly isolationMode;
	/** @client How far the spawn position of the ride turned the build from how it stands on the plot */
	spawnTurn = CFrame.identity;
	/** @client The build as it stood on the plot when the ride started */
	resting?: {
		readonly bounds: BB;
		readonly blocks: number;
		/** The driver's seat: which way it faced, and where it was from the bounds' centre along the plot */
		readonly seat: { readonly yaw: number; readonly offset: Vector3 } | undefined;
	};
	readonly bounds: BB;

	readonly origin: CFrame;
	/** Rotation of the plot in the world; anything facing along or across the plot turns with it */
	readonly plotDirection: CFrame;
	readonly boundingBox: BB;

	constructor(instance: PlotModel) {
		super(instance);

		this.changed.Connect(() => SharedPlot._anyChanged.Fire(this));

		this.version = this.event.observableFromAttribute<number>(instance, "version");
		if (RunService.IsClient()) {
			this.version.subscribe(() => this.changed.Fire());
		}

		this.ownerId = this.event.observableFromAttribute<number>(instance, "ownerid");
		this.blacklistedPlayers = this.event.observableFromAttributeJson<readonly number[]>(instance, "blacklisted");
		this.isolationMode = this.event.observableFromAttribute<boolean>(instance, "isolation");
		this.bounds = getPlotBuildingRegion(instance);
		this.origin = this.getCenter();
		this.plotDirection = this.origin.Rotation;
		this.boundingBox = this.bounds;
	}

	getCenter() {
		return this.instance.BuildingArea.GetPivot();
	}

	// because i3ym said so
	// /** @deprecated TOBEDELETED */
	getBlockDatas(): readonly PlacedBlockData[] {
		return this.getBlocks().map(BlockManager.getBlockDataByBlockModel);
	}
	// /** @deprecated TOBEDELETED */
	getBlocks(): readonly BlockModel[] {
		return this.instance.WaitForChild("Blocks").GetChildren() as BlockModel[];
	}
	getBlock(uuid: BlockUuid): BlockModel {
		return (this.instance.WaitForChild("Blocks") as unknown as Record<BlockUuid, BlockModel>)[uuid];
	}
	tryGetBlock(uuid: BlockUuid): BlockModel | undefined {
		return this.instance.WaitForChild("Blocks").FindFirstChild(uuid) as BlockModel | undefined;
	}
	/** The blocks of a placement's reply, which can reach the client before they do; those still missing are left out */
	waitForBlocks(uuids: readonly BlockUuid[], timeout = 10): BlockModel[] {
		const folder = this.instance.WaitForChild("Blocks");
		const deadline = os.clock() + timeout;
		const blocks: BlockModel[] = [];
		for (const uuid of uuids) {
			// WaitForChild throws on a timeout of 0
			const left = deadline - os.clock();
			const block = (left > 0 ? folder.WaitForChild(uuid, left) : folder.FindFirstChild(uuid)) as
				BlockModel | undefined;
			if (block) blocks.push(block);
			else $warn(`Placed block ${uuid} did not arrive`);
		}
		return blocks;
	}
	/** The box around all blocks, relative to {@link origin}; undefined on an empty plot */
	localBuildBounds(): BB | undefined {
		const blocks = this.getBlocks();
		if (blocks.isEmpty()) return;

		return BB.fromModels(blocks, this.origin).withCenter((center) => this.origin.ToObjectSpace(center));
	}
	/** Where {@link origin} goes for the build to stand centred on the spot, with its lowest block or the plot's floor on it */
	originAt({ position, turn }: SpawnSpot, { center, originalSize }: BB): CFrame {
		const floor = this.instance.BuildingArea.Size.Y / 2;
		const bottom = math.min(floor, center.Y - originalSize.Y / 2);
		return new CFrame(position)
			.mul(CFrame.Angles(0, turn, 0))
			.mul(this.plotDirection)
			.mul(new CFrame(-center.X, -bottom, -center.Z));
	}
	getSpawnCFrame() {
		return this.plotDirection.mul(CFrame.Angles(0, math.rad(90), 0)).add(this.getSpawnPosition());
	}
	getSpawnPosition() {
		return this.origin.PointToWorldSpace(new Vector3(this.instance.BuildingArea.ExtentsSize.X / 2 + 2, 10, 0));
	}

	/** Is the provided `Instance` is a plot model */
	static isPlot(model: Instance | undefined): model is PlotModel {
		return model?.Parent === Workspace.FindFirstChild("Plots");
	}

	/** Is the provided instance a block on this plot */
	hasBlock(instance: BlockModel | BasePart): boolean {
		if (!instance) {
			return false;
		}

		const fastcheck = instance.IsA("Model") ? instance.Parent?.Parent : undefined;
		if (fastcheck && SharedPlot.isPlot(fastcheck)) {
			return true;
		}

		let parent = instance.Parent;
		while (parent) {
			if (SharedPlot.isPlot(parent)) {
				return true;
			}

			parent = parent.Parent;
		}

		return false;
	}

	/** Is player allowed to build on this plot */
	isBuildingAllowed(playerId: number): boolean {
		return this.ownerId.get() === playerId;
	}

	// fixme: only effect replication reads this — damage and collision ignore it
	isBlacklisted(player: Player): boolean {
		if (PlayerRank.isMod(player)) return false;
		return this.isolationMode.get() === true || this.blacklistedPlayers.get()?.includes(player.UserId) === true;
	}
}
