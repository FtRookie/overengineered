import { Players, RunService } from "@rbxts/services";
import { BlockManager } from "shared/building/BlockManager";
import { SharedPlots } from "shared/building/SharedPlots";
import { PerspectiveService } from "shared/PerspectiveService";

/** Set by the IR Spotlight on its lens on every client while it is lit */
export const irLitAttribute = "irLit";
/** Set by the IR Spotlight on its lens: its light's brightness and range as the lamps scale them, for a thermal view */
export const irBrightnessAttribute = "irBrightness";
export const irRangeAttribute = "irRange";
/** Set on its model by a block whose heat is of the `work` kind, on every client: the work it is doing now */
export const heatWorkAttribute = "heatWork";

/**
 * Heat of the sources that are not blocks, from 0 to 1. None of the heat is simulated: every source reads only what
 * every client can see of it (a flame, an engine's sound, a spinning rotor, a fire effect), so a machine looks as hot
 * to the other players as to its owner.
 */
export const heatOf = {
	fire: 0.7,
	character: 0.3,
} as const;

/**
 * How a block gives off heat, set as `heat` on its definition: `generation` heat for each unit of the work its kind
 * reads, up to `max`, from 0 to 1. Each kind reads:
 * - `rocket`: the ParticleEmitter `EffectEmitter.Fire`, its plume's lifetime as a fraction of the template's
 * - `jet`: the `Idle` sound under the `TurbineShaft` part, its volume
 * - `rotor`: the model's child named `part` turning against its `Base` part, in radians per second
 * - `infrared`: the `GlowingPart` lens, 1 while an IR Spotlight lights it and 0 while not
 * - `work`: the model's PrimaryPart, by the number the block sets as {@link heatWorkAttribute} on its model
 */
export type BlockHeat = {
	readonly generation: number; // heat per unit of work
	readonly max: number;
	// Children of the model that redden after a few seconds of work, on a `rocket` or a `jet`
	readonly glow?: readonly string[];
} & (
	| { readonly kind: "rocket" }
	| { readonly kind: "jet" }
	| { readonly kind: "rotor"; readonly part: string }
	| { readonly kind: "infrared" }
	| { readonly kind: "work" }
);

/** Heat a block gives off while doing `work`, as its {@link BlockHeat} reads it */
export const heatAt = (heat: BlockHeat, work: number): number => math.min(heat.max, heat.generation * work);

/** Switches on or off within one second at which an IR Spotlight jams thermal seekers */
const jammingSwitches = 8;
/** Heat gets 95% of the way to a source's output in about 3 of these: 2 seconds to heat up, 8 to cool down */
const heatUpSeconds = 0.7;
const coolDownSeconds = 2.7;
/** Seconds between looks for blocks placed or removed */
const rescanInterval = 1;

export type HeatSource = {
	readonly adornee: Instance; // what a thermal view highlights
	readonly part: BasePart; // where the heat comes from
	readonly ownerId?: number; // the plot owner's user id; undefined for a character's or a loose part's
	heat: number;
	readonly infrared?: true; // set on an IR Spotlight, whose beam leaves `part` along its +Z axis
	jamming?: boolean; // an IR Spotlight switched on and off fast enough to jam thermal seekers
	lit?: boolean; // whether an IR Spotlight is on now; its heat lags behind
	// An IR Spotlight's light, as the lamps send theirs
	brightness?: number;
	range?: number;
};

type Tracked = HeatSource & {
	readonly sample: (dt: number) => number;
};

/**
 * Heat that follows `output` with a delay, so a source warms up and cools off; the first reading is taken as it is.
 * An output of undefined has nothing to measure yet and leaves the heat where it is.
 */
export const lagged = (output: (dt: number) => number | undefined): ((dt: number) => number) => {
	let heat: number | undefined;
	return (dt) => {
		const target = output(dt);
		if (target === undefined) return heat ?? 0;
		if (heat === undefined) {
			heat = target;
			return heat;
		}

		const seconds = target > heat ? heatUpSeconds : coolDownSeconds;
		heat += (target - heat) * (1 - math.exp(-dt / seconds));
		// the remainder of a cooled source would otherwise keep it listed forever
		if (target === 0 && heat < 0.01) heat = 0;
		return heat;
	};
};

const infrared = (model: BlockModel, ownerId: number | undefined, heat: BlockHeat): Tracked | undefined => {
	const lens = model.FindFirstChild("GlowingPart");
	if (!lens?.IsA("BasePart")) return;

	let lit = false;
	const switches: number[] = [];
	const source: Tracked = {
		adornee: model,
		part: lens,
		ownerId,
		heat: 0,
		infrared: true,
		jamming: false,
		lit: false,
		sample: lagged(() => {
			const now = os.clock();
			const isLit = lens.GetAttribute(irLitAttribute) === true;
			if (isLit !== lit) {
				lit = isLit;
				switches.push(now);
			}
			while (switches.size() > 0 && now - switches[0] > 1) switches.remove(0);

			source.jamming = switches.size() >= jammingSwitches;
			source.lit = lit;
			const brightness = lens.GetAttribute(irBrightnessAttribute);
			const range = lens.GetAttribute(irRangeAttribute);
			source.brightness = typeIs(brightness, "number") ? brightness : 0;
			source.range = typeIs(range, "number") ? range : 0;
			return heatAt(heat, lit ? 1 : 0);
		}),
	};
	return source;
};

const rocketWork = (model: BlockModel, block: Block) => {
	const fire = model.FindFirstChild("EffectEmitter")?.FindFirstChild("Fire");
	if (!fire?.IsA("ParticleEmitter")) return;

	const template = block.model.FindFirstChild("EffectEmitter")?.FindFirstChild("Fire") as ParticleEmitter | undefined;
	// the plume's life is the asset's times √(smallest scale) times the throttle (RocketEngineBlocks)
	const scale = math.sqrt(BlockManager.manager.scale.get(model)?.findMin() ?? 1);
	const fullLifetime = (template?.Lifetime.Max ?? fire.Lifetime.Max) * scale;

	const work = () => (fire.Enabled && fullLifetime > 0 ? fire.Lifetime.Max / fullLifetime : 0);
	return { part: fire.Parent as BasePart, work };
};

const jetWork = (model: BlockModel) => {
	const shaft = model.FindFirstChild("TurbineShaft");
	const idle = shaft?.FindFirstChild("Idle");
	if (!shaft?.IsA("BasePart") || !idle?.IsA("Sound")) return;

	return { part: shaft, work: () => (idle.Playing ? idle.Volume : 0) };
};

const engine = (
	model: BlockModel,
	ownerId: number | undefined,
	heat: BlockHeat,
	source: { readonly part: BasePart; readonly work: () => number } | undefined,
): Tracked | undefined =>
	source && {
		adornee: model,
		part: source.part,
		ownerId,
		heat: 0,
		sample: lagged(() => heatAt(heat, source.work())),
	};

/** What a rocket or jet reads for its heat, in the units of its {@link BlockHeat}; undefined for other blocks */
export const heatWorkOf = (model: BlockModel, block: Block): (() => number) | undefined => {
	if (block.heat?.kind === "rocket") return rocketWork(model, block)?.work;
	if (block.heat?.kind === "jet") return jetWork(model)?.work;
};

const rotor = (
	model: BlockModel,
	ownerId: number | undefined,
	heat: BlockHeat,
	partName: string,
): Tracked | undefined => {
	const base = model.FindFirstChild("Base");
	const part = model.FindFirstChild(partName);
	if (!base?.IsA("BasePart") || !part?.IsA("BasePart")) return;

	let previous: CFrame | undefined;
	return {
		adornee: model,
		part,
		ownerId,
		heat: 0,
		sample: lagged((dt) => {
			const relative = base.CFrame.ToObjectSpace(part.CFrame);
			const last = previous;
			previous = relative;
			if (!last || dt <= 0) return undefined;

			const [, angle] = last.ToObjectSpace(relative).ToAxisAngle();
			return heatAt(heat, math.abs(angle) / dt);
		}),
	};
};

const work = (model: BlockModel, ownerId: number | undefined, heat: BlockHeat): Tracked | undefined => {
	const part = model.PrimaryPart;
	if (!part) return;

	return {
		adornee: model,
		part,
		ownerId,
		heat: 0,
		sample: lagged(() => {
			const doing = model.GetAttribute(heatWorkAttribute);
			return heatAt(heat, typeIs(doing, "number") ? doing : 0);
		}),
	};
};

/** False for a block that gives off no heat, undefined while the parts its heat is read from are not there */
const classify = (
	model: BlockModel,
	blockList: BlockList,
	ownerId: number | undefined,
): Tracked | false | undefined => {
	const block = blockList.blocks[BlockManager.manager.id.get(model)];
	const heat = block?.heat;
	if (!block || !heat) return false;

	switch (heat.kind) {
		case "infrared":
			return infrared(model, ownerId, heat);
		case "rocket":
			return engine(model, ownerId, heat, rocketWork(model, block));
		case "jet":
			return engine(model, ownerId, heat, jetWork(model));
		case "rotor":
			return rotor(model, ownerId, heat, heat.part);
		case "work":
			return work(model, ownerId, heat);
	}
};

let users = 0;
let blockList: BlockList | undefined;
let stepConnection: RBXScriptConnection | undefined;
const fireConnections: RBXScriptConnection[] = [];
let sinceRescan = math.huge;

/** Every block classified, the ones that give off no heat included */
const classified = new Set<BlockModel>();
const blocks = new Map<BlockModel, Tracked>();
const burning = new Map<BasePart, Tracked>();
const characters = new Map<Model, Tracked>();
const live: HeatSource[] = [];
const jammers: HeatSource[] = [];

const rescan = () => {
	const seen = new Set<BlockModel>();
	for (const plot of SharedPlots.instance.plots) {
		// not getBlocks: it waits for the folder, which an empty plot does not have, and this runs in a physics step
		const folder = plot.instance.FindFirstChild("Blocks");
		if (!folder) continue;

		const ownerId = plot.ownerId.get();
		for (const block of folder.GetChildren() as BlockModel[]) {
			seen.add(block);
			if (!blockList || classified.has(block)) continue;

			const source = classify(block, blockList, ownerId);
			if (source === undefined) continue; // a model can replicate before its children, so the next scan retries
			classified.add(block);
			if (source) blocks.set(block, source);
		}
	}
	for (const block of classified) {
		if (seen.has(block)) continue;
		classified.delete(block);
		blocks.delete(block);
	}

	const players = new Set<Model>();
	for (const player of Players.GetPlayers()) {
		const character = player.Character;
		const root = PerspectiveService.rootOf(player);
		if (!character || !root?.IsA("BasePart")) continue;

		players.add(character);
		if (characters.get(character)?.part === root) continue;
		characters.set(character, {
			adornee: character,
			part: root,
			heat: 0,
			sample: lagged(() => heatOf.character),
		});
	}
	for (const [character] of characters) {
		if (!players.has(character)) characters.delete(character);
	}
};

const isBurning = (part: BasePart) => {
	for (const child of part.GetChildren()) {
		if (child.GetAttribute("_FireEffect") === true) return true;
	}
	return false;
};

/** FireEffect tags what it parents to a burning part; the part cools off once all of it fades or is put out */
const trackFire = (descendant: Instance, ownerId: number | undefined) => {
	if (descendant.GetAttribute("_FireEffect") !== true) return;

	const part = descendant.Parent;
	if (!part?.IsA("BasePart") || burning.has(part)) return;
	burning.set(part, {
		adornee: part,
		part,
		ownerId,
		heat: 0,
		sample: lagged(() => (isBurning(part) ? heatOf.fire : 0)),
	});
};

const step = (dt: number) => {
	sinceRescan += dt;
	if (sinceRescan >= rescanInterval) {
		sinceRescan = 0;
		rescan();
	}

	live.clear();
	jammers.clear();
	const collect = (source: Tracked) => {
		source.heat = source.sample(dt);
		if (source.heat > 0) live.push(source);
		if (source.jamming) jammers.push(source);
	};

	for (const [, source] of blocks) {
		if (source.part.Parent) collect(source);
	}
	for (const [part, source] of burning) {
		if (!part.Parent) {
			burning.delete(part);
			continue;
		}

		collect(source);
		if (source.heat === 0) burning.delete(part);
	}
	for (const [, source] of characters) collect(source);
};

export namespace HeatSources {
	/**
	 * Starts tracking heat on this client until the returned function is called. Tracking runs while anything holds
	 * it, so nothing is scanned while no thermal block is in use.
	 */
	export function acquire(list: BlockList): () => void {
		blockList = list;
		users++;
		if (users === 1) {
			sinceRescan = math.huge;
			stepConnection = RunService.PostSimulation.Connect(step);
			for (const plot of SharedPlots.instance.plots) {
				fireConnections.push(plot.instance.DescendantAdded.Connect((d) => trackFire(d, plot.ownerId.get())));
				for (const descendant of plot.instance.GetDescendants()) trackFire(descendant, plot.ownerId.get());
			}
		}

		let released = false;
		return () => {
			if (released) return;
			released = true;

			users--;
			if (users !== 0) return;

			stepConnection?.Disconnect();
			stepConnection = undefined;
			for (const connection of fireConnections) connection.Disconnect();
			fireConnections.clear();
			classified.clear();
			blocks.clear();
			burning.clear();
			characters.clear();
			live.clear();
			jammers.clear();
		};
	}

	/** Every source giving off heat as of the last physics step; read it, do not keep it */
	export function current(): readonly HeatSource[] {
		return live;
	}

	/** Every IR Spotlight jamming thermal seekers as of the last physics step, lit or not; read it, do not keep it */
	export function jamming(): readonly HeatSource[] {
		return jammers;
	}
}
