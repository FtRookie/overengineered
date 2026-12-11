import { Players, RunService } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { SharedPlots } from "shared/building/SharedPlots";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const maxDetectionRange = 250;

const definition = {
	inputOrder: ["maxRange", "minRadius", "detectSelf", "relativePositioning"],
	outputOrder: ["offset", "username"],
	input: {
		maxRange: {
			displayName: "Max Range",
			tooltip: `How far away a player can be detected, up to ${maxDetectionRange} studs`,
			unit: "Studs",
			types: {
				number: {
					config: 100,
					clamp: { showAsSlider: true, min: 0, max: maxDetectionRange },
				},
			},
		},
		minRadius: {
			displayName: "Min Radius",
			tooltip: "Players closer than this are not detected",
			unit: "Studs",
			types: {
				number: {
					config: 0,
					clamp: { showAsSlider: true, min: 0, max: maxDetectionRange },
				},
			},
		},
		detectSelf: {
			displayName: "Detect Self",
			tooltip: "Whether the owner of the build can be detected",
			types: {
				bool: { config: false },
			},
			connectorHidden: true,
		},
		relativePositioning: {
			displayName: "Object-Relative Output",
			tooltip: "Returns coordinates relative to this block instead of relative to global grid",
			types: {
				bool: { config: true },
			},
		},
	},
	output: {
		offset: {
			displayName: "Offset",
			unit: "Studs",
			types: ["vector3"],
		},
		username: {
			displayName: "Username",
			types: ["string"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as PlayerDetectorBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);
		this.unsetOutputsOnDisable();

		if (!RunService.IsClient()) return;

		const owner = Players.LocalPlayer;
		const plot = SharedPlots.instance.getPlotComponentByOwnerID(owner.UserId);

		let detectSelf = false;
		this.onkFirstInputs(["detectSelf"], ({ detectSelf: value }) => (detectSelf = value));
		const maxRangeCache = this.initializeInputCache("maxRange");
		const minRadiusCache = this.initializeInputCache("minRadius");
		const relativeCache = this.initializeInputCache("relativePositioning");

		this.onTicc(() => {
			const maxRange = maxRangeCache.tryGet() ?? 0;
			const minRadius = minRadiusCache.tryGet() ?? 0;
			const pivot = this.instance.GetPivot();

			let closest: Player | undefined;
			let closestPosition = Vector3.zero;
			let closestDistance = math.huge;
			for (const player of Players.GetPlayers()) {
				if (player === owner ? !detectSelf : plot.isBlacklisted(player)) continue;

				const root = player.Character?.FindFirstChild("HumanoidRootPart") as BasePart | undefined;
				if (!root) continue;

				const distance = root.Position.sub(pivot.Position).Magnitude;
				if (distance < minRadius || distance > maxRange || distance >= closestDistance) continue;

				closest = player;
				closestPosition = root.Position;
				closestDistance = distance;
			}

			if (!closest) {
				this.output.offset.set("vector3", Vector3.zero);
				this.output.username.unset();
				return;
			}

			const relative = relativeCache.tryGet() ?? true;
			this.output.offset.set(
				"vector3",
				relative ? pivot.PointToObjectSpace(closestPosition) : closestPosition.sub(pivot.Position),
			);
			this.output.username.set("string", closest.Name);
		});
	}
}

const ponder = BlockCreation.ponder((p) => {
	const maxRange = 12;
	const minRadius = 6;
	let shownMin = 0;

	p.setTitle("Player Detector", "The closest player in range")
		.step(3, (s) => {
			shownMin = 0;
			s.placeBlock("detector", "playerdetector", CFrame.identity).highlightBlock(
				"detector",
				"Every tick, it looks for the closest player in range",
			);
		})
		.step(5, (s) => {
			s.character("you", new CFrame(16, 0, 0));
			const you = s.model("you");
			const detector = s.at("detector");
			const offset = () => {
				const position = you.GetPivot().Position;
				const distance = position.sub(detector.Position).Magnitude;
				if (distance < shownMin || distance > maxRange) return;
				return detector.PointToObjectSpace(position);
			};
			s.readout("Offset", () => {
				const found = offset() ?? Vector3.zero;
				return string.format("%.1f, %.1f, %.1f", found.X, found.Y, found.Z);
			}).readout("Username", () => (offset() ? Players.LocalPlayer.Name : "no value"));

			s.configure("detector", {
				detectSelf: { type: "bool", config: true },
				maxRange: { type: "number", config: maxRange },
			}).highlightBlock("detector", "Detect Self lets it find you. Players past Max Range are not detected");
			s.walkTo("you", new Vector3(9, 0, 0), 3);
		})
		.step(5, (s) => {
			shownMin = minRadius;
			s.configure("detector", { minRadius: { type: "number", config: minRadius } }).highlightBlock(
				"detector",
				"Players closer than Min Radius are not detected either",
			);
			s.walkTo("you", new Vector3(2, 0, 0), 3);
		})
		.step(4, (s) =>
			s.text("Players on your blacklist are never detected, and while Isolation mode is on, nobody else is"),
		);
});

const page = BlockCreation.page((article) => {
	article.addPage("Player Detector");
	{
		article.addHeader("The closest player in range");
		article.addBody(
			`Every tick, the detector looks for the closest player between <b>Min Radius</b> and <b>Max Range</b> studs away, up to ${maxDetectionRange} studs.`,
		);
		article.addBody(
			"<b>Offset</b> is where that player is from the block. With <b>Object-Relative Output</b> on, it is measured along the block's own axes, so it changes when the block turns.",
		);
		article.addBody(
			"<b>Username</b> is that player's username. While nobody is in range, Offset is 0, 0, 0 and Username has no value.",
		);
		article.addHeader("Who is ignored");
		article.addBody(
			"Players on your blacklist are never detected, and while Isolation mode is on, nobody else is. You are only detected when <b>Detect Self</b> is on.",
		);
	}
});

export const PlayerDetectorBlock = {
	...BlockCreation.defaults,
	id: "playerdetector",
	displayName: "Player Detector",
	description: "Finds the closest player within range",
	page,
	ponder,
	search: { partialAliases: ["proximity", "player", "nearby"] },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("DoubleGenericLogicBlockPrefab", "PLAYER"),
		category: () => BlockCreation.Categories.sensor,
	},

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
