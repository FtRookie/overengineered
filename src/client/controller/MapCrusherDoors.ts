import { CollectionService, RunService, TweenService } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { MapCrusher } from "shared/MapCrusher";

/** Radians the lever swings from upright: past level, as a door slides out right above it */
const leverSwing = math.rad(95);
/** Share of the time the lever takes, before the doors open and after they close */
const leverShare = 0.25;
/** Studs of an open door that stay on top of the wall it slides out over */
const heldWidth = 8;

type Door = {
	readonly part: BasePart;
	readonly home: CFrame;
	readonly outward: number; // which way along its own Z it opens: 1 or -1
};
type Crusher = {
	readonly doors: readonly Door[];
	readonly lever: readonly { readonly part: BasePart; readonly upright: CFrame }[];
	readonly hinge: CFrame | undefined;
	opened: number; // how far through opening it is, 0 to 1: the lever comes down first, then the doors slide
};

const build = (instance: Instance): Crusher => {
	const parts = instance.GetChildren().filter((part) => part.IsA("BasePart"));

	const doors = parts.filter((part) => part.Name === MapCrusher.trapdoor);
	let middle = Vector3.zero;
	for (const door of doors) middle = middle.add(door.Position.div(doors.size()));

	return {
		doors: doors.map((part) => ({
			part,
			home: part.CFrame,
			outward: math.sign(part.Position.sub(middle).Dot(part.CFrame.ZVector)),
		})),
		lever: parts
			.filter((part) => part.Name === MapCrusher.handle || part.Name === MapCrusher.knob)
			.map((part) => ({ part, upright: part.CFrame })),
		hinge: parts.find((part) => part.Name === MapCrusher.base)?.CFrame,
		opened: 0,
	};
};

const ease = (share: number) =>
	TweenService.GetValue(math.clamp(share, 0, 1), Enum.EasingStyle.Sine, Enum.EasingDirection.InOut);

const draw = ({ doors, lever, hinge, opened }: Crusher) => {
	const slid = ease((opened - leverShare) / (1 - leverShare));
	for (const { part, home, outward } of doors) {
		part.CFrame = home.mul(new CFrame(0, 0, outward * slid * (part.Size.Z - heldWidth)));
	}

	if (!hinge) return;
	const swing = hinge.mul(CFrame.Angles(-ease(opened / leverShare) * leverSwing, 0, 0)).mul(hinge.Inverse());
	for (const { part, upright } of lever) part.CFrame = swing.mul(upright);
};

/** Slides the doors of the map's crushers apart and swings their levers down while the server has them open */
export class MapCrusherDoors extends HostedService {
	constructor() {
		super();

		// kept once unloaded, as the parts may come back the way they were left
		const crushers = new Map<Instance, Crusher>();
		const moving = new Set<Instance>();

		const targetOf = (instance: Instance) => (instance.GetAttribute(MapCrusher.open) === true ? 1 : 0);

		let connection: RBXScriptConnection | undefined;
		const stop = () => {
			connection?.Disconnect();
			connection = undefined;
		};
		this.onDisable(stop);

		const move = (instance: Instance) => {
			moving.add(instance);

			connection ??= RunService.PreSimulation.Connect((dt) => {
				for (const instance of moving) {
					const crusher = crushers.get(instance)!;
					const target = targetOf(instance);
					const step = dt / MapCrusher.duration;
					crusher.opened += math.clamp(target - crusher.opened, -step, step);
					draw(crusher);

					if (crusher.opened === target) moving.delete(instance);
				}
				if (moving.isEmpty()) stop();
			});
		};

		const added = (instance: Instance) => {
			let crusher = crushers.get(instance);
			if (!crusher) {
				crusher = build(instance);
				crushers.set(instance, crusher);
				this.event.subscribe(instance.GetAttributeChangedSignal(MapCrusher.open), () => move(instance));
			}

			crusher.opened = targetOf(instance);
			draw(crusher);
		};

		this.event.subscribeRegistration(() => {
			for (const instance of CollectionService.GetTagged(MapCrusher.tag)) {
				added(instance);
			}

			return CollectionService.GetInstanceAddedSignal(MapCrusher.tag).Connect(added);
		});
	}
}
