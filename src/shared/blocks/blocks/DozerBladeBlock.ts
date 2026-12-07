import { RunService, Workspace } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockLimits } from "shared/blocks/BlockLimits";
import { TerrainDataInfo } from "shared/TerrainDataInfo";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	input: {
		// enabled: {
		// 	displayName: "Enabled",
		// 	types: { bool: { config: true } },
		// },
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type DozerBladeModel = BlockModel & {
	Blade: Part;
};

const voxel = 4;
const voxelVolume = voxel * voxel * voxel;
const minSpeed = 0.5;
/** Travel between two cuts; each cut covers the strip the blade swept since the last one. */
const cutStep = 1;
/** Seconds the displaced-volume rate is averaged over, so single voxels coming out whole do not read as spikes. */
const rateWindow = 0.5;
// fixme: prototype tuning, not derived from anything
const resistancePerVolume = 40;
// fixme: prototype tuning — studs/s the blade face may push through solid ground before it collides instead
const maxCutSpeed = 8;

const isEmpty = (material: Enum.Material) => material === Enum.Material.Air || material === Enum.Material.Water;

/** Puts `volume` studs³ of `material` on the ground in the voxel column at `position`, filling upward from below `baseY`. Returns what did not fit. */
const deposit = (terrain: Terrain, position: Vector3, baseY: number, volume: number, material: Enum.Material) => {
	const region = new Region3(
		new Vector3(position.X - 0.1, baseY - voxel * 2, position.Z - 0.1),
		new Vector3(position.X + 0.1, baseY + voxel * 4, position.Z + 0.1),
	).ExpandToGrid(voxel);
	const [materials, occupancies] = terrain.ReadVoxels(region, voxel);
	const size = materials.Size;

	let remaining = volume;
	for (let x = 0; x < size.X; x++) {
		for (let z = 0; z < size.Z; z++) {
			for (let y = 0; y < size.Y && remaining > 0; y++) {
				const solid = isEmpty(materials[x][y][z]) ? 0 : occupancies[x][y][z];
				const added = math.min(1 - solid, remaining / voxelVolume);
				if (added <= 0) continue;

				materials[x][y][z] = material;
				occupancies[x][y][z] = solid + added;
				remaining -= added * voxelVolume;
			}
		}
	}

	terrain.WriteVoxels(region, voxel, materials, occupancies);
	return remaining;
};

@injectable
class Logic extends InstanceBlockLogic<typeof definition, DozerBladeModel> {
	constructor(block: InstanceBlockLogicArgs, @tryInject playerData?: PlayerDataStorage) {
		super(definition, block);

		if (!RunService.IsClient()) return;
		if (playerData?.config.get().environment.terrain.kind !== "Classic") return;

		const terrain = Workspace.Terrain;
		const blade = this.instance.Blade;

		const attachment = new Instance("Attachment");
		attachment.Parent = blade;
		const resistance = new Instance("VectorForce");
		resistance.RelativeTo = Enum.ActuatorRelativeTo.World;
		resistance.Attachment0 = attachment;
		resistance.Force = Vector3.zero;
		resistance.Parent = blade;

		// fixme: unverified that a NoCollisionConstraint applies to Terrain; the fallback is a Terrain collision group
		const noTerrainCollision = new Instance("NoCollisionConstraint");
		noTerrainCollision.Part0 = blade;
		noTerrainCollision.Part1 = terrain;
		noTerrainCollision.Parent = blade;

		let rate = 0;
		let overloaded = false;
		const setOverloaded = (value: boolean) => {
			if (overloaded === value) return;
			overloaded = value;
			noTerrainCollision.Enabled = !value;
		};

		let load = 0;
		let soil: Enum.Material = Enum.Material.Ground;
		let lastSign: number | undefined;
		let travelled = 0;

		const cut = (
			front: Vector3,
			dir: Vector3,
			right: Vector3,
			halfWidth: number,
			swept: number,
			cutY: number,
			topY: number,
		) => {
			// half a voxel past the face, so a voxel goes once the face reaches it rather than once its centre does
			const ahead = voxel / 2;
			const far = front.add(dir.mul(ahead));
			const back = front.sub(dir.mul(swept));
			const side = right.mul(halfWidth);
			const corners = [back.add(side), back.sub(side), far.add(side), far.sub(side)];
			const min = new Vector3(math.min(...corners.map((c) => c.X)), cutY, math.min(...corners.map((c) => c.Z)));
			const max = new Vector3(math.max(...corners.map((c) => c.X)), topY, math.max(...corners.map((c) => c.Z)));
			const region = new Region3(min, max).ExpandToGrid(voxel);
			const origin = region.CFrame.Position.sub(region.Size.div(2));

			const [materials, occupancies] = terrain.ReadVoxels(region, voxel);
			const size = materials.Size;

			let removed = 0;
			for (let x = 0; x < size.X; x++) {
				for (let z = 0; z < size.Z; z++) {
					const offset = new Vector3(
						origin.X + (x + 0.5) * voxel - front.X,
						0,
						origin.Z + (z + 0.5) * voxel - front.Z,
					);
					const along = offset.Dot(dir);
					if (along < -swept || along > ahead || math.abs(offset.Dot(right)) > halfWidth) continue;

					for (let y = 0; y < size.Y; y++) {
						const material = materials[x][y][z];
						if (isEmpty(material)) continue;

						const bottom = origin.Y + y * voxel;
						const kept = math.clamp((cutY - bottom) / voxel, 0, 1);
						const occupancy = occupancies[x][y][z];
						if (occupancy <= kept) continue;

						removed += (occupancy - kept) * voxelVolume;
						soil = material;
						if (kept > 0) {
							occupancies[x][y][z] = kept;
							continue;
						}

						const water = math.clamp((TerrainDataInfo.waterLevel - bottom) / voxel, 0, 1);
						materials[x][y][z] = water > 0 ? Enum.Material.Water : Enum.Material.Air;
						occupancies[x][y][z] = water;
					}
				}
			}

			if (removed > 0) terrain.WriteVoxels(region, voxel, materials, occupancies);
			return removed;
		};

		const dumpAlong = (from: Vector3, right: Vector3, halfWidth: number, baseY: number) => {
			const columns = math.max(1, math.floor((halfWidth * 2) / voxel));
			const each = load / columns;
			let left = 0;
			for (let i = 0; i < columns; i++) {
				const position = from.add(right.mul(-halfWidth + (i + 0.5) * ((halfWidth * 2) / columns)));
				left += deposit(terrain, position, baseY, each, soil);
			}
			load = left;
		};

		let lastForce = Vector3.zero;
		const setForce = (force: Vector3) => {
			if (force === lastForce) return;
			lastForce = force;
			resistance.Force = force;
		};

		this.event.subscribe(RunService.PostSimulation, (dt) => {
			if (blade.Parent === undefined) return;

			const cframe = blade.CFrame;
			const size = blade.Size;
			const look = cframe.LookVector;
			const flatLook = new Vector3(look.X, 0, look.Z);
			if (flatLook.Magnitude < 0.1) return;

			const forward = flatLook.Unit;
			const right = forward.Cross(Vector3.yAxis);
			const halfWidth = size.X / 2;
			const halfDepth = size.Z / 2;
			const verticalExtent =
				(math.abs(cframe.RightVector.Y) * size.X +
					math.abs(cframe.UpVector.Y) * size.Y +
					math.abs(look.Y) * size.Z) /
				2;
			const cutY = cframe.Position.Y - verticalExtent;
			const topY = cframe.Position.Y + verticalExtent;

			const speed = blade.AssemblyLinearVelocity.Dot(forward);
			const moving = math.abs(speed) >= minSpeed;
			const sign = speed >= 0 ? 1 : -1;
			rate *= math.exp(-dt / rateWindow);

			if (lastSign !== undefined && (!moving || sign !== lastSign)) {
				const dir = forward.mul(lastSign);
				if (load > 0) dumpAlong(cframe.Position.add(dir.mul(halfDepth + voxel / 2)), right, halfWidth, cutY);
				lastSign = undefined;
				travelled = cutStep;
				rate = 0;
				setOverloaded(false);
			}
			if (!moving) {
				setForce(Vector3.zero);
				return;
			}

			lastSign = sign;
			const dir = forward.mul(sign);
			travelled += math.abs(speed) * dt;
			if (!overloaded && travelled >= cutStep) {
				const front = cframe.Position.add(dir.mul(halfDepth));
				const removed = cut(front, dir, right, halfWidth, travelled + halfDepth * 2, cutY, topY);
				load += removed;
				travelled = 0;

				rate += removed / rateWindow;
				if (rate > size.X * size.Y * maxCutSpeed) setOverloaded(true);

				const capacity = size.X * size.Y * size.Y * 0.5;
				if (load > capacity) {
					const overflow = (load - capacity) / 2;
					load = capacity;
					for (const side of [1, -1]) {
						const position = front.add(right.mul(side * (halfWidth + voxel / 2)));
						load += deposit(terrain, position, cutY, overflow, soil);
					}
				}
			}

			setForce(dir.mul(-load * resistancePerVolume));
		});
	}
}

export const DozerBladeBlock = {
	...BlockCreation.defaults,
	id: "dozerblade",
	displayName: "Dozer Blade",
	description: "Pushes terrain out of the way. Classic terrain only",
	search: { partialAliases: ["bulldozer", "excavator", "plow"] },
	requirements: BlockLimits.developersOnly,

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
