import { RunService, UserInputService, Workspace } from "@rbxts/services";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { PlayerInfo } from "engine/shared/PlayerInfo";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder, BlockModelSource } from "shared/blocks/Block";

const definition = {
	inputOrder: ["throttleInput", "yawInput", "maxAngle", "deadZone"],
	outputOrder: ["throttle", "pitch", "roll", "yaw"],
	input: {
		throttleInput: {
			displayName: "Throttle",
			unit: "Percentage",
			tooltip: "Hold the keys to raise or lower it; it stays where you let go.",
			types: {
				number: {
					config: 0,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 100,
					},
					control: {
						config: {
							enabled: true,
							startValue: 0,
							mode: {
								type: "smooth",
								instant: {
									mode: "onRelease",
								},
								smooth: {
									speed: 20,
									mode: "stopOnRelease",
								},
							},
							keys: [
								{ key: "W", value: 100 },
								{ key: "S", value: 0 },
							],
						},
					},
				},
			},
			connectorHidden: true,
		},
		yawInput: {
			displayName: "Yaw",
			unit: "Percentage",
			tooltip: "Turns the nose left or right while a key is held, and centres when released.",
			types: {
				number: {
					config: 0,
					clamp: {
						showAsSlider: true,
						min: -100,
						max: 100,
					},
					control: {
						config: {
							enabled: true,
							startValue: 0,
							mode: {
								type: "instant",
								instant: {
									mode: "onRelease",
								},
								smooth: {
									speed: 200,
									mode: "resetOnRelease",
								},
							},
							keys: [
								{ key: "D", value: 100 },
								{ key: "A", value: -100 },
							],
						},
					},
				},
			},
			connectorHidden: true,
		},
		maxAngle: {
			displayName: "Max Deflection",
			unit: "Degrees",
			tooltip: "The angle pitch, roll and yaw reach at full input. Wire them to servos turning control surfaces.",
			types: {
				number: {
					config: 30,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 90,
					},
				},
			},
			connectorHidden: true,
		},
		deadZone: {
			displayName: "Dead Zone",
			unit: "Percentage",
			tooltip: "How far from the centre of the screen or stick the mouse can be before pitch and roll respond.",
			types: {
				number: {
					config: 5,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 50,
					},
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		throttle: {
			displayName: "Throttle",
			unit: "Percentage",
			types: ["number"],
		},
		pitch: {
			displayName: "Pitch",
			unit: "Degrees, positive is nose up",
			types: ["number"],
		},
		roll: {
			displayName: "Roll",
			unit: "Degrees, positive is right wing down",
			types: ["number"],
		},
		yaw: {
			displayName: "Yaw",
			unit: "Degrees, positive is nose right",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

const applyDeadZone = (value: number, deadZone: number): number => {
	const magnitude = math.abs(value);
	if (magnitude <= deadZone) return 0;
	return (math.sign(value) * (magnitude - deadZone)) / (1 - deadZone);
};

export type { Logic as FlightControllerBlockLogic };
@injectable
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs, @inject playerInfo: PlayerInfo) {
		super(definition, block);

		let maxAngle = 30;
		let deadZone = 0.05;
		this.onkFirstInputs(["maxAngle"], (inputs) => (maxAngle = inputs.maxAngle));
		this.onkFirstInputs(["deadZone"], (inputs) => (deadZone = math.clamp(inputs.deadZone / 100, 0, 0.99)));

		const throttle = this.initializeInputCache("throttleInput");
		const yaw = this.initializeInputCache("yawInput");
		this.unsetOutputsOnDisable();

		if (!RunService.IsClient()) return;
		const controls = playerInfo.getPlayerModule().controls;

		/** Pitch and roll from -1 to 1: the thumbstick on touch and gamepad, the mouse's offset from the screen centre otherwise */
		const stick = (): Vector2 => {
			const last = UserInputService.GetLastInputType();
			if (last === Enum.UserInputType.Touch || last.Name.startsWith("Gamepad")) {
				const move = controls.GetMoveVector();
				return new Vector2(move.X, -move.Z);
			}

			const camera = Workspace.CurrentCamera;
			if (!camera) return Vector2.zero;

			const half = camera.ViewportSize.div(2);
			const offset = UserInputService.GetMouseLocation().sub(half);
			return new Vector2(math.clamp(offset.X / half.X, -1, 1), math.clamp(-offset.Y / half.Y, -1, 1));
		};

		this.onTicc(() => {
			const input = stick();

			this.output.throttle.set("number", throttle.tryGet() ?? 0);
			this.output.pitch.set("number", applyDeadZone(input.Y, deadZone) * maxAngle);
			this.output.roll.set("number", applyDeadZone(input.X, deadZone) * maxAngle);
			this.output.yaw.set("number", ((yaw.tryGet() ?? 0) / 100) * maxAngle);
		});
	}
}

export const FlightControllerBlock = {
	...BlockCreation.defaults,
	id: "flightcontroller",
	displayName: "Flight Controller",
	description:
		"One block that flies your plane: W and S for throttle, mouse or thumbstick for pitch and roll, A and D for yaw.",
	search: {
		partialAliases: ["plane", "fly", "aio", "pitch", "roll", "yaw", "throttle"],
	},

	modelSource: {
		model: BlockCreation.Model.fAutoCreated("TripleGenericLogicBlockPrefab", "FLIGHT"),
		category: () => BlockCreation.Categories.sensor,
	} satisfies BlockModelSource,
	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
