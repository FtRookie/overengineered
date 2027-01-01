import { Workspace } from "@rbxts/services";
import { GameMaterials } from "engine/shared/data/Materials";
import { Instances } from "engine/shared/fixes/Instances";
import { BlockManager } from "shared/building/BlockManager";
import { PartUtils } from "shared/utils/PartUtils";
import { TagUtils } from "shared/utils/TagUtils";
import type { GameMaterial, GameMaterialId } from "engine/shared/data/Materials";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";
import type { ReadonlyPlot } from "shared/building/ReadonlyPlot";

/** What a save reads a block with no stored color as */
const defaultColor: Color4 = { color: Color3.fromRGB(255, 255, 255), alpha: 1 };

/** Methods for editing the building */
export namespace SharedBuilding {
	export function getBlocksConnectedByLogicToMulti(
		blocks: readonly PlacedBlockData[],
		uuids: ReadonlySet<BlockUuid>,
	) {
		const result = new Map<
			BlockUuid,
			(readonly [PlacedBlockData, BlockConnectionName, BlockLogicTypes.WireValue])[]
		>();
		for (const otherblock of blocks) {
			if (!otherblock.config) continue;

			for (const [connectionName, cfg] of pairs(otherblock.config)) {
				if (cfg.type !== "wire") continue;
				const connection = cfg.config;

				if (!uuids.has(connection.blockUuid)) continue;

				let ret = result.get(connection.blockUuid);
				if (!ret) {
					result.set(connection.blockUuid, (ret = []));
				}

				ret.push([otherblock, connectionName as BlockConnectionName, connection] as const);
			}
		}

		return result;
	}

	/** Returns `config` with `connectionName` un-wired — restored to its pre-wire value, or removed */
	export function withLogicDisconnected(
		config: PlacedBlockConfig | undefined,
		connectionName: BlockConnectionName,
	): PlacedBlockConfig {
		const copy = { ...config };
		const cfg = copy[connectionName];
		if (cfg && cfg.type === "wire") {
			// either set it to the previous config, or delete the key by setting it to nil
			if (!cfg.config.prevConfig || cfg.config.prevConfig.type === "wire") {
				delete copy[connectionName];
			} else {
				copy[connectionName] = cfg.config.prevConfig;
			}
		}

		return copy;
	}

	export function calculateScale(block: Model, original: Model): Vector3 {
		return block.PrimaryPart!.Size.div(original.PrimaryPart!.Size);
	}

	interface ScalePlanPart {
		readonly size: Vector3;
		/** The part's axes and position, from the asset's pivot */
		readonly axisX: Vector3;
		readonly axisY: Vector3;
		readonly axisZ: Vector3;
		readonly offset: Vector3;
	}
	interface ScalePlanAttachment {
		readonly position: Vector3;
		readonly parentRotation: CFrame;
	}
	interface ScalePlanEntry {
		/** Index of the parent among the instances found so far, 0 being the model */
		readonly parent: number;
		readonly name: string;
		readonly part?: ScalePlanPart;
		readonly attachment?: ScalePlanAttachment;
	}

	const scalePlans = new Map<BlockModel, readonly ScalePlanEntry[]>();
	/** Every descendant of the asset, parents first, with what scaling reads from it */
	const scalePlanOf = (originalModel: BlockModel): readonly ScalePlanEntry[] => {
		let plan = scalePlans.get(originalModel);
		if (plan) return plan;

		const entries: ScalePlanEntry[] = [];
		const center = originalModel.GetPivot();
		const add = (origInstance: Instance, parent: number) => {
			for (const origChild of origInstance.GetChildren()) {
				let part: ScalePlanPart | undefined;
				let attachment: ScalePlanAttachment | undefined;
				if (origChild.IsA("Attachment")) {
					attachment = {
						position: origChild.Position,
						parentRotation: (origChild.Parent! as BasePart).CFrame.Rotation.Inverse(),
					};
				} else if (origChild.IsA("BasePart")) {
					const offset = center.ToObjectSpace(origChild.CFrame);
					part = {
						size: origChild.Size,
						axisX: offset.XVector,
						axisY: offset.YVector,
						axisZ: offset.ZVector,
						offset: offset.Position,
					};
				}

				entries.push({ parent, name: origChild.Name, part, attachment });
				add(origChild, entries.size());
			}
		};
		add(originalModel, 0);

		scalePlans.set(originalModel, (plan = entries));
		return plan;
	};
	// each side grows by the length its own axis is stretched to, so a part at an angle keeps its proportions under a
	// uniform scale
	const scaledSize = (part: ScalePlanPart, scale: Vector3): Vector3 =>
		part.size.mul(
			new Vector3(
				part.axisX.mul(scale).Magnitude,
				part.axisY.mul(scale).Magnitude,
				part.axisZ.mul(scale).Magnitude,
			),
		);
	const scaledAttachment = (attachment: ScalePlanAttachment, scale: Vector3): Vector3 =>
		attachment.position.mul(attachment.parentRotation.mul(scale).Abs());

	export function scale(block: BlockModel, originalModel: BlockModel, scale: Vector3 | undefined) {
		scale ??= Vector3.one;

		const blockCenter = block.GetPivot();
		const plan = scalePlanOf(originalModel);

		// assuming no duplicate instance names on a single layer
		const instances: Instance[] = [block];
		for (const { parent, name, part, attachment } of plan) {
			const child = instances[parent].WaitForChild(name);
			instances.push(child);

			if (attachment && child.IsA("Attachment")) {
				child.Position = scaledAttachment(attachment, scale);
			} else if (part && child.IsA("BasePart")) {
				child.Size = scaledSize(part, scale);
				child.Position = blockCenter.PointToWorldSpace(part.offset.mul(scale));
			}
		}
	}

	/**
	 * A block found against its asset once, to be moved and scaled many times. Its WeldConstraints keep the offsets
	 * they had (only {@link scale} updates those), so this is for showing an edit the server applies afterwards.
	 */
	export interface BlockPreview {
		readonly block: BlockModel;
		readonly originalModel: BlockModel;
		/** Unset when the block is moved as a whole: a nested model's pivot does not follow BulkMoveTo */
		readonly parts?: readonly BasePart[];
		/** Of `parts`, from the block's pivot */
		readonly offsets: CFrame[];
		/** The asset's side of the first of `parts`, with their rotations from the block's pivot */
		readonly scaled: readonly ScalePlanPart[];
		readonly rotations: readonly CFrame[];
		readonly attachments: readonly Attachment[];
		readonly scaledAttachments: readonly ScalePlanAttachment[];
		/** Whether no part is loose, held in place by a weld whose offset a scale has to update */
		readonly anchored: boolean;
		location?: CFrame;
		scale?: Vector3;
	}
	export function preview(block: BlockModel, originalModel: BlockModel): BlockPreview {
		const whole: BlockPreview = {
			block,
			originalModel,
			offsets: [],
			scaled: [],
			rotations: [],
			attachments: [],
			scaledAttachments: [],
			anchored: false,
		};
		const descendants = block.GetDescendants();
		if (descendants.any((d) => d.IsA("Model"))) return whole;

		const pivot = block.GetPivot();
		const parts: BasePart[] = [];
		const offsets: CFrame[] = [];
		const scaled: ScalePlanPart[] = [];
		const rotations: CFrame[] = [];
		const attachments: Attachment[] = [];
		const scaledAttachments: ScalePlanAttachment[] = [];

		const found = new Set<Instance>();
		const instances: Instance[] = [block];
		for (const { parent, name, part, attachment } of scalePlanOf(originalModel)) {
			const child = instances[parent].FindFirstChild(name);
			if (!child) return whole;
			instances.push(child);

			if (attachment && child.IsA("Attachment")) {
				attachments.push(child);
				scaledAttachments.push(attachment);
			} else if (part && child.IsA("BasePart")) {
				const offset = pivot.ToObjectSpace(child.CFrame);
				found.add(child);
				parts.push(child);
				offsets.push(offset);
				scaled.push(part);
				rotations.push(offset.Rotation);
			}
		}

		// parts the asset does not have keep their place in the block
		for (const descendant of descendants) {
			if (!descendant.IsA("BasePart") || found.has(descendant)) continue;

			parts.push(descendant);
			offsets.push(pivot.ToObjectSpace(descendant.CFrame));
		}

		return {
			block,
			originalModel,
			parts,
			offsets,
			scaled,
			rotations,
			attachments,
			scaledAttachments,
			anchored: parts.all((p) => p.Anchored),
		};
	}

	/** Moves and scales each preview to its location and scale; the ones already there are left alone */
	export function movePreviews(
		previews: readonly BlockPreview[],
		locations: readonly CFrame[],
		scales: readonly Vector3[],
	) {
		const movedParts: BasePart[] = [];
		const movedTo: CFrame[] = [];

		for (let i = 0; i < previews.size(); i++) {
			const preview = previews[i];
			const location = locations[i];
			const newScale = scales[i];
			if (preview.location === location && preview.scale === newScale) continue;

			const rescaled = preview.scale !== newScale;
			preview.location = location;
			preview.scale = newScale;

			const { parts, offsets } = preview;
			if (!parts || (rescaled && !preview.anchored)) {
				preview.block.PivotTo(location);
				scale(preview.block, preview.originalModel, newScale);
				if (!parts) continue;

				for (let j = 0; j < parts.size(); j++) {
					offsets[j] = location.ToObjectSpace(parts[j].CFrame);
				}
				continue;
			}

			if (rescaled) {
				const { scaled, rotations, attachments, scaledAttachments } = preview;
				for (let j = 0; j < scaled.size(); j++) {
					parts[j].Size = scaledSize(scaled[j], newScale);
					offsets[j] = rotations[j].add(scaled[j].offset.mul(newScale));
				}
				for (let j = 0; j < attachments.size(); j++) {
					attachments[j].Position = scaledAttachment(scaledAttachments[j], newScale);
				}
			}

			// all the parts of all the blocks go to the engine in one call
			for (let j = 0; j < parts.size(); j++) {
				movedParts.push(parts[j]);
				movedTo.push(location.mul(offsets[j]));
			}
		}

		if (movedParts.size() !== 0) Workspace.BulkMoveTo(movedParts, movedTo, Enum.BulkMoveMode.FireCFrameChanged);
	}

	/**
	 * Set the block material and color
	 * @param byBuild If true, will force update block transparency
	 */
	export function paint(
		blocks: readonly BlockModel[],
		color: Color4 | undefined,
		material: GameMaterialId | undefined,
		byBuild: boolean = false,
	) {
		// fix for blocks with parts that already have CustomPhysicalProperties set having different properties after placing vs after painting
		byBuild = false;

		if (color === undefined && material === undefined) return;

		for (const block of blocks) {
			// a save stores the default for whichever half this paint leaves out, so the block shows that default now
			const unpainted = BlockManager.manager.unpainted.get(block) === true;
			if (unpainted) BlockManager.manager.unpainted.set(block, undefined);

			paintBlock(
				block,
				color ?? (unpainted ? defaultColor : undefined),
				material ?? (unpainted ? GameMaterials.plastic : undefined),
				byBuild,
			);
		}
	}
	function paintBlock(
		block: BlockModel,
		color: Color4 | undefined,
		material: GameMaterialId | undefined,
		byBuild: boolean,
	) {
		const entry = material !== undefined ? GameMaterials.get(material) : undefined;

		if (material && entry) {
			BlockManager.manager.material.set(block, material);
			PartUtils.switchDescendantsMaterial(block, entry.engine);
			applyMaterialPhysics(block, entry);
		}

		if (color) {
			BlockManager.manager.color.set(block, color);
			PartUtils.switchDescendantsColor(block, color.color);
		}

		if (byBuild) return;
		PartUtils.switchDescendantsTransparency(block, 1 - (color ?? BlockManager.manager.color.get(block)).alpha);
	}

	/** A block placed without paint keeps its model's look but weighs what a default plastic block does */
	export function placeUnpainted(block: BlockModel) {
		BlockManager.manager.unpainted.set(block, true);
		applyMaterialPhysics(block, GameMaterials.get(GameMaterials.plastic));
	}
	/** Undoes {@link paint} on a block that was placed without paint */
	export function unpaint(block: BlockModel, originalModel: BlockModel) {
		block.SetAttribute("color", undefined);
		block.SetAttribute("material", undefined);
		PartUtils.switchDescendantsTransparency(block, 0); // drops what it stored on parts with their own transparency
		copyLook(originalModel, block);
		placeUnpainted(block);
	}
	function copyLook(from: Instance, to: Instance) {
		const left = to.GetChildren();
		for (const original of from.GetChildren()) {
			const index = left.findIndex((c) => c.Name === original.Name && c.ClassName === original.ClassName);
			if (index === -1) continue;

			const child = left.remove(index)!;
			if (original.IsA("BasePart") && child.IsA("BasePart")) {
				child.Color = original.Color;
				child.Material = original.Material;
				child.Transparency = original.Transparency;
			}
			copyLook(original, child);
		}
	}
	function applyMaterialPhysics(block: BlockModel, entry: GameMaterial) {
		const physics = GameMaterials.physicalProperties(entry);
		PartUtils.applyToAllDescendantsOfType("BasePart", block, (part) => {
			part.CustomPhysicalProperties = physics;
		});
	}

	export function recollide(block: BlockModel, enabled: boolean) {
		PartUtils.applyToAllDescendantsOfType("BasePart", block, (p) => {
			if (p.HasTag(TagUtils.allTags.BLOCK_NONCOLLIDABLE)) return;
			p.CanCollide = enabled;
		});
	}

	export function findWeld(part1: Instance, part2: Instance) {
		for (const weld of part1.GetChildren()) {
			if (!weld.IsA("WeldConstraint")) continue;

			if ((weld.Part0 === part1 && weld.Part1 === part2) || (weld.Part0 === part2 && weld.Part1 === part1)) {
				return weld;
			}
		}
		for (const weld of part2.GetChildren()) {
			if (!weld.IsA("WeldConstraint")) continue;

			if ((weld.Part0 === part1 && weld.Part1 === part2) || (weld.Part0 === part2 && weld.Part1 === part1)) {
				return weld;
			}
		}
	}
	export function applyWelds(block: BlockModel, plot: ReadonlyPlot, welds: BlockWelds) {
		for (const data of welds) {
			const thisPart = Instances.findChild(block, ...data.thisPart);
			if (!thisPart) {
				$warn("Skipping welding update: Can't find this part", block, data.thisPart.join("."));
				continue;
			}

			const otherBlock = plot.tryGetBlock(data.otherUuid);
			if (!otherBlock) {
				$warn("Skipping welding update: Can't find other block", data.otherUuid);
				continue;
			}

			const otherPart = Instances.findChild(otherBlock, ...data.otherPart);
			if (!otherPart) {
				$warn("Skipping welding update: Can't find other part", data.otherUuid, data.otherPart.join("."));
				continue;
			}

			const weld = SharedBuilding.findWeld(thisPart, otherPart);
			if (!weld) {
				$warn("Skipping welding update: Can't find weld between", block, thisPart, ">", otherBlock, otherPart);
				continue;
			}

			weld.Enabled = data.welded;
		}
	}
}
