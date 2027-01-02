import { MessagingService, Players, RunService } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { JSON } from "engine/shared/fixes/Json";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { t } from "engine/shared/t";
import { AdminCommands } from "server/BanAdminExploiter";
import { CustomRemotes, playerLoadedOnce } from "shared/Remotes";
import type { AnnouncementDisplay, AnnouncementPayload } from "shared/Remotes";

const ANNOUNCE_TOPIC = "announcement"; // Admin-panel announcements relayed to every other server
const MESSAGE_TOPIC = "privatemessage"; // Admin-panel messages for a player on another server
// Clamp text so the JSON payload stays well under the MessagingService 1 KiB limit (keys + originJobId + escaping).
const MAX_TEXT = 400;
const MAX_TTL = 3600;
const MAX_RELAY_NAME = 32; // Discord's display name limit
const MAX_RELAY_TEXT = 200; // Roblox chat's message limit

/** Announcements arrive from the admin UI, a peer server and the bot; none is trusted to be sane. */
const cleanText = (raw: string): string | undefined => {
	if (!typeIs(raw, "string")) return undefined;

	const text = raw.sub(1, MAX_TEXT).trim();
	return text.size() === 0 ? undefined : text;
};

// both relay limits count characters, not bytes
const cutCharacters = (text: string, max: number): string => {
	const cut = utf8.offset(text, max + 1);
	return cut === undefined ? text : text.sub(1, cut - 1);
};

const relayedMessage = t.interface({ userId: t.number, text: t.string });

const formatRemaining = (total: number): string => {
	if (total < 10) return "a few seconds";

	const seconds = math.ceil(total);
	const minutes = math.floor(seconds / 60);
	const rest = seconds % 60;

	if (minutes === 0) return `${rest} second${rest === 1 ? "" : "s"}`;
	if (rest === 0) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
	return `${minutes} minute${minutes === 1 ? "" : "s"} ${rest} second${rest === 1 ? "" : "s"}`;
};

/**
 * Shows announcements to the players on this server. Delivery of the *decision* to announce belongs to
 * CommandController; this only renders it and replays it to anyone who joins while it is still relevant.
 */
@injectable
export class AnnouncementController extends HostedService {
	private lastAnnouncement?: AnnouncementPayload;
	private lastAnnouncementAt = 0;
	/** Pending restart, kept as an absolute time so a joiner's warning is rendered from the current clock. */
	private restart?: { readonly text: string; readonly at: number };

	constructor() {
		super();

		if (!RunService.IsStudio()) {
			task.spawn(() => this.subscribeAnnouncements());
			task.spawn(() => this.subscribeMessages());
		}

		this.event.subscribeRegistration(() =>
			AdminCommands.register("announce", (player, { payload, all }): Response => {
				// Peers are sent what dispatch accepted, so every server renders the same clamped text.
				const cleaned = this.dispatch(payload);
				if (cleaned === undefined) return { success: false, message: "Message is empty" };
				if (!all) return { success: true };

				const [ok, err] = pcall(() =>
					MessagingService.PublishAsync(
						ANNOUNCE_TOPIC,
						JSON.serialize({ ...cleaned, originJobId: game.JobId }),
					),
				);
				if (!ok) return { success: false, message: `Shown here, but not sent to other servers: ${err}` };

				return { success: true };
			}),
		);

		this.event.subscribeRegistration(() =>
			AdminCommands.register("message", (invoker, { plrID, text }): Response => {
				const cleaned = cleanText(text);
				if (cleaned === undefined) return { success: false, message: "Message is empty" };
				if (this.message(plrID, cleaned)) return { success: true };

				const [ok, err] = pcall(() =>
					MessagingService.PublishAsync(MESSAGE_TOPIC, JSON.serialize({ userId: plrID, text: cleaned })),
				);
				if (!ok)
					return {
						success: false,
						message: `${plrID} is not here, and other servers are unreachable: ${err}`,
					};

				return { success: true };
			}),
		);

		this.event.subscribe(playerLoadedOnce, (player) => {
			if (this.restart !== undefined && this.restart.at > time()) {
				this.send({ text: this.restart.text, display: "both" }, player, this.restartText());
			}

			const announcement = this.lastAnnouncement;
			if (announcement === undefined || announcement.ttl === undefined) return;
			if (announcement.ttl - (time() - this.lastAnnouncementAt) <= 0) return;

			this.send(announcement, player, announcement.text);
		});
	}

	private subscribeAnnouncements() {
		const [ok, err] = pcall(() =>
			MessagingService.SubscribeAsync(ANNOUNCE_TOPIC, (message) => {
				const raw = (message as { readonly Data: unknown }).Data;
				if (!typeIs(raw, "string")) return;

				const [decodeOk, payload] = pcall(() => JSON.deserialize<AnnouncementPayload>(raw));
				if (!decodeOk || payload === undefined) return;
				if (payload.originJobId === game.JobId) return;

				this.dispatch(payload);
			}),
		);
		if (!ok)
			$warn(
				`[AnnouncementController] ${ANNOUNCE_TOPIC} SubscribeAsync failed, this server misses cross-server announcements: ${err}`,
			);
	}

	private subscribeMessages() {
		const [ok, err] = pcall(() =>
			MessagingService.SubscribeAsync(MESSAGE_TOPIC, (message) => {
				const raw = (message as { readonly Data: unknown }).Data;
				if (!typeIs(raw, "string")) return;

				const [decodeOk, payload] = pcall(() => JSON.deserialize<unknown>(raw));
				if (!decodeOk || !t.typeCheck(payload, relayedMessage)) return;

				this.message(payload.userId, payload.text);
			}),
		);
		if (!ok)
			$warn(
				`[AnnouncementController] ${MESSAGE_TOPIC} SubscribeAsync failed, this server misses messages sent from others: ${err}`,
			);
	}

	/** Shows `text` to the player as the admin message popup; false when it is empty or they are not on this server */
	message(userId: number, text: string): boolean {
		const cleaned = cleanText(text);
		if (cleaned === undefined) return false;

		const player = Players.GetPlayerByUserId(userId);
		if (!player) return false;

		CustomRemotes.chat.privateMessage.send(player, { text: cleaned });
		return true;
	}

	/** Show an announcement on this server only; replayed to anyone joining within `ttl`. */
	announce(text: string, display: AnnouncementDisplay, ttl?: number) {
		this.dispatch({ text, display, ttl });
	}

	// The only path that cannot go through dispatch: the text is stored and later recomposed with the
	// countdown, so clamping the finished sentence would eat the countdown rather than the caller's text.
	announceRestart(text: string, ttl: number) {
		const cleaned = cleanText(text) ?? "A restart is scheduled.";

		this.restart = { text: cleaned, at: time() + ttl };
		this.send({ text: cleaned, display: "both" }, "everyone", this.restartText());
	}

	private restartText(): string {
		const restart = this.restart!;
		return `${restart.text} Servers restart in ${formatRemaining(restart.at - time())} — wrap up what you're doing.`;
	}

	/**
	 * Shows a staff member's Discord message as `[name]: text`. Not run through Roblox's filter, which needs its author
	 * on this server; like an announcement, the bot screens it for blocked words. Returns the line as shown.
	 */
	relay(name: string, text: string): string {
		// Discord sends its own emojis as <:name:id>, or <a:name:id>; the chat draws the ones it has from :name:
		const message = text.gsub("<a?(:[%w_]+:)%d+>", "%1")[0];
		const line = `[${cutCharacters(name, MAX_RELAY_NAME)}]: ${cutCharacters(message, MAX_RELAY_TEXT)}`;
		CustomRemotes.chat.systemMessage.send("everyone", Strings.sanitizeRichText(line));
		return line;
	}

	/** Sends a formatted system message */
	chat(text: string) {
		CustomRemotes.chat.systemMessage.send("everyone", `<b>[SERVER]: ${Strings.sanitizeRichText(text)}</b>`);
	}

	private dispatch(payload: AnnouncementPayload): AnnouncementPayload | undefined {
		const text = cleanText(payload.text);
		if (text === undefined) return undefined;

		const cleaned: AnnouncementPayload = {
			text,
			display: payload.display,
			ttl: math.clamp(payload.ttl ?? 0, 0, MAX_TTL),
		};

		this.lastAnnouncement = cleaned;
		this.lastAnnouncementAt = time();

		this.send(cleaned, "everyone", cleaned.text);
		return cleaned;
	}

	// Escaped for the chat but not the popup: the chat message is rich text, while the alert's label has
	// RichText off and would print the entities themselves.
	private send(payload: AnnouncementPayload, target: Player | "everyone", text: string) {
		if (payload.display === "chat" || payload.display === "both") {
			CustomRemotes.chat.systemMessage.send(target, `<b>[SERVER]: ${Strings.sanitizeRichText(text)}</b>`);
		}
		if (payload.display === "popup" || payload.display === "both") {
			CustomRemotes.chat.announcePopup.send(target, { text });
		}
	}
}
