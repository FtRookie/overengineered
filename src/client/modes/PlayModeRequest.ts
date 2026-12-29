import { ContentProvider, Workspace } from "@rbxts/services";
import { LoadingController } from "client/controller/LoadingController";
import { SoundController } from "client/controller/SoundController";
import { LogControl } from "client/gui/static/LogControl";
import { ChunkLoader } from "client/terrain/ChunkLoader";
import { Colors } from "shared/Colors";
import { CustomRemotes } from "shared/Remotes";
import { getSpawnPosition, SPAWN_LOAD_RADIUS } from "shared/SpawnPositions";
import type { SpawnPosition, SpawnSpot } from "shared/SpawnPositions";

const SpawnLoading = {
	/** Seconds a spawn waits at most for the map around it */
	timeout: 15,
	/** Seconds without another part arriving after which the rest is not waited for */
	stalled: 1.5,
	interval: 0.1,
} as const;

/** Returns once the map around a spawn away from the plot, its meshes included, is on this client */
const loadSpawnArea = (at: Vector3, spawnPosition: SpawnPosition) => {
	const deadline = os.clock() + SpawnLoading.timeout;
	const response = CustomRemotes.modes.ride.loadSpawn.send(spawnPosition);
	if (!response.success) return $warn(response.message);

	let parts = Workspace.GetPartBoundsInRadius(at, SPAWN_LOAD_RADIUS);
	let most = parts.size();
	let arrivedAt = os.clock();
	while (parts.size() < response.parts) {
		if (os.clock() > deadline || os.clock() - arrivedAt > SpawnLoading.stalled) break;

		task.wait(SpawnLoading.interval);
		parts = Workspace.GetPartBoundsInRadius(at, SPAWN_LOAD_RADIUS);
		if (parts.size() <= most) continue;
		most = parts.size();
		arrivedAt = os.clock();
	}

	let loaded = false;
	const meshes = parts.filter((part) => part.IsA("MeshPart"));
	task.spawn(() => {
		pcall(() => ContentProvider.PreloadAsync(meshes));
		loaded = true;
	});
	while (!loaded && os.clock() < deadline) task.wait(SpawnLoading.interval);
};

let changing = false;
/** Returns whether the mode changed; a spot is used instead of the spawn position */
export const requestMode = (mode: PlayModes, spawnPosition?: SpawnPosition, spot?: SpawnSpot): boolean => {
	if (changing) return false;
	changing = true;

	const spawnAt =
		mode === "ride" && spawnPosition && !spot ? getSpawnPosition(spawnPosition)?.pos?.Position : undefined;
	return LoadingController.run(`Changing play mode to ${mode}...`, () => {
		try {
			if (spawnAt && Workspace.StreamingEnabled) {
				ChunkLoader.center = spawnAt;
				LoadingController.run("Loading the spawn area", () => loadSpawnArea(spawnAt, spawnPosition!));
			}

			const response = CustomRemotes.modes.set.send({ mode, pos: spawnPosition, spot });
			if (!response.success) {
				$warn(response.message);
				LogControl.instance.addLine(response.message!, Colors.red);
				SoundController.getUISounds().Build.BlockPlaceError.Play();

				return false;
			}
			return true;
		} finally {
			changing = false;
			ChunkLoader.center = undefined;
		}
	});
};
