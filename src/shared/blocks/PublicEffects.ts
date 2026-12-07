import { Players } from "@rbxts/services";

export type PublicEffectKey =
	"publicSpeakers" | "publicTTS" | "publicParticles" | "publicTracers" | "publicLasers" | "publicParachutes";

type Stopper = (shouldStop: (block: BlockModel) => boolean) => void;

/**
 * The server gates a public effect only when it is sent, so an effect another player's block already started
 * keeps running on this client after either player turns the setting off. Each block registers how to stop its own.
 */
export namespace PublicEffects {
	export const keys: readonly PublicEffectKey[] = [
		"publicSpeakers",
		"publicTTS",
		"publicParticles",
		"publicTracers",
		"publicLasers",
		"publicParachutes",
	];

	const stoppers = new Map<PublicEffectKey, Stopper[]>();

	export function register(key: PublicEffectKey, stopper: Stopper) {
		stoppers.getOrSet(key, () => []).push(stopper);
	}

	export function stop(key: PublicEffectKey, shouldStop: (block: BlockModel) => boolean) {
		const registered = stoppers.get(key);
		if (!registered) return;

		for (const stopper of registered) {
			stopper(shouldStop);
		}
	}

	export function ownerOf(block: BlockModel): number | undefined {
		return block.Parent?.Parent?.GetAttribute("ownerid") as number | undefined;
	}

	// The setting changes here before the server hears of it, and it keeps relaying until it does: a payload already
	// on its way would start the effect again after stop(), so each block checks this before applying one.
	const hidden = new Set<PublicEffectKey>();
	export function setShown(key: PublicEffectKey, shown: boolean) {
		if (shown) hidden.delete(key);
		else hidden.add(key);
	}
	/** Whether this client shows `block`'s effect: always its own, others' only while the setting is on */
	export function isShown(key: PublicEffectKey, block: BlockModel): boolean {
		return !hidden.has(key) || ownerOf(block) === Players.LocalPlayer?.UserId;
	}
}
