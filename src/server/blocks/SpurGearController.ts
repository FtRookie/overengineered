import { Component } from "engine/shared/component/Component";
import { fitGear, gearProfile, gearTeeth } from "shared/blocks/blocks/SpurGearBlock";
import { BlockConfigStore } from "shared/building/BlockConfigStore";
import { BlockManager } from "shared/building/BlockManager";
import type { BuildingPlot } from "shared/building/BuildingPlot";

export class SpurGearController extends Component {
	constructor(plot: BuildingPlot) {
		super();
		const isGear = (block: BlockModel) => {
			return BlockManager.manager.id.get(block) === "spurgear";
		};
		const refresh = (block: BlockModel) => {
			const teeth = gearTeeth(block);
			const previous = block.GetAttribute("GearTeeth") as number | undefined;
			const key = gearProfile(block, teeth);
			if (previous === teeth && block.GetAttribute("GearProfile") === key) return;

			// Stored scale already includes the pitch diameter. Only a new, unscaled
			// gear or a change to an initialized gear needs a diameter adjustment.
			const scale = BlockManager.manager.scale.get(block);
			const ratio = previous === undefined && scale !== undefined ? 1 : teeth / (previous ?? 12);
			block.SetAttribute("GearTeeth", teeth);
			if (ratio !== 1) {
				const newScale = (scale ?? Vector3.one).mul(new Vector3(ratio, ratio, 1));
				if (!plot.editOperation.execute([{ instance: block, position: undefined, scale: newScale }]).success) {
					block.SetAttribute("GearTeeth", previous);
					return;
				}
			}
			// Edit listeners may yield while another edit or deletion finishes.
			if (block.Parent === plot.instance && block.GetAttribute("GearTeeth") === teeth) {
				const currentKey = gearProfile(block, teeth);
				block.SetAttribute("GearProfile", currentKey);
				fitGear(block, teeth, currentKey);
			}
		};
		this.event.subscribe(plot.blockPlaced, (block) => {
			if (isGear(block)) refresh(block);
		});
		this.event.subscribe(BlockConfigStore.changed, (folder, uuid) => {
			if (folder !== plot.instance || uuid === undefined) return;
			const block = plot.tryGetBlock(uuid);
			// Placement writes config before blockPlaced, whose other listeners may yield.
			// Ignore that initial notification before scheduling any work.
			if (!block || block.GetAttribute("GearTeeth") === undefined || !isGear(block)) return;
			task.defer(() => {
				if (block.Parent === plot.instance) refresh(block);
			});
		});
	}
}
