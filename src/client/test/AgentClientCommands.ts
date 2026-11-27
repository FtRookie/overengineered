import { Players } from "@rbxts/services";
import { ServiceIntegrityChecker } from "client/integrity/ServiceIntegrityChecker";
import { InputController } from "engine/client/InputController";
import { HostedService } from "engine/shared/di/HostedService";
import { BlockManager } from "shared/building/BlockManager";
import { AgentCalls } from "shared/debug/AgentCalls";
import { CustomRemotes } from "shared/Remotes";
import type { BuildingMode } from "client/modes/build/BuildingMode";
import type { PlayModeController } from "client/modes/PlayModeController";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { TutorialService } from "client/tutorial2/TutorialService";

/**
 * The agent's client half, in `AgentMode` only: what the client alone holds (input type, the Run button, its block
 * config cache, the tutorials) behind `LocalPlayer.AgentClient.Call`. The server half is `AgentCommands`. See
 * docs/claude/STUDIO_MCP.md
 */
@injectable
export class AgentClientCommands extends HostedService {
	constructor(
		@inject buildingMode: BuildingMode,
		@inject playModes: PlayModeController,
		@inject playerData: PlayerDataStorage,
		@inject tutorials: TutorialService,
	) {
		super();

		const log = AgentCalls.recordLog(this);
		const plot = () => buildingMode.targetPlot.get();
		const tutorialNamed = (name: string) => {
			const tutorial = tutorials.allTutorials.find((t) => t.name === name);
			if (!tutorial) throw `no tutorial '${name}': ${tutorials.allTutorials.map((t) => t.name).join(", ")}`;

			return tutorial;
		};

		const container = AgentCalls.create(this, "AgentClient", {
			state: () => ({
				mode: playModes.playmode.get() ?? "none",
				inputType: InputController.inputType.get(),
				loadedSlot: playerData.loadedSlot.get() ?? "none",
				seated:
					Players.LocalPlayer.Character?.FindFirstChildOfClass("Humanoid")?.SeatPart?.GetFullName() ?? "no",
				blocks: plot().getBlocks().size(),
			}),
			// what the Run button does; refused while its action is disabled, as in tutorial mode
			ride: () => {
				if (!buildingMode.runAction.canExecute.get()) throw "Run is disabled right now";
				buildingMode.runAction.execute();
				return "ride requested";
			},
			build: () => CustomRemotes.modes.set.send({ mode: "build" }),
			// the game's own InputController; the console's `require` returns a copy of its own
			inputType: (inputType: InputType) => {
				InputController.inputType.set(inputType);
				return InputController.inputType.get();
			},
			// the owner's cache, seeded from the slot-load reply and the owner's edits; the server's copy is `config` there
			config: (uuid: string) => {
				const block = plot().tryGetBlock(uuid as BlockUuid);
				if (!block) throw `no block '${uuid}' on the player's plot`;

				return BlockManager.manager.config.get(block) ?? "none";
			},
			slots: () => playerData.slots.get(),
			tutorials: () => tutorials.allTutorials.map((t) => t.name),
			runTutorial: (name: string) => {
				tutorials.run(tutorialNamed(name));
				return "started";
			},
			placeFinished: (name: string) => {
				tutorials.placeFinished(tutorialNamed(name));
				return plot().getBlocks().size();
			},
			log: (filter?: string) => log(filter),
		});
		container.Parent = Players.LocalPlayer;
		ServiceIntegrityChecker.whitelistInstance(container);
	}
}
