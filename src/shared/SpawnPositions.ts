import { RunService, Workspace } from "@rbxts/services";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { GameEnvironment } from "shared/data/GameEnvironment";
import type { AchievementId } from "server/AchievementList";

/** A key from {@link getSpawnPositions} */
export type SpawnPosition = string;
export type SpawnPositionDefinition = {
	readonly name: string;
	/** A few words about the place, shown when it is chosen */
	readonly description?: string;
	/** Where the centre of the plot's building area goes; the plot itself when unset */
	readonly pos?: CFrame;
	/** The room there, X and Z along the plot's; unset when it was not measured */
	readonly size?: Vector3;
	/** On a railway: its track runs along the plot's X through the centre */
	readonly onRails?: boolean;
	/** The achievement that unlocks it; `reason` tells the player what to complete */
	readonly requirement?: { readonly achievementId: AchievementId; readonly reason: string };
};

/** The key of the place the player picked on the map, which only their client knows */
export const CUSTOM_SPAWN: SpawnPosition = "custom";

/** A place in the world a build is put at instead of a {@link SpawnPosition} */
export type SpawnSpot = {
	/** The ground under the build's centre */
	readonly position: Vector3;
	/** Radians about the world's Y the build is turned from how it stands on the plot */
	readonly turn: number;
};

/** Studs around a spawn away from the plot that have to be there before the build is moved to it */
export const SPAWN_LOAD_RADIUS = 700;

const cf = (x: number, y: number, z: number, yrot?: number) => {
	return new CFrame(x, y, z).ToWorldSpace(CFrame.fromOrientation(0, math.rad(yrot ?? 0), 0));
};

const fixedPositions: readonly (readonly [key: SpawnPosition, position: SpawnPositionDefinition])[] = [
	["plot", { name: "Plot", description: "Home sweet home" }],
	[
		"space",
		{
			name: "Space",
			description: "So we're skipping the journey then?",
			pos: cf(50, GameEnvironment.ZeroGravityHeight + GameDefinitions.HEIGHT_OFFSET, 894),
			requirement: {
				achievementId: "HEIGHT_TARGET_75000",
				reason: "Get the SPAAAAACE achievement to unlock: travel up 75,000 studs",
			},
		},
	],
];

let clientPositions: typeof fixedPositions | undefined;

/**
 * The fixed positions, then every part in `Workspace.SpawnPositions`: its name is the key, its `display` attribute the
 * shown name, its `description` attribute the text about it, a `TrainSpawn` tag puts it on rails, and the part stands
 * for the plot's building area. A client has all the parts once the game has loaded and the model has arrived, which
 * streaming sends whole but later; it then reads them once and deletes them. The server keeps them for the players who
 * join later
 */
export const getSpawnPositions = (): typeof fixedPositions => {
	if (clientPositions) return clientPositions;

	const folder = Workspace.FindFirstChild("SpawnPositions");
	const positions = [...fixedPositions];
	for (const part of folder?.GetChildren() ?? []) {
		if (!part.IsA("BasePart")) continue;

		const name = (part.GetAttribute("display") as string | undefined) ?? part.Name;
		if (positions.some(([key, position]) => key === part.Name || position.name === name)) {
			$warn(`Skipped the spawn position '${part.Name}' (${name}): another has its name or display`);
			continue;
		}

		const description = part.GetAttribute("description") as string | undefined;
		const onRails = part.HasTag("TrainSpawn");
		positions.push([part.Name, { name, description, pos: part.CFrame, size: part.Size, onRails }]);
	}

	if (folder && RunService.IsClient() && game.IsLoaded()) {
		clientPositions = positions;
		folder.ClearAllChildren();
	}
	return positions;
};
export const getSpawnPosition = (key: SpawnPosition): SpawnPositionDefinition | undefined =>
	getSpawnPositions().find((p) => p[0] === key)?.[1];

/** Why the player may not start at the spawn position, or undefined */
export const spawnRefusal = (
	position: SpawnPositionDefinition | undefined,
	achieved: (achievementId: AchievementId) => boolean,
): string | undefined => {
	const requirement = position?.requirement;
	return requirement && !achieved(requirement.achievementId) ? requirement.reason : undefined;
};
