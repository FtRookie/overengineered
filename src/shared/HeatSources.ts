import { Players, RunService } from "@rbxts/services";
import { BlockManager } from "shared/building/BlockManager";
import { SharedPlots } from "shared/building/SharedPlots";

/** Set by the IR Spotlight on its lens on every client while it is lit */
export const irLitAttribute = "irLit";
/** Set by the IR Spotlight on its lens: its light's brightness and range as the lamps scale them, for a thermal view */
export const irBrightnessAttribute = "irBrightness";
export const irRangeAttribute = "irRange";

/**
 * Heat each kind of source gives off at full output, from 0 to 1. None of it is simulated: every source reads only
 * what every client can see of it (a flame, an engine's sound, a spinning rotor, a fire effect), so a machine looks
 * as hot to the other players as to its owner.
 */
const heatOf = {
	rocket: 1,
	jet: 0.8,
	fire: 0.7,
	character: 0.3,
	rotor: 0.3,
	infrared: 1,
} as const;

/** A rotor reaches its full heat at this many radians per second against its base */
const rotorFullSpeed = 10;
/** The jet engines' sound volume at full thrust, `maxSoundVolume` in JetEngineBlocks */
const jetFullVolume = 0.5;
/** Switches on or off within one second at which an IR Spotlight jams thermal seekers */
const jammingSwitches = 8;
/** Heat gets 95% of the way to a source's output in about 3 of these: 2 seconds to heat up, 8 to cool down */
const heatUpSeconds = 0.7;
const coolDownSeconds = 2.7;
/** Seconds between looks for blocks placed or removed */
const rescanInterval = 1;

export type HeatSource = {
	/** What a thermal view highlights */
	readonly adornee: Instance;
	/** Where the heat comes from */
	readonly part: BasePart;
	/** The plot owner's user id; undefined for a character's or a loose part's */
	readonly ownerId?: number;
	heat: number;
	/** Set on an IR Spotlight, whose beam leaves `part` along its +Z axis */
	readonly infrared?: true;
	/** An IR Spotlight switched on and off fast enough to jam thermal seekers */
	jamming?: boolean;
	/** Whether an IR Spotlight is on now; its heat lags behind */
	lit?: boolean;
	/** An IR Spotlight's light, as the lamps send theirs */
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
const lagged = (output: (dt: number) => number | undefined): ((dt: number) => number) => {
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

const classify = (model: BlockModel, blockList: BlockList, ownerId: number | undefined): Tracked | undefined => {
	if (BlockManager.manager.id.get(model) === "irspotlight") {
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
				return lit ? heatOf.infrared : 0;
			}),
		};
		return source;
	}

	const rocket = model.FindFirstChild("EffectEmitter")?.FindFirstChild("Fire");
	if (rocket?.IsA("ParticleEmitter")) {
		const id = BlockManager.manager.id.get(model);
		const template = blockList.blocks[id]?.model.FindFirstChild("EffectEmitter")?.FindFirstChild("Fire") as
			ParticleEmitter | undefined;
		// the plume's life is the asset's times √(smallest scale) times the throttle (RocketEngineBlocks)
		const scale = math.sqrt(BlockManager.manager.scale.get(model)?.findMin() ?? 1);
		const fullLifetime = (template?.Lifetime.Max ?? rocket.Lifetime.Max) * scale;
		const part = rocket.Parent as BasePart;

		return {
			adornee: model,
			part,
			ownerId,
			heat: 0,
			sample: lagged(() =>
				rocket.Enabled && fullLifetime > 0
					? heatOf.rocket * math.clamp(rocket.Lifetime.Max / fullLifetime, 0, 1)
					: 0,
			),
		};
	}

	const shaft = model.FindFirstChild("TurbineShaft");
	const idle = shaft?.FindFirstChild("Idle");
	if (shaft?.IsA("BasePart") && idle?.IsA("Sound")) {
		return {
			adornee: model,
			part: shaft,
			ownerId,
			heat: 0,
			sample: lagged(() => (idle.Playing ? heatOf.jet * math.clamp(idle.Volume / jetFullVolume, 0, 1) : 0)),
		};
	}

	const base = model.FindFirstChild("Base");
	const attach = model.FindFirstChild("Attach");
	if (base?.IsA("BasePart") && attach?.IsA("BasePart") && base.FindFirstChildOfClass("HingeConstraint")) {
		let previous: CFrame | undefined;
		return {
			adornee: model,
			part: attach,
			ownerId,
			heat: 0,
			sample: lagged((dt) => {
				const relative = base.CFrame.ToObjectSpace(attach.CFrame);
				const last = previous;
				previous = relative;
				if (!last || dt <= 0) return undefined;

				const [, angle] = last.ToObjectSpace(relative).ToAxisAngle();
				return heatOf.rotor * math.clamp(math.abs(angle) / dt / rotorFullSpeed, 0, 1);
			}),
		};
	}
};

let users = 0;
let blockList: BlockList | undefined;
let stepConnection: RBXScriptConnection | undefined;
const fireConnections: RBXScriptConnection[] = [];
let sinceRescan = math.huge;

/** Every block seen, its source or false when it gives off no heat */
const blocks = new Map<BlockModel, Tracked | false>();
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
			if (!blocks.has(block)) blocks.set(block, (blockList && classify(block, blockList, ownerId)) ?? false);
		}
	}
	for (const [block] of blocks) {
		if (!seen.has(block)) blocks.delete(block);
	}

	const players = new Set<Model>();
	for (const player of Players.GetPlayers()) {
		const character = player.Character;
		const root = character?.FindFirstChild("HumanoidRootPart");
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
const trackFire = (descendant: Instance) => {
	if (descendant.GetAttribute("_FireEffect") !== true) return;

	const part = descendant.Parent;
	if (!part?.IsA("BasePart") || burning.has(part)) return;
	burning.set(part, { adornee: part, part, heat: 0, sample: lagged(() => (isBurning(part) ? heatOf.fire : 0)) });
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
		if (source && source.part.Parent) collect(source);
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
				fireConnections.push(plot.instance.DescendantAdded.Connect(trackFire));
				for (const descendant of plot.instance.GetDescendants()) trackFire(descendant);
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
