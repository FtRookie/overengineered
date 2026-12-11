import { RunService } from "@rbxts/services";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { Colors } from "shared/Colors";
import { GameDefinitions } from "shared/data/GameDefinitions";
import type { ManualBeacon } from "client/gui/Beacon";
import type { PonderScope } from "client/ponders/Ponder";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const heightOffsetVec = new Vector3(0, GameDefinitions.HEIGHT_OFFSET, 0);

const definition = {
	inputOrder: ["enabled", "text", "showUpDistance", "markerColor", "position"],
	input: {
		enabled: {
			displayName: "Enabled",
			tooltip: "Enable/disable beacon visibility.",
			unit: "state",
			types: {
				bool: {
					config: true,
				},
			},
		},
		text: {
			displayName: "Text",
			tooltip: "The text that will appear under the beacon's marker.",
			types: {
				string: {
					config: "New Beacon",
				},
			},
		},
		showUpDistance: {
			displayName: "Show Up Distance",
			tooltip: "The marker stays hidden while you are closer than this.",
			unit: "studs",
			types: {
				number: {
					config: 0,
				},
			},
		},
		markerColor: {
			displayName: "Marker Color",
			tooltip: "The color of the marker.",
			types: {
				color: {
					config: Colors.green,
				},
			},
		},
		position: {
			displayName: "Position",
			tooltip: "Position of the marker. Leave at [0, 0, 0] to use the block position.",
			types: {
				vector3: {
					config: Vector3.zero,
				},
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type BeaconBlock = BlockModel & {
	LED: BasePart;
};

/** The light flashes in the marker color once every this many seconds, fading to black */
const blinkSeconds = 1;
const startColor = Colors.black;
const blinkProgress = (timePassed: number) => 1 - timePassed / blinkSeconds;
const blinkColor = (timePassed: number, color: Color3) => startColor.Lerp(color, blinkProgress(timePassed));

const updateEventType = t.interface({
	block: t.instance("Model").nominal("blockModel").as<BeaconBlock>(),
	color: t.color,
});
type UpdateData = t.Infer<typeof updateEventType>;

const updateLedColor = ({ block, color }: UpdateData) => {
	const led = block.FindFirstChild("LED") as BasePart | undefined;
	if (led) led.Color = color;
};

const events = {
	update: new BlockSynchronizer("beacon_update", updateEventType, updateLedColor),
} as const;

export type { Logic as BeaconBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	static readonly events = events;

	beaconInstance: ManualBeacon | undefined;
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		let timePassed = 0;

		const en = this.initializeInputCache("enabled");
		const mc = this.initializeInputCache("markerColor");
		const dst = this.initializeInputCache("showUpDistance");
		const beacon: BeaconBlock = this.instance as BeaconBlock;

		let lastColor: Color3 | undefined;
		let lastShowUpDistance: number | undefined;

		// the send replicates to every client, so it may only fire when the color actually moves
		const updateColor = (color: Color3) => {
			if (lastColor === color) return;
			lastColor = color;

			events.update.sendOrBurn({ block: beacon, color }, this);
		};

		this.event.subscribe(RunService.PostSimulation, (seconds) => {
			//апдейт минимальной дистанции срабатывания маяка
			const showUpDistance = dst.tryGet() ?? 0;
			if (this.beaconInstance !== undefined && showUpDistance !== lastShowUpDistance) {
				lastShowUpDistance = showUpDistance;
				this.beaconInstance.showUpDistance = showUpDistance;
			}

			// ладно, я знаю как сделать хитрожопо, но потом хуй прочитаешь
			// да и тем более это было не оптимизировано
			if (!en.get()) {
				timePassed = 0;
				return updateColor(startColor);
			}

			timePassed = (timePassed + seconds) % blinkSeconds;
			if (!blinkProgress(timePassed)) return;

			updateColor(blinkColor(timePassed, mc.tryGet() ?? startColor));
		});

		this.onk(["text", "enabled"], ({ text, enabled }) => {
			this.updateData(text, enabled);
		});

		this.onk(["markerColor"], ({ markerColor }) => {
			this.beaconInstance?.setColor(markerColor);
		});

		const positionCache = this.initializeInputCache("position");
		this.onTicc(() => {
			if (!this.beaconInstance) return;

			let position = positionCache.tryGet();
			if (!position || position === Vector3.zero) {
				position = this.instance.GetPivot().Position;
			} else {
				position = position.add(heightOffsetVec);
			}

			this.beaconInstance.position = position;
		});

		this.onDisable(() => this.beaconInstance?.destroy());
	}

	//ВЫЗЫВАЕТСЯ ИЗ ВНЕ (RideModeScene.ts)! НЕ МЕНЯТЬ!
	updateData(text: string, enabled: boolean) {
		if (this.beaconInstance === undefined) return;
		this.beaconInstance.billboard.Title.Text = text;
		this.beaconInstance.setEnabled(enabled);
	}
}

const ponder = BlockCreation.ponder((p) => {
	const showUpDistance = 6;
	const baseColor = Color3.fromRGB(255, 150, 40);
	let enabled = true;
	let color = definition.input.markerColor.types.color.config;
	let marker: ManualBeacon | undefined;
	const youAt = new Vector3(12, 0, 0);
	/** fixme: shown as the Position config, but relative to the floor, not the world coordinates a GPS gives */
	const spot = new Vector3(6, 0, -3);

	/** Walks the block standing in for the player by `by` over `seconds` of this step */
	const walk = (s: PonderScope, by: Vector3, seconds: number) => {
		const you = s.model("you");
		const from = you.GetPivot();
		s.ponder.runner.tween(s.step, seconds, (alpha) => you.PivotTo(from.add(by.mul(alpha))));
	};

	p.setTitle("Beacon", "A marker on your screen")
		.step(4, (s) => {
			enabled = true;
			color = definition.input.markerColor.types.color.config;
			s.placeBlock("beacon", "beacon", CFrame.identity).highlightBlock(
				"beacon",
				"While Enabled is on, its light flashes in Marker Color once a second",
			);

			const led = s.model<BeaconBlock>("beacon").LED;
			let timePassed = 0;
			s.sceneLoop((dt) => {
				timePassed = (timePassed + dt) % blinkSeconds;
				led.Color = enabled ? blinkColor(timePassed, color) : startColor;
			});
		})
		.step(6, (s) => {
			s.placeBlock("you", "block", new CFrame(youAt)).text(
				"This block stands in for you",
				youAt.add(Vector3.yAxis),
			);
			const you = s.model("you");
			for (const part of you.GetDescendants()) {
				if (part.IsA("BasePart")) part.Color = Color3.fromRGB(90, 160, 255);
			}

			marker = s.beaconMarker(definition.input.text.types.string.config, () => you.GetPivot().Position);
			marker.position = s.at("beacon").Position;
			marker.setColor(color);
			marker.showUpDistance = definition.input.showUpDistance.types.number.config;

			s.text("In ride mode, the marker shows its Text and how far you are from it", new Vector2(0.5, 0.2));
		})
		.step(7, (s) => {
			s.configure("beacon", { showUpDistance: { type: "number", config: showUpDistance } }).highlightBlock(
				"beacon",
				"Show Up Distance hides the marker while you are closer than that",
			);
			marker!.showUpDistance = showUpDistance;
			walk(s, new Vector3(-9, 0, 0), 4);
		})
		.step(6, (s) => {
			color = baseColor;
			s.configure("beacon", {
				text: { type: "string", config: "Base" },
				markerColor: { type: "color", config: baseColor },
			}).highlightBlock("beacon", "Text and Marker Color change the marker, and the light flashes in that color");
			marker!.billboard.Title.Text = "Base";
			marker!.setColor(baseColor);
			walk(s, new Vector3(9, 0, 3), 3);
		})
		.step(6, (s) => {
			s.configure("beacon", { position: { type: "vector3", config: spot } })
				.highlightBlock("beacon")
				.text("Any Position other than 0, 0, 0 moves the marker to that spot, in the same coordinates as a GPS")
				.text("The spot Position marks", spot);
			marker!.position = s.ponder.origin.PointToWorldSpace(spot);
		})
		.step(5, (s) => {
			enabled = false;
			marker!.billboard.Visible = false;
			s.configure("beacon", { enabled: { type: "bool", config: false } }).highlightBlock(
				"beacon",
				"With Enabled off, the marker is hidden and the light stays off",
			);
		});
});

const page = BlockCreation.page(
	(article) => {
		article.addPage("The marker");
		article.addHeader("On your screen");
		article.addBody(
			"In ride mode, the beacon puts a marker with its <b>Text</b> on your screen. The marker shows the distance from your character in studs. Past 1000 studs, it shows thousands of studs (kst). <b>Marker Color</b> colors the marker and its text.",
		);
		article.addBody(
			"When the marked spot is off screen, the marker stays at the edge of the screen on that side. <b>Enabled</b> hides or shows it. Only you see the marker, not other players.",
		);

		article.addPage("Position");
		article.addHeader("Marking another spot");
		article.addBody(
			"At [0, 0, 0], the marker sits on the beacon block. Any other <b>Position</b> marks that spot instead. It uses the same coordinates as a GPS with its Unit set to Studs.",
		);
		article.addBody(
			"<b>Show Up Distance</b> hides the marker while you are closer than that many studs. It fades in over the next stud. At 0 it always shows.",
		);

		article.addPage("The light");
		article.addHeader("Blinking");
		article.addBody(
			"While <b>Enabled</b> is on, the light on the block flashes in <b>Marker Color</b> once a second and fades to black. It is black while <b>Enabled</b> is off. Everyone can see the light.",
		);
	},
	{ related: ["gpssensor"] },
);

export const BeaconBlock = {
	...BlockCreation.defaults,
	id: "beacon",
	logicPriority: BlockCreation.priority.Output,
	displayName: "Beacon",
	description: "Switchable marker. Only you can see it. Shows itself if its position input is [0, 0, 0]",

	logic: { definition, ctor: Logic, events },
	ponder,
	page,
} as const satisfies BlockBuilder;
