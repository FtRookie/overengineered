import { GameMaterials } from "engine/shared/data/Materials";
import { HostedService } from "engine/shared/di/HostedService";
import { BlockManager } from "shared/building/BlockManager";
import { TagUtils } from "shared/utils/TagUtils";
import type { SharedPlots } from "shared/building/SharedPlots";

const LOOK_PREFIX = "MaterialLook";
const faces = Enum.NormalId.GetEnumItems();

/**
 * Draws a game material's look (`GameMaterial.look`) on every block in it, on every plot: a Texture on each face of
 * each part painted with the material. Created on this client only, so nothing extra replicates
 */
@injectable
export class MaterialLookRenderer extends HostedService {
	private readonly observedFolders = new Set<Instance>();
	private readonly pending = new Set<Model>();

	constructor(@inject plots: SharedPlots) {
		super();

		for (const plot of plots.plots) {
			const existing = plot.instance.FindFirstChild("Blocks");
			if (existing) this.observeBlocksFolder(existing);

			// an unclaimed plot gets its Blocks folder when it is taken
			this.event.subscribe(plot.instance.ChildAdded, (child) => {
				if (child.Name === "Blocks") this.observeBlocksFolder(child);
			});
		}
	}

	private observeBlocksFolder(blocks: Instance) {
		if (this.observedFolders.has(blocks)) return;
		this.observedFolders.add(blocks);

		for (const model of blocks.GetChildren()) {
			this.watch(model);
		}
		// connected directly: a folder and its connections go with the player who claimed the plot
		blocks.ChildAdded.Connect((model) => this.watch(model));
		blocks.Destroying.Once(() => this.observedFolders.delete(blocks));
	}

	private watch(model: Instance) {
		if (!model.IsA("Model")) return;

		this.schedule(model);

		// connected on the block itself, so destroying the block disconnects them
		model.AttributeChanged.Connect((name) => {
			if (name === "material" || name === "color") this.schedule(model);
		});

		// a fresh placement replicates part by part; parts that arrive after the first pass are caught here
		const late = model.DescendantAdded.Connect((descendant) => {
			if (descendant.IsA("BasePart")) this.schedule(model);
		});
		task.delay(10, () => late.Disconnect());
	}

	/** One redraw per block per frame, however many changes arrive in it */
	private schedule(model: Model) {
		if (this.pending.has(model)) return;
		this.pending.add(model);

		task.defer(() => {
			this.pending.delete(model);
			if (model.Parent) this.redraw(model as BlockModel);
		});
	}

	private redraw(block: BlockModel) {
		for (const descendant of block.GetDescendants()) {
			if (descendant.IsA("Texture") && descendant.Name.sub(1, LOOK_PREFIX.size()) === LOOK_PREFIX) {
				descendant.Destroy();
			}
		}

		const material = GameMaterials.get(BlockManager.manager.material.get(block));
		const look = material.look;
		if (!look) return;

		const tint = BlockManager.manager.color.get(block).color;
		for (const part of block.GetDescendants()) {
			if (!part.IsA("BasePart")) continue;
			if (part.Material !== material.engine || part.Transparency >= 1) continue;
			if (part.HasTag(TagUtils.allTags.STATIC_MATERIAL)) continue;

			for (const face of faces) {
				const texture = new Instance("Texture");
				texture.Name = `${LOOK_PREFIX}${face.Name}`;
				texture.Face = face;
				// the classic Texture property: Color3 tints it with the block's colour, and normal and roughness maps can
				// only be set by plugins (PluginOrOpenCloud), so a script-made Texture cannot be PBR
				texture.Texture = look.color;
				texture.StudsPerTileU = look.studsPerTile;
				texture.StudsPerTileV = look.studsPerTile;
				texture.Color3 = tint;
				texture.Transparency = part.Transparency;
				texture.Parent = part;
			}
		}
	}
}
