import { Players, Workspace } from "@rbxts/services";
import { GameMaterials } from "engine/shared/data/Materials";
import { HostedService } from "engine/shared/di/HostedService";
import { AblatorServerLogic } from "server/blocks/logic/AblatorServerLogic";
import { BlockManager } from "shared/building/BlockManager";
import { AirHeating } from "shared/data/AirHeating";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { ServerBlockDamageController } from "server/ServerBlockDamageController";
import type { SharedPlots } from "shared/building/SharedPlots";

const interval = 0.25;
/** Heat per second and square stud at which an Ablator glows in full; Metal catches fire at about this */
const fullGlow = 6;

type Ride = {
	readonly wings: readonly BlockModel[];
	readonly ablators: readonly BlockModel[];
	readonly settings: Partial<PhysicsConfiguration> | undefined;
	readonly params: RaycastParams;
	/** Heated on the last look */
	readonly hot: Set<BlockModel>;
};

/** Heats the wings of builds at hypersonic speed, and wears away the Ablators that shield them */
@injectable
export class AirHeatingController extends HostedService {
	private readonly rides = new Map<Player, Ride>();

	constructor(
		@inject playModes: PlayModeController,
		@inject private readonly plots: SharedPlots,
		@inject private readonly players: PlayerDatabase,
		@inject private readonly damage: ServerBlockDamageController,
	) {
		super();

		this.event.subscribe(playModes.playerModeChanged, (player, mode) => {
			this.rides.delete(player);
			if (mode !== "ride") return;

			const ride = this.startRide(player);
			if (ride) this.rides.set(player, ride);
		});
		this.event.subscribe(Players.PlayerRemoving, (player) => this.rides.delete(player));

		this.event.loop(interval, () => {
			for (const [, ride] of this.rides) this.heat(ride);
		});
	}

	private startRide(player: Player): Ride | undefined {
		const blocks = this.plots.tryGetPlotByOwnerID(player.UserId)?.getBlocks();
		if (!blocks) return;

		const wings = blocks.filter((b) => b.FindFirstChild("WingSurface") !== undefined);
		const ablators = blocks.filter((b) => BlockManager.manager.id.get(b) === "ablator");
		if (wings.isEmpty() && ablators.isEmpty()) return;

		const params = new RaycastParams();
		params.IncludeInstances = ablators;
		return {
			wings,
			ablators,
			settings: this.players.get(player.UserId).settings?.environment?.physics,
			params,
			hot: new Set(),
		};
	}

	private heat(ride: Ride) {
		for (const ablator of ride.ablators) {
			const part = ablator.PrimaryPart;
			if (!part) continue;

			const excess = AblatorServerLogic.isSpent(ablator) ? 0 : AirHeating.excessOf(part, ride.settings);
			const heat = excess * AirHeating.facing(part) * AirHeating.gain;
			this.damage.setGlow(ablator, math.min(heat / fullGlow, 1));
		}

		for (const wing of ride.wings) {
			const part = wing.PrimaryPart;
			const excess = part ? AirHeating.excessOf(part, ride.settings) : 0;
			this.setHeat(ride, wing, part && excess > 0 && this.isShielded(part, ride) ? 0 : excess);
		}
	}

	private isShielded(wing: BasePart, ride: Ride): boolean {
		if (ride.ablators.isEmpty()) return false;

		const ahead = wing.AssemblyLinearVelocity.Unit.mul(AirHeating.shieldReach);
		const hit = Workspace.Raycast(wing.Position, ahead, ride.params);
		const ablator = hit && BlockManager.tryGetBlockModelByPart(hit.Instance);
		return ablator !== undefined && !AblatorServerLogic.isSpent(ablator);
	}

	private setHeat(ride: Ride, block: BlockModel, excess: number) {
		if (excess === 0 && !ride.hot.has(block)) return;

		if (excess > 0) ride.hot.add(block);
		else ride.hot.delete(block);
		const { friction } = GameMaterials.get(BlockManager.manager.material.get(block)).physics;
		this.damage.setAirHeat(block, excess * AirHeating.gain * AirHeating.roughnessOf(friction));
	}
}
