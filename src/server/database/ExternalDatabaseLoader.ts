import { Sha256 } from "@rbxts/crypto";
import { ConfigService, HttpService, RunService } from "@rbxts/services";
import { JSON } from "engine/shared/fixes/Json";
import { ExternalDatabase } from "server/database/ExternalDatabase";
import { studioConfig } from "server/StudioConfig";
import { BlocksSerializer, Filter } from "shared/building/BlocksSerializer";
import Base85 from "shared/utils/Base85";
import Cryptography from "shared/utils/rbx-cryptography";
import type { ExportError, ExportRead, SlotDatabase } from "server/database/SlotDatabase";
import type { PastedText } from "server/kafka/SaveShareEvents";
import type { LatestSerializedBlock, LatestSerializedBlocks } from "shared/building/BlocksSerializer";
import type { BuildingPlot } from "shared/building/BuildingPlot";

const EncodingService = game.GetService("EncodingService");

type NumericString = `${number}`;

// A UNIQUE ID for this game, it needs to NOT CHANGE, EVER!!!
// best to use `{github_username}/oe`
const UNIQUE_GAME_ID = "ftrookie/oe";

/**
 * Games whose codes are accepted: the database url a reference code is read from (this game's own codes are read from
 * all its databases instead), and the game's Ed25519 public key (hex).
 * Without a key, it is fetched from `${url}/saveexport_publickey`.
 * `behaviourVersion` is the last save version whose block behaviour that game still has: its saves are upgraded as if
 * saved there, so the later versions mark their blocks to keep the older behaviour.
 */
const TRUSTED_GAMES: Record<
	string,
	{ readonly url: string; readonly publicKey?: string; readonly behaviourVersion?: number }
> = {
	"ftrookie/oe": { url: "https://ftrookie.com/overengineered" },
	"no2/noe": {
		url: "https://api.space-cee.com/overengineered",
		publicKey: "53c18cf35bc9fc5c7bb432e8441a499df8da26ffb7f5f1e40df11c86305f90b6",
		behaviourVersion: 37,
	},
};

// Skips the checksum, signature, and expiration checks when loading a save (for testing)
// only applies in studio
const skipChecks = false;

// Force the game to fetch the Ed25519 public key from the server instead of deriving it locally.
// This lets the server owner revoke/rotate the key without updating clients; useful if
// the private key is compromised or you want to invalidate all existing exports.
const forcePublicFetch = false;

// The max number of people allowed in the whitelist/blacklist (separately)
// should be the same as in `ExportSlotPopup.ts`
const MAX_LISTALLOW = 100;

/** Distinct characters listed at most; the topic schema in oe-bun-kafka-client allows 200 bytes */
const MAX_ILLEGAL_LISTED = 50;

function canonicalize(val: unknown): string {
	if (val === undefined) return "n";
	if (typeIs(val, "boolean")) return val ? "t" : "f";
	if (typeIs(val, "number")) return `d${tostring(val)}`;
	if (typeIs(val, "string")) return `s${val.size()}:${val}`;
	if (typeIs(val, "Vector3")) return `v${val.X},${val.Y},${val.Z}`;
	if (typeIs(val, "Color3")) return `c${val.R},${val.G},${val.B}`;
	if (typeIs(val, "CFrame")) return `f${[...val.GetComponents()].join(",")}`;
	if (typeIs(val, "table")) {
		const pairsList: string[] = [];
		for (const [k, v] of pairs(val)) pairsList.push(`${canonicalize(k)}=${canonicalize(v)}`);
		return `{${pairsList.sort().join(",")}}`;
	}
	return `${typeOf(val)}:${tostring(val)}`;
}

// Hash an object deterministically
function generateSignature(payload: object): string {
	return Sha256(canonicalize(payload));
}

type StaticVersions = "v1" | "v2";
const allowedStaticVersions = ["v1", "v2"]; // used for version validation
const latestStaticVersion: StaticVersions = "v2";

type SaveReferenceBody = {
	mode: "reference";
	contentHash: string; // hash of the blocks, incase it changes (which is invalid)
	slotIndex: number;
	lastSaved: number; // (UnixTimestampMillis)
};
type SaveStaticBody = {
	mode: "static";
	contentHash: string;
	blocks: string; // static block save (compressed)
	version: StaticVersions; // version of save compression (for better compression)
};
type SaveBody = SaveReferenceBody | SaveStaticBody;
type GeneralSaveConfirmationPayload = {
	signature: string; // hash of the payload signed with a key from the original server
	keyVersion: "v1"; // key version (for future migration)
	payload: {
		creatorId: string; // the original creator id (to get save from)
		originGameId: string; // id of the original game (eg `ftrookie/oe`)

		whitelist: string[]; // list of allowed player id's
		blacklist: string[]; // list of not allowed player id's
		isPublic: boolean; // if anyone except those on the blacklist can load
		expiration: NumericString | "NEVER"; // unix time when the payload expires

		checksum: number; // quick checksum
		body: SaveBody;
	};
};

// Values in Base64
type PublicKey = string;
type PrivateKey = string;

let exportPriToken: string | undefined;
let exportPriTokenResolved = false;
const getGamePrivateKey = (): string | undefined => {
	if (exportPriTokenResolved) return exportPriToken;

	// IsStudio, not PlaceId === 0: Studio on a PUBLISHED place has a real PlaceId and no ConfigService TOKEN.
	if (RunService.IsStudio()) {
		const token = studioConfig.get().privatesavetoken;
		exportPriToken = token === "" ? undefined : token;
		exportPriTokenResolved = true;
		if (exportPriToken === undefined) warn("StudioConfig private key not found");
		return exportPriToken;
	}

	let token: string | undefined;
	try {
		token = ConfigService.GetConfigAsync().GetValue("PRIVATESAVETOKEN") as string | undefined;
	} catch (err) {
		error(`Could not read the write token: ${err}`);
	}

	// set only after the yield, so a second caller during it reads the config too rather than an unset key
	exportPriToken = token === "" ? undefined : token; // "" is truthy in Luau
	exportPriTokenResolved = true;
	return exportPriToken;
};

let exportPubToken: string | undefined;
let exportPubTokenResolved = false;
const getGamePublicKey = (): string | undefined => {
	if (exportPubTokenResolved) return exportPubToken;

	const privateKey = getGamePrivateKey();
	exportPubTokenResolved = true;
	if (privateKey?.size() !== 64) return undefined;

	// Public key derived from private key
	const privateKeyBuf = Cryptography.Utilities.Conversions.FromHex(privateKey);
	const publicKeyBuf = Cryptography.Verification.EdDSA.PublicKey(privateKeyBuf);
	exportPubToken = Cryptography.Utilities.Conversions.ToHex(publicKeyBuf);
	return exportPubToken;
};

const getSignableString = (payload: GeneralSaveConfirmationPayload["payload"]) => {
	const sortedAllow = [...payload.whitelist].sort().join(",");
	const sortedDeny = [...payload.blacklist].sort().join(",");

	const body = payload.body;
	let bodyStr = `${body.contentHash}|${body.mode}|`;
	if (body.mode === "reference") {
		bodyStr += `${body.slotIndex}|${body.lastSaved}`;
	} else {
		bodyStr += `${body.version}|${Sha256(body.blocks)}`; // sha256 to compress it (for big builds)
	}

	return (
		`${payload.creatorId}|${payload.originGameId}|${sortedAllow}|${sortedDeny}|${payload.isPublic === true ? "t" : "f"}|${payload.expiration}` +
		`||${bodyStr}`
	);
};

type ExpirationDurations = "5m" | "1h" | "1d" | "7d" | "30d" | "forever";
const getExpirationDate = (option: ExpirationDurations) => {
	const hourInSeconds = 3600;
	const dayInSeconds = hourInSeconds * 24;
	const now = DateTime.now().UnixTimestamp;
	switch (option) {
		case "5m":
			return tostring(now + 60 * 5) as NumericString;
		case "1h":
			return tostring(now + hourInSeconds) as NumericString;
		case "1d":
			return tostring(now + dayInSeconds) as NumericString;
		case "7d":
			return tostring(now + dayInSeconds * 7) as NumericString;
		case "30d":
			return tostring(now + dayInSeconds * 30) as NumericString;
		case "forever":
			return "NEVER";
	}
};

const dateIsExpired = (date: string) => {
	if (date === "NEVER") return false;

	const expiration = tonumber(date);
	if (!expiration) return true;

	const now = DateTime.now().UnixTimestamp;
	return expiration < now;
};

// Returns the compressed block string and its version
// the `version` return is the version for decompression, `blocks` is the actual data
const compressBlocks = (
	compressV: string,
	blocks: LatestSerializedBlocks,
): { blocks: string; version: StaticVersions } => {
	if (compressV === "v1") {
		// V1 is just raw
		return { blocks: JSON.serialize(BlocksSerializer.objectToJson(blocks)), version: "v1" };
	}

	// If there are <50 blocks there is some chance it is more compact
	const compressedV1 = blocks.blocks.size() < 50 ? compressBlocks("v1", blocks) : undefined;

	if (compressV === "v2") {
		// V2 is compressed
		const raw = JSON.serialize(BlocksSerializer.objectToJson(blocks));
		const buff = buffer.fromstring(raw);
		// Level 1 on purpose. On 37 random large saves (300 KB to 2.3 MB of JSON) the median size against level 1 was 98%
		// at 9, 97% at 15 and 92% at 19, at 6x, 18x and 170x the time (19 took ~340 ms per MB, blocking the server)
		const compressed = EncodingService.CompressBuffer(buff, Enum.CompressionAlgorithm.Zstd, 1);
		const base85 = Base85.Encode(compressed);

		// If V1 is smaller use that instead
		// sometimes zstd is bigger
		if (compressedV1) {
			if (compressedV1.blocks.size() < base85.size()) return compressedV1;
			$log(`Saved ${(compressedV1.blocks.size() / base85.size()) * 100}% in compression`);
		}

		return {
			blocks: base85,
			version: "v2",
		};
	}

	$warn(`Invalid compression mode: ${compressV}`);
	return { blocks: JSON.serialize([]), version: "v1" };
};
const uncompressBlocks = (compressV: StaticVersions, data: string): LatestSerializedBlocks => {
	if (compressV === "v1") {
		const jsonData = JSON.deserialize<BlocksSerializer.JsonSerializedBlocks>(data);
		return BlocksSerializer.jsonToObject(jsonData);
	} else if (compressV === "v2") {
		const buff = Base85.Decode(data);
		const uncompressed = EncodingService.DecompressBuffer(buff, Enum.CompressionAlgorithm.Zstd);
		const raw = buffer.tostring(uncompressed);
		const jsonData = JSON.deserialize<BlocksSerializer.JsonSerializedBlocks>(raw);
		return BlocksSerializer.jsonToObject(jsonData);
	}

	$warn(`Invalid compress mode: ${compressV}`);
	return { version: 0, blocks: [] };
};

const producePayload = (
	owner: Player,
	whitelist: string[],
	blacklist: string[],
	expiration: ExpirationDurations,
	isPublic: boolean,
	body: SaveBody,
	privateKey: PrivateKey,
): GeneralSaveConfirmationPayload => {
	const payload = {
		creatorId: tostring(owner.UserId),
		originGameId: UNIQUE_GAME_ID,

		whitelist,
		blacklist,
		isPublic,
		expiration: getExpirationDate(expiration),

		checksum: 0, // placeholder value
		body,
	} satisfies GeneralSaveConfirmationPayload["payload"];

	// (note the checksum is not included so this is fine)
	const datastring = getSignableString(payload);
	payload.checksum = Cryptography.Checksums.CRC32(buffer.fromstring(datastring)) as number;

	const finalString = `${datastring}|${payload.checksum}`;

	const messageBuf = buffer.fromstring(finalString);
	const privateKeyBuf = Cryptography.Utilities.Conversions.FromHex(privateKey);
	const publicKeyBuf = Cryptography.Verification.EdDSA.PublicKey(privateKeyBuf);

	const signatureBuf = Cryptography.Verification.EdDSA.Sign(messageBuf, privateKeyBuf, publicKeyBuf);

	const result = {
		signature: buffer.tostring(Cryptography.Utilities.Base64.Encode(signatureBuf)),
		payload,
		keyVersion: "v1",
	} satisfies GeneralSaveConfirmationPayload;
	return result;
};

// Returns:
// Success: boolean, Payload: SaveConfirmationPayload["payload"], Reason?: string
// if success is false do not use the payload!!
const confirmPayload = (
	data: GeneralSaveConfirmationPayload,
	publicKey: PublicKey,
): { success: true; payload: GeneralSaveConfirmationPayload["payload"] } | { success: false; error: string } => {
	if (data.keyVersion !== "v1") {
		warn("This save version is not supported.");
		return { success: false, error: "Unsupported save version." };
	}

	const dataString = getSignableString(data.payload);

	if (data.payload.checksum !== Cryptography.Checksums.CRC32(buffer.fromstring(dataString))) {
		// skipcheck is only allowed in Studio for testing
		if (RunService.IsStudio() && skipChecks) {
			warn("Checksum mismatch skipped (Studio only)");
			return { success: true, payload: data.payload };
		}
		return { success: false, error: "Invalid checksum." };
	}

	if (dateIsExpired(data.payload.expiration)) {
		// skipcheck is only allowed in Studio for testing
		if (RunService.IsStudio() && skipChecks) {
			warn("Save expiration skipped (Studio only)");
			return { success: true, payload: data.payload };
		}
		return { success: false, error: "This code has expired. Ask its maker for a new one." };
	}

	const finalString = `${dataString}|${data.payload.checksum}`;

	const messageBuf = buffer.fromstring(finalString);
	const publicKeyBuf = Cryptography.Utilities.Conversions.FromHex(publicKey);

	// a damaged signature is not valid Base64 or not 64 bytes, and the decoder and verifier throw on it
	const [verified, isValid] = pcall(() => {
		const signatureBuf = Cryptography.Utilities.Base64.Decode(buffer.fromstring(data.signature));
		return Cryptography.Verification.EdDSA.Verify(messageBuf, publicKeyBuf, signatureBuf);
	});
	if (!verified || isValid !== true) {
		// skipcheck is only allowed in Studio for testing
		if (RunService.IsStudio() && skipChecks) {
			warn("Signature mismatch skipped (Studio only)");
			return { success: true, payload: data.payload };
		}
		return { success: false, error: "Invalid signature." };
	}

	return { success: true, payload: data.payload };
};

/** Database urls that answered at server start that they serve a save as stored, Zstd included, when asked with ?zstd=true */
const zstdReaders = new Set<string>();
// until a url answers, or if it never does, its saves are read without ?zstd=true: a backend that offers zstdReads
// then inflates them to JSON, and one from before it serves them as stored, which parseSave reads either way
const checkCapabilities = () => {
	for (const [, { url }] of pairs(TRUSTED_GAMES)) {
		task.spawn(() => {
			const [ok, response] = pcall(() => HttpService.RequestAsync({ Url: `${url}/capabilities`, Method: "GET" }));
			if (!ok || response.StatusCode !== 200) return;

			try {
				if (JSON.deserialize<{ zstdReads?: unknown }>(response.Body)?.zstdReads === true) zstdReaders.add(url);
			} catch {
				return;
			}
		});
	}
};

function fetchPage(baseURL: string, userId: number, slotIndex: number, page: number) {
	const query = zstdReaders.has(baseURL) ? "?zstd=true" : "";
	const [ok, response] = pcall(() =>
		HttpService.RequestAsync({
			Url: `${baseURL}/save/${userId}/${slotIndex}/${page}${query}`,
			Method: "GET",
		}),
	);
	if (!ok || response.StatusCode !== 200) return undefined;
	return response;
}

type ErrType = "HTTP" | "OUT_OF_INDEX" | "NOT_FOUND" | "INCORRECT_TOKEN";
const readPageError = (body: string): string | undefined => {
	try {
		return JSON.deserialize<{ error?: string; err_type?: ErrType }>(body)?.error;
	} catch {
		return undefined;
	}
};

const saveMaxPages = 512; // defined by `Transfer.maxPages` in `ExternalDatabase.ts`
function getSave(baseUrl: string, userId: number, slotIndex: number) {
	const first = fetchPage(baseUrl, userId, slotIndex, 0);
	if (!first) return undefined;
	let body = first.Body;

	for (let page = 1; page < saveMaxPages; page++) {
		const response = fetchPage(baseUrl, userId, slotIndex, page);
		if (!response) break;
		// Break on any structured error
		if (readPageError(response.Body) !== undefined) break;
		body += response.Body;
	}

	// as stored, not upgraded: the export hashed it this way, and the caller upgrades it after comparing
	return ExternalDatabase.parseSave(body)?.blocks;
}

@injectable
export class DatabaseLoader {
	constructor(
		@inject readonly slots: SlotDatabase,
		@inject readonly blockList: BlockList,
	) {
		checkCapabilities();
	}

	encodePacket(
		blocks: BuildingPlot,
		owner: Player,
		args: PlayerExportSlotRequest,
	):
		| { success: true; packetString: string; contentHash: string; blockCount: number }
		| { success: false; error: ExportError | string } {
		// Validate creatorId matches the owner
		if (args.creatorId !== tostring(owner.UserId)) {
			return { success: false, error: "Creator ID mismatch" };
		}

		// Public exports must be static mode
		if (args.isPublic && args.mode === "reference") {
			return { success: false, error: "Public exports must use static mode" };
		}

		let blocksData: ExportRead;
		if (args.slotIndex === "current") {
			// Read data directly from the build
			const blockData = BlocksSerializer.serializeForSave(blocks, this.blockList);
			blocksData = { ok: true, value: blockData };
		} else {
			// Ignore local if mode is static, as it doesn't need the database (still needs the signature though)
			blocksData = this.slots.exportableBlocks(owner.UserId, args.slotIndex, args.mode === "static");
			if (!blocksData.ok) return { success: false, error: blocksData.error };
		}

		const blockData = blocksData.value;
		if (!blockData || blockData.blocks.size() === 0) {
			warn("BlockData does not contain any blocks");
			return { success: false, error: "Empty" };
		}
		const contentHash = generateSignature(blockData.blocks);
		let body: SaveBody;
		if (args.mode === "reference" && args.slotIndex !== "current") {
			body = {
				mode: "reference",
				slotIndex: args.slotIndex,
				contentHash,
				lastSaved: blockData.savedAt ?? 1,
			} satisfies SaveReferenceBody;
		} else {
			// Catches invalid modes, needed here as `else` is required for ts
			if (args.mode !== "static") return { success: false, error: `Invalid mode ${args.mode}` };

			body = {
				mode: "static",
				contentHash,
				...compressBlocks(latestStaticVersion, blockData),
			} satisfies SaveStaticBody;
		}
		const privateKey = getGamePrivateKey();
		// make sure private key is valid
		if (!privateKey) return { success: false, error: "Failed to get private key" };
		if (privateKey.size() !== 64) return { success: false, error: "Invalid private key, inform the owner" };
		const payload = producePayload(
			owner,
			args.whitelist,
			args.blacklist,
			args.expiration,
			args.isPublic,
			body as SaveBody,
			privateKey,
		) as GeneralSaveConfirmationPayload;

		// Make sure the packet is actually valid (it should be)
		const checkResp = DatabaseLoader.checkPacket(payload);
		if (!checkResp.success) {
			warn("Failed to confirm valitity of packet:", checkResp.error);
			return { success: false, error: "Failed to confirm: " + checkResp.error };
		}

		return {
			success: true,
			packetString: DatabaseLoader.packet2string(payload),
			contentHash,
			blockCount: blockData.blocks.size(),
		};
	}

	static checkPacket(
		packet: GeneralSaveConfirmationPayload,
	): { success: true; payload: GeneralSaveConfirmationPayload["payload"] } | { success: false; error: string } {
		// Get the PublicKey from the database using the provided GameId
		if (!(packet.payload.originGameId in TRUSTED_GAMES)) {
			return { success: false, error: "Invalid game id" };
		}

		let publicKey: PublicKey;
		const trusted = TRUSTED_GAMES[packet.payload.originGameId];
		const localPublicKey = getGamePublicKey(); // derived from private key
		if (packet.payload.originGameId === UNIQUE_GAME_ID && !forcePublicFetch && localPublicKey) {
			publicKey = localPublicKey as PublicKey;
		} else if (trusted.publicKey !== undefined) {
			publicKey = trusted.publicKey;
		} else {
			// Fetch key from server
			const url = trusted.url;
			$debug("Getting public key from:", `${url}/saveexport_publickey`);
			const [ok, result] = pcall(() =>
				HttpService.RequestAsync({ Method: "GET", Url: `${url}/saveexport_publickey` }),
			);
			if (!ok) {
				$warn(`Failed to fetch public key:`, result);
				return { success: false, error: tostring(result) };
			}
			const response = result as RequestAsyncResponse;
			if (!response.Success) {
				$warn(
					`Error getting host's public key;\nStatus: ${response.StatusCode} Message: "${response.StatusMessage}"`,
				);
				return { success: false, error: response.StatusMessage };
			}
			try {
				publicKey = (HttpService.JSONDecode(response.Body) as { key: PublicKey })?.key;
				if (!publicKey) {
					$warn(`While getting publicKey response is invalid: "${response.Body}"`);
					return { success: false, error: "Invalid PublicKey" };
				}
			} catch (err) {
				$warn(`Failed to get public key: ${err}`);
				return { success: false, error: tostring(err) };
			}
		}

		// every item should be a number as a string (`${number}`)
		const isIdList = (list: string[]) =>
			typeIs(list, "table") && list.every((id) => typeIs(id, "string") && id.match("^%d+$")[0] !== undefined);

		const p = packet.payload;
		const b = p.body;

		if (!["reference", "static"].includes(b.mode)) {
			return { success: false, error: "Invalid mode" };
		}
		if (!typeIs(b.contentHash, "string")) return { success: false, error: "Invalid body" };
		if (b.mode === "reference") {
			if (!typeIs(b.slotIndex, "number") || !typeIs(b.lastSaved, "number"))
				return { success: false, error: "Invalid Body" };
		} else if (!typeIs(b.blocks, "string") || !allowedStaticVersions.includes(b.version)) {
			return { success: false, error: "Invalid Body" };
		}

		// Confirm args are of correct type
		if (
			!typeIs(p.creatorId, "string") ||
			!isIdList(p.whitelist) ||
			!isIdList(p.blacklist) ||
			!typeIs(p.isPublic, "boolean") ||
			!typeIs(p.checksum, "number")
		)
			return { success: false, error: "Invalid args" };

		// Validate expiration format
		if (!((typeIs(p.expiration, "string") && tonumber(p.expiration) !== undefined) || p.expiration === "NEVER")) {
			return { success: false, error: `Invalid expiration value: "${p.expiration}"` };
		}

		// Check max users per whitelist/blacklist
		if (p.whitelist.size() > MAX_LISTALLOW) {
			return { success: false, error: "Contains more users than allowed for whitelist" };
		}
		if (p.blacklist.size() > MAX_LISTALLOW) {
			return { success: false, error: "Contains more users than allowed for blacklist" };
		}

		const confirmResult = confirmPayload(packet, publicKey);
		if (!confirmResult.success) return { success: false, error: confirmResult.error };

		return { success: true, payload: confirmResult.payload };
	}
	static isExpired(packet: GeneralSaveConfirmationPayload): boolean {
		return dateIsExpired(packet.payload.expiration);
	}
	static packetCheckAccess(
		player: Player,
		payload: GeneralSaveConfirmationPayload["payload"],
	): { success: true } | { success: false; reason: string } {
		const userid = tostring(player.UserId);
		// Deny if player blacklisted
		if (payload.blacklist.contains(userid)) return { success: false, reason: "Player is blacklisted" };
		// If packet is not public, check whitelist
		if (!payload.isPublic) {
			if (!(payload.whitelist.contains(userid) || payload.creatorId === userid))
				return {
					success: false,
					reason: "This code is private and you aren't on its whitelist. Ask its maker to add you or to turn on Public Export.",
				};
		}
		return { success: true };
	}

	// Blocks are not verified, might be invalid!
	getBlocksForPacket(
		payload: GeneralSaveConfirmationPayload["payload"],
	): ({ success: true } & Pick<LatestSerializedBlocks, "blocks" | "groupOrder">) | { success: false; error: string } {
		const behaviourVersion = TRUSTED_GAMES[payload.originGameId]?.behaviourVersion;
		const cleanBlocks = (blockData: LatestSerializedBlocks) => {
			if (behaviourVersion !== undefined && blockData.version > behaviourVersion) {
				blockData = { ...blockData, version: behaviourVersion } as LatestSerializedBlocks;
			}
			blockData = BlocksSerializer.upgradeSave(blockData, this.blockList) as LatestSerializedBlocks;
			Filter.cleanup(
				blockData.blocks.mapToMap((b) =>
					$tuple((b as LatestSerializedBlock).uuid, b as Writable<LatestSerializedBlock>),
				),
			);
			return blockData;
		};

		if (payload.body.mode === "reference") {
			const ownerId = tonumber(payload.creatorId);
			if (!ownerId) return { success: false, error: "Invalid creatorId" };
			const databaseUrl = TRUSTED_GAMES[payload.originGameId]?.url;
			if (databaseUrl === undefined) {
				warn("Invalid gameId");
				return { success: false, error: `GameID "${payload.originGameId}" is not allowed` };
			}
			let blockData: LatestSerializedBlocks | undefined;
			if (payload.originGameId === UNIQUE_GAME_ID) {
				// from every database: one that was down holds older copies
				const read = ExternalDatabase.GetSave([ownerId, payload.body.slotIndex]);
				blockData = read.ok ? read.value?.blocks : undefined;
			} else {
				blockData = getSave(databaseUrl, ownerId, payload.body.slotIndex);
			}
			if (!blockData) {
				warn("Failed to get data");
				return { success: false, error: "Failed to get data" };
			}

			if (blockData.version === undefined) return { success: false, error: "Corrupted slot data" };
			if (blockData.version > BlocksSerializer.latestVersion)
				return { success: false, error: "Unknown save version" };

			// Re-validate contentHash against fetched data to prevent tampering
			const fetchedContentHash = generateSignature(blockData.blocks);
			if (fetchedContentHash !== payload.body.contentHash) {
				if (RunService.IsStudio() && skipChecks) {
					warn(`Content hash mismatch for reference slot ${payload.body.slotIndex} skipped (Studio only)`);
					// (continue with normal load)
				} else {
					warn(`Content hash mismatch for reference slot ${payload.body.slotIndex}`);
					return { success: false, error: "Slot data has been modified since export" };
				}
			}

			blockData = cleanBlocks(blockData);

			$debug(`Loading slot ${payload.body.slotIndex} using savev${blockData.version}`);

			return { success: true, blocks: blockData.blocks, groupOrder: blockData.groupOrder };
		} else {
			// Static
			let blockData = uncompressBlocks(payload.body.version, payload.body.blocks);
			if (blockData.version === undefined) return { success: false, error: "Corrupted slot data" };
			// cleanBlocks lowers the version of a game with a behaviourVersion
			if (behaviourVersion === undefined && blockData.version > BlocksSerializer.latestVersion)
				return { success: false, error: "Unknown save version" };

			blockData = cleanBlocks(blockData);
			return { success: true, blocks: blockData.blocks, groupOrder: blockData.groupOrder };
		}
	}

	// This uses base64 to be accessable and easy to read

	static packet2string(packet: GeneralSaveConfirmationPayload): string {
		return buffer.tostring(Cryptography.Utilities.Base64.Encode(buffer.fromstring(JSON.serialize(packet))));
	}
	/** What was pasted without the characters no code holds, like line breaks or Discord's ```, and which those were */
	static cleanCode(text: string): { readonly code: string; readonly pasted: PastedText } {
		const [code] = text.gsub("[^%w+/=]+", "");

		const illegal: string[] = [];
		let [rest] = text.gsub("[%w+/=]+", "");
		while (rest !== "" && illegal.size() < MAX_ILLEGAL_LISTED) {
			const char = (rest.match(`^${utf8.charpattern}`)[0] as string | undefined) ?? rest.sub(1, 1);
			// the report is sent as JSON, which takes no invalid UTF-8
			const valid = typeIs(utf8.len(char)[0], "number");
			illegal.push(valid ? char : string.format("\\x%02X", char.byte()[0]));

			[rest] = rest.gsub(char.size() === 1 ? `%${char}` : char, "");
		}

		return {
			code,
			pasted: {
				textLength: text.size(),
				// every code starts with the Base64 of `{"`; a long text without it can be a later piece of one
				codeLike: code.sub(1, 3) === "eyJ" || code.size() > 200,
				// sorted, so a message typed in another alphabet cannot be read back from it
				illegal: illegal.isEmpty() ? undefined : illegal.sort().join(""),
				illegalCount: text.size() - code.size(),
			},
		};
	}

	/** The strings `text` may hold a code as, likeliest first: words copied along with a code are letters of Base64 too */
	private static codesIn(text: string): readonly string[] {
		const { code } = DatabaseLoader.cleanCode(text);
		const codes = [code];

		const start = code.find("eyJ", 1, true)[0];
		if (start !== undefined && start > 1) codes.push(code.sub(start));

		let longest = "";
		for (const [run] of text.gmatch("eyJ[%w+/]*")) {
			if (typeIs(run, "string") && run.size() > longest.size()) longest = run;
		}
		// the same text again would only fail again, at up to a megabyte each
		if (longest !== "" && !codes.includes(longest)) codes.push(longest);

		return codes;
	}

	static string2packet(text: string): { success: true; data: GeneralSaveConfirmationPayload } | { success: false } {
		for (const code of DatabaseLoader.codesIn(text)) {
			// the = at the end carry no data and can be left out of a selection, but the decoder needs the exact number
			const [digits] = code.gsub("=+$", "");
			const padded = digits + "=".rep(-digits.size() % 4);

			// a code missing part of itself is no longer valid Base64 or JSON, and both decoders throw rather than fail
			const [ok, result] = pcall(() =>
				JSON.deserialize<GeneralSaveConfirmationPayload>(
					buffer.tostring(Cryptography.Utilities.Base64.Decode(buffer.fromstring(padded))),
				),
			);
			if (ok && result && result.payload && result.signature) return { success: true, data: result };
		}

		return { success: false };
	}
}
