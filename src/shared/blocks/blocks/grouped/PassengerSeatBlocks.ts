import { Players, RunService } from "@rbxts/services";
import { C2SRemoteEvent } from "engine/shared/event/PERemoteEvent";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { VehicleSeatBlock } from "shared/blocks/blocks/VehicleSeatBlock";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuildersWithoutIdAndDefaults } from "shared/blocks/Block";

const definition = {
	input: {
		lock: {
			displayName: "Lock",
			types: {
				bool: { config: false },
			},
		},
		sittable: {
			displayName: "Sittable",
			types: {
				bool: { config: true },
			},
		},
	},
	output: {
		occupied: {
			displayName: "Occupied",
			types: ["bool"],
		},
		occupant: {
			displayName: "Occupant Name",
			types: ["string"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

type PassengerSeatModel = BlockModel & {
	readonly VehicleSeat: VehicleSeat;
};

export type { Logic as PassengerSeatBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition, PassengerSeatModel> {
	static readonly events = {
		sittable: new C2SRemoteEvent<{ readonly block: PassengerSeatModel; sittable: boolean }>(
			"passengerseat_sittable",
		),
	} as const;
	readonly vehicleSeat;

	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		this.vehicleSeat = this.instance.VehicleSeat;
		const lockCache = this.initializeInputCache("lock");

		this.event.subscribeObservable(
			this.event.readonlyObservableFromInstanceParam(this.vehicleSeat, "Occupant"),
			(occupant) => {
				this.output.occupied.set("bool", occupant !== undefined);
				if (!occupant) {
					this.output.occupant.unset();
					if (RunService.IsClient()) {
						VehicleSeatBlock.logic.ctor.setJumpLock(
							Players.LocalPlayer.Character?.FindFirstChildOfClass("Humanoid"),
						);
					}
					return;
				}
				const player = Players.GetPlayerFromCharacter(occupant.Parent as Model);
				if (player) this.output.occupant.set("string", player.Name);
				if (player === Players.LocalPlayer) {
					VehicleSeatBlock.logic.ctor.setJumpLock(occupant, lockCache.tryGet() ?? false);
				}
			},
			true,
		);

		if (!RunService.IsClient()) return;
		this.onDisable(() => {
			// Both, because the character may be gone — the seat's own occupant is the humanoid that was locked.
			VehicleSeatBlock.logic.ctor.setJumpLock(this.vehicleSeat.Occupant);
			VehicleSeatBlock.logic.ctor.setJumpLock(Players.LocalPlayer.Character?.FindFirstChildOfClass("Humanoid"));
		});

		this.onk(["lock"], ({ lock }) => {
			const occupant = this.vehicleSeat.Occupant;
			// `!occupant` first: an empty seat and a missing character are both undefined, so comparing them
			// alone passes the guard.
			if (!occupant || occupant !== Players.LocalPlayer.Character?.FindFirstChildOfClass("Humanoid")) return;

			VehicleSeatBlock.logic.ctor.setJumpLock(occupant, lock);
		});

		this.onk(["sittable"], ({ sittable }) => {
			this.vehicleSeat.Disabled = !sittable;
			Logic.events.sittable.send({ block: this.instance, sittable });
		});
	}
}

const seatPage = BlockCreation.page(
	(article) => {
		article.addPage("A seat for passengers");
		{
			article.addHeader("Lock and Sittable");
			article.addBody(
				"While <b>Lock</b> is true and you sit in the seat, you cannot jump, so you cannot leave it by jumping. It only holds you, the owner of the build, not other players.",
			);
			article.addBody("While <b>Sittable</b> is false, touching the seat no longer sits anyone in it.");
			article.addHeader("Occupied and Occupant Name");
			article.addBody(
				"<b>Occupied</b> is true while anyone sits in the seat. <b>Occupant Name</b> is that player's username, and has no value while the seat is empty.",
			);
			article.addBody(
				"If your build has a Driver seat, the keys you set on your blocks work only while you sit in the Driver seat. They do not work while you sit in a passenger seat.",
			);
		}
	},
	{ family: "Passenger Seats", related: ["vehicleseat"] },
);

const list: BlockBuildersWithoutIdAndDefaults = {
	passengerseat: {
		limitFamily: "seat",
		displayName: "Passenger seat",
		description: "Allow your friends to have immeasurable fun with you",
		page: seatPage,

		logic: { definition, ctor: Logic },
	},
	armlesspassengerseat: {
		limitFamily: "seat",
		displayName: "Armless Passenger seat",
		description: "Allow your friends to have immeasurable fun with you, but armless",
		page: seatPage,

		logic: { definition, ctor: Logic },
	},
	flatseat: {
		limitFamily: "seat",
		displayName: "Flat seat",
		description: "Allow your friends backs to have immeasurable back pain",
		page: seatPage,

		logic: { definition, ctor: Logic },
	},
};
export const PassengerSeatBlocks = BlockCreation.arrayFromObject(list);
