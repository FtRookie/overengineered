import { Debris } from "@rbxts/services";
import { PerspectiveService } from "shared/PerspectiveService";
import { CustomRemotes } from "shared/Remotes";

/** Radians per second of tumble a fling adds */
const flingSpin = 15;
// "Gravity Coil" by MoltricDev, free on the Creator Store
const boingSoundId = "rbxassetid://138993406050782";

export namespace Fling {
	/** Studs per second; the admin panel's own limit, enforced here since the request comes from a client */
	export const maxSpeed = 1000;

	/**
	 * Throws a player at `speed` along a random heading, between 30° and 75° above the horizontal so it never points
	 * down, with a random spin, and plays a boing from them; false when they have no character. Their client sets the
	 * velocity: Creator Docs say a server script may impulse a part its player owns automatically, but in a Studio
	 * test three server impulses on an automatically owned character moved it nowhere.
	 */
	export function fling(player: Player, speed: number): boolean {
		const root = PerspectiveService.rootOf(player);
		if (!root) return false;

		const heading = math.random() * math.pi * 2;
		const elevation = math.rad(30 + math.random() * 45);
		const direction = new Vector3(
			math.cos(heading) * math.cos(elevation),
			math.sin(elevation),
			math.sin(heading) * math.cos(elevation),
		);
		const spinAxis = new Vector3(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5).Unit;

		const velocity = direction.mul(math.clamp(speed, 0, maxSpeed));
		CustomRemotes.chat.flung.send(player, { velocity, spin: spinAxis.mul(flingSpin) });

		// fixme: should be a Studio asset
		const boing = new Instance("Sound");
		boing.SoundId = boingSoundId;
		boing.Parent = root;
		boing.Play();
		Debris.AddItem(boing, 5);
		return true;
	}
}
