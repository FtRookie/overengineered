import { HostedService } from "engine/shared/di/HostedService";
import { BlockManager } from "shared/building/BlockManager";
import { heatAt, heatWorkOf } from "shared/HeatSources";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { SharedPlots } from "shared/building/SharedPlots";

/** Seconds between looks at the engines, and so between steps of their color */
const STEP_SECONDS = 0.1;
/** An engine gets 63% of the way to its heat in this many seconds, up and down */
const WARM_UP_SECONDS = 3;
const COOL_DOWN_SECONDS = 3;
/** The heat, of its engine's most, at which the glow begins: about 2 seconds into a full burn */
const GLOW_FROM = 0.5;
/** A black body's color at 1000 K, as the glow begins, and at 1300 K; Neon draws the second as one at about 1450 K */
const WARM = new Color3(1, 0.19, 0);
const HOT = new Color3(1, 0.34, 0);
/** The glow from which a rocket's parts are Neon: sooner, the light metal they still are would shine white */
const NEON_FROM = 0.5;
/** What a textured part reddens from: its texture hides its color, so it is off while the part glows */
const UNTEXTURED = new Color3(0.15, 0.15, 0.15);

type Painted = {
	readonly color: Color3;
	/** Set on a textured part */
	readonly texture?: string;
	readonly material: Enum.Material;
	/** What this last left on the part: another color there means damage heat, fire or paint owns the part's look now */
	left: Color3;
};
type Engine = {
	readonly parts: readonly BasePart[];
	readonly rocket: boolean;
	/** How hard it runs now, 0 to 1 */
	readonly work: () => number;
	warmth: number;
	glow: number;
	readonly painted: Map<BasePart, Painted>;
};

/** Reddens the parts engines name as their heat's `glow` as they run. Looks only: it reads no damage heat and adds none */
@injectable
export class EngineGlowController extends HostedService {
	/** False until its parts have arrived */
	private readonly engines = new Map<BlockModel, Engine | false>();
	private running = false;
	private shown = false;

	constructor(
		@inject private readonly blockList: BlockList,
		@inject plots: SharedPlots,
		@inject playerData: PlayerDataStorage,
	) {
		super();

		for (const { instance } of plots.plots) {
			const blocks = instance.FindFirstChild("Blocks");
			if (blocks) this.watch(blocks);
			// an unclaimed plot has no folder yet
			this.event.subscribe(instance.ChildAdded, (child) => {
				if (child.Name === "Blocks") this.watch(child);
			});
		}

		this.event.subscribeObservable(
			playerData.config.createBased((c) => c.graphics.logicEffects),
			(shown) => {
				this.shown = shown;
				if (shown) return this.run();

				for (const [, engine] of this.engines) {
					if (!engine) continue;
					engine.warmth = 0;
					this.paint(engine, 0);
				}
			},
			true,
		);
	}

	private watch(blocks: Instance) {
		const add = (block: Instance) => {
			if (!block.IsA("Model")) return;
			const heat = this.blockList.blocks[BlockManager.manager.id.get(block as BlockModel)]?.heat;
			if (!heat?.glow) return;

			this.engines.set(block as BlockModel, false);
			this.run();
		};
		for (const block of blocks.GetChildren()) add(block);
		blocks.ChildAdded.Connect(add);
		blocks.ChildRemoved.Connect((block) => this.engines.delete(block as BlockModel));
	}

	private run() {
		if (this.running || !this.shown || this.engines.isEmpty()) return;

		this.running = true;
		task.spawn(() => {
			while (this.shown && !this.engines.isEmpty() && !this.isDestroyed()) this.step(task.wait(STEP_SECONDS));
			this.running = false;
		});
	}

	private engineOf(model: BlockModel): Engine | undefined {
		const block = this.blockList.blocks[BlockManager.manager.id.get(model)];
		const heat = block?.heat;
		const work = block && heatWorkOf(model, block);
		if (!heat?.glow || !work) return;

		const parts = heat.glow.mapFiltered((name) => {
			const part = model.FindFirstChild(name);
			return part?.IsA("BasePart") ? part : undefined;
		});
		if (parts.size() !== heat.glow.size()) return;

		return {
			parts,
			rocket: heat.kind === "rocket",
			work: () => heatAt(heat, work()) / heat.max,
			warmth: 0,
			glow: 0,
			painted: new Map(),
		};
	}

	private step(dt: number) {
		for (const [model, known] of this.engines) {
			const engine = known || this.engineOf(model);
			if (!engine) continue;
			if (!known) this.engines.set(model, engine);

			const work = engine.work();
			if (work === 0 && engine.warmth === 0) continue;

			const seconds = work > engine.warmth ? WARM_UP_SECONDS : COOL_DOWN_SECONDS;
			engine.warmth += (work - engine.warmth) * (1 - math.exp(-dt / seconds));
			if (work === 0 && engine.warmth < 0.01) engine.warmth = 0;

			const glow = math.clamp((engine.warmth - GLOW_FROM) / (0.95 - GLOW_FROM), 0, 1);
			if (glow !== engine.glow) this.paint(engine, glow);
		}
	}

	private paint(engine: Engine, glow: number) {
		engine.glow = glow;
		for (const part of engine.parts) {
			let painted = engine.painted.get(part);
			if (!painted) {
				if (glow === 0) continue;
				const texture = part.IsA("MeshPart") && part.TextureID !== "" ? part.TextureID : undefined;
				painted = { color: part.Color, texture, material: part.Material, left: part.Color };
				engine.painted.set(part, painted);
			}
			if (part.Color !== painted.left) {
				// something else painted it, as fire does, and its look goes with that color
				if (painted.texture !== undefined) (part as MeshPart).TextureID = painted.texture;
				if (engine.rocket) part.Material = painted.material;
				continue;
			}

			if (painted.texture !== undefined) (part as MeshPart).TextureID = glow === 0 ? painted.texture : "";
			const cold = painted.texture !== undefined && glow > 0 ? UNTEXTURED : painted.color;
			part.Color = cold.Lerp(WARM.Lerp(HOT, glow), glow);
			if (engine.rocket) part.Material = glow >= NEON_FROM ? Enum.Material.Neon : painted.material;
			// read back, as the engine rounds a part's color
			painted.left = part.Color;
			if (glow === 0) engine.painted.delete(part);
		}
	}
}
