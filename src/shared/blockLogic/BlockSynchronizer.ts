import { Players, RunService } from "@rbxts/services";
import { C2SRemoteEvent, S2CRemoteEvent } from "engine/shared/event/PERemoteEvent";
import { RemoteCodec } from "engine/shared/event/RemoteCodec";
import { ArgsSignal } from "engine/shared/event/Signal";
import { KeyedLock } from "engine/shared/fixes/Lock";
import { t } from "engine/shared/t";
import { playerLoadedOnce } from "shared/Remotes";
import { MalformedRemote } from "shared/remotes/MalformedRemote";
import { TagUtils } from "shared/utils/TagUtils";
import type { CreatableRemoteEvents } from "engine/shared/event/PERemoteEvent";
import type { BlockLogic, BlockLogicBothDefinitions } from "shared/blockLogic/BlockLogic";

/** A batch of synchronizer ids, each followed by its argument, written by `RemoteCodec` */
type BatchMessage = { readonly data: buffer; readonly refs: readonly (Instance | undefined)[] };
type QueuedItem = { readonly synchronizer: BlockSynchronizer<never>; readonly arg: unknown };

/** Synchronized updates one player may send a second; a 2327-block build in ride mode peaked at 326 */
const MAX_ITEMS_PER_SECOND = 5000;
/**
 * An UnreliableRemoteEvent drops a payload over 1000 bytes. The buffer only shrinks under the engine's compression,
 * but what an Instance reference costs is not documented, so each is budgeted generously
 */
const UNRELIABLE_BUDGET = 800;
const UNRELIABLE_BYTES_PER_REF = 16;

/**
 * Remote event which:
 * Upon sending the value from the server, sends it to every player.
 * Upon sending the value from the client, locally executes the callback and sends it to every other player.
 * Upon a player join, sends the value to that player from the server.
 * Callbacks are instaneous, Remotes are batched and sent at the end of the thread
 */
export class BlockSynchronizer<TArg extends { readonly block: BlockModel; reqid?: number }> {
	private static readonly all = new Map<string, BlockSynchronizer<never>>();
	private static batchHandlerInitialized = false;
	private static batchQueue: QueuedItem[] | undefined;
	private static readonly batchRemote = new C2SRemoteEvent<BatchMessage>("bs_batch");
	private static readonly reliableRemote = new S2CRemoteEvent<BatchMessage>("bs_batch_s2c");
	private static readonly unreliableRemote = new S2CRemoteEvent<BatchMessage>(
		"bs_batch_s2c_u",
		"UnreliableRemoteEvent",
	);
	/** @server */
	private static readonly outgoing = new Map<
		Player,
		{ readonly reliable: RemoteCodec.Writer; readonly unreliable: RemoteCodec.Writer }
	>();
	/** @server */
	private static flushScheduled = false;

	// sorted names give the client and the server the same ids, since both construct every synchronizer at startup
	private static ids?: {
		readonly ofName: ReadonlyMap<string, number>;
		readonly byId: readonly BlockSynchronizer<never>[];
	};
	private static getIds() {
		if (BlockSynchronizer.ids) return BlockSynchronizer.ids;

		const names = [...BlockSynchronizer.all].map(([name]) => name).sort();
		const ofName = new Map<string, number>();
		for (let i = 0; i < names.size(); i++) ofName.set(names[i], i);

		BlockSynchronizer.ids = { ofName, byId: names.map((name) => BlockSynchronizer.all.get(name)!) };
		return BlockSynchronizer.ids;
	}

	static getAll(): ReadonlyMap<string, BlockSynchronizer<never>> {
		return BlockSynchronizer.all;
	}

	/** @client */
	private readonly _invoked = new ArgsSignal<[value: TArg]>();
	/** @client */
	readonly invoked = this._invoked.asReadonly();

	/** @server */
	private serverMiddleware?: (<T extends TArg>(
		invoker: Player | undefined,
		arg: T,
	) => "dontsend" | ObjectResponse<TArg>)[];
	/** @server */
	private serverMiddlewarePerPlayer?: (<T extends TArg>(
		invoker: Player | undefined,
		target: Player,
		arg: T,
	) => "dontsend" | ObjectResponse<TArg>)[];

	private readonly unreliable: boolean;
	private readonly saved = new Map<BlockModel, { readonly invoker: Player | undefined; readonly arg: TArg }>();
	/** @server Each block's items, one at a time through the server middleware */
	private readonly relaying = new KeyedLock<BlockModel>();

	/** If true, sends the event to the block owner. Useful for execting server-only middlewares like text censoring. */
	sendBackToOwner = false;

	/** If set, specifies the value that's being sent to a newly joined player. */
	getExisting?: <T extends TArg = TArg>(stored: T) => TArg;

	constructor(
		private readonly name: string,
		private readonly ttype: t.Type<TArg>,
		func?: NoInfer<(arg: TArg) => void>,
		eventType: CreatableRemoteEvents = "RemoteEvent",
		private readonly quantize?: RemoteCodec.Quantize,
	) {
		this.unreliable = eventType === "UnreliableRemoteEvent";

		if (BlockSynchronizer.ids) $err(`Synchronizer ${name} was created after ids were assigned`);
		BlockSynchronizer.all.set(name, this as never);

		if (RunService.IsServer()) {
			BlockSynchronizer.initBatchHandler();

			playerLoadedOnce.Connect((player) => {
				for (const [, { invoker, arg }] of this.saved) {
					const parg = this.filterFor(invoker, player, this.getExisting?.(arg) ?? arg);
					if (parg) BlockSynchronizer.queue(player, this as never, parg, false);
				}
			});
		} else if (RunService.IsClient()) {
			BlockSynchronizer.initReceiver();
			if (func) {
				this._invoked.Connect((arg) => {
					if (!arg.block) return;
					func(arg);
				});
			}
		}
	}

	/** Reads one id and its argument; throws on anything malformed */
	private static readItem(r: RemoteCodec.Reader): LuaTuple<[BlockSynchronizer<never>, unknown]> {
		const id = r.varint();
		const synchronizer = BlockSynchronizer.getIds().byId[id];
		if (!synchronizer) throw `unknown synchronizer id ${id}`;

		return $tuple(synchronizer, RemoteCodec.read(r, synchronizer.ttype));
	}
	private static writeItem(w: RemoteCodec.Writer, synchronizer: BlockSynchronizer<never>, arg: unknown): boolean {
		const [position, instances] = w.mark();
		const [ok, err] = pcall(() => {
			w.varint(BlockSynchronizer.getIds().ofName.get(synchronizer.name)!);
			RemoteCodec.write(w, arg, synchronizer.ttype, synchronizer.quantize);
		});
		if (ok) return true;

		w.rollback(position, instances);
		$err(`Synchronizer ${synchronizer.name} could not write its argument: ${err}`);
		return false;
	}

	private static initBatchHandler() {
		if (BlockSynchronizer.batchHandlerInitialized) return;
		BlockSynchronizer.batchHandlerInitialized = true;

		// the engine limits calls, not what a call carries, and every item is relayed to every player
		const sent = new Map<Player, { second: number; items: number }>();
		Players.PlayerRemoving.Connect((player) => {
			sent.delete(player);
			BlockSynchronizer.outgoing.delete(player);
		});
		BlockSynchronizer.batchRemote.invoked.Connect((invoker, message) => {
			if (
				!typeIs(message, "table") ||
				!typeIs(message.data, "buffer") ||
				!typeIs(message.refs as unknown, "table")
			) {
				MalformedRemote.kick(invoker, "bs_batch");
				return;
			}

			const r = new RemoteCodec.Reader(message.data, message.refs);
			while (!r.atEnd()) {
				const second = math.floor(os.clock());
				const used = sent.get(invoker);
				const count = (used?.second === second ? used.items : 0) + 1;
				sent.set(invoker, { second, items: count });
				if (count > MAX_ITEMS_PER_SECOND) return;

				const [ok, synchronizer, arg] = pcall(() => BlockSynchronizer.readItem(r));
				if (!ok) {
					MalformedRemote.kick(invoker, "bs_batch", tostring(synchronizer));
					return;
				}

				// a thread each, so an item whose middleware yields holds up only the items of its own block; a kick
				// comes from the type check, before anything yields
				let kicked = false;
				task.spawn(() => (kicked = !synchronizer.handleC2S(invoker, arg as never)));
				if (kicked) return;
			}
		});
	}

	private static receiverInitialized = false;
	private static initReceiver() {
		if (BlockSynchronizer.receiverInitialized) return;
		BlockSynchronizer.receiverInitialized = true;

		const receive = (message: BatchMessage) => {
			const r = new RemoteCodec.Reader(message.data, message.refs);
			while (!r.atEnd()) {
				const [ok, synchronizer, arg] = pcall(() => BlockSynchronizer.readItem(r));
				if (!ok) {
					$err(`Unreadable synchronizer batch from the server: ${synchronizer}`);
					return;
				}

				// one thread each, so an item whose handler throws reports its error and the rest still run
				task.spawn(() => synchronizer.receive(arg as never));
			}
		};
		BlockSynchronizer.reliableRemote.invoked.Connect(receive);
		BlockSynchronizer.unreliableRemote.invoked.Connect(receive);
	}

	/** @client */
	private receive(arg: TArg): void {
		// a block destroyed before its update was handled arrives with no parent and no children
		if (!arg.block?.Parent) return;
		if (this.sendBackToOwner && arg.reqid !== undefined && arg.reqid !== 0) {
			// reqid is being sent to owner only

			const existingState = (arg.block.GetAttribute(this.reqidAttributeName()) as number | undefined) ?? 0;
			if (existingState > arg.reqid) {
				// skip invoking if the request is too old
				return;
			}
		}

		this._invoked.Fire(arg);
	}

	/** @server Adds an item to `player`'s batch, sent once this frame's handlers are done */
	private static queue(player: Player, synchronizer: BlockSynchronizer<never>, arg: unknown, unreliable: boolean) {
		let out = BlockSynchronizer.outgoing.get(player);
		if (!out) {
			out = { reliable: new RemoteCodec.Writer(), unreliable: new RemoteCodec.Writer() };
			BlockSynchronizer.outgoing.set(player, out);
		}

		if (!BlockSynchronizer.flushScheduled) {
			BlockSynchronizer.flushScheduled = true;
			task.defer(() => {
				BlockSynchronizer.flushScheduled = false;
				for (const [target, { reliable, unreliable }] of BlockSynchronizer.outgoing) {
					if (!reliable.isEmpty()) BlockSynchronizer.reliableRemote.send(target, reliable.take());
					if (!unreliable.isEmpty()) BlockSynchronizer.unreliableRemote.send(target, unreliable.take());
				}
			});
		}

		if (!unreliable) {
			BlockSynchronizer.writeItem(out.reliable, synchronizer, arg);
			return;
		}

		const w = out.unreliable;
		const overBudget = () => w.size() + w.instanceCount() * UNRELIABLE_BYTES_PER_REF > UNRELIABLE_BUDGET;
		const [position, instances] = w.mark();
		if (!BlockSynchronizer.writeItem(w, synchronizer, arg) || !overBudget()) return;

		w.rollback(position, instances);
		if (w.isEmpty()) {
			// too large to go unreliably on its own
			BlockSynchronizer.writeItem(out.reliable, synchronizer, arg);
			return;
		}

		BlockSynchronizer.unreliableRemote.send(player, w.take());
		BlockSynchronizer.writeItem(w, synchronizer, arg);
		if (!overBudget()) return;

		w.rollback(0, 0);
		BlockSynchronizer.writeItem(out.reliable, synchronizer, arg);
	}

	/** @returns false if the invoker was kicked */
	private handleC2S(invoker: Player, arg: TArg): boolean {
		//print(`[BS] [SRV] received inv  ${this.name}`, Strings.pretty(arg ?? {}));
		if (!t.typeCheck(arg, this.ttype)) {
			const res = t.newResult();
			t.typeCheck(arg, this.ttype, res);
			MalformedRemote.kick(invoker, this.name, res.getText());
			$log(`Player ${invoker.Name} got blocksynchro error ${res.getText()}`);
			return false;
		}

		const middleware = this.serverMiddleware;
		if (!middleware) {
			this.relay(invoker, arg);
			return true;
		}

		// a middleware can yield (the text filters call the web), and the block's items still go out in the order sent
		this.relaying.execute(arg.block, () => {
			for (const func of middleware) {
				const result = func(invoker, arg);
				if (result === "dontsend") return;

				if (!result.success) {
					$err(`Error invoking synchronizer remote ${this.name}: ${result.message}`);
					return;
				}

				arg = result.value;
			}

			// destroyed while a middleware yielded, its saved state would never be dropped
			if (!arg.block.Parent) return;
			this.relay(invoker, arg);
		});

		return true;
	}

	/** @server Saves `arg` for players who join later and sends it to everyone else */
	private relay(invoker: Player, arg: TArg) {
		if (!this.saved.has(arg.block)) {
			arg.block.Destroying.Connect(() => this.saved.delete(arg.block));
		}
		// one payload per block, replaced wholesale rather than merged. A block that sends partial updates
		// (one field per handler) therefore leaves only its most recent field here, and that is all a newly
		// joined player is replayed — every other field silently falls back to whatever the client builds by
		// default. Senders must pass complete state, or override getExisting to reconstruct it.
		this.saved.set(arg.block, { invoker, arg });

		for (const player of Players.GetPlayers()) {
			// ignore if they have not loaded: the join replay sends them what was saved above
			if (!player.HasTag(TagUtils.allTags.PLAYER_LOADED)) continue;

			if (player === invoker) {
				if (!this.sendBackToOwner) continue;

				BlockSynchronizer.queue(player, this as never, { ...arg, reqid: arg.reqid ?? 0 }, this.unreliable);
				continue;
			}

			const parg = this.filterFor(invoker, player, arg);
			if (!parg) continue;

			BlockSynchronizer.queue(player, this as never, parg, this.unreliable);
		}
	}

	/** What `target` receives of `invoker`'s send, or undefined if a per-player middleware drops it */
	private filterFor(invoker: Player | undefined, target: Player, arg: TArg): TArg | undefined {
		if (!this.serverMiddlewarePerPlayer) return arg;

		let parg = arg;
		for (const func of this.serverMiddlewarePerPlayer) {
			const result = func(invoker, target, parg);
			if (result === "dontsend") return undefined;

			if (!result.success) {
				$err(`Error invoking synchronizer remote ${this.name}: ${result.message}`);
				return undefined;
			}

			parg = result.value;
		}

		return parg;
	}

	private reqidAttributeName() {
		return `reqid_${this.name}`;
	}

	addServerMiddleware(
		middleware: (invoker: Player | undefined, arg: TArg) => "dontsend" | ObjectResponse<TArg>,
	): this {
		if (!RunService.IsServer()) return this;

		this.serverMiddleware ??= [];
		this.serverMiddleware.push(middleware);
		return this;
	}
	addServerMiddlewarePerPlayer(
		middleware: (invoker: Player | undefined, target: Player, arg: TArg) => "dontsend" | ObjectResponse<TArg>,
	): this {
		if (!RunService.IsServer()) return this;

		this.serverMiddlewarePerPlayer ??= [];
		this.serverMiddlewarePerPlayer.push(middleware);
		return this;
	}

	/**
	 * Check the type of arg, burn the block if wrong. Send the event if correct.
	 */
	sendOrBurn<TDef extends BlockLogicBothDefinitions>(arg: TArg, block: BlockLogic<TDef>): void {
		if (!t.typeCheck(arg, this.ttype)) {
			block.disableAndBurn();

			try {
				t.typeCheckWithThrow(arg, this.ttype);
			} catch (ex) {
				$err(ex);
			}

			return;
		}

		this.send(arg);
	}
	send(arg: TArg): void {
		if (RunService.IsServer()) {
			if (this.serverMiddleware) {
				for (const func of this.serverMiddleware) {
					const result = func(undefined, arg);
					if (result === "dontsend") return;

					if (!result.success) {
						$err(`Error invoking synchronizer remote ${this.name}: ${result.message}`);
						return;
					}

					arg = result.value;
				}
			}

			for (const player of Players.GetPlayers()) {
				if (!player.HasTag(TagUtils.allTags.PLAYER_LOADED)) {
					continue;
				}

				const parg = this.filterFor(undefined, player, arg);
				if (!parg) continue;

				BlockSynchronizer.queue(player, this as never, parg, this.unreliable);
			}
		} else if (RunService.IsClient()) {
			if (this.sendBackToOwner) {
				const name = this.reqidAttributeName();
				arg.reqid = ((arg.block.GetAttribute(name) as number | undefined) ?? 0) + 1;
				arg.block.SetAttribute(name, arg.reqid);
			}

			//print(`[BS] [CLI] invoking LOCAL   ${this.name}`, Strings.pretty(arg ?? {}));
			this._invoked.Fire(arg);

			if (!BlockSynchronizer.batchQueue) {
				BlockSynchronizer.batchQueue = [];
				task.defer(() => {
					const queue = BlockSynchronizer.batchQueue;
					BlockSynchronizer.batchQueue = undefined;
					if (!queue || queue.isEmpty()) return;

					// written when sent rather than when queued, as the table was sent before: later changes to it count
					const w = new RemoteCodec.Writer();
					for (const { synchronizer, arg } of queue) BlockSynchronizer.writeItem(w, synchronizer, arg);
					if (!w.isEmpty()) BlockSynchronizer.batchRemote.send(w.take());
				});
			}
			BlockSynchronizer.batchQueue.push({ synchronizer: this as never, arg });
		}
	}
}
