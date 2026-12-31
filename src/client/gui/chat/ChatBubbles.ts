import { Players, ReplicatedStorage, TextChatService } from "@rbxts/services";
import { fillChatFlow, splitChatText } from "client/gui/chat/ChatImages";
import { FloatingWindow } from "client/gui/FloatingWindow";
import { ServiceIntegrityChecker } from "client/integrity/ServiceIntegrityChecker";
import { Interface } from "engine/client/gui/Interface";
import { Component } from "engine/shared/component/Component";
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
};

const maxBubbles = 3;
const bubbleSeconds = 15;
/** Studs from the head up to the lowest bubble. Other players have their name in between */
const height = { own: 2, others: 3.6 } as const;
/** Pixels between a bubble's edge and its words, as in the template */
const padding = new Vector2(20, 14);

/** Speech bubbles over the characters, drawing the chat's images, in place of Roblox's */
export class ChatBubbles extends Component {
	private readonly newText: () => TextLabel;
	private readonly newFlow: () => FlowBubble;
	private readonly newGui: () => BillboardGui;
	private readonly guis = new Map<Player, { readonly gui: BillboardGui; readonly bubbles: GuiObject[] }>();
	private nextOrder = 0;

	constructor() {
		super();

		const template = ReplicatedStorage.Assets.Guis.ChatBubbles.Clone() as BubblesDefinition;
		this.newText = this.asTemplate(template.TextTemplate);
		this.newFlow = this.asTemplate(template.FlowTemplate);
		this.newGui = this.asTemplate(template);

		const folder = Element.create("Folder", { Name: "ChatBubbles", Parent: Interface.getPlayerGui() });
		ServiceIntegrityChecker.whitelistInstance(folder);
		this.onDestroy(() => folder.Destroy());

		this.event.subscribe(TextChatService.MessageReceived, (message) => {
			if (message.Status !== Enum.TextChatMessageStatus.Success || message.Text === "") return;
			// a whisper is not for everyone looking at the character
			if (!message.TextSource || message.TextChannel?.Name.sub(1, 10) === "RBXWhisper") return;

			const player = Players.GetPlayerByUserId(message.TextSource.UserId);
			if (player) this.show(player, message.Text, folder);
		});
		this.event.subscribe(Players.PlayerRemoving, (player) => {
			this.guis.get(player)?.gui.Destroy();
			this.guis.delete(player);
		});
		this.event.subscribeObservable(FloatingWindow.interfaceVisible, (visible) => {
			for (const [, { gui }] of this.guis) gui.Enabled = visible;
		});
	}

	private show(player: Player, text: string, folder: Folder) {
		const head = player.Character?.FindFirstChild("Head") as BasePart | undefined;
		const root = PerspectiveService.rootOf(player);
		if (!head || !root) return;

		let shown = this.guis.get(player);
		if (!shown) {
			const gui = this.newGui();
			gui.Enabled = FloatingWindow.interfaceVisible.get();
			gui.Parent = folder;
			shown = { gui, bubbles: [] };
			this.guis.set(player, shown);
		}
		const { gui, bubbles } = shown;
		// the head bobs as its character walks; once for each character, or the bubbles would jump at every message
		if (gui.Adornee !== root) {
			gui.Adornee = root;
			const above = player === Players.LocalPlayer ? height.own : height.others;
			gui.StudsOffsetWorldSpace = new Vector3(0, root.CFrame.PointToObjectSpace(head.Position).Y + above, 0);
		}

		const bubble = this.draw(text, PlayerRank.isDev(player));
		bubble.LayoutOrder = this.nextOrder++;
		bubble.Parent = gui;
		bubbles.push(bubble);
		if (bubbles.size() > maxBubbles) bubbles.remove(0)?.Destroy();

		task.delay(bubbleSeconds, () => {
			const at = bubbles.indexOf(bubble);
			if (at === -1) return;

			bubbles.remove(at);
			bubble.Destroy();
		});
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
