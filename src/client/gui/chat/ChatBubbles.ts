import { Players, ReplicatedStorage, RunService, TextChatService } from "@rbxts/services";
import { chatTextOf, fillChatFlow, splitChatText } from "client/gui/chat/ChatImages";
import { FloatingWindow } from "client/gui/FloatingWindow";
import { ServiceIntegrityChecker } from "client/integrity/ServiceIntegrityChecker";
import { Interface } from "engine/client/gui/Interface";
import { Component } from "engine/shared/component/Component";
import { Transforms } from "engine/shared/component/Transforms";
import { Element } from "engine/shared/Element";
import { PlayerRank } from "engine/shared/PlayerRank";
import { PerspectiveService } from "shared/PerspectiveService";
import type { ChatFlowDefinition } from "client/gui/chat/ChatImages";

type FlowBubble = Frame & {
	readonly Background: Frame;
	readonly Words: ChatFlowDefinition & { readonly UIListLayout: UIListLayout };
};
type BubblesDefinition = BillboardGui & {
	readonly TextTemplate: TextLabel;
	readonly FlowTemplate: FlowBubble;
	readonly Tail: Frame; // under the newest bubble
};

type Shown = {
	readonly gui: BubblesDefinition;
	readonly bubbles: GuiObject[];
	root?: BasePart;
	goal: number; // studs from the root up to the lowest bubble
	above?: number; // the same on its way to the goal; undefined until first placed
};

const maxBubbles = 3;
const bubbleSeconds = 15;
const fade = { ...Transforms.quadOut02, duration: 0.3 };
/** Studs the lowest bubble keeps over the character's highest part. Other players have their name in between */
const overTop = { own: 0.4, others: 1.4 } as const;
/** Studs it keeps over the middle of the head at least, for a character that wears nothing on it */
const overHead = 2;
/** Studs the character's top has to move before the bubbles follow, so that they do not bob with every step */
const followStep = 0.5;
/** Pixels between a bubble's edge and its words, as in the template */
const padding = new Vector2(20, 14);

/** Speech bubbles over the characters, drawing the chat's images, in place of Roblox's */
export class ChatBubbles extends Component {
	private readonly newText: () => TextLabel;
	private readonly newFlow: () => FlowBubble;
	private readonly newGui: () => BubblesDefinition;
	private readonly guis = new Map<Player, Shown>();
	private following?: RBXScriptConnection;
	private nextOrder = 0;

	constructor() {
		super();

		const template = ReplicatedStorage.Assets.Guis.ChatBubbles.Clone() as BubblesDefinition;
		this.newText = this.asTemplate(template.TextTemplate);
		this.newFlow = this.asTemplate(template.FlowTemplate);
		this.newGui = this.asTemplate(template);

		// a Folder here is deleted with everything in it when the player respawns
		const folder = Element.create("ScreenGui", { Name: "ChatBubbles", Parent: Interface.getPlayerGui() });
		ServiceIntegrityChecker.whitelistInstance(folder);
		this.onDestroy(() => folder.Destroy());
		this.onDestroy(() => this.following?.Disconnect());

		this.event.subscribe(TextChatService.MessageReceived, (message) => {
			if (message.Status !== Enum.TextChatMessageStatus.Success || message.Text === "") return;
			// a whisper is not for everyone looking at the character
			if (!message.TextSource || message.TextChannel?.Name.sub(1, 10) === "RBXWhisper") return;

			const player = Players.GetPlayerByUserId(message.TextSource.UserId);
			if (player) this.show(player, chatTextOf(message), folder);
		});
		this.event.subscribe(Players.PlayerRemoving, (player) => {
			this.guis.get(player)?.gui.Destroy();
			this.guis.delete(player);
		});
		this.event.subscribeObservable(FloatingWindow.interfaceVisible, (visible) => {
			for (const [, { gui }] of this.guis) gui.Enabled = visible;
		});
	}

	/** Studs from the root up to where the lowest bubble goes, whichever way the character lies */
	private heightOver(player: Player, character: Model, root: BasePart): number {
		const [{ Position: middle, RightVector, UpVector, LookVector }, size] = character.GetBoundingBox();
		const reach =
			(math.abs(RightVector.Y) * size.X + math.abs(UpVector.Y) * size.Y + math.abs(LookVector.Y) * size.Z) / 2;
		const top = middle.Y + reach + (player === Players.LocalPlayer ? overTop.own : overTop.others);

		const head = character.FindFirstChild("Head") as BasePart | undefined;
		return math.max(top, head ? head.Position.Y + overHead : top) - root.Position.Y;
	}
	private follow(dt: number) {
		let any = false;
		for (const [player, shown] of this.guis) {
			const { gui, bubbles, root } = shown;
			if (bubbles.isEmpty() || !root) continue;

			any = true;
			const character = player.Character;
			if (!character || !root.IsDescendantOf(character)) continue;

			const height = this.heightOver(player, character, root);
			if (shown.above === undefined) shown.above = shown.goal = height;
			if (math.abs(height - shown.goal) > followStep) shown.goal = height;
			shown.above += (shown.goal - shown.above) * (1 - math.exp(-12 * dt));

			// it turns with the part, whatever its name says
			const offset = root.CFrame.VectorToObjectSpace(new Vector3(0, shown.above, 0));
			if (!gui.StudsOffsetWorldSpace.FuzzyEq(offset, 0.001)) gui.StudsOffsetWorldSpace = offset;
		}
		if (any) return;

		this.following?.Disconnect();
		this.following = undefined;
	}

	private show(player: Player, text: string, folder: ScreenGui) {
		const root = PerspectiveService.rootOf(player);
		if (!root) return;

		let shown = this.guis.get(player);
		if (!shown) {
			const gui = this.newGui();
			gui.Enabled = FloatingWindow.interfaceVisible.get();
			gui.AddTag(Interface.clickThroughTag);
			gui.Parent = folder;
			shown = { gui, bubbles: [], goal: 0 };
			this.guis.set(player, shown);
		}
		const { gui, bubbles } = shown;
		if (shown.root !== root) {
			gui.Adornee = root;
			shown.root = root;
			shown.above = undefined;
		}

		const bubble = this.draw(text, PlayerRank.isDev(player));
		bubble.LayoutOrder = this.nextOrder++;
		bubble.Parent = gui;
		bubbles.push(bubble);
		gui.Tail.Visible = true;
		if (bubbles.size() > maxBubbles) bubbles.remove(0)?.Destroy();

		this.following ??= RunService.PreRender.Connect((dt) => this.follow(dt));
		this.follow(0);

		task.delay(bubbleSeconds, () => {
			const at = bubbles.indexOf(bubble);
			if (at === -1) return;

			bubbles.remove(at);
			if (bubbles.isEmpty()) gui.Tail.Visible = false;
			this.fadeOut(bubble);
		});
	}
	private fadeOut(bubble: GuiObject) {
		const transforms = Transforms.create();
		for (const part of [bubble, ...bubble.GetDescendants()]) {
			if (!part.IsA("GuiObject")) continue;

			transforms.transform(part, "BackgroundTransparency", 1, fade);
			if (part.IsA("TextLabel")) transforms.transform(part, "TextTransparency", 1, fade);
			if (part.IsA("ImageLabel")) transforms.transform(part, "ImageTransparency", 1, fade);
		}
		transforms
			.then()
			.func(() => bubble.Destroy())
			.run(bubble);
	}
	private draw(text: string, byDev: boolean): GuiObject {
		const parts = splitChatText(text, byDev);
		if (!parts) {
			const label = this.newText();
			label.Text = text;
			return label;
		}

		const bubble = this.newFlow();
		const { Background, Words } = bubble;
		fillChatFlow(Words, parts);

		// the row is as wide as a bubble may get, so that it wraps; the background fits what is in it
		const layout = Words.UIListLayout;
		const fit = () => {
			const size = layout.AbsoluteContentSize.add(padding);
			Background.Size = UDim2.fromOffset(size.X, size.Y);
		};
		layout.GetPropertyChangedSignal("AbsoluteContentSize").Connect(fit);
		fit();
		return bubble;
	}
}
