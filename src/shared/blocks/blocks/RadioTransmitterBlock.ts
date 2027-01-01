import { Element } from "engine/shared/Element";
import { t } from "engine/shared/t";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { dataToString } from "shared/blocks/blocks/ScreenBlock";
import { Colors } from "shared/Colors";
import type { PonderScope } from "client/ponders/Ponder";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { BlockBuilder } from "shared/blocks/Block";
import type { ScreenBlockModel } from "shared/blocks/blocks/ScreenBlock";

const definition = {
	inputOrder: ["value", "frequency"],
	input: {
		value: {
			displayName: "Input",
			types: BlockConfigDefinitions.any,
			group: "1",
		},
		frequency: {
			displayName: "Frequency",
			types: {
				number: {
					config: 868,
					clamp: {
						showAsSlider: true,
						min: 434,
						max: 1500,
					},
				},
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type RadioValueTag = BlockLogicTypes.IdListOfType<typeof definition.input.value.types>;

/** One checker per value tag, so a receiver can confirm the payload's value matches the type it claims. */
export const radioValueCheckers: { readonly [k in RadioValueTag]: t.Type<unknown> } = {
	bool: t.boolean,
	number: t.number,
	vector3: t.vector3,
	string: t.string,
	byte: t.numberWithBounds(0, 255, 1),
	color: t.color,
	sound: t.interface({ id: t.string }),
} as const;

const sendEventType = t.interface({
	block: t.instance("Model").nominal("blockModel"),
	frequency: t.numberWithBounds(
		definition.input.frequency.types.number.clamp.min,
		definition.input.frequency.types.number.clamp.max,
	),
	valueType: t.union(
		t.const("bool"),
		t.const("number"),
		t.const("vector3"),
		t.const("string"),
		t.const("byte"),
		t.const("color"),
		t.const("sound"),
	),
	// `as` is compile-time only; whether the value matches `valueType` is a two-field constraint no single
	// field type can state, so receivers check it against radioValueCheckers before using it
	value: t.any.as<BlockLogicTypes.TypeListOfType<typeof definition.input.value.types>>(),
});
export type RadioSendData = t.Infer<typeof sendEventType>;

const events = {
	send: new BlockSynchronizer("b_radio_transmitter_send", sendEventType),
} as const;

export type { Logic as RadioTransmitterBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	static readonly events = events;

	private readonly colorFade = Color3.fromRGB(0, 0, 0);
	private readonly originalColor;

	constructor(block: BlockLogicArgs) {
		super(definition, block);

		const led = block.instance?.FindFirstChild("LED") as BasePart | undefined;
		this.originalColor = led?.Color ?? Colors.black;

		const instance = block.instance;
		this.on(({ value, valueType, frequency }) => {
			this.blinkLed();
			if (!instance) return;

			events.send.sendOrBurn({ block: instance, frequency, value, valueType }, this);
		});
	}

	blinkLed() {
		const led = this.instance?.FindFirstChild("LED") as BasePart | undefined;
		if (!led) return;

		led.Color = this.colorFade;
		task.delay(0.1, () => (led.Color = this.originalColor));
	}
}

/** Both radio blocks show this: a key sending through a transmitter, one receiver tuned in and one not */
export const radioPonder = BlockCreation.ponder((p) => {
	const frequency = definition.input.frequency.types.number.config;
	const otherFrequency = 900;
	const sendEvery = 2;
	/** Turns a screen's text to read from the camera as the ponder opens */
	const screenText = CFrame.Angles(0, math.rad(-35), 0);
	const blinkSeconds = 0.1;

	/** The LED goes dark for a moment, as both blocks blink it */
	const blinker = (s: PonderScope, uid: string) => {
		const led = s.model(uid).FindFirstChild("LED") as BasePart;
		const color = led.Color;
		let dark = 0;
		s.sceneLoop((dt) => {
			if (dark <= 0) return;
			dark -= dt;
			if (dark <= 0) led.Color = color;
		});
		return () => {
			led.Color = Color3.fromRGB(0, 0, 0);
			dark = blinkSeconds;
		};
	};

	p.setTitle("Radio", "Sending a value through the air")
		.step(4, (s) =>
			s
				.placeBlock("transmitter", "radiotransmitter", new CFrame(-5, 0, 0))
				.placeBlock("receiver", "radioreceiver", new CFrame(5, 0, 0))
				.highlightBlock(
					"transmitter",
					"The Radio Transmitter sends its Input to every Radio Receiver on the same Frequency",
				),
		)
		.step(4, (s) =>
			s
				.placeBlock("key", "keysensor", new CFrame(-8, 0, 0))
				.createMarker("keyOut", "key", "output", "result")
				.createMarker("transmitterIn", "transmitter", "input", "value")
				.connectMarkers("keyOut", "transmitterIn")
				.highlightBlock("transmitter", "Each time Input changes, it sends the new value"),
		)
		.step(4, (s) => {
			s.placeBlock("screen", "screen", new CFrame(8, 0, 0).mul(screenText))
				.createMarker("receiverOut", "receiver", "output", "value")
				.createMarker("screenIn", "screen", "input", "data")
				.connectMarkers("receiverOut", "screenIn")
				.highlightBlock("receiver", "Output is the last value it got, kept until the next one");
			const label = s.model<ScreenBlockModel>("screen").Part.SurfaceGui.TextLabel;
			label.Text = "";
			s.readout(`Receiver on ${frequency}`, () => (label.Text === "" ? "no value yet" : label.Text));
		})
		.step(sendEvery * 5, (s) => {
			s.text("Holding the key sends true, letting go sends false");

			const label = s.model<ScreenBlockModel>("screen").Part.SurfaceGui.TextLabel;
			const blinkTransmitter = blinker(s, "transmitter");
			const blinkReceiver = blinker(s, "receiver");
			const transmitter = s.model("transmitter");
			const antenna = s.at("transmitter", transmitter.FindFirstChild("Antenna") as BasePart).Position;

			let value = false;
			let sinceSent = sendEvery;
			s.sceneLoop((dt) => {
				sinceSent += dt;
				if (sinceSent < sendEvery) return;
				sinceSent -= sendEvery;
				value = !value;

				blinkTransmitter();
				blinkReceiver();
				label.Text = dataToString(value);

				const wave = Element.create("Part", {
					Shape: Enum.PartType.Ball,
					Anchored: true,
					CanCollide: false,
					CanQuery: false,
					CanTouch: false,
					CastShadow: false,
					Material: Enum.Material.ForceField,
					Color: Color3.fromRGB(120, 200, 255),
					Position: antenna,
					Parent: s.ponder.world,
				});
				s.ponder.scene.onDestroy(() => wave.Destroy());
				s.ponder.runner.tween(
					s.ponder.scene,
					1.2,
					(alpha) => {
						wave.Size = Vector3.one.mul(0.1 + alpha * 24);
						wave.Transparency = alpha;
					},
					Enum.EasingStyle.Linear,
					Enum.EasingDirection.Out,
					() => wave.Destroy(),
				);
			});
		})
		.step(8, (s) => {
			s.placeBlock("deaf", "radioreceiver", new CFrame(5, 0, -5), {
				frequency: { type: "number", config: otherFrequency },
			})
				.placeBlock("deafScreen", "screen", new CFrame(8, 0, -5).mul(screenText))
				.createMarker("deafOut", "deaf", "output", "value")
				.createMarker("deafScreenIn", "deafScreen", "input", "data")
				.connectMarkers("deafOut", "deafScreenIn")
				.highlightBlock("deaf", `On ${otherFrequency} instead of ${frequency}, this receiver gets nothing`);
			s.model<ScreenBlockModel>("deafScreen").Part.SurfaceGui.TextLabel.Text = "";
			s.readout(`Receiver on ${otherFrequency}`, () => "no value");
		});
});

const page = BlockCreation.page(
	(article) => {
		article.addPage("Radio Transmitter");
		article.addHeader("Sending on a frequency");
		article.addBody(
			"Each time Input or Frequency changes, the transmitter sends the Input value on its Frequency. A value that stays the same is sent only once.",
		);
		article.addBody(
			"Every Radio Receiver tuned to the same Frequency gets it, on your build and on other players' builds, however far away. Frequency goes from 434 to 1500 and has to match exactly.",
		);
		article.addBody("Any type of value can be sent. The light blinks each time it sends.");
	},
	{ related: ["radioreceiver"] },
);

export const RadioTransmitterBlock = {
	...BlockCreation.defaults,
	id: "radiotransmitter",
	logicPriority: BlockCreation.priority.Output,
	displayName: "Radio Transmitter",
	description: "Transmits data over air for EVERYONE! True magic for a caveman!",
	page,
	ponder: radioPonder,
	limitFamily: "radio",
	logic: { definition, ctor: Logic, events },
} as const satisfies BlockBuilder;
