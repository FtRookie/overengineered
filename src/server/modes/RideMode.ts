import { Players, Workspace } from "@rbxts/services";
import { Element } from "engine/shared/Element";
import { ServerPartUtils } from "server/plots/ServerPartUtils";
import { BlockConfig } from "shared/blockLogic/BlockConfig";
import { SpawnBlock } from "shared/blocks/blocks/SpawnBlock";
import { BlockManager } from "shared/building/BlockManager";
import { BlocksSerializer } from "shared/building/BlocksSerializer";
import { PerspectiveService } from "shared/PerspectiveService";
import { CustomRemotes } from "shared/Remotes";
import { SlotsMeta } from "shared/SlotsMeta";
import { getSpawnPosition } from "shared/SpawnPositions";
import { PartUtils } from "shared/utils/PartUtils";
import type { ServerSlotRequestController } from "server/building/ServerSlotRequestController";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { SlotDatabase } from "server/database/SlotDatabase";
import type { PlayModeBase } from "server/modes/PlayModeBase";
import type { MortalityController } from "server/MortalityController";
import type { ServerPlotController } from "server/plots/ServerPlotController";
import type { ServerBlockDamageController } from "server/ServerBlockDamageController";
import type { ServerPlayersController } from "server/ServerPlayersController";
import type { SpawnPosition } from "shared/SpawnPositions";

// height to place the HumanoidRootPart above a target so the character doesn't clip into it
const hrpHeightOffset = 2;
/** Seconds a ride waits at most for the player to receive the map around a spawn away from the plot */
const STREAM_AHEAD_TIMEOUT = 3;

@injectable
export class RideMode implements PlayModeBase {
	constructor(
		@inject private readonly serverControllers: ServerPlayersController,
		@inject private readonly blockList: BlockList,
		@inject private readonly slots: SlotDatabase,
		@inject private readonly playerData: PlayerDatabase,
		@inject private readonly mortality: MortalityController,
		@inject private readonly damage: ServerBlockDamageController,
	) {
		CustomRemotes.modes.ride.teleportOnSeat.invoked.Connect(this.sit.bind(this));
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

	onTransitionFrom(player: Player, prevmode: PlayModes | undefined, pos?: SpawnPosition): Response | undefined {
		if (prevmode === "build") {
			return this.rideStart(player, pos ?? "plot");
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

	/** A character still sitting from build mode is welded to its seat, so moving either moves both; yields if it was */
	private unseat(humanoid: Humanoid) {
		if (!humanoid.SeatPart) return;

		humanoid.SeatPart.FindFirstChild("SeatWeld")?.Destroy();
		humanoid.Sit = false;
		task.wait(0.2);
	}

	private rideStart(player: Player, pos: SpawnPosition): Response {
		$log(`[ride] spawning at ${pos}`);
		const spawnPosition = getSpawnPosition(pos)?.pos;

		const playerController = this.serverControllers.controllers.get(player.UserId);
		const controller = playerController?.plotController;
		if (!playerController || !controller) throw "what";

		// before the checks and the snapshot below, as it yields
		const seated = player.Character?.FindFirstChildOfClass("Humanoid");
		if (spawnPosition && seated) this.unseat(seated);
		if (playerController.slotRequests.isRebuilding()) {
			return { success: false, message: "Still loading a build, ride once it finishes" };
		}

		// lastRun stays in the datastore, so entering ride mode costs no HTTP round trip.
		const snapshot = () => {
			this.slots.setBlocks(
				player.UserId,
				SlotsMeta.lastRunSlotIndex,
				BlocksSerializer.serializeToObject(controller.blocks),
			);
			playerController.slotRequests.copyLayoutTo(SlotsMeta.lastRunSlotIndex);
		};
		snapshot();

		if (spawnPosition && Workspace.StreamingEnabled) {
			// a save on leaving or an autosave during this wait copies lastRun; the plot can still be edited until it ends
			pcall(() => player.RequestStreamAroundAsync(spawnPosition.Position, STREAM_AHEAD_TIMEOUT));
			if (player.Parent !== Players || playerController.slotRequests.isRebuilding()) {
				return { success: false, message: "The build changed, ride again" };
			}
			snapshot();
		}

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
				const humanoid = player.Character?.FindFirstChild("Humanoid") as Humanoid;
				PerspectiveService.moveCharacter(
					humanoid.RootPart!,
					spawnPosition.mul(controller.blocks.origin.ToObjectSpace(humanoid.RootPart!.GetPivot())),
				);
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
		const blocksToLoad = this.slots.getBlocks(player.UserId, SlotsMeta.lastRunSlotIndex);
		if (blocksToLoad.version === undefined || blocksToLoad.version > BlocksSerializer.latestVersion) {
			this.mortality.arm(player);
			return { success: false, message: "The ride snapshot could not be read" };
		}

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
