import { Players, RunService, TextChatService } from "@rbxts/services";
import {
	C2S2CRemoteFunction,
	C2SRemoteEvent,
	PERemoteEventMiddlewares,
	S2C2SRemoteFunction,
	S2CRemoteEvent,
} from "engine/shared/event/PERemoteEvent";
import { ArgsSignal } from "engine/shared/event/Signal";
import { Instances } from "engine/shared/fixes/Instances";
import { t } from "engine/shared/t";
import { MalformedRemote } from "shared/remotes/MalformedRemote";
import type { ClientBlockDamage, WeaponHit } from "engine/shared/BlockDamageController";
import type { GameMaterialId } from "engine/shared/data/Materials";
import type { BaseAchievementStats } from "server/Achievement";
import type { MigrationResponse } from "server/database/ExternalDatabase";
import type { PlayerBlockLimits } from "server/database/PlayerDatabase";
import type { AchievementData } from "shared/AchievementData";
import type { BlastCone } from "shared/BlastImpulse";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { PublicEffectKey } from "shared/blocks/PublicEffects";
import type { SpawnPosition, SpawnSpot } from "shared/SpawnPositions";

declare global {
	type BuildResponse = Response<{ readonly model: BlockModel }>;
	/** Uuids, as streaming sends the blocks later than the reply, and an instance not there yet arrives as nil */
	type MultiBuildResponse = Response<{ readonly uuids: readonly BlockUuid[] }>;

	/** Wire connect/disconnect reply — carries the server-computed config so the owner client can cache it. */
	type LogicWireResponse = Response<{ readonly config: PlacedBlockConfig }>;

	type PlaceBlockRequest = MakePartial<BlockDataBase, "uuid" | "config"> & {
		readonly location: CFrame;
	};
	type PlaceBlocksRequest = {
		readonly plot: PlotModel;
		readonly blocks: readonly PlaceBlockRequest[];
	};
	type DeleteBlocksRequest = {
		readonly plot: PlotModel;
		readonly blocks: readonly BlockModel[] | "all";
	};
	type EditBlockRequest = {
		readonly instance: BlockModel;
		readonly position: CFrame | undefined;
		readonly scale: Vector3 | undefined;
	};
	type EditBlocksRequest = {
		readonly plot: PlotModel;
		readonly blocks: readonly EditBlockRequest[];
	};

	type LogicConnectRequest = {
		readonly plot: PlotModel;
		readonly outputBlock: BlockModel;
		readonly outputConnection: BlockConnectionName;
		readonly inputBlock: BlockModel;
		readonly inputConnection: BlockConnectionName;
	};
	type LogicDisconnectRequest = {
		readonly plot: PlotModel;
		readonly inputBlock: BlockModel;
		readonly inputConnection: BlockConnectionName;
	};

	type PaintBlocksRequest = {
		readonly plot: PlotModel;
		readonly blocks: readonly BlockModel[] | "all";
		readonly color?: Color4;
		readonly material?: GameMaterialId;
	};
	type NormalizeRootpartsRequest = {
		readonly parts: BasePart[];
	};
	type BlastRequest = {
		readonly epicenter: Vector3;
		readonly radius: number;
		readonly pressure: number;
		readonly cone?: BlastCone;
	};
	type EnvironmentBlacklistRequest = {
		readonly isBanned: boolean;
		readonly plot: BasePart;
	};
	type ConfigUpdateRequest = {
		readonly plot: PlotModel;
		readonly configs: readonly {
			readonly block: BlockModel;
			readonly scfg: string;
		}[];
	};
	type CustomDataUpdateRequest = {
		readonly plot: PlotModel;
		readonly datas: readonly {
			readonly block: BlockModel;
			readonly sdata: string;
		}[];
	};
	type ConfigResetRequest = {
		readonly plot: PlotModel;
		readonly blocks: readonly BlockModel[];
	};
	type WeldRequest = {
		readonly plot: PlotModel;
		readonly datas: readonly {
			readonly thisUuid: BlockUuid;
			readonly thisPart: readonly string[];
			readonly otherUuid: BlockUuid;
			readonly otherPart: readonly string[];
			readonly welded: boolean;
		}[];
	};
	type RecollideRequest = {
		readonly plot: PlotModel;
		readonly datas: readonly {
			readonly uuid: BlockUuid;
			readonly enabled: boolean;
		}[];
	};
	type RegroupRequest = {
		readonly plot: PlotModel;
		readonly datas: readonly {
			readonly uuid: BlockUuid;
			readonly group: string | undefined;
		}[];
		/** The groups' new order, where it changes too */
		readonly order?: readonly string[];
	};

	type PlayerUpdateSettingsRequest = PartialThrough<PlayerConfig>;
	type PlayerUpdateDataRequest = {
		readonly key: keyof OePlayerData;
		readonly value: OePlayerData[keyof OePlayerData];
	};
	type PlayerSaveSlotRequest = {
		readonly index: number;
		readonly order?: number | undefined;
		readonly name?: string;
		readonly color?: SerializedColor;
		readonly touchControls?: TouchControlInfo;
		readonly locked?: boolean;
		readonly save: boolean;
		readonly external?: boolean;
	};
	type PlayerDeleteSlotRequest = {
		readonly index: number;
	};
	type PlayerLoadSlotRequest = {
		readonly index: number;
	};
	type PlayerExportSlotRequest = {
		/** `number` stores a static code on the server and answers with the short number it is found by */
		readonly mode: "number" | "reference" | "static";

		readonly creatorId: string;
		readonly slotIndex: number | "current";

		readonly whitelist: string[];
		readonly blacklist: string[];
		readonly isPublic: boolean;
		readonly expiration: "5m" | "1h" | "1d" | "7d" | "30d" | "forever";
	};
	type PlayerImportSlotRequest = {
		readonly payloadString: string;
	};
	type PlayerImportSlotValidateRequest = {
		readonly payloadString: string;
	};
	type PlayerImportSlotValidateResponse = Response<{
		readonly reqId: string;
		readonly issues: {
			/** Counts by id of the blocks the importer may not place: unknown, hidden or locked */
			readonly invalidBlocks: Record<string, number>;
			/** Why, by id, for the locked ones */
			readonly lockedBlocks: Record<string, string>;
			readonly wouldOverwrite: boolean;
		};
	}>;
	type PlayerImportSlotExecuteRequest = {
		readonly reqId: string;
		readonly options: {
			readonly skipInvalidBlocks: boolean;
		};
	};
	type WarnErrorResponse = ErrorResponse & { readonly errorLevel?: "warn" }; // Allows it to return `success: false`, without causing an error (e.g., if the user cancelled)
	type PlayerImportSlotExecuteResponse =
		| WarnErrorResponse
		| SuccessResponse<{
				readonly configs: { readonly [k: string]: PlacedBlockConfig };
				readonly wasShifted: boolean;
				/** The blocks past what can be placed, which were left out: how many, by the reason */
				readonly leftOut: Record<string, number>;
		  }>;
	type PlayerLoadSlotFromHistoryRequest = {
		readonly databaseId: string;
		readonly historyId: string;
	};
	type PlayerLoadAdminSlotRequest = PlayerLoadSlotRequest & {
		readonly userid: number;
	};
}

export interface PlayerInitResponse {
	readonly remotes: Instance;
	readonly data: {
		readonly settings: Partial<PlayerConfig> | undefined;
		readonly slots: readonly SlotMeta[] | undefined;
		readonly data: OePlayerData | undefined;
		readonly blocks: PlayerBlockLimits | undefined;
		readonly achievements: { readonly [k in string]: AchievementData } | undefined;
	};
}

export type AnnouncementDisplay = "chat" | "popup" | "both";
export type AnnouncementPayload = {
	readonly text: string;
	readonly display: AnnouncementDisplay;
	readonly originJobId?: string;
	readonly ttl?: number; // how many seconds a message is displayed for
};

/** public, a private server a player owns, or a reserved server */
export type ServerKind = "public" | "private" | "reserved";

export type ServerRosterEntry = {
	readonly jobId: string;
	/** absent from a server older than the field */
	readonly kind?: ServerKind;
	readonly secondsAgo: number;
	readonly players: number;
	/** IATA code of the airport nearest the server's datacenter; empty when unknown */
	readonly region: string;
	/** the median ping of the players on it; absent with nobody on it, or from a server older than the field */
	readonly pingMs?: number;
	/** its physics ran well under its usual rate over the last minute */
	readonly highLoad: boolean;
	/** who is on it, as many as fit in its announcement; absent from a server older than the field */
	readonly names?: readonly string[];
};

/** The admin panel's commands and the shape of their arguments, checked on the server before a handler runs */
export const AdminCommandArgs = {
	dataFor: t.number,
	updateMeta: t.interface({ plrID: t.number }),
	migrate: t.interface({ from: t.number, to: t.number }),
	/** Delete player metadata */
	wipeData: t.number,
	unlockSlot: t.interface({ plrID: t.number, index: t.number }),
	kick: t.interface({ plrID: t.number, displayReason: t.string, privateReason: t.string }),
	ban: t.interface({
		plrID: t.number,
		/** Seconds, -1 permanent */
		duration: t.number,
		displayReason: t.string,
		privateReason: t.string,
	}),
	unban: t.interface({ plrID: t.number }),
	announce: t.interface({
		payload: t.interface({
			text: t.string,
			display: t.union(t.const("chat"), t.const("popup"), t.const("both")),
			ttl: t.number.orUndefined(),
		}),
		all: t.boolean,
	}),
	grantBlock: t.interface({ plrID: t.number, blockId: t.string, limit: t.number.orUndefined() }),
	grantAchievement: t.interface({ plrID: t.number, achievementId: t.string }),
	message: t.interface({ plrID: t.number, text: t.string }),
	fling: t.interface({ plrID: t.number, speed: t.number }),
	smite: t.interface({ plrID: t.number }),
	joinServer: t.string,
	serverList: t.undefined,
} as const;
type AdminCommandResults = {
	readonly dataFor: Response<PlayerInitResponse>;
	readonly migrate: Response<MigrationResponse>;
	readonly serverList: Response<{ readonly servers: readonly ServerRosterEntry[] }>;
};

export type AdminCommand = keyof typeof AdminCommandArgs;
export type AdminCommandArg<K extends AdminCommand> = t.Infer<(typeof AdminCommandArgs)[K]>;
export type AdminCommandResult<K extends AdminCommand> = K extends keyof AdminCommandResults
	? AdminCommandResults[K]
	: Response;

/** The survey's comment limit, in characters; the client stops typing there and the server refuses longer */
export const SURVEY_MAX_CHARACTERS = 500;
/** A bug report's limits, in characters; `details` is cut to fit rather than refused, since the player never typed it */
export const BUG_REPORT_LIMITS = { topic: 100, body: 2000, details: 4000 } as const;
/** How bad a bug is, as the player rates it; the server's allow list as well */
export const bugSeverities = ["Cosmetic", "Minor", "Severe", "Game-Dead"] as const;
export type BugSeverity = (typeof bugSeverities)[number];
/** Distinct errors in one client batch; the client drops new ones past it and the server refuses a longer batch */
export const MAX_ERRORS_PER_BATCH = 20;
/** A player report's limits, in characters */
export const PLAYER_REPORT_LIMITS = { reason: 100, body: 2000 } as const;

/** Features whose use is counted for `game.server_stats`, the server's allow list as well */
export const telemetryFeatures = ["update_log", "settings", "help", "ponder"] as const;
export type TelemetryFeature = (typeof telemetryFeatures)[number];
/** A run on a trigger course, as the server timed it; `startedAt` is `Workspace.GetServerTimeNow()` at the first marker */
export type RideTimerRun = {
	readonly course: string;
	/** The folder in `Workspace.Triggers` that holds the course's markers */
	readonly folder: string;
	/** The course runs from the folder's last marker to `trigger00` */
	readonly reversed: boolean;
	readonly startedAt: number;
	readonly lap: number;
	readonly laps: number;
	/** The marker the run goes to next; 0 once a lap's last marker is passed and the next lap waits for the first */
	readonly next: number;
	readonly cuts: number;
	/** Seconds the cuts add to the time */
	readonly penalty: number;
	/** The build had a thrust block as it crossed the first marker; boosted and unboosted runs have separate leaderboards */
	readonly boosted: boolean;
};
/** A course's best times this week, fastest first */
export type RideTimerBoard = {
	readonly course: string;
	readonly boosted: boolean;
	readonly entries: readonly { readonly name: string; readonly ms: number }[];
	/** The receiving player's best this week, in milliseconds */
	readonly own?: number;
	/** The saved times could not be read, as in Studio for a place that was never published: these are this server's own */
	readonly unavailable?: boolean;
};

/** Findings of the client's integrity checks, as bits of a sample's `state`; inlined, so the names never reach a client */
export const enum SampleState {
	Mover = 1,
	Highlight = 2,
	Script = 4,
	Moved = 8,
}

export const catalogueGenres = [
	"Aircraft",
	"Car",
	"Boat",
	"Train",
	"Space",
	"Mech",
	"Structures",
	"Military",
	"Recreation",
	"Mechanics",
	"Logic",
	"Lua",
	"Aesthetic",
	"Realistic",
	"Meme",
	"Easy To Use",
	"Advanced",
] as const;
export type CatalogueGenre = (typeof catalogueGenres)[number];

export type CatalogueBuild = {
	/** What it is imported by, see BuildNumbers */
	readonly number: string;
	readonly name: string;
	readonly description: string;
	readonly color: SerializedColor;
	readonly author: { readonly id: number; readonly name: string };
	readonly blocks: number;
	/** In bytes */
	readonly size: number;
	readonly loads: number;
	readonly genres: readonly CatalogueGenre[];
	/** Unix time in seconds */
	readonly publishedAt: number;
};
export type CatalogueSearch = {
	/** Part of a build's or its author's name */
	readonly query: string;
	readonly sort: "Newest" | "Popular";
	readonly mine?: boolean;
	readonly creator?: string;
	/** Builds that have all of these */
	readonly genres?: readonly CatalogueGenre[];
	readonly minBlocks?: number;
	readonly maxBlocks?: number;
	readonly page: number;
};

export const CustomRemotes = {
	initPlayer: new C2S2CRemoteFunction<undefined, Response<PlayerInitResponse>>("player_init"),
	playerLoaded: new C2SRemoteEvent("player_loaded"),
	/** The points the update cutscene looks at, streamed in round each for its sender until it sends an empty list; a later, shorter one drops the points it leaves out */
	cutsceneFocus: new C2SRemoteEvent<readonly Vector3[]>("cutscene_focus"),
	/** True before `playerLoaded` when the update cutscene is about to play, false once it has ended */
	cutscenePlaying: new C2SRemoteEvent<boolean>("cutscene_playing"),

	tutorial: {
		finished: new C2SRemoteEvent("tutorial_finished"),
		cancelled: new C2SRemoteEvent("tutorial_cancelled"),
		skipped: new C2SRemoteEvent("tutorial_skipped"),
		/** Each step a tutorial reaches, 0 as it starts: where players stop is the last step sent before `cancelled` */
		progress: new C2SRemoteEvent<{
			readonly tutorial: string;
			readonly step: number;
			readonly total: number;
			readonly firstTime: boolean;
		}>("tutorial_progress"),
	},
	/**
	 * The player survey: 1-5 stars and an optional comment, filtered on the server and reported to Kafka without the
	 * sender. Once per game version per player
	 */
	survey: {
		submit: new C2S2CRemoteFunction<
			{ readonly rating: number; readonly text: string; readonly device: InputType },
			Response
		>("survey_submit"),
	},
	/** A short-lived code the player redeems with /verify on Discord, sent to `game.account_link` with their id */
	accountLink: {
		request: new C2S2CRemoteFunction<undefined, Response<{ readonly code: string; readonly minutes: number }>>(
			"account_link_request",
		),
	},
	/** A player's bug report, sent to `game.bug_report` with their id; the server adds which server and when */
	bugReport: {
		submit: new C2S2CRemoteFunction<
			{
				readonly topic: string;
				readonly body: string;
				readonly details?: string;
				readonly device: InputType;
				readonly severity: BugSeverity;
				/** A block's model is wrong: its shape, collision or look */
				readonly modelError: boolean;
			},
			Response
		>("bug_report_submit"),
	},
	/** One player reporting another on the same server, sent to `game.player_report`; the server adds when and where */
	playerReport: {
		submit: new C2S2CRemoteFunction<
			{ readonly targetId: number; readonly reason: string; readonly body: string },
			Response
		>("player_report_submit"),
	},
	/** The image an id entered as a texture stands for: a decal's image, or the id itself when it already is one */
	imageId: new C2S2CRemoteFunction<number, Response<{ readonly id: number }>>("image_id"),
	/** The builds players have published for everyone */
	catalogue: {
		search: new C2S2CRemoteFunction<
			CatalogueSearch,
			Response<{ readonly builds: readonly CatalogueBuild[]; readonly more: boolean }>
		>("catalogue_search"),
	},
	/** What a client reports about itself (`ClientTelemetry`); the server checks and budgets every one */
	telemetry: {
		/** Script errors, merged on the client and sent at most once per batch */
		errors: new C2SRemoteEvent<
			readonly { readonly message: string; readonly stack: string; readonly count: number }[]
		>("client_errors"),
		/**
		 * Once a minute: frames per second over a few seconds, memory, input device and graphics quality (0 = auto).
		 * Also the client's check-in: `state` carries {@link SampleState} findings, and a finding sends one at once
		 */
		sample: new C2SRemoteEvent<{
			readonly fps: number;
			readonly memoryMb: number;
			readonly device: InputType;
			readonly quality: number;
			readonly state: number;
		}>("client_sample"),
		/** Once a minute from the moment the player joins, sent by the ReplicatedFirst script `first/checkIn`, which loads nothing else */
		checkIn: new C2SRemoteEvent("client_check_in"),
		/** A feature the player opened themselves */
		featureUsed: new C2SRemoteEvent<TelemetryFeature>("feature_used"),
		/** A speaker of the sender's held its playback loudness over the threshold, once per sound it plays */
		loudSpeaker: new C2SRemoteEvent<{
			readonly block: BlockModel;
			readonly peak: number;
			readonly mean: number;
		}>("loud_speaker"),
		/** A speaker of the sender's went over the blocking loudness, so its sound is stopped and blocked for them */
		tooLoudSpeaker: new C2SRemoteEvent<{ readonly block: BlockModel }>("too_loud_speaker"),
	},

	admin: {
		/** Every `AdminCommandArgs` command; send through `sendAdminCommand` */
		command: new C2S2CRemoteFunction<{ readonly command: AdminCommand; readonly args: unknown }, Response>(
			"adm_command",
		),
		adminToggleMimic: new C2S2CRemoteFunction<boolean, Response>("adm_toggle_mimic"), // Toggle avatar mimic
	},

	chat: {
		systemMessage: new S2CRemoteEvent<string>("chat_sysmsg", "RemoteEvent"),
		announcePopup: new S2CRemoteEvent<{ readonly text: string }>("announce_popup", "RemoteEvent"),
		privateMessage: new S2CRemoteEvent<{ readonly text: string }>("admin_pm", "RemoteEvent"),
		/** An admin flung this player: their client owns the character, so it sets the velocity itself */
		flung: new S2CRemoteEvent<{ readonly velocity: Vector3; readonly spin: Vector3 }>("admin_flung", "RemoteEvent"),
	},
	/** Server → other clients: a player turned these public settings off, so stop what their blocks are playing */
	publicEffectsDisabled: new S2CRemoteEvent<{ readonly userId: number; readonly keys: readonly PublicEffectKey[] }>(
		"pl_public_off",
		"RemoteEvent",
	),
	updateSaves: new S2CRemoteEvent<readonly SlotMeta[]>("pl_save_update", "RemoteEvent"),
	/** Server → client: the player's custom spawn is named this, filtered; empty where the filter failed */
	customSpawnNamed: new S2CRemoteEvent<string>("pl_spawn_named", "RemoteEvent"),
	updateBlockLimits: new S2CRemoteEvent<PlayerBlockLimits>("pl_blocks_update", "RemoteEvent"),
	/** Server → client: a player row that failed to load came back and replaces the client's data */
	playerDataRecovered: new S2CRemoteEvent<PlayerDataResponse>("pl_data_recovered", "RemoteEvent"),
	/** Client → server: the recovered row is applied, so the player's writes may reopen */
	playerDataRecoveredAck: new C2SRemoteEvent("pl_data_recovered_ack"),
	donated: new S2CRemoteEvent<number>("pl_donated", "RemoteEvent"),
	achievements: {
		update: new S2CRemoteEvent<{ readonly [k in string]: AchievementData }>("pl_achs_updated", "RemoteEvent"),
		loaded: new S2CRemoteEvent<{
			readonly order: readonly string[];
			readonly data: { readonly [k in string]: BaseAchievementStats };
		}>("pl_achs_loaded", "RemoteEvent"),

		admin_set: new C2SRemoteEvent<{ readonly [k in string]: AchievementData }>("pl_achs_adm_set", "RemoteEvent"),
		admin_reset: new C2SRemoteEvent<string[]>("pl_achs_adm_reset", "RemoteEvent"),

		/** Batched count of terrain chunks the client generated since the last report (Cartographer). */
		reportChunks: new C2SRemoteEvent<number>("pl_achs_chunks", "RemoteEvent"),

		/** Fired once, when the client's Donate press count reaches `Donations.freeClicks`. */
		donateClicks: new C2SRemoteEvent("pl_achs_clicks", "RemoteEvent"),

		ahievementUnlock: new S2CRemoteEvent<{ readonly player: Player; readonly id: string }>(
			"chat_ach_unlock",
			"RemoteEvent",
		),
		isAfk: new C2SRemoteEvent<boolean>("pl_achs_isAfk"),
	},
	/** The trigger course timer; the server times every run from its own trigger touches, less the runner's `lost` */
	rideTimer: {
		/** A run started, passed a marker, began a lap or was given a corner cut */
		run: new S2CRemoteEvent<RideTimerRun>("ride_timer_run", "RemoteEvent"),
		/** The run was abandoned: the player left ride mode */
		cancelled: new S2CRemoteEvent("ride_timer_cancelled", "RemoteEvent"),
		/** The run cut more corners than the course allows, or stayed out of bounds too long */
		voided: new S2CRemoteEvent<
			| { readonly course: string; readonly reason: "cuts"; readonly cuts: number; readonly max: number }
			| { readonly course: string; readonly reason: "bounds"; readonly seconds: number }
		>("ride_timer_voided", "RemoteEvent"),
		/** The runner went out of bounds, and the run is cancelled at `cancelsAt` (server time); without it, back in bounds */
		bounds: new S2CRemoteEvent<{ readonly course: string; readonly cancelsAt?: number }>(
			"ride_timer_bounds",
			"RemoteEvent",
		),
		/** The run reached its last marker, in milliseconds with the penalties; only a run without cuts is recorded */
		finished: new S2CRemoteEvent<{ readonly course: string; readonly ms: number; readonly cuts: number }>(
			"ride_timer_finished",
			"RemoteEvent",
		),
		board: new S2CRemoteEvent<RideTimerBoard>("ride_timer_board", "RemoteEvent"),
		/** Seconds the runner's physics has fallen behind real time since the run that began at `startedAt` */
		lost: new C2SRemoteEvent<{ readonly startedAt: number; readonly seconds: number }>("ride_timer_lost"),
	},

	damageSystem: {
		healthInit: new S2CRemoteEvent<{ block: BlockModel; health: number }[]>("block_damage_init", "RemoteEvent"),
		/** Client → server: damage the sender's own blocks or character. */
		damage: new C2SRemoteEvent<readonly { readonly block: Instance; readonly damage: ClientBlockDamage }[]>(
			"block_damage",
		),
		/** Client → server: what the sender's shots hit. */
		hit: new C2SRemoteEvent<readonly WeaponHit[]>("weapon_hit"),
		/** Server → all clients: a block was destroyed (drives client reactions like TNT chains). */
		broken: new S2CRemoteEvent<BlockModel>("block_broken"),
	},

	physics: {
		normalizeRootparts: new S2CRemoteEvent<NormalizeRootpartsRequest>("ph_normalize_rootparts"),
		/** Server → other clients: throw your own blocks away from an explosion. */
		blast: new S2CRemoteEvent<BlastRequest>("ph_blast"),
	},
	gui: {
		settings: {
			permissions: {
				isolationMode: new C2SRemoteEvent<boolean>("gui_settings_isolation"),
				updateBlacklist: new C2SRemoteEvent<readonly number[]>("gui_settings_updateblacklist"),
			},
		},
	},
	modes: {
		set: new C2S2CRemoteFunction<{
			readonly mode: PlayModes;
			readonly pos?: SpawnPosition;
			/** Used instead of `pos` */
			readonly spot?: SpawnSpot;
		}>("md_set").addMiddleware(PERemoteEventMiddlewares.rateLimiter(30, 60)),
		setOnClient: new S2C2SRemoteFunction<PlayModes | undefined>("md_setc"),
		/** Takes the sender's character off whatever seat or mount holds it */
		detachCharacter: new C2S2CRemoteFunction("md_detach"),
		ride: {
			teleportOnSeat: new C2SRemoteEvent("mdr_seat"),
			/**
			 * Parts of the player's own ride to be the roots of their bodies, and the ones to be so if a body splits. A
			 * client that merges blocks would otherwise pick another root than the server, which freezes the build
			 */
			pinRoots: new C2SRemoteEvent<{ readonly roots: readonly BasePart[]; readonly hubs: readonly BasePart[] }>(
				"mdr_roots",
			),
			/** Streams the map around a spawn away from the plot for a while; answers with the parts there, to wait for */
			loadSpawn: new C2S2CRemoteFunction<SpawnPosition, Response<{ readonly parts: number }>>("mdr_load"),
		},
	},
} as const;

/** @client */
export const sendAdminCommand = <K extends AdminCommand>(command: K, args: AdminCommandArg<K>) =>
	CustomRemotes.admin.command.send({ command, args }) as AdminCommandResult<K>;

const _playerLoadedOnce = new ArgsSignal<[player: Player]>();
/** @server `playerLoaded` without repeats: every consumer resends or rebuilds that player's whole state */
export const playerLoadedOnce = _playerLoadedOnce.asReadonly();

const loaded = new Set<Player>();
/** @server Whether the player's client has sent `playerLoaded`; before that its remote listeners may not exist yet */
export const isPlayerLoaded = (player: Player): boolean => loaded.has(player);

if (RunService.IsServer()) {
	Players.PlayerRemoving.Connect((player) => loaded.delete(player));

	CustomRemotes.playerLoaded.invoked.Connect((player) => {
		if (loaded.has(player)) {
			MalformedRemote.kick(player, "player_loaded", "sent twice");
			return;
		}
		loaded.add(player);

		$log(`Received ${player.Name} loaded request`);
		_playerLoadedOnce.Fire(player);
	});
}
if (RunService.IsClient()) {
	CustomRemotes.chat.systemMessage.invoked.Connect((text) => {
		const channel = Instances.findChild<TextChannel>(TextChatService, "TextChannels", "RBXGeneral");
		channel?.DisplaySystemMessage(`<font color='#FAFAFA'>${text}</font>`);
	});
}
