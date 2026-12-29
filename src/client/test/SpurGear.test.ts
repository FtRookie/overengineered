import { ReplicatedStorage } from "@rbxts/services";
import { ClientBuilding } from "client/modes/build/ClientBuilding";
import { Assert } from "engine/shared/Assert";
import { JSON } from "engine/shared/fixes/Json";
import { BlockManager } from "shared/building/BlockManager";
import { ReplicatedAssets } from "shared/ReplicatedAssets";
import { TagUtils } from "shared/utils/TagUtils";

export namespace Tests.SpurGearTests {
	// Exercise the real client listeners on an isolated copy. The server's opaque
	// content can arrive after the profile attribute, including after a diameter change.
	export function profileChanges() {
		const template = ReplicatedAssets.waitForAsset<MeshPart>("BlocksModels", "spurgear", "Gear");
		const gear = template.Clone();
		const container = new Instance("Folder");
		container.Parent = ReplicatedStorage;
		gear.Parent = container;
		gear.AddTag(TagUtils.allTags.SPUR_GEAR);

		const check = (teeth: number, backlash: number, diameter: number) => {
			const key = `${teeth}_${backlash}_${diameter}`;
			gear.SetAttribute("GearProfile", key);
			const deadline = os.clock() + 5;
			do {
				const mesh = gear.MeshContent.Object;
				if (mesh?.IsA("EditableMesh")) {
					const vertices = mesh.GetVertices();
					const count = teeth * math.ceil(32 / teeth);
					const hole = diameter > 0;
					const expected = teeth * 18 + count * (hole ? 10 : 8) + (hole ? 0 : 2);
					if (vertices.size() === expected) {
						if (hole) {
							const bore = mesh.GetPosition(vertices[teeth * 18 + count * 4]);
							if (math.abs(math.sqrt(bore.X * bore.X + bore.Y * bore.Y) - diameter / 2) > 1e-5) {
								task.wait();
								continue;
							}
						}
						// The first tooth's two pitch points encode its full angular width.
						const a = mesh.GetPosition(vertices[3]);
						const b = mesh.GetPosition(vertices[6]);
						const angle = math.atan2(a.X * b.Y - a.Y * b.X, a.X * b.X + a.Y * b.Y);
						if (math.abs((angle * teeth) / math.pi - (1 - backlash / 100)) < 1e-5) return;
					}
				}
				task.wait();
			} while (os.clock() < deadline);
			throw `Client did not render spur profile ${key}`;
		};

		try {
			check(12, 4, 0.08);
			check(8, 4, 0.08);
			check(8, 4, 0.25);
			check(8, 4, 0);
			check(8, 4, 0.08);
			gear.ApplyMesh(ReplicatedAssets.waitForAsset<MeshPart>("SpurGearMeshes", "8"));
			task.wait();
			check(8, 4, 0.08);
			check(4, 0, 0);
			check(36, 40, 0.08);
			gear.SetAttribute("GearProfile", "9_3_0");
			gear.SetAttribute("GearProfile", "8_4_0.08");
			task.wait(0.25);
			check(8, 4, 0.08);
			Assert.equals(gear.Size, template.Size);
		} finally {
			container.Destroy();
		}
	}

	// Keep the real history callbacks and config cache, with a local stand-in for the remote.
	export function undoFirstConfiguration() {
		const folder = new Instance("Folder");
		const gear = new Instance("Model") as BlockModel;
		gear.Parent = folder;
		gear.SetAttribute("uuid", "test-gear");
		gear.SetAttribute("id", "spurgear");
		let undo: (() => void) | undefined;
		let redo: (() => void) | undefined;
		let sent: string | undefined;
		const building = new ClientBuilding(
			{
				execute(_name: string, previous: () => void, nextAction: () => void) {
					undo = previous;
					redo = nextAction;
					return nextAction();
				},
			} as never,
			{
				building: {
					updateConfig: {
						send(request: { configs: { scfg: string }[] }) {
							Assert.equals(request.configs.size(), 1);
							sent = request.configs[0].scfg;
							return { success: true };
						},
					},
				},
			} as never,
		);
		const plot = { instance: folder, getBlock: () => gear, tryGetBlock: () => gear };
		try {
			building.updateConfig({
				plot: plot as never,
				configs: [
					{
						block: gear,
						cfg: {
							teeth: { type: "number", config: 8 },
							holeSize: { type: "number", config: 0.25 },
						},
					},
				],
			});
			undo!();
			Assert.equals(sent, "null");
			Assert.isNull(BlockManager.manager.config.get(gear));
			redo!();
			Assert.equals(BlockManager.manager.config.get(gear)?.holeSize?.config, 0.25);
			Assert.equals(JSON.deserialize<{ teeth: { config: number } }>(sent!).teeth.config, 8);
		} finally {
			BlockManager.manager.config.set(gear, undefined);
			folder.Destroy();
		}
	}
}
