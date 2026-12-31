import { ClientMachine } from "client/blocks/ClientMachine";
import { MergedShapes } from "client/blocks/MergedShapes";
import { ClientTelemetry } from "client/ClientTelemetry";
import { SoundController } from "client/controller/SoundController";
import { RideModeScene } from "client/gui/ridemode/RideModeScene";
import { LogControl } from "client/gui/static/LogControl";
import { UpdateLogsPopup } from "client/gui/UpdateLogGui";
import { PlayMode } from "client/modes/PlayMode";
import { RideToBuildModeSlotScheduler } from "client/modes/ride/RideToBuildModeSlotScheduler";
import { Action } from "engine/client/Action";
import { Interface } from "engine/client/gui/Interface";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { Colors } from "engine/shared/Colors";
import { BlockManager } from "shared/building/BlockManager";
import { PerspectiveService } from "shared/PerspectiveService";
import { CustomRemotes } from "shared/Remotes";
import { PartUtils } from "shared/utils/PartUtils";
import type { PopupController } from "client/gui/PopupController";
import type { RideModeSceneDefinition } from "client/gui/ridemode/RideModeScene";
import type { Keybinds } from "engine/client/Keybinds";
import type { PlayerInfo } from "engine/shared/PlayerInfo";
import type { SharedPlot } from "shared/building/SharedPlot";
import type { ExplosionEffect } from "shared/effects/ExplosionEffect";

@injectable
export class RideMode extends PlayMode {
	readonly openUpdateLogsAction = this.parent(new Action());

	// bad code
	static runWithoutLogicThisTime = false;

	private currentMachine?: ClientMachine;
	/** Stopped, until the server has deleted its blocks: destroying it removes every block with logic in one frame */
	private leavingMachine?: ClientMachine;
	private mergedShapes?: MergedShapes;
	readonly rideModeScene;

	static readonly buildModeScheduler = new RideToBuildModeSlotScheduler();

	constructor(
		@inject playerInfo: PlayerInfo,
		@inject private readonly explosion: ExplosionEffect,
		@inject private readonly plot: SharedPlot,
		@inject private readonly di: DIContainer,
		@inject popupController: PopupController,
		@inject keybinds: Keybinds,
	) {
		super();

		this.openUpdateLogsAction.subscribe(() => {
			ClientTelemetry.featureUsed("update_log");
			popupController.showPopup(new UpdateLogsPopup());
		});
		this.openUpdateLogsAction.initKeybind(keybinds.fromDefinition(PlayMode.updateLogsKeybind));

		this.di = di = di.beginScope((builder) => {
			builder.registerSingletonValue(this);
		});

		this.rideModeScene = di.resolveForeignClass(RideModeScene, [
			Interface.getInterface<{ RideMode: RideModeSceneDefinition }>().RideMode,
		]);
		this.parentGui(this.rideModeScene);

		CustomRemotes.modes.set.sent.Connect((mode) => {
			if (mode.mode === "ride") return;
			if (!this.currentMachine) return;

			this.currentMachine.stop();
			this.leavingMachine = this.currentMachine;
			this.currentMachine = undefined;
		});

		CustomRemotes.modes.ride.teleportOnSeat.sent.Connect(() => {
			const vehicleSeat = plot
				.getBlocks()
				?.find((model) => BlockManager.manager.id.get(model) === "vehicleseat")
				?.FindFirstChild("VehicleSeat") as VehicleSeat | undefined;
			if (!vehicleSeat) return;
			const hum = playerInfo.humanoid.get();
			const hrp = playerInfo.rootPart.get();
			// the server ignores it too; moving someone sitting in another build would bring that build along
			if (!hum || !hrp || hum.Sit) return;
			PerspectiveService.teleport(hrp, vehicleSeat.CFrame.mul(new CFrame(0, 2, 0)));
			vehicleSeat.Sit(hum);
		});

		// TODO: real smoothing of network-replicated root parts.
		// Previous AlignPosition/AlignOrientation approach with MaxForce = math.huge was
		// fighting network replication — it pinned parts to their last-observed position
		// and prevented moving assemblies (e.g. ridden BackMount blocks) from updating on
		// observer clients. If smoothing is needed again, implement via CFrame lerp between
		// network snapshots, not a hard physics constraint.

		/*
		const alignPositionInstance = new Instance("AlignPosition");
		alignPositionInstance.Name = "_AlignPosition";
		alignPositionInstance.Mode = Enum.PositionAlignmentMode.OneAttachment;
		alignPositionInstance.MaxForce = math.huge;
		alignPositionInstance.MaxVelocity = math.huge;
		alignPositionInstance.Responsiveness = 200;

		const alignOrientationInstance = new Instance("AlignOrientation");
		alignOrientationInstance.Name = "_AlignOrientation";
		alignOrientationInstance.Mode = Enum.OrientationAlignmentMode.OneAttachment;
		alignOrientationInstance.MaxAngularVelocity = math.huge;
		alignOrientationInstance.MaxTorque = math.huge;
		alignOrientationInstance.Responsiveness = 200;

		CustomRemotes.physics.normalizeRootparts.invoked.Connect((data) => {
			for (const part of data.parts) {
				const attachment = new Instance("Attachment");
				attachment.Parent = part;

				const alignPosition = alignPositionInstance.Clone();
				const alignOrientation = alignOrientationInstance.Clone();

				alignPosition.Attachment0 = attachment;
				alignOrientation.Attachment0 = attachment;

				// Initialize to current part CFrame so we don't drag to (0, 0, 0)
				alignPosition.Position = part.Position;
				alignOrientation.CFrame = part.CFrame;

				alignPosition.Parent = part;
				alignOrientation.Parent = part;

				// Keep the target synced with the network-replicated CFrame each frame
				const conn = RunService.PostSimulation.Connect(() => {
					if (!part.Parent) {
						conn.Disconnect();
						return;
					}
					alignPosition.Position = part.Position;
					alignOrientation.CFrame = part.CFrame;
				});
			}
		});*/
	}

	static denormalizeRootparts(block: BlockModel): void {
		PartUtils.applyToAllDescendantsOfType("BasePart", block, (child) => {
			child.FindFirstChild("_AlignPosition")?.Destroy();
			child.FindFirstChild("_AlignOrientation")?.Destroy();
		});
	}

	getName(): PlayModes {
		return "ride";
	}

	getCurrentMachine() {
		return this.currentMachine;
	}

	private destroyLeavingMachine() {
		this.leavingMachine?.destroy();
		this.leavingMachine = undefined;
	}

	private destroyMergedShapes() {
		this.mergedShapes?.destroy();
		this.mergedShapes = undefined;
	}

	onSwitchToNext(mode: PlayModes | undefined) {
		this.destroyLeavingMachine();
		this.destroyMergedShapes();
	}
	onSwitchFromPrev(prev: PlayModes | undefined) {
		if (prev === undefined) {
			//
		} else if (prev === "build") {
			this.destroyLeavingMachine();
			this.destroyMergedShapes();
			this.currentMachine?.destroy();
			this.currentMachine = undefined;

			const runLogic = !RideMode.runWithoutLogicThisTime;
			RideMode.runWithoutLogicThisTime = false;

			const di = this.di.beginScope((builder) => {
				builder.registerSingletonValue(RideMode.buildModeScheduler);
			});
			RideMode.buildModeScheduler.clear();
			this.currentMachine = di.resolveForeignClass(ClientMachine);

			let startErr: unknown;
			try {
				this.currentMachine.init(this.plot.getBlockDatas(), runLogic);
				SoundController.getUISounds().Start.Play();
			} catch (err) {
				startErr = err;
			}

			this.rideModeScene.start(this.currentMachine, runLogic);
			this.mergedShapes = di.resolveForeignClass(MergedShapes);
			this.mergedShapes.enable();

			if (startErr) {
				LogControl.instance.addLine(`Error while starting the machine: ${startErr}`, Colors.red);
				SoundController.getUISounds().Warning.Play();

				task.spawn(() => {
					const expl = (part: BasePart | undefined) => {
						if (part) {
							this.explosion.justRun({ part });
						}
					};

					expl(LocalPlayer.rootPart.get());
					expl(this.plot.instance.BuildingArea);

					for (const block of this.plot.getBlocks()) {
						if (math.random() > 0.8) {
							expl(block.PrimaryPart);
						}
					}
				});
			}
		}
	}
}
