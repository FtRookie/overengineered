import { GuiService, Players, StarterGui, TextChatService, UserInputService, Workspace } from "@rbxts/services";
import { ChatBubbles } from "client/gui/chat/ChatBubbles";
import { ChatField } from "client/gui/chat/ChatField";
import { chatTextOf, cutChatText, fillChatFlow, splitChatText } from "client/gui/chat/ChatImages";
import { EmojiList, emojiMenu } from "client/gui/chat/EmojiList";
import { FloatingWindow } from "client/gui/FloatingWindow";
import { Interface } from "engine/client/gui/Interface";
import { InputController } from "engine/client/InputController";
import { Keybinds } from "engine/client/Keybinds";
import { Component } from "engine/shared/component/Component";
import { ComponentChild } from "engine/shared/component/ComponentChild";
import { Transforms } from "engine/shared/component/Transforms";
import { HostedService } from "engine/shared/di/HostedService";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { PlayerRank } from "engine/shared/PlayerRank";
import type { ChatFieldDefinition } from "client/gui/chat/ChatField";
import type { ChatFlowDefinition } from "client/gui/chat/ChatImages";
import type { FloatingWindowDefinition } from "client/gui/FloatingWindow";
import type { WindowPositionController } from "client/gui/WindowPositions";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

/** Whether the game's chat window stands in for Roblox's right now */
export const customChatOpen = new ObservableValue(false);

/**
 * Roblox's platform-integrated chat hides every message from scripts, and only a TextChannelWindow can show them.
 * To switch, set this together with TextChatService.PlatformIntegratedChat in the place file, which scripts cannot
 * read. A player's message arriving without its text switches a running client too.
 */
const drawnByRoblox = false as boolean;

const windowKey = "Chat";
const maxRows = 100;
/** The length Roblox's own chat bar allows */
const maxLength = 200;
const idleSeconds = 15;

/** A touch screen lower than this is a phone's, where the window would cover the movement thumbstick */
const phoneHeight = 600;
/** Holding an image this long shows its variants */
const holdSeconds = 0.35;
/** Heights for a finger, in place of the template's */
const touchSizes = { header: 36, input: 42, gap: 4 } as const;

type ChatWindowDefinition = FloatingWindowDefinition & {
	readonly Header: Frame & {
		readonly Tabs: ScrollingFrame & { readonly Template: TextButton };
		readonly Minimize: TextButton & { readonly ImageLabel: ImageLabel };
	};
	readonly Grip: Frame;
	readonly Body: Frame & {
		readonly Messages: ScrollingFrame & {
			readonly TextTemplate: TextLabel;
			readonly FlowTemplate: ChatFlowDefinition;
			readonly NameTemplate: TextButton; // laid over the name in a message
		};
		readonly Newest: TextButton;
		readonly ImagePicker: ScrollingFrame & {
			readonly UIGridLayout: UIGridLayout;
			readonly Template: ImageButton & { readonly ImageLabel: ImageLabel; readonly More: Frame };
		};
		readonly Variants: ScrollingFrame & {
			readonly Template: ImageButton & { readonly ImageLabel: ImageLabel };
		};
		readonly Input: Frame & {
			readonly Field: ChatFieldDefinition;
			readonly Images: ImageButton;
			readonly Send: TextButton;
		};
	};
};

/** Seconds after the chat key in which the letter it also types into the box is taken back out */
const focusKeySeconds = 0.15;

/** Beside Roblox's own buttons, which nothing can be added to */
type ChatTopBarDefinition = ScreenGui & { readonly Button: GuiButton & { readonly Icon: TextLabel } };

type Tab = {
	readonly channel: TextChannel;
	readonly title: string;
	readonly button: TextButton;
	readonly drag: Component;
	unread: number;
};
type Row = {
	readonly id: string;
	readonly tab: Tab;
	readonly order: number;
	readonly byDev: boolean;
	readonly sender?: Player; // another player
	prefix: string;
	text: string;
	gui?: GuiObject;
	names: readonly TextButton[];
};

@injectable
export class ChatWindowController extends HostedService {
	constructor(@inject playerData: PlayerDataStorage, @inject di: DIContainer) {
		super();

		const window = this.parent(new ComponentChild<ChatWindow>());
		this.event.subscribeObservable(
			playerData.config.createBased((c) => c.interface.customChat),
			(enabled) => window.set(enabled ? di.resolveForeignClass(ChatWindow) : undefined),
			true,
		);
	}
}

@injectable
class ChatWindow extends Component {
	private readonly gui: ChatWindowDefinition;
	private readonly newText: () => TextLabel;
	private readonly newFlow: () => ChatFlowDefinition;
	private readonly newTab: () => TextButton;
	private readonly newName: () => TextButton;

	private readonly touch = InputController.inputType.get() === "Touch";
	private readonly shown = new ObservableValue(true);
	private readonly collapsed = new ObservableValue(false); // down to its header
	private readonly unread = new ObservableValue(false);
	private readonly tabs = new Map<TextChannel, Tab>();
	private readonly rows: Row[] = [];
	private tab?: Tab;
	private whisperTo?: number; // whose channel was asked for and opens once it exists
	private nextOrder = 0;
	private atNewest = true; // the list follows new messages, until scrolled up
	private readonly bubbles: ChatBubbles;
	private readonly field: ChatField;
	private robloxWindow?: TextChannelWindow;

	private awake = true;
	private hovered = false;
	private idleThread?: thread;

	constructor(
		@inject keybinds: Keybinds,
		@inject private readonly windowPositions: WindowPositionController,
	) {
		super();

		const template = Interface.getInterface<{ Floating: { Chat: ChatWindowDefinition } }>().Floating.Chat;
		const gui = (this.gui = template.Clone());
		const { Messages, Input, Newest } = gui.Body;
		this.newText = this.asTemplate(Messages.TextTemplate);
		this.newFlow = this.asTemplate(Messages.FlowTemplate);
		this.newTab = this.asTemplate(gui.Header.Tabs.Template);
		this.newName = this.asTemplate(Messages.NameTemplate);

		const viewport = Workspace.CurrentCamera?.ViewportSize;
		if (this.touch) this.fitTouch();
		if (viewport) {
			if (this.touch && viewport.Y < phoneHeight) this.shown.set(false);
			gui.Size = new UDim2(
				0,
				math.min(gui.Size.X.Offset, viewport.X * 0.42),
				0,
				math.min(gui.Size.Y.Offset, viewport.Y * 0.45),
			);
		}

		const window = this.parent(FloatingWindow.create(gui));
		this.event.subscribeObservable(this.shown, (shown) => window.setVisibleAndEnabled(shown), true);
		windowPositions.attach(this.event, gui.Header, gui, windowKey, {
			min: new Vector2(220, 130),
			edges: { top: false },
			handle: gui.Header,
			canGrab: () => gui.Grip.Visible,
		});
		// it covers the header, and takes every press from it
		windowPositions.attachHandle(this.event, gui.Header.Tabs, windowKey);

		const topBar = Interface.getInterface<{
			Floating: { ChatTopBar: ChatTopBarDefinition };
		}>().Floating.ChatTopBar.Clone();
		topBar.Parent = Interface.getPlayerGui();
		this.onDestroy(() => topBar.Destroy());
		this.event.subscribeObservable(FloatingWindow.interfaceVisible, (visible) => (topBar.Enabled = visible), true);
		const { Icon: icon } = topBar.Button;
		this.event.subscribe(topBar.Button.Activated, () => this.shown.toggle());
		this.event.subscribeObservable(
			this.shown,
			(shown) =>
				(icon.FontFace = new Font(
					icon.FontFace.Family,
					shown ? Enum.FontWeight.Bold : Enum.FontWeight.Regular,
				)),
			true,
		);
		this.event.subscribeObservable(
			this.unread,
			(unread) => (icon.TextColor3 = unread ? Color3.fromRGB(255, 215, 0) : Color3.fromRGB(255, 255, 255)),
			true,
		);

		const { Minimize } = gui.Header;
		this.event.subscribe(Minimize.Activated, () => this.collapsed.toggle());
		this.event.subscribeObservable(this.collapsed, (collapsed) => {
			Minimize.ImageLabel.Visible = !collapsed;
			Minimize.Text = collapsed ? "+" : "";
			this.markRead();
			this.wake();
			this.refreshFrame();
		});
		this.event.subscribeObservable(this.shown, (shown) => {
			this.markRead();
			if (shown) this.wake();
		});

		this.initializeList(Messages, Newest);
		this.field = this.parent(
			new ChatField(Input.Field, PlayerRank.isDev(Players.LocalPlayer), maxLength, this.touch),
		);
		this.initializeInput(Input, keybinds);
		this.initializePicker();
		this.bubbles = this.parent(new ChatBubbles());
		this.initializeIdle();
		if (this.touch) this.initializeKeyboard();
		this.initializeChannels();
		if (drawnByRoblox) this.letRobloxDraw();
	}

	private fitTouch() {
		const { Header, Body } = this.gui;
		const { Input, Messages, ImagePicker, Newest } = Body;
		const { header, input, gap } = touchSizes;

		Header.Size = new UDim2(1, 0, 0, header);
		Header.Tabs.Size = new UDim2(1, -header - 6, 1, 0);
		Header.Minimize.Size = UDim2.fromOffset(header - 6, header - 6);
		Body.Position = UDim2.fromOffset(0, header + gap);
		Body.Size = new UDim2(1, 0, 1, -header - gap);

		const above = input + 14;
		Input.Size = new UDim2(Input.Size.X.Scale, Input.Size.X.Offset, 0, input);
		Input.Images.Size = UDim2.fromOffset(input, input);
		Input.Send.Size = UDim2.fromOffset(Input.Send.Size.X.Offset + 8, input);
		Input.Field.TextBox.PlaceholderText = "Tap to chat";
		Messages.Size = new UDim2(1, -4, 1, -above);
		Newest.Position = new UDim2(0.5, 0, 1, -above);
		ImagePicker.Position = new UDim2(0, 6, 1, -above + gap);
		ImagePicker.Size = new UDim2(ImagePicker.Size.X.Scale, ImagePicker.Size.X.Offset, 0, input + 12);
		ImagePicker.UIGridLayout.CellSize = UDim2.fromOffset(input, input);
		Body.Variants.Size = ImagePicker.Size;
		Body.Variants.Template.Size = UDim2.fromOffset(input, input);
	}
	/** Keeps the window above the on-screen keyboard while typing in it, then puts it back */
	private initializeKeyboard() {
		const { gui } = this;
		const box = gui.Body.Input.Field.TextBox;
		let before: { readonly position: UDim2; readonly size: UDim2 } | undefined;

		const refresh = () => {
			if (!UserInputService.OnScreenKeyboardVisible || !box.IsFocused()) {
				if (!before) return;

				gui.Position = before.position;
				gui.Size = before.size;
				before = undefined;
				return;
			}

			before ??= { position: gui.Position, size: gui.Size };
			const { position, size } = before;
			const [inset] = GuiService.GetGuiInset();
			const room = UserInputService.OnScreenKeyboardPosition.Y - inset.Y - touchSizes.gap;
			const height = math.max(math.min(size.Y.Offset, room), touchSizes.header + touchSizes.input + 20);
			gui.Size = new UDim2(size.X.Scale, size.X.Offset, 0, height);
			gui.Position = new UDim2(
				position.X.Scale,
				position.X.Offset,
				0,
				math.max(math.min(position.Y.Offset, room - height), 0),
			);
		};
		this.event.subscribe(UserInputService.GetPropertyChangedSignal("OnScreenKeyboardVisible"), refresh);
		this.event.subscribe(UserInputService.GetPropertyChangedSignal("OnScreenKeyboardPosition"), refresh);
		this.event.subscribe(box.FocusLost, refresh);
	}

	private initializeList(list: ScrollingFrame, newest: TextButton) {
		const toNewest = () => (list.CanvasPosition = new Vector2(0, list.AbsoluteCanvasSize.Y));
		const follow = () => {
			if (this.atNewest) toNewest();
		};

		this.event.subscribe(list.GetPropertyChangedSignal("CanvasPosition"), () => {
			const below = list.AbsoluteCanvasSize.Y - list.AbsoluteWindowSize.Y - list.CanvasPosition.Y;
			this.atNewest = below < 12;
			if (this.atNewest) newest.Visible = false;
		});
		this.event.subscribe(list.GetPropertyChangedSignal("AbsoluteCanvasSize"), follow);
		this.event.subscribe(list.GetPropertyChangedSignal("AbsoluteWindowSize"), follow);
		this.event.subscribe(newest.Activated, toNewest);

		this.event.subscribe(TextChatService.SendingMessage, (message) => this.show(message));
		this.event.subscribe(TextChatService.MessageReceived, (message) => this.show(message));
	}

	private initializeInput(input: ChatWindowDefinition["Body"]["Input"], keybinds: Keybinds) {
		const { field } = this;
		const { box } = field;

		const send = () => {
			const text = field.getText().trim();
			const channel = this.tab?.channel;
			if (text === "" || !channel) return;

			box.Text = "";
			this.setPickerOpen(false);
			// never returns for a command
			task.spawn(() => channel.SendAsync(text));
		};
		this.event.subscribe(box.Focused, () => this.wake());
		this.event.subscribe(box.FocusLost, (enter) => {
			if (enter) send();
			this.wake();
		});
		this.event.subscribe(input.Send.Activated, send);

		// here rather than on load, or the key would be in every player's settings while the window is not
		const focusKeybind = Keybinds.registerDefinition("chat_focus", ["Chat", "Start typing"], [["Slash"]]);
		this.event.subscribeRegistration(() =>
			keybinds.fromDefinition(focusKeybind).onDown((key) => {
				if (UserInputService.GetFocusedTextBox() || this.robloxWindow || !input.Visible) return "Pass";
				if (!FloatingWindow.interfaceVisible.get()) return "Pass";

				this.shown.set(true);
				this.collapsed.set(false);
				// during the press: focused any later, the box takes the release and the key counts as still held
				box.CaptureFocus();

				const letter = UserInputService.GetStringForKeyCode(key.KeyCode).lower();
				const before = box.Text;
				const typed = box.GetPropertyChangedSignal("Text").Once(() => {
					if (box.Text === before + letter) box.Text = before;
				});
				task.delay(focusKeySeconds, () => typed.Disconnect());
				return "Sink";
			}),
		);

		task.spawn(() => {
			const [ok, can] = pcall(() => TextChatService.CanUserChatAsync(Players.LocalPlayer.UserId as never));
			if (ok && !can) input.Visible = false;
		});
	}

	private initializePicker() {
		const { Input, ImagePicker, Variants } = this.gui.Body;
		const box = Input.Field.TextBox;
		const newImage = this.asTemplate(ImagePicker.Template);
		const newVariant = this.asTemplate(Variants.Template);

		const pick = (id: string) => {
			// Shift picks several
			if (!InputController.isShiftPressed()) Variants.Visible = false;
			const before = box.Text;
			box.Text = `${before}${before === "" || before.sub(-1) === " " ? "" : " "}:${id}: `;
			// a phone would open its keyboard over the picker
			if (InputController.inputType.get() === "Touch") return;

			box.CaptureFocus();
			box.CursorPosition = box.Text.size() + 1;
		};
		const isPress = ({ UserInputType }: InputObject) =>
			UserInputType === Enum.UserInputType.MouseButton1 || UserInputType === Enum.UserInputType.Touch;

		let choices: { readonly id: string; readonly button: GuiButton }[] = [];
		const showVariants = (ids: readonly string[]) => {
			for (const { button } of choices) button.Destroy();
			choices = ids.map((id, i) => {
				const button = newVariant();
				button.Name = id;
				button.ImageLabel.Image = `rbxassetid://${EmojiList[id]!.icon}`;
				button.LayoutOrder = i;
				button.Parent = Variants;
				button.Activated.Connect(() => pick(id));
				return { id, button };
			});

			const { Position, Size } = ImagePicker;
			Variants.CanvasPosition = Vector2.zero;
			Variants.Position = new UDim2(
				Position.X.Scale,
				Position.X.Offset,
				Position.Y.Scale,
				Position.Y.Offset - Size.Y.Offset - 4,
			);
			Variants.Visible = true;
		};

		emojiMenu(PlayerRank.isDev(Players.LocalPlayer)).forEach((id, i) => {
			const { icon, variants } = EmojiList[id]!;

			const button = newImage();
			button.Name = id;
			button.LayoutOrder = i;
			button.ImageLabel.Image = `rbxassetid://${icon}`;
			button.Parent = ImagePicker;

			if (!variants) {
				this.event.subscribe(button.Activated, () => pick(id));
				return;
			}

			button.More.Visible = true;
			let press: InputObject | undefined;
			let held = false;
			this.event.subscribe(button.InputBegan, (input) => {
				if (!isPress(input)) return;

				press = input;
				held = false;
				task.delay(holdSeconds, () => {
					if (press !== input || this.isDestroyed()) return;

					held = true;
					showVariants([id, ...variants]);
				});
			});
			this.event.subscribe(UserInputService.InputEnded, (input) => {
				if (input !== press) return;

				press = undefined;
				if (!held) return;

				// held and slid onto a variant, which is not a press of its button
				const { X, Y } = input.Position;
				const over = choices.find(({ button }) => {
					const at = new Vector2(X, Y).sub(button.AbsolutePosition);
					return at.X >= 0 && at.Y >= 0 && at.X < button.AbsoluteSize.X && at.Y < button.AbsoluteSize.Y;
				});
				if (over) pick(over.id);
			});
			this.event.subscribe(button.Activated, () => {
				// letting go after a hold is not a pick
				if (held) held = false;
				else pick(id);
			});
		});

		this.event.subscribe(Input.Images.Activated, () => {
			this.setPickerOpen(!ImagePicker.Visible);
			this.wake();
		});
	}
	private setPickerOpen(open: boolean) {
		const { ImagePicker, Variants } = this.gui.Body;
		ImagePicker.Visible = open;
		Variants.Visible = false;
	}

	private initializeIdle() {
		const { gui } = this;
		// a finger that lifts does not leave, and one held on the faded window is moving the character
		this.event.subscribe(UserInputService.TouchTap, (touches) => {
			const at = (touches[0] as Vector2 | undefined)?.sub(gui.AbsolutePosition);
			if (!at || !this.shown.get()) return;
			if (at.X >= 0 && at.Y >= 0 && at.X <= gui.AbsoluteSize.X && at.Y <= gui.AbsoluteSize.Y) this.wake();
		});
		if (this.touch) {
			// dragging and resizing are no taps, and without this the window fades during them
			let finger: InputObject | undefined;
			const hold = (input: InputObject) => {
				if (!this.awake || input.UserInputType !== Enum.UserInputType.Touch) return;

				finger = input;
				this.hovered = true;
				this.wake();
			};
			// the header takes its presses from the window
			this.event.subscribe(gui.InputBegan, hold);
			this.event.subscribe(gui.Header.InputBegan, hold);
			this.event.subscribe(UserInputService.InputEnded, (input) => {
				if (input !== finger) return;

				finger = undefined;
				this.hovered = false;
				this.wake();
			});
		} else {
			this.event.subscribe(gui.MouseEnter, () => {
				this.hovered = true;
				this.wake();
			});
			this.event.subscribe(gui.MouseLeave, () => {
				this.hovered = false;
				this.wake();
			});
		}
		this.onDestroy(() => {
			if (this.idleThread) task.cancel(this.idleThread);
		});
		this.wake();
	}
	/** Shows the frame around the messages, until nobody has touched it for a while */
	private wake() {
		this.setAwake(true);

		if (this.idleThread) task.cancel(this.idleThread);
		this.idleThread = task.delay(idleSeconds, () => {
			this.idleThread = undefined;
			if (this.hovered || this.robloxWindow) return;
			if (this.gui.Body.Input.Field.TextBox.IsFocused() || this.gui.Body.ImagePicker.Visible) return;

			this.setAwake(false);
		});
	}
	private setAwake(awake: boolean) {
		if (this.awake === awake) return;
		this.awake = awake;

		this.refreshFrame();
		const { Body } = this.gui;
		Body.Input.Images.Visible = awake;
		Body.Input.Send.Visible = awake;
		Body.Messages.ScrollBarImageTransparency = awake ? 0.5 : 1;
		if (this.touch) {
			// touches on the faded window go to the thumbstick and the camera
			Body.Messages.ScrollingEnabled = awake;
			for (const { names } of this.rows) for (const name of names) name.Visible = awake;
			Body.Input.Field.Visible = awake;
		}
		Transforms.create()
			// with only the typing bar left it would look collapsed; on touch the bar is hidden too
			.transform(Body, "BackgroundTransparency", awake ? 0.2 : this.touch ? 1 : 0.6, Transforms.quadOut02)
			.transform(
				Body.Input.Field,
				"BackgroundTransparency",
				awake || Body.Input.Field.TextBox.Text !== "" ? 0 : 0.6,
				Transforms.quadOut02,
			)
			.run(Body, true);
	}

	/** The parts that depend on both being awake and collapsed */
	private refreshFrame() {
		const collapsed = this.collapsed.get();
		const { gui } = this;
		gui.Header.Visible = this.awake || collapsed;
		gui.Body.Visible = !collapsed;
		gui.Grip.Visible = this.awake && !collapsed;
		// inactive it lets presses through, on a touch screen to the thumbstick
		gui.Active = !collapsed && (this.awake || !this.touch);
	}

	private initializeChannels() {
		const setRobloxChat = (enabled: boolean) => {
			customChatOpen.set(!enabled);
			// takes Roblox's chat button off the top bar
			StarterGui.SetCoreGuiEnabled(Enum.CoreGuiType.Chat, enabled && FloatingWindow.interfaceVisible.get());
			for (const name of ["ChatWindowConfiguration", "ChatInputBarConfiguration", "BubbleChatConfiguration"]) {
				task.spawn(() => {
					const config = TextChatService.WaitForChild(name) as
						ChatWindowConfiguration | ChatInputBarConfiguration | BubbleChatConfiguration;
					config.Enabled = !customChatOpen.get();
				});
			}
		};
		setRobloxChat(false);
		this.onDestroy(() => setRobloxChat(true));

		const isOwn = (source: Instance): source is TextSource =>
			source.IsA("TextSource") && source.UserId === Players.LocalPlayer.UserId;
		const joined = (source: Instance) => {
			if (!isOwn(source)) return;

			const channel = source.FindFirstAncestorOfClass("TextChannel");
			if (channel) this.tabOf(channel);
		};
		this.event.subscribe(TextChatService.DescendantAdded, joined);
		this.event.subscribe(TextChatService.DescendantRemoving, (source) => {
			if (!isOwn(source)) return;

			const channel = source.FindFirstAncestorOfClass("TextChannel");
			if (channel) this.removeTab(channel);
		});
		for (const source of TextChatService.GetDescendants()) joined(source);

		this.event.subscribe(TextChatService.DescendantAdded, (command) => this.watchClear(command));
		for (const command of TextChatService.GetDescendants()) this.watchClear(command);
	}
	private watchClear(command: Instance) {
		if (!command.IsA("TextChatCommand") || command.PrimaryAlias !== "/clear") return;

		this.event.subscribe(command.Triggered, () => {
			for (const row of this.rows) row.gui?.Destroy();
			this.rows.clear();
			for (const [, tab] of this.tabs) {
				tab.unread = 0;
				this.refreshTab(tab);
			}
			this.markRead();
		});
	}

	/** Undefined for the channel of Roblox's own system messages, which show in whichever tab is open */
	private tabOf(channel: TextChannel | undefined): Tab | undefined {
		if (!channel || channel.Name === "RBXSystem") return this.tab;

		const existing = this.tabs.get(channel);
		if (existing) return existing;

		const button = this.newTab();
		const drag = this.parent(new Component());
		this.windowPositions.attachHandle(drag.event, button, windowKey);
		const tab: Tab = { channel, title: this.titleOf(channel), button, drag, unread: 0 };
		button.LayoutOrder = channel.Name === "RBXGeneral" ? 0 : 1;
		button.Parent = this.gui.Header.Tabs;
		button.Activated.Connect(() => this.openTab(tab));
		this.tabs.set(channel, tab);

		const asked = this.whisperTo !== undefined && this.isWhisperWith(channel, this.whisperTo);
		if (asked) this.whisperTo = undefined;
		if (asked || !this.tab || channel.Name === "RBXGeneral") this.openTab(tab);
		else this.refreshTab(tab);
		return tab;
	}
	private titleOf(channel: TextChannel): string {
		if (channel.Name === "RBXGeneral") return "General";
		if (channel.Name.sub(1, 7) === "RBXTeam") return "Team";

		for (const [id] of channel.Name.gmatch("-?%d+")) {
			const userId = tonumber(id);
			if (userId === undefined || userId === Players.LocalPlayer.UserId) continue;

			const player = Players.GetPlayerByUserId(userId);
			if (player) return player.DisplayName;
		}
		return channel.Name;
	}
	private isWhisperWith(channel: TextChannel, userId: number): boolean {
		if (channel.Name.sub(1, 10) !== "RBXWhisper") return false;

		for (const [id] of channel.Name.gmatch("-?%d+")) {
			if (tonumber(id) === userId) return true;
		}
		return false;
	}
	/** Opens the whispers with the player, which Roblox makes a channel for the first time */
	private whisper(player: Player) {
		if (player.Parent !== Players) return;

		const { box } = this.field;
		if (!this.touch) box.CaptureFocus();

		for (const [channel, tab] of this.tabs) {
			if (!this.isWhisperWith(channel, player.UserId)) continue;

			this.openTab(tab);
			return;
		}

		const general = this.tabs.findKey((channel) => channel.Name === "RBXGeneral");
		if (!general) return;

		this.whisperTo = player.UserId;
		// never returns for a command
		task.spawn(() => general.SendAsync(`/w @${player.Name}`));
	}
	private openTab(tab: Tab) {
		this.tab = tab;
		this.atNewest = true;
		this.gui.Body.Newest.Visible = false;
		for (const row of this.rows) row.gui!.Visible = row.tab === tab;
		if (this.robloxWindow) this.robloxWindow.Target = tab.channel;
		for (const [, tab] of this.tabs) this.refreshTab(tab);
		this.markRead();
		this.wake();
	}
	private removeTab(channel: TextChannel) {
		const tab = this.tabs.get(channel);
		if (!tab) return;

		this.tabs.delete(channel);
		tab.drag.destroy();
		tab.button.Destroy();
		for (let i = this.rows.size() - 1; i >= 0; i--) {
			if (this.rows[i].tab === tab) this.rows.remove(i)?.gui?.Destroy();
		}
		this.markRead();
		if (this.tab !== tab) return;

		this.tab = undefined;
		for (const [, other] of this.tabs) {
			this.openTab(other);
			break;
		}
	}
	private refreshTab(tab: Tab) {
		tab.button.Text = tab.unread > 0 ? `${tab.title.upper()} (${tab.unread})` : tab.title.upper();
		tab.button.BackgroundTransparency = tab === this.tab ? 0.2 : 1;
	}
	private isRead(): boolean {
		return this.shown.get() && !this.collapsed.get();
	}
	private markRead() {
		if (this.tab && this.isRead()) {
			this.tab.unread = 0;
			this.refreshTab(this.tab);
		}
		this.unread.set(this.tabs.any((channel, tab) => tab.unread > 0));
	}

	private show(message: TextChatMessage) {
		const sending = message.Status === Enum.TextChatMessageStatus.Sending;
		const existing = this.rows.find((row) => row.id === message.MessageId);
		if (message.TextSource && message.Text === "") {
			// a refused message comes back without its text, next to a line from Roblox that says why
			if (message.Status === Enum.TextChatMessageStatus.Success) this.letRobloxDraw();
			else if (existing) {
				existing.text += ` <font color="#FF6B6B">(not sent)</font>`;
				this.redraw(existing, false);
			}
			return;
		}

		const tab = this.tabOf(message.TextChannel);
		if (!tab) return;

		const prefix = message.PrefixText === "" ? "" : `${message.PrefixText} `;
		const text = chatTextOf(message);
		if (existing) {
			existing.prefix = prefix;
			existing.text = text;
			this.redraw(existing, sending);
			return;
		}

		const source = message.TextSource;
		const author = source && Players.GetPlayerByUserId(source.UserId);
		const row: Row = {
			id: message.MessageId,
			tab,
			order: this.nextOrder++,
			// without a player it is the game's own line, or one that staff sent from Discord
			byDev: !source || PlayerRank.isDevById(source.UserId),
			sender: author === Players.LocalPlayer ? undefined : author,
			prefix,
			text,
			names: [],
		};
		this.redraw(row, sending);
		this.rows.push(row);
		if (this.rows.size() > maxRows) this.rows.remove(0)?.gui?.Destroy();

		if (tab === this.tab && this.isRead()) {
			if (!this.atNewest) this.gui.Body.Newest.Visible = true;
			return;
		}
		// Roblox's and the game's own lines are not worth a mark
		if (!message.TextSource) return;

		tab.unread++;
		this.refreshTab(tab);
		this.unread.set(true);
	}
	private redraw(row: Row, sending: boolean) {
		row.gui?.Destroy();

		const gui = (row.gui = this.draw(row, sending));
		gui.LayoutOrder = row.order;
		gui.Visible = row.tab === this.tab;
		gui.Parent = this.gui.Body.Messages;
	}
	private draw(row: Row, sending: boolean): GuiObject {
		const { prefix, text, byDev, sender } = row;
		const transparency = sending ? 0.5 : 0;
		const parts = splitChatText(text, byDev);
		if (!parts) {
			const label = this.newText();
			label.Text = `${prefix}${text}`;
			label.TextTransparency = transparency;
			if (sender) {
				// its own text, unseen, makes it as large as the name
				const name = this.nameButton(sender, label);
				name.Text = prefix;
				row.names = [name];
			}
			return label;
		}

		const flow = this.newFlow();
		const name = cutChatText(prefix, false);
		const drawn = fillChatFlow(flow, [...name, ...parts], transparency);
		if (sender) {
			row.names = name.map((_, i) => {
				const button = this.nameButton(sender, drawn[i]);
				button.AutomaticSize = Enum.AutomaticSize.None;
				button.Size = UDim2.fromScale(1, 1);
				return button;
			});
		}
		return flow;
	}
	private nameButton(sender: Player, parent: GuiObject): TextButton {
		const button = this.newName();
		// a touch on the faded window goes to the thumbstick
		button.Visible = this.awake || !this.touch;
		button.Parent = parent;
		button.Activated.Connect(() => this.whisper(sender));
		return button;
	}

	private letRobloxDraw() {
		if (this.robloxWindow) return;

		const { Messages, Input, ImagePicker, Variants, Newest } = this.gui.Body;
		for (const own of [Messages, Input, ImagePicker, Variants, Newest]) own.Visible = false;
		this.bubbles.destroy();
		(TextChatService.FindFirstChild("BubbleChatConfiguration") as BubbleChatConfiguration).Enabled = true;

		const window = new Instance("TextChannelWindow");
		window.Size = UDim2.fromScale(1, 1);
		window.BackgroundTransparency = 1;
		window.Target = this.tab?.channel;
		window.Parent = this.gui.Body;
		this.robloxWindow = window;
		this.wake();
	}
}
