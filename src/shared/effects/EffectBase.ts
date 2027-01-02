import type { BidirectionalRemoteEvent, CreatableRemoteEvents } from "engine/shared/event/PERemoteEvent";

export interface EEEffect<T> {
	readonly event: BidirectionalRemoteEvent<T>;

	/** Does nothing on the server for an anchored part, which has no network owner */
	send(ownerPart: BasePart, arg: T): void;
	/** The same for an effect whose owner is known, anchored or not */
	sendOf(owner: Player | undefined, arg: T): void;
	/** @server Relays a client's send to the other players only if every check passes */
	addRelayCheck(check: (sender: Player, arg: unknown) => boolean): void;
}

export interface EffectCreator {
	create<T>(name: string, eventType: CreatableRemoteEvents, func?: (arg: T) => void): EEEffect<T>;
}

export abstract class EffectBase<T> {
	private readonly effect;
	readonly event;
	/** @client The player's graphics setting for the effect, set by GraphicsSettingsController */
	shown = true;

	constructor(creator: EffectCreator, name: string, eventType: CreatableRemoteEvents = "UnreliableRemoteEvent") {
		this.effect = creator.create<T>(name, eventType, (arg) => this.justRun(arg));
		this.event = this.effect.event;
	}

	send(ownerPart: BasePart, arg: T) {
		this.effect.send(ownerPart, arg);
	}
	/** The same for an effect whose owner is known, whether what it shows on is anchored or not */
	sendOf(owner: Player | undefined, arg: T) {
		this.effect.sendOf(owner, arg);
	}

	/** @server Relays a client's send to the other players only if every check passes */
	addRelayCheck(check: (sender: Player, arg: unknown) => boolean) {
		this.effect.addRelayCheck(check);
	}

	abstract justRun(arg: T): void;
}
