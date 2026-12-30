import { UserService } from "@rbxts/services";
import { Kafka } from "server/kafka/Kafka";

/** Matches the topic schema in oe-bun-kafka-client */
const MAX_LISTED = 100;

/** The shape of the text an import was given, never the text itself */
export type PastedText = {
	/** In bytes, like `illegalCount` */
	readonly textLength: number;
	readonly codeLike: boolean;
	/** The distinct characters taken out of it, sorted */
	readonly illegal?: string;
	readonly illegalCount: number;
};

/** What an import is known to carry once its code has been read */
export type ImportedCode = Partial<PastedText> & {
	readonly creatorId?: number;
	readonly mode?: "reference" | "static";
	readonly contentHash?: string;
};

type ImportReport = ImportedCode & {
	readonly stage: "validate" | "execute";
	readonly outcome: "refused" | "imported" | "failed";
	readonly reason?: string;
	readonly blockCount?: number;
	readonly invalidBlocks?: number;
	readonly skippedInvalid?: boolean;
	readonly overwrote?: boolean;
	readonly shifted?: boolean;
};

/**
 * The client sends these as free strings. Only an entry the import's access check can match passes: it compares
 * against `tostring(UserId)`, so "1e3" or " 42" admits nobody even though tonumber reads them
 */
const userIds = (list: readonly string[]): number[] => {
	const ids: number[] = [];
	const seen = new Set<number>();
	for (const entry of list) {
		if (ids.size() >= MAX_LISTED) break;

		const id = tonumber(entry);
		if (id === undefined || !(id >= 1 && id % 1 === 0) || tostring(id) !== entry || seen.has(id)) continue;
		seen.add(id);
		ids.push(id);
	}
	return ids;
};

/** The ids that are real accounts; undefined when Roblox did not answer, e.g. past its 250 results a minute */
const existingAccounts = (ids: readonly number[]): ReadonlySet<number> | undefined => {
	if (ids.isEmpty()) return new Set();

	const [ok, infos] = pcall(() => UserService.GetUserInfosByUserIdsAsync([...ids]));
	return ok ? new Set(infos.map((info) => info.Id)) : undefined;
};

export namespace SaveShareEvents {
	export function readCode(creatorId: string, mode: string, contentHash: string): ImportedCode {
		const id = tonumber(creatorId);
		return {
			creatorId: id !== undefined && id >= 1 && id % 1 === 0 ? id : undefined,
			mode: mode === "reference" || mode === "static" ? mode : undefined,
			contentHash: Kafka.truncate(contentHash, 128),
		};
	}

	/** Spawned: checking the lists against Roblox yields, and the export has already been answered */
	export function exported(
		player: Player,
		args: PlayerExportSlotRequest,
		code: { readonly contentHash: string; readonly blockCount: number },
		loadedSlot: number | undefined,
	) {
		task.spawn(() => {
			let whitelist = userIds(args.whitelist);
			let blacklist = userIds(args.blacklist);

			const accounts = existingAccounts([...new Set([...whitelist, ...blacklist])]);
			if (accounts) {
				whitelist = whitelist.filter((id) => accounts.has(id));
				blacklist = blacklist.filter((id) => accounts.has(id));
			}

			Kafka.publish("game.save_export", {
				userId: player.UserId,
				// a number stands for a static code, and the topic knows no other mode
				mode: args.mode === "number" ? "static" : args.mode,
				currentBuild: args.slotIndex === "current",
				slot: args.slotIndex === "current" ? loadedSlot : args.slotIndex,
				isPublic: args.isPublic,
				expiration: args.expiration,
				whitelist,
				blacklist,
				listsChecked: accounts !== undefined,
				contentHash: Kafka.truncate(code.contentHash, 128),
				blockCount: code.blockCount,
			});
		});
	}

	export function imported(player: Player, report: ImportReport) {
		Kafka.publish("game.save_import", {
			...report,
			userId: player.UserId,
			reason: report.reason === undefined ? undefined : Kafka.truncate(report.reason, 1000),
		});
	}
}
