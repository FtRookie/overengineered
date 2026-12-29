import { CollectionService, RunService } from "@rbxts/services";
import { Lock } from "engine/shared/fixes/Lock";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { bakeGear, holeSizeForGear, maxHoleSize, minHoleSize, renderGear } from "shared/blocks/blocks/SpurGearMeshes";
import { BlockManager } from "shared/building/BlockManager";
import { ReplicatedAssets } from "shared/ReplicatedAssets";
import { TagUtils } from "shared/utils/TagUtils";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const spurCounts = { min: 4, max: 36, step: 1 };

const defaultBacklash = 24;

const definition = {
	input: {
		teeth: {
			displayName: "Teeth",
			connectorHidden: true,
			types: { number: { config: 12, clamp: { ...spurCounts, showAsSlider: true } } },
		},
		backlash: {
			displayName: "Backlash (%)",
			unit: "Percent",
			tooltip: "Percentage of full tooth width removed. Zero gives full-width teeth.",
			connectorHidden: true,
			types: { number: { config: defaultBacklash, clamp: { min: 0, max: 40, step: 1, showAsSlider: true } } },
		},
		holeSize: {
			displayName: "Hole Diameter (studs)",
			tooltip: "Set to zero for a solid center. The maximum follows gear size.",
			connectorHidden: true,
			types: {
				number: {
					config: 0,
					clamp: { min: minHoleSize, max: maxHoleSize(36), step: 0.01, showAsSlider: true },
				},
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

class Logic extends BlockLogic<typeof definition> {
	constructor(args: BlockLogicArgs) {
		super(definition, args);
	}
}

export function gearTeeth(block: BlockModel) {
	const value = BlockManager.manager.config.get(block)?.teeth;
	if (value?.type !== "number" || value.config !== value.config) return 12;
	return math.clamp(math.round(value.config), spurCounts.min, spurCounts.max);
}

const folderName = "SpurGearMeshes";
// The server and each client need their own local mesh content. Only bake custom
// profiles as requested, and share the same source across gears with matching settings.
const gearTag = TagUtils.allTags.SPUR_GEAR;
const localMeshes = new Map<string, MeshPart>();
const pending = new Map<MeshPart, string>();
const baking = new Lock();

function profileKey(teeth: number, backlash: number, holeSize: number) {
	return `${teeth}_${backlash}_${holeSize}`;
}

function applyProfile(gear: MeshPart, key: string, source: MeshPart) {
	if (gear.MeshContent !== source.MeshContent) gear.ApplyMesh(source);
	if (RunService.IsClient()) return;
	const teeth = tonumber(key.split("_")[0])!;
	const baseSize = source.Size.mul(new Vector3(12 / teeth, 12 / teeth, 1));
	gear.SetAttribute("UnscaledSize", baseSize);
	gear.Size = baseSize.mul(BlockManager.manager.scale.get(gear.Parent as BlockModel) ?? Vector3.one);
}

function releaseUnusedProfile(key: string, source: MeshPart, reschedule = true) {
	if (localMeshes.get(key) !== source) return;
	// ApplyMesh shares the EditableMesh. Keep it alive while a tagged gear still uses it.
	if (
		RunService.IsClient() &&
		CollectionService.GetTagged(gearTag).some(
			(part) => part.IsA("MeshPart") && part.MeshContent === source.MeshContent,
		)
	) {
		if (reschedule) task.delay(30, () => releaseUnusedProfile(key, source));
		return;
	}
	localMeshes.delete(key);
	const editable = source.MeshContent.Object;
	source.Destroy();
	if (editable?.IsA("EditableMesh")) editable.Destroy();
}

function useProfile(gear: MeshPart) {
	const key = gear.GetAttribute("GearProfile") as string | undefined;
	if (!key || pending.get(gear) === key) return;
	const [name, percent, diameter] = key.split("_");
	const backlash = tonumber(percent)!;
	const holeSize = tonumber(diameter)!;
	const custom = backlash !== defaultBacklash || holeSize > 0;
	const source =
		!custom && RunService.IsServer()
			? ReplicatedAssets.findAsset<MeshPart>(folderName, name)
			: localMeshes.get(key);
	if (source) {
		pending.delete(gear);
		applyProfile(gear, key, source);
		return;
	}

	pending.set(gear, key);
	task.spawn(() => {
		const variant = ReplicatedAssets.waitForAsset<MeshPart>(folderName, name);
		const result = baking.execute(() => {
			if (pending.get(gear) !== key || !gear.Parent) return;
			const existing = localMeshes.get(key);
			if (existing) return existing;
			const build = RunService.IsClient() ? renderGear : bakeGear;
			const create = () => build(variant, backlash, holeSize);
			let attempt = pcall(create);
			if (!attempt[0] && RunService.IsClient()) {
				// A slider can request several new meshes before the normal expiry.
				// Reclaim unused editable objects and retry once under memory pressure.
				for (const [cachedKey, cached] of localMeshes) releaseUnusedProfile(cachedKey, cached, false);
				attempt = pcall(create);
			}
			const [ok, mesh] = attempt;
			if (!ok) {
				warn("Could not render gear", key, mesh);
				return;
			}
			localMeshes.set(key, mesh);
			if (custom || RunService.IsClient()) {
				task.delay(RunService.IsClient() ? 2 : 30, () => releaseUnusedProfile(key, mesh));
			}
			return mesh;
		});
		if (pending.get(gear) !== key) return;
		pending.delete(gear);
		if (result && gear.Parent && gear.GetAttribute("GearProfile") === key) applyProfile(gear, key, result);
	});
}

if (RunService.IsClient()) {
	const connections = new Map<MeshPart, RBXScriptConnection[]>();
	const track = (instance: Instance) => {
		if (!instance.IsA("MeshPart") || connections.has(instance)) return;
		const refresh = () => useProfile(instance);
		connections.set(instance, [
			instance.GetAttributeChangedSignal("GearProfile").Connect(refresh),
			instance.GetPropertyChangedSignal("MeshContent").Connect(refresh),
		]);
		refresh();
	};
	CollectionService.GetInstanceAddedSignal(gearTag).Connect(track);
	CollectionService.GetInstanceRemovedSignal(gearTag).Connect((instance) => {
		if (!instance.IsA("MeshPart")) return;
		for (const connection of connections.get(instance) ?? []) connection.Disconnect();
		connections.delete(instance);
		pending.delete(instance);
	});
	for (const instance of CollectionService.GetTagged(gearTag)) track(instance);
}

function modelOf(builder: BlockBuilder) {
	const model = BlockCreation.Model.fromAssets(builder);
	if (!RunService.IsServer()) return model;
	const variants = model.FindFirstChild("Variants") as Folder;
	const gear = model.FindFirstChild("Gear") as MeshPart;
	for (const part of variants.GetChildren()) {
		if (!part.IsA("MeshPart")) continue;
		const baked = bakeGear(part);
		part.ApplyMesh(baked);
		part.Size = baked.Size;
		baked.Destroy();
	}
	const defaultGear = variants.FindFirstChild("12") as MeshPart;
	gear.ApplyMesh(defaultGear);
	gear.Size = defaultGear.Size;
	gear.SetAttribute("UnscaledSize", defaultGear.Size);
	gear.SetAttribute("Teeth", 12);
	gear.SetAttribute("GearProfile", profileKey(12, defaultBacklash, 0));
	gear.AddTag(gearTag);
	variants.Name = folderName;
	variants.Parent = ReplicatedAssets.assets;
	return model;
}

export function gearProfile(block: BlockModel, teeth: number) {
	const config = BlockManager.manager.config.get(block);
	const value = config?.backlash;
	const backlash =
		value?.type === "number" && value.config === value.config
			? math.clamp(math.round(value.config), 0, 40)
			: defaultBacklash;
	const size = config?.holeSize;
	const holeSize = size?.type === "number" && size.config === size.config ? holeSizeForGear(teeth, size.config) : 0;
	return profileKey(teeth, backlash, holeSize);
}

export function fitGear(block: BlockModel, teeth: number, key: string) {
	const gear = block.FindFirstChild("Gear");
	if (!gear?.IsA("MeshPart")) return;
	gear.SetAttribute("Teeth", teeth);
	gear.SetAttribute("GearProfile", key);
	useProfile(gear);
}

function refreshVisual(block: BlockModel) {
	// Replicated config and scale may arrive separately. Only swap the visual here.
	const gear = block.FindFirstChild("Gear");
	if (gear?.IsA("MeshPart")) useProfile(gear);
}

export const SpurGear = {
	modelSource: { model: modelOf, category: BlockCreation.Category.fromAssets },
	logic: { definition, ctor: Logic, immediate: BlockCreation.immediate(definition, refreshVisual) },
};
