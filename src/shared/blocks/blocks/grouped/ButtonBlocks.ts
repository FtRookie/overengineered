import { Players, RunService, Workspace } from "@rbxts/services";
import { EventHandler } from "engine/shared/event/EventHandler";
import { A2OCRemoteEvent } from "engine/shared/event/PERemoteEvent";
import { Instances } from "engine/shared/fixes/Instances";
import { t } from "engine/shared/t";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockSynchronizer } from "shared/blockLogic/BlockSynchronizer";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { PublicEffects } from "shared/blocks/PublicEffects";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuildersWithoutIdAndDefaults } from "shared/blocks/Block";

const definition = {
	inputOrder: ["text", "switchMode", "singleImpulse", "sharedMode", "lampColor", "buttonColor"],
	input: {
		text: {
			displayName: "Text",
			tooltip: "Text on the button.",
			types: {
				string: {
					config: "CLICK ME!",
				},
			},
			connectorHidden: true,
		},
		sharedMode: {
			displayName: "Shared",
			tooltip: "Allows other players to press the button if enabled.",
			types: {
				bool: {
					config: false,
				},
			},
			connectorHidden: true,
		},
		switchMode: {
			displayName: "Switch Mode",
			tooltip: "Button will act as a switch if enabled.",
			types: {
				bool: {
					config: false,
				},
			},
			connectorHidden: true,
		},
		singleImpulse: {
			displayName: "Single Impulse",
			tooltip: "True for one tick per press. Off, it stays true while held.",
			types: {
				bool: {
					config: false,
				},
			},
			connectorHidden: true,
		},
		buttonColor: {
			displayName: "Button Color",
			types: {
				color: {
					config: Color3.fromRGB(196, 40, 28),
				},
			},
			connectorHidden: true,
		},
		lampColor: {
			displayName: "Lamp Color",
			types: {
				color: {
					config: Color3.fromRGB(0xff, 0xff, 0xff),
				},
			},
		},
	},
	output: {
		result: {
			displayName: "Pressed",
			types: ["bool"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

type ButtonBlockModel = BlockModel & {
	Button: BasePart & {
		SurfaceGui: SurfaceGui & {
			TextLabel: TextLabel;
		};
	};
	Base: UnionOperation & {
		AlignPosition: AlignPosition;
		PressedPosition: Attachment;
		DepressedPosition: Attachment;
	};
	LED: BasePart;
};
const baseLEDColor = Color3.fromRGB(17, 17, 17);
const updateTextDataType = t.interface({
	block: t.instance("Model").as<ButtonBlockModel>(),
	buttonColor: t.color,
	text: t.string,
});
const updateStateDataType = t.interface({
	block: t.instance("Model").as<ButtonBlockModel>(),
	LEDcolor: t.color,
	buttonState: t.boolean,
});
type ClickData = {
	readonly block: ButtonBlockModel;
	readonly down: boolean;
};
const initButtonBlockModel = t.interface({
	block: t.instance("Model").as<ButtonBlockModel>(),
	owner: t.instance("Player"),
});

type UpdateTextData = t.Infer<typeof updateTextDataType>;
type UpdateStateData = t.Infer<typeof updateStateDataType>;
type InitButton = t.Infer<typeof initButtonBlockModel>;

// a broken block's parts are destroyed by the debris timer while updates are still on the way
const updateButtonText = ({ block, buttonColor, text }: UpdateTextData) => {
	const label = block.FindFirstChild("Button")?.FindFirstChild("SurfaceGui")?.FindFirstChild("TextLabel");
	if (!label) return;

	block.Button.SurfaceGui.TextLabel.Text = text;
	block.Button.Color = buttonColor;
};

const updateButtonState = ({ block, LEDcolor, buttonState }: UpdateStateData) => {
	const base = block.FindFirstChild("Base");
	if (!block.FindFirstChild("LED") || !base?.FindFirstChild("AlignPosition")) return;

	block.LED.Color = buttonState ? LEDcolor : baseLEDColor;
	block.Base.AlignPosition.Attachment1 = buttonState ? block.Base.PressedPosition : block.Base.DepressedPosition;
};

const pressables = new Map<BasePart, { readonly press: () => void; readonly release: () => void }>();
const pressableParams = new RaycastParams();
const refreshPressableFilter = () => {
	const bases: BasePart[] = [];
	for (const [base] of pressables) bases.push(base);
	pressableParams.IncludeInstances = bases;
};

// the longest direction a raycast accepts
const pressReach = 15000;

export namespace ButtonPresses {
	/** Presses the first button the ray reaches, through anything that is not a button; returns what releases it */
	export function press(ray: Ray): (() => void) | undefined {
		if (pressables.isEmpty()) return;

		const hit = Workspace.Raycast(ray.Origin, ray.Direction.Unit.mul(pressReach), pressableParams);
		if (!hit) return;

		const button = pressables.get(hit.Instance);
		if (!button) return;

		button.press();
		return button.release;
	}
}

const init = ({ block, owner }: InitButton) => {
	if (!block.FindFirstChild("Base")) return;

	const handler = new EventHandler();
	const base = block.Base;

	pressables.set(base, {
		press: () => clickEvent.send(owner, { block, down: true }),
		release: () => clickEvent.send(owner, { block, down: false }),
	});
	refreshPressableFilter();

	const remove = () => {
		handler.unsubscribeAll();
		pressables.delete(base);
		refreshPressableFilter();
	};
	// the mechanism ropes' attachments (ServerPartUtils.tieMechanisms) are replaced whenever a joint breaks, and a gear
	// train's attachment with the Torque in it (GearboxBlocks) whenever the train is rebuilt
	handler.subscribe(block.DescendantRemoving, (descendant) => {
		if (descendant.IsA("Attachment") || descendant.IsA("Torque")) return;
		remove();
	});
	handler.subscribe(block.Destroying, remove);
};

const events = {
	updateText: new BlockSynchronizer("b_button_data_update_text", updateTextDataType, updateButtonText),
	updateState: new BlockSynchronizer("b_button_data_update_state", updateStateDataType, updateButtonState),
	init: new BlockSynchronizer("b_button_init", initButtonBlockModel, init),
} as const;
events.updateText.sendBackToOwner = true;

const clickEvent = new A2OCRemoteEvent<ClickData>("b_button_click", "RemoteEvent").addRelayCheck((_, target, arg) => {
	if (!typeIs(arg, "table")) return false;

	const { block, down } = arg as Partial<ClickData>;
	return (
		typeIs(down, "boolean") &&
		typeIs(block, "Instance") &&
		block.IsA("Model") &&
		PublicEffects.ownerOf(block as BlockModel) === target.UserId
	);
});

/** Minimum seconds between sends: each waits for the server's text filter, one after another */
const textSendInterval = 0.1;

export { Logic as ButtonBlockLogic };
@injectable
class Logic extends InstanceBlockLogic<typeof definition, ButtonBlockModel> {
	static readonly events = events;
	constructor(block: InstanceBlockLogicArgs, @tryInject playerDataStorage?: PlayerDataStorage) {
		super(definition, block);

		const inst = this.instance;
		if (!inst) return;
		const button = inst.Button;

		const led = inst.LED;

		const cachedLEDColor = this.initializeInputCache("lampColor");
		const cachedSwitchMode = this.initializeConfigCache("switchMode");
		const cachedSharedMode = this.initializeConfigCache("sharedMode");
		const cachedSingleImpulse = this.initializeConfigCache("singleImpulse");

		let UpdateOnNextTick = false;
		let isPressed = false;
		/** Players holding the button down */
		const holders = new Set<Player>();

		const upd = () => {
			events.updateState.sendOrBurn(
				{
					block: inst,
					buttonState: isPressed,
					LEDcolor: cachedLEDColor.tryGet() ?? definition.input.lampColor.types.color.config,
				},
				this,
			);
		};

		const pressButton = (playerWhoClicked: Player, down: boolean) => {
			if (!cachedSharedMode.get() && Players.LocalPlayer !== playerWhoClicked) return;

			const isSwitch = cachedSwitchMode.get();

			if (isSwitch) {
				if (!down) return;

				this.output.result.set("bool", (isPressed = !isPressed));
				upd();
				return;
			}

			// a release is applied by the next tick, so a click shorter than a tick still reads true for one
			if (!down) {
				holders.delete(playerWhoClicked);
				return;
			}

			holders.add(playerWhoClicked);
			this.output.result.set("bool", (isPressed = true));
			if (!cachedSingleImpulse.get()) {
				upd();
			} else if (playerDataStorage?.config.get().graphics.logicEffects === true) {
				led.Color = cachedLEDColor.tryGet() ?? definition.input.lampColor.types.color.config;
				upd();
			}
			UpdateOnNextTick = true;
		};

		// we should probably add server support but noone cares
		if (RunService.IsClient()) {
			this.event.subscribe(clickEvent.invoked, ({ block, down }, whoPressed) => {
				if (this.instance !== block) return;
				if (!whoPressed) return;
				pressButton(whoPressed, down);
			});
			this.event.subscribe(Players.PlayerRemoving, (player) => holders.delete(player));
		}

		this.onEnable(() => this.output.result.set("bool", false));

		this.onkFirstInputs(["sharedMode"], ({ sharedMode }) => {
			if (!sharedMode) init({ block: inst, owner: Players.LocalPlayer });
			else events.init.sendOrBurn({ block: inst, owner: Players.LocalPlayer }, this);
		});

		let pendingText: UpdateTextData | undefined;
		let lastTextSend = -math.huge;
		const sendText = () => {
			if (!pendingText || !this.isEnabled()) return;

			lastTextSend = time();
			events.updateText.sendOrBurn(pendingText, this);
			pendingText = undefined;
		};
		this.onkFirstInputs(["buttonColor", "text"], ({ buttonColor, text }) => {
			button.Color = buttonColor;
			button.SurfaceGui.TextLabel.Text = text;

			// the latest text waits out the interval rather than being dropped
			const waiting = pendingText !== undefined;
			pendingText = { block: inst, text, buttonColor };
			const waitSeconds = lastTextSend + textSendInterval - time();
			if (waitSeconds <= 0) sendText();
			else if (!waiting) task.delay(waitSeconds, sendText);
		});

		this.onAlwaysInputs(({ switchMode }) => {
			if (UpdateOnNextTick) return (UpdateOnNextTick = false);
			if (!switchMode && isPressed && (cachedSingleImpulse.get() || holders.isEmpty())) {
				this.output.result.set("bool", (isPressed = false));
				upd();
			}
		});
	}
}

const immediate = BlockCreation.immediate(definition, (block: ButtonBlockModel, config) => {
	const btn = Instances.waitForChild(block, "Button");
	Instances.waitForChild(btn, "SurfaceGui", "TextLabel");

	events.updateText.send({
		block,
		buttonColor: BlockCreation.defaultIfWiredUnset(
			config?.buttonColor,
			definition.input.buttonColor.types.color.config,
		),
		text: BlockCreation.defaultIfWiredUnset(config?.text, definition.input.text.types.string.config),
	});
});

const buttonPage = BlockCreation.page(
	(article) => {
		article.addPage("Pressing the button");
		{
			article.addHeader("Click or tap it in ride mode");
			article.addBody(
				"<b>Pressed</b> is true while you hold the click or tap, and for at least one logic tick however short the press. You can press it from any distance.",
			);
			article.addBody(
				"With <b>Single Impulse</b> on, each press makes Pressed true for one logic tick only, however long it is held.",
			);
			article.addBody(
				"With <b>Switch Mode</b> on, each press turns Pressed on or off instead, and it stays that way until the next press.",
			);
			article.addBody(
				"Only you can press it, unless <b>Shared</b> is on, which lets other players press it too.",
			);
		}
		article.addPage("Looks");
		{
			article.addHeader("Text, colors and the lamp");
			article.addBody("<b>Text</b> is written on the button, and <b>Button Color</b> paints it.");
			article.addBody(
				"The lamp lights in <b>Lamp Color</b> while the button is held, or on in switch mode. With Single Impulse it flashes only with the Logic Effects graphics setting on.",
			);
		}
	},
	{ family: "Buttons" },
);

const list: BlockBuildersWithoutIdAndDefaults = {
	button: {
		displayName: "Button",
		description: "True while held, or for one tick per press. Can let others press it.",
		page: buttonPage,

		limitFamily: "button",
		logic: { definition, ctor: Logic, events, immediate },
	},
	squarebutton: {
		displayName: "Square Button",
		description: "Be there or be square, and the button was late",
		page: buttonPage,

		limitFamily: "button",
		logic: { definition, ctor: Logic, events, immediate },
	},
};

export const ButtonBlocks = BlockCreation.arrayFromObject(list);
