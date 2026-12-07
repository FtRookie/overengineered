import { HttpService, Players } from "@rbxts/services";
import { Component } from "engine/shared/component/Component";
import { BB } from "engine/shared/fixes/BB";
import { PlayerRank } from "engine/shared/PlayerRank";
import { t } from "engine/shared/t";
import { PlacementValidation } from "server/building/PlacementValidation";
import { ExternalDatabase } from "server/database/ExternalDatabase";
import { DatabaseLoader } from "server/database/ExternalDatabaseLoader";
import { BlocksSerializer } from "shared/building/BlocksSerializer";
import { SharedBuilding } from "shared/building/SharedBuilding";
import { SharedPlots } from "shared/building/SharedPlots";
import { SlotsMeta } from "shared/SlotsMeta";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { SlotDatabase } from "server/database/SlotDatabase";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { PlayerId } from "server/PlayerId";
import type { LatestSerializedBlock } from "shared/building/BlocksSerializer";
import type { BuildingPlot } from "shared/building/BuildingPlot";
import type { PlayerDataStorageRemotesSlots } from "shared/remotes/PlayerDataRemotes";

// Active request per-player
interface ImportRequest {
	reqId: string;
	blocks: LatestSerializedBlock[];
	issues: {
		invalidBlocks: Record<string, number>;
		wouldOverwrite: boolean;
	};
	expiresAt: number;
}

const exportSlotRequest = t.interface({
	mode: t.union(t.const("reference"), t.const("static")),
	creatorId: t.string,
	slotIndex: t.union(t.number, t.const("current")),
	whitelist: t.array(t.string),
	blacklist: t.array(t.string),
	isPublic: t.boolean,
	expiration: t.union(t.const("5m"), t.const("1h"), t.const("1d"), t.const("7d"), t.const("30d"), t.const("forever")),
});
const importSlotValidateRequest = t.interface({
	payloadString: t.string,
});
const importSlotExecuteRequest = t.interface({
	reqId: t.string,
	options: t.interface({
		skipInvalidBlocks: t.boolean,
	}),
});

export interface SlotHistoryLoader {
	readonly loadSlotHistory: (
		selv: ServerSlotRequestController,
		{ index }: PlayerLoadSlotRequest,
	) => LoadSlotHistoryResponse;
	readonly loadSlotFromHistory: (
		selv: ServerSlotRequestController,
		{ databaseId, historyId }: PlayerLoadSlotFromHistoryRequest,
	) => LoadSlotResponse;
}

// Store a list of active requests, mapped to and 1 per player
const pendingImportRequests = new Map<Player, ImportRequest>();
// numbered when a validation starts: it yields, and only the newest may store its request
const importValidations = new Map<Player, number>();
Players.PlayerRemoving.Connect((plr) => {
	pendingImportRequests.delete(plr);
	importValidations.delete(plr);
});

@injectable
export class ServerSlotRequestController extends Component {
	private readonly rateLimits = new Map<string, { count: number; windowStart: number }>();

	constructor(
		@inject readonly playerId: PlayerId,
		@inject slotRemotes: PlayerDataStorageRemotesSlots,
		@inject readonly blocks: BuildingPlot,

		@inject readonly blockList: BlockList,
		@inject readonly players: PlayerDatabase,
		@inject readonly slots: SlotDatabase,
		@inject readonly databaseLoader: DatabaseLoader,
		@inject readonly playModeController: PlayModeController,
	) {
		super();

		this.onInject(() => {
			const loader: SlotHistoryLoader = this.getDI().tryResolve<SlotHistoryLoader>() ?? {
				loadSlotHistory: () => ({ success: false, message: "Unavailable" }),
				loadSlotFromHistory: () => ({ success: false, message: "Unavailable" }),
			};

			slotRemotes.loadHistory.subscribe((p, arg) => loader.loadSlotHistory(this, arg));
			slotRemotes.loadFromHistory.subscribe((p, arg) => loader.loadSlotFromHistory(this, arg));
		});

		slotRemotes.load.subscribe((p, arg) => this.loadSlot(arg));
		slotRemotes.save.subscribe((p, arg) => this.saveSlot(p, arg));
		slotRemotes.delete.subscribe((p, arg) => this.deleteSlot(arg));

		slotRemotes.exportSlot.subscribe((p, args) => {
			if (this.isRateLimited("exportSlot", 10, 60)) return { success: false, message: "Rate limited" };

			const result = t.newResult();
			if (!t.typeCheck(args, exportSlotRequest, result)) {
				return { success: false, message: result.toString() };
			}
			return this.exportSlot(p, args);
		});
		slotRemotes.importSlotValidate.subscribe((p, args) => {
			if (this.isRateLimited("importSlotValidate", 10, 60)) return { success: false, message: "Rate limited" };

			const result = t.newResult();
			if (!t.typeCheck(args, importSlotValidateRequest, result)) {
				return { success: false, message: result.toString() };
			}
			return this.importSlotValidate(p, args);
		});
		slotRemotes.importSlotExecute.subscribe((p, args) => {
			if (this.isRateLimited("importSlotExecute", 10, 60)) return { success: false, message: "Rate limited" };

			const result = t.newResult();
			if (!t.typeCheck(args, importSlotExecuteRequest, result)) {
				return { success: false, message: result.toString() };
			}
			return this.importSlotExecute(p, args);
		});
	}

	private isRateLimited(key: string, limit: number, window: number) {
		const now = os.clock();
		const entry = this.rateLimits.get(key);
		if (!entry || now - entry.windowStart > window) {
			this.rateLimits.set(key, { count: 1, windowStart: now });
			return false;
		}

		entry.count++;
		return entry.count > limit;
	}

	private saveSlot(player: Player, request: PlayerSaveSlotRequest): SaveSlotResponse {
		const adminOverwrite =
			SlotsMeta.isAdminOverwritable(request.index) && (PlayerRank.isDev(player) || PlayerRank.isMod(player));
		if (SlotsMeta.isReadonly(request.index) && !adminOverwrite) {
			throw `Slot is readonly while saving ${this.playerId} ${request.index}`;
		}

		$log(`Saving ${this.playerId}'s slot ${request.index}`);

		let output: ResponseResult<SaveSlotResponse> | undefined;
		let externalError: string | undefined;
		const currentMeta = this.players.get(this.playerId).slots ?? [];
		const isAdmin = PlayerRank.isDev(player) || PlayerRank.isMod(player);
		const adminOverride = isAdmin && player.UserId !== this.playerId;
		const useExternal = request.external && (PlayerRank.isDev(player) || adminOverride);
		if (!request.save && !currentMeta.any((c) => c.index === request.index)) {
			// new slot creation

			this.slots.setBlocks(this.playerId, request.index, undefined, adminOverride);
			output = { blocks: 0 };
		} else if (request.save) {
			const blocks = BlocksSerializer.serializeToObject(this.blocks);
			this.slots.setBlocks(this.playerId, request.index, blocks, adminOverride);
			output = { blocks: blocks.blocks.size() };

			if (useExternal) {
				try {
					const result = ExternalDatabase.SaveSlot(
						this.playerId,
						{
							index: request.index,
							blocks: BlocksSerializer.objectToJson(blocks),
						},
						request.useSpaceCee,
						isAdmin,
					);
					if ("error" in result) externalError = result.error;
				} catch (e) {
					externalError = tostring(e);
				}
			}
		}

		const metaError = this.slots.updateMeta(
			this.playerId,
			request.index,
			(meta) => {
				const get = SlotsMeta.get(meta, request.index);
				return SlotsMeta.withSlot(meta, request.index, {
					name: request.name ?? get.name,
					color: request.color ?? get.color,
					touchControls: request.touchControls ?? get.touchControls,
					order: request.order ?? get.order,
				});
			},
			useExternal && externalError === undefined,
			request.useSpaceCee,
			adminOverride,
			isAdmin,
		);
		if (metaError) externalError = metaError.error;

		return {
			success: true,
			blocks: output?.blocks,
			externalError,
		};
	}
	private deleteSlot(request: PlayerDeleteSlotRequest): Response {
		if (SlotsMeta.isReadonly(request.index) && !SlotsMeta.isTestSlot(request.index)) {
			throw `Slot is readonly while deleting ${this.playerId} ${request.index}`;
		}

		$log(`Deleting ${this.playerId}'s slot ${request.index}`);
		this.slots.delete(this.playerId, request.index);

		return { success: true };
	}

	private loadSlot({ index, useSpaceCee }: PlayerLoadSlotRequest): LoadSlotResponse {
		return this.forceLoadSlot(this.playerId, index, useSpaceCee);
	}
	private forceLoadSlot(userid: number, index: number, useSpaceCee = false): LoadSlotResponse {
		const start = os.clock();
		let blocks = this.slots.getBlocks(userid, index);

		this.blocks.deleteOperation.execute("all");
		if (blocks.blocks.size() === 0) {
			const external = ExternalDatabase.GetSave([userid, index], useSpaceCee);
			if (!external) return { success: false, message: "External database failed to retrieve the slot" };
			if (external?.blocks.size() === 0) return { success: true, isEmpty: true };

			blocks = external!;
		}

		$log(`Loading ${userid}'s slot ${index}`);
		const dblocks = BlocksSerializer.deserializeFromObject(blocks, this.blocks, this.blockList);
		$log(`Loaded ${userid} slot ${index} in ${os.clock() - start}`);

		return { success: true, isEmpty: dblocks === 0 };
	}

	private exportSlot(player: Player, args: PlayerExportSlotRequest): ExportSlotResponse {
		// Make sure the player sending the request is the owner
		if (args.creatorId !== tostring(player.UserId)) {
			return { success: false, message: "Player invalid" };
		}
		$log(`Encoding packet for ${player.UserId}'s slot ${args.slotIndex}`);
		try {
			const encodeResult = this.databaseLoader.encodePacket(this.blocks, player, args);
			if (!encodeResult.success) return { success: false, message: encodeResult.error };

			return { success: true, data: encodeResult.packetString };
		} catch (err) {
			$warn(`Error while encoding packet: ${err}`);
			return { success: false, message: tostring(err) };
		}
	}

	private importSlotValidate(
		player: Player,
		args: PlayerImportSlotValidateRequest,
	): PlayerImportSlotValidateResponse {
		const validation = (importValidations.get(player) ?? 0) + 1;
		importValidations.set(player, validation);

		try {
			$log("Server validating import slot..");
			const decodeResult = DatabaseLoader.string2packet(args.payloadString);
			if (!decodeResult.success) {
				$warn("String is not valid packet");
				return {
					success: false,
					message:
						"That code isn't complete. Copy the whole code again: tapping or clicking it selects all of it.",
				};
			}

			const checkResult = DatabaseLoader.checkPacket(decodeResult.data);
			if (!checkResult.success) {
				$warn("Packet check error:", checkResult.error);
				return { success: false, message: checkResult.error };
			}
			const payload = checkResult.payload;

			const accessResult = DatabaseLoader.packetCheckAccess(player, payload);
			if (!accessResult.success) {
				$warn("Packet access error:", accessResult.reason);
				return { success: false, message: accessResult.reason };
			}

			const playerPlot = SharedPlots.instance.tryGetPlotByOwnerID(player.UserId)!;

			$log("Loading " + payload.body.mode + " for player " + player.DisplayName);
			const ownerId = tonumber(payload.creatorId);
			if (!ownerId || ownerId < 1) return { success: false, message: "Invalid creatorId" };

			const blockResult = this.databaseLoader.getBlocksForPacket(payload);
			if (!blockResult.success) return { success: false, message: blockResult.error };
			if (importValidations.get(player) !== validation) {
				return { success: false, message: "Superseded by a newer import" };
			}

			// Compute issues
			const wouldOverwrite = playerPlot.getBlocks().size() > 0;
			const invalidBlocks: Record<string, number> = {};

			for (const block of blockResult.blocks) {
				if (this.blockList.blocks[block.id] === undefined) {
					invalidBlocks[block.id] = (invalidBlocks[block.id] ?? 0) + 1;
				}
			}

			// Generate reqId and store request
			// the server only stores the most recent ID, so an outdated one is detected
			const reqId = HttpService.GenerateGUID(false);
			const importRequest: ImportRequest = {
				reqId,
				blocks: blockResult.blocks as LatestSerializedBlock[],
				issues: {
					invalidBlocks,
					wouldOverwrite,
				},
				expiresAt: os.clock() + 120, // 120 second TTL
			};

			// this also overwrites/removes any existing ones
			pendingImportRequests.set(player, importRequest);

			return {
				success: true,
				reqId,
				issues: {
					invalidBlocks,
					wouldOverwrite,
				},
			};
		} catch (err) {
			$warn("Error while validating import slot:", err);
			return { success: false, message: tostring(err) };
		}
	}

	private importSlotExecute(player: Player, args: PlayerImportSlotExecuteRequest): PlayerImportSlotExecuteResponse {
		try {
			const req = pendingImportRequests.get(player);
			if (!req || req.reqId !== args.reqId)
				return { success: false, message: "Invalid or expired import request" };
			// reject/delete if expired
			if (req.expiresAt < os.clock()) {
				pendingImportRequests.delete(player);
				return { success: false, message: "Import request expired" };
			}

			const playerPlot = SharedPlots.instance.tryGetPlotByOwnerID(player.UserId)!;

			// Filter blocks per options
			let blocks = req.blocks;
			if (args.options.skipInvalidBlocks) {
				blocks = blocks.filter((b) => this.blockList.blocks[b.id] !== undefined);
			}

			// Disconnect wires to missing blocks
			const keptIds = new Set(blocks.map((b) => b.uuid));
			blocks = blocks.map((b) => {
				if (!b.config) return b;
				let config = b.config;
				for (const [name, cfg] of pairs(b.config)) {
					if (cfg.type === "wire" && !keptIds.has(cfg.config.blockUuid)) {
						config = SharedBuilding.withLogicDisconnected(config, name as BlockConnectionName);
					}
				}
				return { ...b, config };
			});
			if (blocks.size() === 0) return { success: false, message: "Blocks is empty" };

			// Calculate bounds and shift if needed
			const bbs = blocks.mapFiltered((b) => {
				const model = this.blockList.blocks[b.id]?.model;
				if (!model) return; // unknown block id

				return BB.fromModel(model) //
					.withCenter(playerPlot.origin.ToWorldSpace(b.location))
					.withSize((s) => s.mul(b.scale ?? Vector3.one));
			});
			if (!bbs || bbs.size() === 0) return { success: false, message: "Failed to calculate bounding box" };
			const blocksBB = BB.fromBBs(bbs, playerPlot.bounds.center);

			const getInBoundsShift = (build: BB, plot: BB, plotOrigin: CFrame): Vector3 | undefined => {
				// If it already fits fine
				if (plot.isBBInside(build)) return Vector3.zero;

				const fitAxis = (c: number, bh: number, ph: number): number => {
					const lo = -ph - (c - bh); // smallest shift that clears the min edge
					const hi = ph - (c + bh); // largest shift that clears the max edge

					if (lo <= 0 && hi >= 0) return 0; // this axis is already inside
					if (lo > 0 && math.ceil(lo) <= hi) return math.ceil(lo);
					if (hi < 0 && math.floor(hi) >= lo) return math.floor(hi);

					return -c; // no whole-stud move fits, center this axis
				};

				const bh = build.originalSize.div(2);
				const ph = plot.originalSize.div(2);
				if (bh.X > ph.X || bh.Y > ph.Y || bh.Z > ph.Z) return; // can't fit at all

				// build was made aligned to plot.center, so work in plot-local space
				const c = plot.center.ToObjectSpace(build.center).Position;
				const localPos = new Vector3(
					fitAxis(c.X, bh.X, ph.X),
					fitAxis(c.Y, bh.Y, ph.Y),
					fitAxis(c.Z, bh.Z, ph.Z),
				);

				return plotOrigin.VectorToObjectSpace(plot.center.VectorToWorldSpace(localPos));
			};

			let wasShifted = false;
			const shift = getInBoundsShift(blocksBB, playerPlot.bounds, playerPlot.origin);
			if (!shift) {
				return { success: false, message: "Build does not fit in plot" };
			}

			if (shift.Magnitude > 0) {
				blocks = blocks.map((b) => ({ ...b, location: new CFrame(shift).mul(b.location) }));
				wasShifted = true;
			}

			const deserializedData = blocks.map((b) =>
				BlocksSerializer.serializedBlockToPlaceRequest(b, playerPlot.origin),
			);

			if (this.playModeController.getPlayerMode(player) !== "build") {
				return { success: false, message: "Player is not in build mode" };
			}

			// The code's blocks came from someone else's plot: the importer gets only what they could place
			// themselves, judged before the wipe so a refused import keeps their build
			const refused = PlacementValidation.validatePlaceBatch(deserializedData, {
				blockList: this.blockList,
				playerId: this.playerId,
				features: this.players.get(this.playerId).features,
				plot: playerPlot,
				joining: undefined,
			});
			if (refused !== undefined) return { success: false, message: `This build can't be imported: ${refused}` };

			// before the first yield: deleting and placing wait between blocks
			pendingImportRequests.delete(player);

			this.blocks.deleteOperation.execute("all");
			const placeResponse = this.blocks.multiPlaceOperation.execute(deserializedData);
			if (!placeResponse.success) {
				error(`Could not place blocks: ${placeResponse.message}`);
			}

			return { success: true, wasShifted };
		} catch (err) {
			$warn("Error while executing import slot:", err);
			return { success: false, message: tostring(err) };
		}
	}
}
