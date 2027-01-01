import { ReplicatedStorage } from "@rbxts/services";
import { hiddenBlockGroups, isGroupHidden, isInOpenGroup, openBlockGroup } from "client/CursorService";
import { Action } from "engine/client/Action";
import { Interface } from "engine/client/gui/Interface";
import { Keybinds } from "engine/client/Keybinds";
import { Component } from "engine/shared/component/Component";
import { ComponentInstance } from "engine/shared/component/ComponentInstance";
import { ComponentStateContainer } from "engine/shared/component/ComponentStateContainer";
import { Transforms } from "engine/shared/component/Transforms";
import { Element } from "engine/shared/Element";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { BlockManager } from "shared/building/BlockManager";
import { PlotWelder } from "shared/building/PlotWelder";
import { SharedPlot } from "shared/building/SharedPlot";
import { Colors } from "shared/Colors";
import { PerspectiveService } from "shared/PerspectiveService";
import { PartUtils } from "shared/utils/PartUtils";
import type { MainScreenLayout } from "client/gui/MainScreenLayout";
import type { ActionController } from "client/modes/build/ActionController";
import type { PlayerDataStorageRemotes } from "shared/remotes/PlayerDataRemotes";

/** A block's drawn weld regions, and what they were built from */
type DrawnRegions = {
	readonly pivot: CFrame;
	readonly scale: Vector3 | undefined;
	readonly customData: unknown;
	readonly parts: readonly BasePart[];
};

@injectable
export class WeldVisualizer extends Component {
	private readonly viewportFrame: ViewportFrame;

	private readonly free: Part[] = [];
	private readonly rendered: Part[] = [];
	private readonly regions = new Map<BlockModel, DrawnRegions>();
	private machineCOM: Model | undefined;

	constructor(
		parent: Instance,
		@inject actionController: ActionController,
		@inject playerRemotes: PlayerDataStorageRemotes,
		@inject blockList: BlockList,
	) {
		super();

		const prefab = Element.create("Part", {
			Anchored: true,
			CanCollide: false,
			CanQuery: false,
			CanTouch: false,
			CastShadow: false,

			Material: Enum.Material.SmoothPlastic,
			Transparency: 0.2,
			Shape: Enum.PartType.Cylinder,
			Color: Colors.red,
		});

		this.viewportFrame = Element.create("ViewportFrame", {
			Name: "Welds",
			Size: UDim2.fromScale(1, 1),
			CurrentCamera: PerspectiveService.camera(),
			Transparency: 1,
			Ambient: Colors.white,
			LightColor: Colors.white,
			ZIndex: -1000,
			Parent: Interface.getInterface(),
		});
		ComponentInstance.init(this, this.viewportFrame);

		// beside the Blocks folder: everything inside it is taken for a block
		const regionsFolder = Element.create("Folder", { Name: "WeldRegions", Parent: parent.Parent });
		this.onDestroy(() => regionsFolder.Destroy());

		const startFrame = () => {
			for (const item of this.rendered) {
				this.free.push(item);
				item.Parent = undefined;
			}

			this.rendered.clear();
		};
		const removeRegions = (block: BlockModel) => {
			for (const part of this.regions.get(block)?.parts ?? []) part.Destroy();
			this.regions.delete(block);
		};
		const nextWeldInstance = (): Part => {
			const item = this.free.pop() ?? prefab.Clone();

			this.rendered.push(item);
			item.Parent = this.viewportFrame;
			return item;
		};

		const update = () => {
			if (!this.machineCOM) {
				this.machineCOM = ReplicatedStorage.Assets.Helpers.CenterOfMassMachine.Clone();
				this.machineCOM.Parent = this.viewportFrame;
			}

			startFrame();

			const drawWeld = (weld: WeldConstraint) => {
				const block1 = BlockManager.tryGetBlockModelByPart(weld.Part0);
				const block2 = BlockManager.tryGetBlockModelByPart(weld.Part1);
				if (!block1 || !block2 || block1 === block2) {
					return;
				}
				// a weld to a hidden block is hidden with it; with a group open, only the welds touching it are drawn
				if (isGroupHidden(block1) || isGroupHidden(block2)) return;
				if (!isInOpenGroup(block1) && !isInOpenGroup(block2)) return;

				const pos1 = block1.GetPivot().Position;
				const pos2 = block2.GetPivot().Position;

				const cloned = nextWeldInstance();
				cloned.Parent = this.viewportFrame;

				const distance = pos1.sub(pos2).Magnitude;
				cloned.Size = new Vector3(distance - 0.4, 0.07, 0.07);
				cloned.CFrame = new CFrame(pos2, pos1)
					.mul(new CFrame(0, 0, -distance / 2))
					.mul(CFrame.Angles(0, math.rad(90), 0));
			};

			// each block's weld regions, sized as the welder sizes them
			const drawRegions = (block: BlockModel) => {
				const pivot = block.GetPivot();
				const scale = BlockManager.manager.scale.get(block);
				// unparsed: only compared
				const customData = block.GetAttribute("customData");
				const drawn = this.regions.get(block);
				if (
					drawn &&
					drawn.pivot === pivot &&
					drawn.scale === scale &&
					drawn.customData === customData &&
					// these depend on the block's settings too
					!blockList.blocks[BlockManager.manager.id.get(block)]?.weldRegionsOf
				) {
					return;
				}

				removeRegions(block);
				const model = PlotWelder.buildRegions(block, blockList);
				if (!model) return;

				const parts: BasePart[] = [];
				for (const part of model.GetDescendants()) {
					if (!part.IsA("BasePart")) continue;

					part.Material = Enum.Material.SmoothPlastic;
					part.Color = Colors.green;
					part.Transparency = 0;
					part.Anchored = true;
					part.CanCollide = false;
					part.CanQuery = false;
					part.CanTouch = false;
					part.CastShadow = false;
					part.Parent = regionsFolder;
					parts.push(part);
				}
				model.Destroy();
				this.regions.set(block, { pivot, scale, customData, parts });
			};

			const visible = new Set<BlockModel>();
			const blocks = parent.GetChildren() as BlockModel[];
			for (const block of blocks) {
				PartUtils.applyToAllDescendantsOfType("WeldConstraint", block, drawWeld);
				if (isGroupHidden(block) || !isInOpenGroup(block)) continue;

				visible.add(block);
				drawRegions(block);
			}
			for (const [block] of this.regions) {
				if (!visible.has(block)) removeRegions(block);
			}
		};

		const clear = () => {
			for (const b of this.rendered) {
				b.Destroy();
			}

			this.rendered.clear();

			for (const [block] of this.regions) removeRegions(block);
		};

		this.event.subscribe(actionController.onRedo, update);
		this.event.subscribe(actionController.onUndo, update);
		this.event.subscribe(playerRemotes.slots.load.sent, clear);
		this.event.subscribe(playerRemotes.slots.load.completed, (v) => (v.success ? update() : undefined));
		this.event.subscribe(SharedPlot.anyChanged, (plot) => {
			if (plot.instance === parent.Parent) update();
		});
		this.event.subscribeObservable(openBlockGroup, update);
		this.event.subscribe(hiddenBlockGroups.changed, update);

		this.onEnabledStateChange((enabled) => {
			if (enabled) update();
			else clear();
		});
	}
}

const toggleKeybind = Keybinds.registerDefinition("buildMode_welds", ["Build mode", "Show welds"], []);

@injectable
export class WeldVisualizerController extends Component {
	constructor(
		@inject mainScreen: MainScreenLayout,
		@inject plot: SharedPlot,
		@inject actionController: ActionController,
		@inject playerRemotes: PlayerDataStorageRemotes,
		@inject keybinds: Keybinds,
		@inject blockList: BlockList,
	) {
		super();

		const visualizerState = ComponentStateContainer.create(
			this,
			new WeldVisualizer(plot.instance.WaitForChild("Blocks"), actionController, playerRemotes, blockList),
		);

		const enabledByButton = new ObservableValue(false);
		visualizerState.subscribeAndFrom({ enabledByButton });
		const toggle = this.parent(new Action(() => enabledByButton.toggle()));
		toggle.initKeybind(keybinds.fromDefinition(toggleKeybind));
		const button = this.parentGui(mainScreen.addTopRightButton("CenterOfMass", 84532983912875)) //
			.subscribeToAction(toggle);

		this.event.subscribeObservable(
			visualizerState,
			(enabled) =>
				Transforms.create()
					.transform(button.instance, "Transparency", enabled ? 0 : 0.5, Transforms.commonProps.quadOut02)
					.run(button.instance),
			true,
		);
	}
}
