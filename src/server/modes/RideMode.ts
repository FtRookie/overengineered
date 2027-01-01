import { Players, Workspace } from "@rbxts/services";
import { Element } from "engine/shared/Element";
import { t } from "engine/shared/t";
import { ServerPartUtils } from "server/plots/ServerPartUtils";
import { BlockConfig } from "shared/blockLogic/BlockConfig";
import { SpawnBlock } from "shared/blocks/blocks/SpawnBlock";
import { BlockManager } from "shared/building/BlockManager";
import { BlocksSerializer } from "shared/building/BlocksSerializer";
import { SharedPlots } from "shared/building/SharedPlots";
import { PerspectiveService } from "shared/PerspectiveService";
import { CustomRemotes } from "shared/Remotes";
import { SlotsMeta } from "shared/SlotsMeta";
import { getSpawnPosition, SPAWN_LOAD_RADIUS, spawnRefusal } from "shared/SpawnPositions";
import { PartUtils } from "shared/utils/PartUtils";
import type { AchievementController } from "server/AchievementController";
import type { ServerSlotRequestController } from "server/building/ServerSlotRequestController";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { SlotDatabase } from "server/database/SlotDatabase";
import type { PlayModeBase } from "server/modes/PlayModeBase";
import type { MortalityController } from "server/MortalityController";
import type { ServerPlotController } from "server/plots/ServerPlotController";
import type { ServerBlockDamageController } from "server/ServerBlockDamageController";
import type { ServerPlayersController } from "server/ServerPlayersController";
import type { ServerWeapons } from "server/ServerWeapons";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { SpawnPosition, SpawnSpot } from "shared/SpawnPositions";

// height to place the HumanoidRootPart above a target so the character doesn't clip into it
const hrpHeightOffset = 2;
/** Seconds the map around a spawn stays streamed to the player: their loading, then the character arriving there */
const SPAWN_FOCUS_LIFETIME = 30;
/** Seconds between two spawn loads of one player */
const SPAWN_LOAD_INTERVAL = 1;
/** Studs from the world's centre a spot may be at, and up; a spot is on the ground or the sea */
const MAX_SPOT_DISTANCE = 200_000;
const MAX_SPOT_HEIGHT = 25_000;
/** Studs around the plot in which a character keeps its place beside the build when both are moved */
const BESIDE_PLOT = 50;

const spotType = t.interface({ position: t.vector3, turn: t.number });
const pinnedPartsType = t.array(t.instance("BasePart"));
const pinnedRootsType = t.interface({ roots: pinnedPartsType, hubs: pinnedPartsType });
const MAX_PINNED_ROOTS = 200;

@injectable
export class RideMode implements PlayModeBase {
	private readonly spawnFoci = new Map<Player, { readonly part: BasePart; readonly at: number }>();
	// What the ride snapshot leaves out: the settings of each player's `volatile` blocks
	private readonly volatileConfigs = new Map<Player, ReadonlyMap<BlockUuid, PlacedBlockConfig>>();

	constructor(
		@inject private readonly serverControllers: ServerPlayersController,
		@inject private readonly blockList: BlockList,
		@inject private readonly slots: SlotDatabase,
		@inject private readonly playerData: PlayerDatabase,
		@inject private readonly mortality: MortalityController,
		@inject private readonly damage: ServerBlockDamageController,
		@inject private readonly weapons: ServerWeapons,
		@inject private readonly achievements: AchievementController,
	) {
		CustomRemotes.modes.ride.teleportOnSeat.invoked.Connect(this.sit.bind(this));
		CustomRemotes.modes.ride.pinRoots.invoked.Connect(this.pinRoots.bind(this));
		CustomRemotes.modes.ride.loadSpawn.subscribe((player, pos) => this.loadSpawn(player, pos));
		CustomRemotes.modes.detachCharacter.subscribe((player) => {
			const humanoid = player.Character?.FindFirstChildOfClass("Humanoid");
			if (humanoid?.RootPart) PerspectiveService.detachCharacter(humanoid, humanoid.RootPart);

			return { success: true };
		});
		Players.PlayerRemoving.Connect((player) => {
			this.dropSpawnFocus(player);
			this.volatileConfigs.delete(player);
		});
	}

	private dropSpawnFocus(player: Player) {
		const focus = this.spawnFoci.get(player);
		if (!focus) return;

		this.spawnFoci.delete(player);
		player.RemoveReplicationFocus(focus.part);
		focus.part.Destroy();
	}

	/**
	 * A focus, as RequestStreamAroundAsync returns before the map has arrived and the client drops it again within
	 * seconds (measured in Studio)
	 */
	private loadSpawn(player: Player, key: SpawnPosition): Response<{ readonly parts: number }> {
		if (!Workspace.StreamingEnabled) return { success: false, message: "Streaming is off" };
		const position = typeIs(key, "string") ? getSpawnPosition(key)?.pos?.Position : undefined;
		if (!position) return { success: false, message: "Unknown spawn position" };
		if (os.clock() - (this.spawnFoci.get(player)?.at ?? -math.huge) < SPAWN_LOAD_INTERVAL) {
			return { success: false, message: "Too many requests" };
		}

		this.dropSpawnFocus(player);
		const part = Element.create("Part", {
			Name: "SpawnFocus",
			Anchored: true,
			CanCollide: false,
			CanQuery: false,
			CanTouch: false,
			Transparency: 1,
			Size: Vector3.one,
			Position: position,
			Parent: Workspace,
		});
		player.AddReplicationFocus(part);
		this.spawnFoci.set(player, { part, at: os.clock() });
		task.delay(SPAWN_FOCUS_LIFETIME, () => {
			if (this.spawnFoci.get(player)?.part === part) this.dropSpawnFocus(player);
		});

		return { success: true, parts: Workspace.GetPartBoundsInRadius(position, SPAWN_LOAD_RADIUS).size() };
	}

	private pinRoots(player: Player, arg: { readonly roots: readonly BasePart[]; readonly hubs: readonly BasePart[] }) {
		if (!t.typeCheck(arg, pinnedRootsType)) return;
		if (arg.roots.size() + arg.hubs.size() > MAX_PINNED_ROOTS) return;

		const blocks = this.serverControllers.controllers.get(player.UserId)?.plotController.blocks.instance;
		if (!blocks) return;

		// above every part of the build, below a character that wears it (BackMountBlockServerLogic)
		for (const [parts, priority] of [
			[arg.roots, 2],
			[arg.hubs, 1],
		] as const) {
			for (const part of parts) {
				if (part.IsDescendantOf(blocks) && !part.Anchored) part.RootPriority = priority;
			}
		}
	}

	// potentially redundant now
	private alignAndSit(seat: VehicleSeat, hum: Humanoid, hrp: BasePart) {
		PerspectiveService.teleport(hrp, seat.CFrame.mul(new CFrame(0, hrpHeightOffset, 0)));
		seat.Sit(hum);
	}

	// potentially redundant now
	private sit(player: Player) {
		const hum = player.Character?.FindFirstChildOfClass("Humanoid");
		const hrp = hum?.RootPart;
		if (!hum || !hrp) return;
		if (hum.Sit) return;

		const vehicleSeat = this.serverControllers.controllers
			.get(player.UserId)
			?.plotController.blocks?.getBlocks()
			?.find((model) => BlockManager.manager.id.get(model) === "vehicleseat")
			?.FindFirstChild("VehicleSeat") as VehicleSeat | undefined;
		if (!vehicleSeat) return;

		if (vehicleSeat.Occupant && vehicleSeat.Occupant !== hum) {
			vehicleSeat.Occupant.Sit = false;
			task.wait(0.5);
		}

		if (hum.Health <= 0) return;
		this.alignAndSit(vehicleSeat, hum, hrp);
	}

	onTransitionFrom(
		player: Player,
		prevmode: PlayModes | undefined,
		pos?: SpawnPosition,
		spot?: SpawnSpot,
	): Response | undefined {
		if (prevmode === "build") {
			return this.rideStart(player, pos ?? "plot", spot);
		}
	}
	onTransitionTo(player: Player, nextmode: PlayModes | undefined): Response | undefined {
		if (nextmode === undefined || nextmode === "build") {
			return this.rideStop(player);
		}
	}

	private initializePhysics(owner: Player, blocks: readonly BlockModel[]) {
		const data = blocks.flatmap((value) => value.GetChildren());

		const rootParts: BasePart[] = [];
		for (const instance of data) {
			if (instance.IsA("BasePart") && instance.AssemblyRootPart === instance) {
				rootParts.push(instance);
			}
		}

		const players = this.serverControllers.getPlayers().filter((p) => p !== owner);
		CustomRemotes.physics.normalizeRootparts.send(players, { parts: rootParts });
	}

	/** One Spawn block of the build, picked at random in proportion to its Weight; none when no Spawn can be picked */
	private pickSpawn(
		blocks: readonly BlockModel[],
	): { readonly block: BlockModel; readonly useSeat: boolean } | undefined {
		const spawns: { block: BlockModel; weight: number; useSeat: boolean }[] = [];
		let total = 0;

		for (const block of blocks) {
			if (BlockManager.manager.id.get(block) !== SpawnBlock.id) continue;

			const config = BlockConfig.addDefaults(
				BlockManager.manager.config.get(block),
				SpawnBlock.logic.definition.input,
			);
			const weight = config.weight.config;
			if (!typeIs(weight, "number") || weight !== weight || weight <= 0) continue;

			spawns.push({ block, weight, useSeat: config.useSeat.config === true });
			total += weight;
		}

		if (spawns.size() === 0) return;

		let roll = math.random() * total;
		for (const spawn of spawns) {
			roll -= spawn.weight;
			if (roll < 0) return spawn;
		}

		return spawns[spawns.size() - 1];
	}

	/** A character still held from build mode would move along with its seat or mount; yields if it was */
	private unseat(humanoid: Humanoid) {
		const root = humanoid.RootPart;
		if (!root || PerspectiveService.outsideJoints(root).isEmpty()) return;

		PerspectiveService.detachCharacter(humanoid, root);
		task.wait(0.2);
	}

	private rideStart(player: Player, pos: SpawnPosition, spot: SpawnSpot | undefined): Response {
		$log(`[ride] spawning at ${spot ? "a chosen spot" : pos}`);
		if (spot !== undefined) {
			const valid =
				t.typeCheck(spot, spotType) &&
				spot.position.Magnitude < MAX_SPOT_DISTANCE &&
				spot.position.Y < MAX_SPOT_HEIGHT &&
				math.abs(spot.turn) < math.huge;
			if (!valid) return { success: false, message: "Invalid spawn position" };
		}
		const refusal =
			!spot && spawnRefusal(getSpawnPosition(pos), (id) => this.achievements.completed(player.UserId, id));
		if (refusal) return { success: false, message: refusal };

		const playerController = this.serverControllers.controllers.get(player.UserId);
		const controller = playerController?.plotController;
		if (!playerController || !controller) throw "what";

		const loading: ErrorResponse = { success: false, message: "Still loading a build, ride once it finishes" };
		const busy = () => playerController.slotRequests.isRebuilding() || playerController.slotRequests.isBuilding();
		if (busy()) return loading;

		// before the checks and the snapshot below, as it yields
		const seated = player.Character?.FindFirstChildOfClass("Humanoid");
		if (seated?.RootPart && (spot || getSpawnPosition(pos)?.pos)) {
			this.unseat(seated);
			if (player.Parent !== Players) return { success: false, message: "left" };
		}
		if (busy()) return loading;

		const plot = controller.plot;
		const spotBounds = spot && plot.localBuildBounds();
		const spawnPosition = spotBounds ? plot.originAt(spot, spotBounds) : getSpawnPosition(pos)?.pos;
		if (spotBounds && spawnPosition) {
			const box = spotBounds.withCenter((center) => spawnPosition.mul(center));
			if (!SharedPlots.instance.overlapping(box).isEmpty()) {
				return { success: false, message: "Too close to a plot" };
			}
		}

		// lastRun stays in the datastore, so entering ride mode costs no HTTP round trip.
		this.slots.setBlocks(
			player.UserId,
			SlotsMeta.lastRunSlotIndex,
			BlocksSerializer.serializeForSave(controller.blocks, this.blockList),
		);
		playerController.slotRequests.copyLayoutTo(SlotsMeta.lastRunSlotIndex);
		playerController.slotRequests.startRide();
		const volatileConfigs = new Map<BlockUuid, PlacedBlockConfig>();
		for (const block of controller.blocks.getBlocks()) {
			if (!this.blockList.blocks[BlockManager.manager.id.get(block)]?.volatile) continue;

			const config = BlockManager.manager.config.get(block);
			if (config) volatileConfigs.set(BlockManager.manager.uuid.get(block), config);
		}
		this.volatileConfigs.set(player, volatileConfigs);

		const blocksChildren = controller.blocks.getBlocks();

		if (spawnPosition) {
			const parts: BasePart[] = [];
			for (const block of blocksChildren) {
				for (const descendant of block.GetDescendants()) {
					if (descendant.IsA("BasePart")) parts.push(descendant);
				}
			}
			PartUtils.bulkMove(parts, spawnPosition.mul(controller.blocks.origin.Inverse()));

			try {
				const root = (player.Character?.FindFirstChild("Humanoid") as Humanoid).RootPart!;
				const beside = plot.bounds.withSize((size) => size.add(Vector3.one.mul(BESIDE_PLOT * 2)));
				let stand = plot.origin.ToObjectSpace(root.GetPivot());
				if (spotBounds) {
					// on top of the build, as the ground beside it can be higher
					const top = spotBounds.originalSize.Y / 2 + hrpHeightOffset + 1;
					stand = spotBounds.center.mul(new CFrame(0, top, 0));
				} else if (!beside.isPointInside(root.Position)) {
					stand = plot.origin.ToObjectSpace(plot.getSpawnCFrame());
				}
				PerspectiveService.moveCharacter(root, spawnPosition.mul(stand));
				PerspectiveService.stopCharacter(root);
			} catch {
				// empty
			}
		}

		const spawn = this.pickSpawn(blocksChildren);
		if (spawn) {
			const humanoid = player.Character?.FindFirstChildOfClass("Humanoid");
			const rootPart = humanoid?.RootPart;
			const pad = spawn.block.PrimaryPart;
			if (humanoid && rootPart && pad) {
				this.unseat(humanoid);

				PerspectiveService.moveCharacter(rootPart, pad.CFrame.mul(new CFrame(0, pad.Size.Y / 2 + 3, 0)));
				PerspectiveService.stopCharacter(rootPart);
			}
		}

		// potentially redundant now
		const vehicleSeat = blocksChildren
			.find((model) => BlockManager.manager.id.get(model) === "vehicleseat")
			?.FindFirstChild("VehicleSeat") as VehicleSeat | undefined;
		if (vehicleSeat && (!spawn || spawn.useSeat)) {
			const hum = player.Character?.WaitForChild("Humanoid") as Humanoid;
			const hrp = player.Character?.WaitForChild("HumanoidRootPart") as Part;

			if (vehicleSeat.Occupant && vehicleSeat.Occupant !== hum) {
				vehicleSeat.Occupant.Sit = false;
				task.wait(0.5);
			}

			if (hum.Health > 0) {
				this.alignAndSit(vehicleSeat, hum, hrp);
			}
		}

		for (const block of blocksChildren) {
			ServerPartUtils.destroyBuildOnly(block);
		}

		controller.plot.instance.FindFirstChild(ServerPartUtils.mechanismRopesName)?.Destroy();
		this.weapons.read(player, blocksChildren);
		const ropes = Element.create("Folder", { Name: ServerPartUtils.mechanismRopesName });
		ropes.Parent = controller.plot.instance;
		ServerPartUtils.tieMechanisms(blocksChildren, ropes);

		for (const block of blocksChildren) {
			ServerPartUtils.switchDescendantsAnchor(block, false);
			if (this.playerData.get(player.UserId).settings?.environment?.physics?.advanced_aerodynamics) {
				ServerPartUtils.switchDescendantsAero(block, true);
			}
		}

		for (const block of blocksChildren) {
			ServerPartUtils.switchDescendantsNetworkOwner(block, player);
		}

		// TODO: move this somewhere
		for (const block of blocksChildren) {
			if (BlockManager.manager.id.get(block) === "anchorblock") {
				ServerPartUtils.switchDescendantsAnchor(block, true);
			}
		}

		this.initializePhysics(player, controller.blocks.getBlocks());
		this.damage.snapshotPvp(player.UserId); // before arm, which reads PvP for mortality
		// ride mode is where damage counts, so the limbs are registered here
		this.mortality.arm(player);

		return { success: true };
	}
	private rideStop(player: Player): Response {
		const playerController = this.serverControllers.controllers.get(player.UserId);
		const controller = playerController?.plotController;
		if (!playerController || !controller) throw "what";

		const slotRequests = playerController.slotRequests;
		return slotRequests.rebuild(SlotsMeta.lastRunSlotIndex, () =>
			this.restorePlot(player, slotRequests, controller),
		);
	}
	private restorePlot(
		player: Player,
		slotRequests: ServerSlotRequestController,
		controller: ServerPlotController,
	): Response {
		this.mortality.disarm(player);

		// Validate BEFORE wiping. Refusing to leave ride mode is recoverable; deleting the build is not.
		const snapshot = this.slots.getBlocks(player.UserId, SlotsMeta.lastRunSlotIndex);
		if (snapshot.version === undefined || snapshot.version > BlocksSerializer.latestVersion) {
			this.mortality.arm(player);
			return { success: false, message: "The ride snapshot could not be read" };
		}
		const volatileConfigs = this.volatileConfigs.get(player);
		const blocksToLoad = {
			...snapshot,
			blocks: snapshot.blocks.map((b) => {
				const config = volatileConfigs?.get(b.uuid);
				return config ? { ...b, config } : b;
			}),
		};

		this.weapons.forget(player);
		slotRequests.startReplacing();
		controller.plot.instance.FindFirstChild(ServerPartUtils.mechanismRopesName)?.Destroy();
		// a block taken out of a moving assembly makes the physics engine rebuild what is left of it
		for (const block of controller.blocks.getBlocks()) {
			ServerPartUtils.switchDescendantsAnchor(block, true);
		}
		controller.blocks.deleteOperation.execute("all");
		BlocksSerializer.deserializeFromObject(blocksToLoad, controller.blocks, this.blockList);
		this.damage.releasePvp(player.UserId);

		return { success: true };
	}
}
