import { Players } from "@rbxts/services";
import { TextChatService } from "@rbxts/services";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder, BlockCategoryPath, BlockModelSource } from "shared/blocks/Block";

const autoModel = (prefab: BlockCreation.Model.PrefabName, text: string, category: BlockCategoryPath) => {
	return {
		model: BlockCreation.Model.fAutoCreated(prefab, text),
		category: () => category,
	} satisfies BlockModelSource;
};
const definition = {
	input: {},
	output: {
		playerMessage: {
			displayName: "Message",
			types: ["string"],
		},
		player: {
			displayName: "Player",
			types: ["string"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

// TextLabels have "ContentText" which shows EXACTLY the text being rendered without any of the RichText tags such as "<b>"
// By using ContentText we can filter out RichText tags and ONLY get the actual message the player sent
const stupid = new Instance("TextLabel");
stupid.RichText = true;

export type { Logic as ChatSensorBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);
		this.event.subscribe(TextChatService.MessageReceived, (msg) => {
			const id = msg.TextSource?.UserId;
			if (!id) return;
			const plr = Players.GetPlayerByUserId(id);
			if (!plr) return;

			// filter out undesirable chars from richtext chat
			// this is a warning to those who will try AND FAIL
			// to extract text with no rich text in it
			// BE WARNED
			// lua is a pile of garbage and you CAN'T have nice things here

			// WHY THE JZXHIGZFAGFUIAWGDAjk DOES THIS WORK AIUGHFYIAWGFIGWARGAIWRGTOIl YOU ROBLOX
			// ChatSensor writes and immediately reads without yielding, so a module level buffer is safe
			stupid.Text = msg.Text;

			// the regex doesn't want to work
			// const [noTags, _1] = msg.Text.gsub("<[^>]*>", "");
			// const [noTransformedTags, _] = noTags.gsub("%$lt;[^/%$]+[^%$]*%$gt;", "");
			this.output.player.set("string", plr.Name);
			this.output.playerMessage.set("string", stupid.ContentText);
		});
		this.unsetOutputsOnDisable();
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Chat Sensor");
	{
		article.addHeader("The latest chat message");
		article.addBody(
			"Each time a player's message reaches your chat, <b>Message</b> gives its text and <b>Player</b> gives the sender's username. Your own messages count too.",
		);
		article.addBody(
			"Text formatting is removed, so Message holds only the words. Messages that come from no player, such as system messages, are ignored.",
		);
		article.addBody(
			"Before the first message, both outputs have no value. The same player sending the same text twice in a row does not count as a change.",
		);
	}
});

export const ChatSensorBlock = {
	...BlockCreation.defaults,
	id: "chatsensor",
	displayName: "Chat Sensor",
	description: "Returns the most recent message, and the player who sent it.",
	page,
	search: { partialAliases: ["speak", "message", "command", "cmd"] },
	modelSource: autoModel("DoubleGenericLogicBlockPrefab", "CHAT SENSOR", BlockCreation.Categories.sensor),

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
