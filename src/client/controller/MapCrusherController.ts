import { CollectionService, RunService, Workspace } from "@rbxts/services";
import { MergedShapes } from "client/blocks/MergedShapes";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { HostedService } from "engine/shared/di/HostedService";
import { BlockManager } from "shared/building/BlockManager";
import { MapCrusher } from "shared/MapCrusher";
import type { BlockDamageController } from "engine/shared/BlockDamageController";
import type { SharedPlot } from "shared/building/SharedPlot";

const Crusher = {
	/** Radians a second */
	speed: 0.8,
	/** Share of the way to a new speed covered each second */
	response: 2,
	/** Studs from the camera past which it holds still and does nothing */
	range: 3000,
	checkInterval: 1,
} as const;

/** Once in some of the periods, picked from the server's clock so that everyone sees the same */
const Reverse = {
	period: 20,
	chance: 0.6,
	seconds: 4,
} as const;

const Grind = {
	interval: 0.1,
	/** Studs around a roller that count as touching it */
	reach: 2,
	/** Health a block touching a roller loses each interval; most have between 700 and 10000 */
	block: new NumberRange(150, 450),
	limb: 20,
	/** Seconds a broken off part may lie on the rollers before it falls through them */
	jam: 6,
	/** The most studs below the rollers that such a part falls before it is solid again */
	maxDrop: 24,
} as const;

type Roller = {
	readonly part: BasePart;
	/** As placed */
	readonly home: CFrame;
	/** Which way round its own X it turns to pull things in: 1 or -1 */
	readonly direction: number;
};

const isOnDoor = (door: BasePart, position: Vector3) => {
	const at = door.CFrame.PointToObjectSpace(position);
	return at.Y > 0 && math.abs(at.X) < door.Size.X / 2 && math.abs(at.Z) < door.Size.Z / 2;
};

/** The first and second roller across turn towards each other, as do the third and fourth, and so on */
const findRollers = (crusher: Instance, homes: Map<BasePart, CFrame>): Roller[] => {
	const parts = crusher.GetChildren().filter((c): c is BasePart => c.Name === MapCrusher.roller && c.IsA("BasePart"));
	if (parts.isEmpty()) return [];

	const axis = parts[0].CFrame.XVector;
	const across = axis.Cross(Vector3.yAxis);
	parts.sort((a, b) => a.Position.Dot(across) < b.Position.Dot(across));

	return parts.map((part, i) => ({
		part,
		home: homes.getOrSet(part, () => part.CFrame),
		direction: math.sign(part.CFrame.XVector.Dot(axis)) * (i % 2 === 0 ? 1 : -1),
	}));
};

const isReversed = () => {
	const now = Workspace.GetServerTimeNow();
	const rng = new Random(math.floor(now / Reverse.period));
	if (rng.NextNumber() > Reverse.chance) return false;

	const since = (now % Reverse.period) - rng.NextNumber(0, Reverse.period - Reverse.seconds);
	return since >= 0 && since < Reverse.seconds;
};

/** Turns the rollers of the map's crushers, and has them break the player's own build and character */
@injectable
export class MapCrusherController extends HostedService {
	constructor(@inject plot: SharedPlot, @inject damage: BlockDamageController) {
		super();

		const homes = new Map<BasePart, CFrame>();
		let near: Roller[] = [];
		let nearDoors: BasePart[] = [];
		let speed = 0;
		let angle = 0;

		const rng = new Random();
		const own = new OverlapParams();

		/** Broken off parts lying on the rollers, and since when */
		let lying = new Map<BasePart, number>();
		/** Parts falling through the rollers, and the height they are solid again at */
		const falling = new Map<BasePart, number>();
		const land = (part: BasePart) => {
			falling.delete(part);
			part.CanCollide = true;
		};

		const grind = () => {
			for (const [part, height] of falling) {
				if (part.Position.Y < height || !part.IsDescendantOf(Workspace)) land(part);
			}

			const character = LocalPlayer.character.get();
			const blocks = plot.instance.FindFirstChild("Blocks");
			const include: Instance[] = [];
			if (blocks) include.push(blocks);
			if (character) include.push(character);
			const merged = MergedShapes.currentFolder();
			if (merged) include.push(merged);
			own.IncludeInstances = include;

			const now = time();
			const stillLying = new Map<BasePart, number>();
			const hit = new Set<Instance>();
			for (const { part: roller, home } of near) {
				const size = roller.Size.add(Vector3.one.mul(Grind.reach * 2));
				for (const part of Workspace.GetPartBoundsInBox(home, size, own)) {
					// the doors lie within reach of the rollers
					if (nearDoors.any((door) => isOnDoor(door, part.Position))) continue;
					if (MergedShapes.release(part)) continue;

					if (character && part.IsDescendantOf(character)) {
						hit.add(part);
						continue;
					}
					if (falling.has(part) || !BlockManager.isActiveBlockPart(part)) continue;

					if (part.CanCollide && part.AssemblyMass === part.Mass) {
						const since = lying.get(part) ?? now;
						if (now - since > Grind.jam) {
							const drop = math.min(part.Size.Magnitude / 2, Grind.maxDrop);
							falling.set(part, home.Y - roller.Size.Y / 2 - drop);
							part.CanCollide = false;
							continue;
						}
						stillLying.set(part, since);
					}

					const block = BlockManager.tryGetBlockModelByPart(part);
					if (block) hit.add(block);
				}
			}

			lying = stillLying;

			for (const target of hit) {
				// not as an impact to a block: one under its damage threshold does nothing
				damage.applyDamage(
					target,
					BlockManager.isBlockModel(target)
						? { explosiveDamage: rng.NextNumber(Grind.block.Min, Grind.block.Max) }
						: { impactDamage: Grind.limb },
				);
			}
		};

		let turning: RBXScriptConnection | undefined;
		const stop = () => {
			if (!turning) return;
			turning.Disconnect();
			turning = undefined;

			speed = 0;
			for (const { part } of near) part.AssemblyAngularVelocity = Vector3.zero;
			for (const [part] of falling) land(part);
			lying.clear();
		};
		this.onDisable(stop);

		let sinceGrind = 0;
		const turn = (dt: number) => {
			const target = isReversed() ? -Crusher.speed : Crusher.speed;
			speed += (target - speed) * math.min(dt * Crusher.response, 1);
			angle = (angle + speed * dt) % (2 * math.pi);

			for (const { part, home, direction } of near) {
				part.CFrame = home.mul(CFrame.Angles(angle * direction, 0, 0));
				// moving it alone does not drag what lies on it along
				part.AssemblyAngularVelocity = home.XVector.mul(speed * direction);
			}

			sinceGrind += dt;
			if (sinceGrind < Grind.interval) return;
			sinceGrind = 0;
			grind();
		};

		this.event.loop(Crusher.checkInterval, () => {
			const camera = Workspace.CurrentCamera;
			if (!camera) return stop();

			const rollers: Roller[] = [];
			const doors: BasePart[] = [];
			for (const crusher of CollectionService.GetTagged(MapCrusher.tag)) {
				const before = rollers.size();
				for (const roller of findRollers(crusher, homes)) {
					if (camera.CFrame.Position.sub(roller.home.Position).Magnitude < Crusher.range)
						rollers.push(roller);
				}
				if (rollers.size() === before) continue;

				for (const part of crusher.GetChildren()) {
					if (part.Name === MapCrusher.trapdoor && part.IsA("BasePart")) doors.push(part);
				}
			}
			if (rollers.isEmpty()) return stop();

			near = rollers;
			nearDoors = doors;
			turning ??= RunService.PreSimulation.Connect(turn);
		});
	}
}
