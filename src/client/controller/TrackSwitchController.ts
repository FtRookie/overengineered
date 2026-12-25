import { CollectionService, Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { Element } from "engine/shared/Element";
import { PerspectiveService } from "shared/PerspectiveService";

type Route = "Straight" | "Diverge";

const Check = {
	interval: 0.2,
	range: 1500,
	/** Zones past each exit that a train running in from that branch passes first */
	gap: 4,
	length: 20,
	width: 6,
	height: 8,
} as const;

const Lever = {
	/** Studs out from the track centre, on the side away from the branch */
	offset: 9,
	distance: 12,
	hold: 0.25,
} as const;

const lampColor: { readonly [k in Route]: Color3 } = {
	Straight: Color3.fromRGB(235, 235, 235),
	Diverge: Color3.fromRGB(255, 170, 40),
};

/** How see-through the drawn rails of the route the switch is not set for are */
const unsetTransparency = 0.75;

const routeText: { readonly [k in Route]: string } = {
	Straight: "Switch: straight",
	Diverge: "Switch: diverging",
};

type Zone = { readonly cframe: CFrame; readonly size: Vector3 };
type TrackSwitch = {
	readonly straight: readonly BasePart[];
	readonly diverge: readonly BasePart[];
	/** The drawn rails, one part per route */
	readonly rails: { readonly [k in Route]?: BasePart };
	readonly exits: { readonly [k in Route]: Zone };
	readonly body: Zone;
	readonly lamp: Part;
	readonly prompt: ProximityPrompt;
	route: Route;
};

const overlap = new OverlapParams();
overlap.RespectCanCollide = true;

const occupied = (zone: Zone) => {
	for (const part of Workspace.GetPartBoundsInBox(zone.cframe, zone.size, overlap)) {
		if (part.Anchored) continue;
		if (part.Parent?.FindFirstChildOfClass("Humanoid")) continue;

		return true;
	}
	return false;
};

const zoneAlong = (from: Vector3, forward: Vector3, up: Vector3, start: number, length: number): Zone => {
	const centre = from.add(forward.mul(start + length / 2)).add(up.mul(Check.height / 2));
	return {
		cframe: CFrame.lookAt(centre, centre.add(forward), up),
		size: new Vector3(Check.width, Check.height, length),
	};
};

const setRoute = (sw: TrackSwitch, route: Route) => {
	sw.route = route;
	for (const part of sw.straight) part.CanCollide = route === "Straight";
	for (const part of sw.diverge) part.CanCollide = route === "Diverge";
	for (const [key, part] of pairs(sw.rails)) part.Transparency = key === route ? 0 : unsetTransparency;
	sw.lamp.Color = lampColor[route];
	sw.prompt.ObjectText = routeText[route];
};

const build = (model: Model): TrackSwitch | undefined => {
	const straight: BasePart[] = [];
	const diverge: BasePart[] = [];
	const rails: { [k in Route]?: BasePart } = {};
	// the diverging rails' farthest pieces, one per side, mark the branch's exit
	const last: { [k in "L" | "R"]?: { index: number; part: BasePart } } = {};

	for (const part of model.GetDescendants()) {
		if (!part.IsA("BasePart")) continue;
		if (part.Name.find("_Straight_COL_")[0] !== undefined) {
			straight.push(part);
			continue;
		}

		if (part.Name.find("_Straight_Rails")[0] !== undefined) rails.Straight = part;
		if (part.Name.find("_Diverge_Rails")[0] !== undefined) rails.Diverge = part;

		const [side, index] = string.match(part.Name, "_Diverge_COL_([LR])(%d+)$");
		if (side === undefined) continue;

		diverge.push(part);
		const n = tonumber(index) ?? 0;
		const key = side === "L" ? "L" : "R";
		if (!last[key] || n > last[key]!.index) last[key] = { index: n, part };
	}
	if (straight.isEmpty() || !last.L || !last.R) return;

	const pivot = model.GetPivot();
	const toe = pivot.Position;
	const forward = pivot.ZVector; // a piece runs along its local +Z from the toe
	const up = pivot.UpVector;

	let straightLength = 0;
	for (const part of straight) {
		straightLength = math.max(straightLength, part.Position.sub(toe).Dot(forward) + part.Size.Z / 2);
	}

	const branchEnd = last.L.part.Position.add(last.R.part.Position).div(2);
	let branchDir = last.L.part.CFrame.LookVector.add(last.R.part.CFrame.LookVector).Unit;
	if (branchDir.Dot(forward) < 0) branchDir = branchDir.mul(-1);
	const branchFrom = new Vector3(branchEnd.X, toe.Y, branchEnd.Z);

	// lever on the side away from the branch
	const branchSide = math.sign(branchEnd.sub(toe).Dot(pivot.RightVector));
	const leverAt = toe.add(pivot.RightVector.mul(-branchSide * Lever.offset)).add(up.mul(3));

	// fixme: lamp and lever should be a Studio asset (signage from the modeller)
	const lamp = Element.create("Part", {
		Name: "TrackSwitchLamp",
		Anchored: true,
		CanCollide: false,
		CanTouch: false,
		CanQuery: false,
		Material: Enum.Material.Neon,
		Shape: Enum.PartType.Ball,
		Size: Vector3.one.mul(0.8),
		CFrame: new CFrame(leverAt),
		Parent: Workspace,
	});
	const prompt = Element.create("ProximityPrompt", {
		ActionText: "Throw switch",
		HoldDuration: Lever.hold,
		MaxActivationDistance: Lever.distance,
		RequiresLineOfSight: false,
		Parent: lamp,
	});

	const initial = model.GetAttribute("Route") === "Diverge" ? "Diverge" : "Straight";
	const sw: TrackSwitch = {
		straight,
		diverge,
		rails,
		exits: {
			Straight: zoneAlong(toe.add(forward.mul(straightLength)), forward, up, Check.gap, Check.length),
			Diverge: zoneAlong(branchFrom, branchDir, up, Check.gap, Check.length),
		},
		body: zoneAlong(toe, forward, up, 0, straightLength),
		lamp,
		prompt,
		route: initial,
	};
	setRoute(sw, initial);

	prompt.Triggered.Connect(() => {
		// interlocking: a switch with a train on it stays where it is
		if (occupied(sw.body)) {
			prompt.ObjectText = "Something is on the switch";
			task.delay(2, () => (prompt.ObjectText = routeText[sw.route]));
			return;
		}

		setRoute(sw, sw.route === "Straight" ? "Diverge" : "Straight");
	});

	return sw;
};

/**
 * Track switches, set on each client for the trains it simulates: a lever at each switch, a lamp showing the route,
 * and a train running in from the branch the switch is not set for throws it to that branch first
 */
export class TrackSwitchController extends HostedService {
	static readonly tag = "TrackSwitch";

	constructor() {
		super();

		const switches = new Map<Instance, TrackSwitch>();
		let checking = false;

		const check = () => {
			if (switches.size() === 0) {
				checking = false;
				return;
			}

			const camera = PerspectiveService.cameraPosition();
			for (const [, sw] of switches) {
				if (camera && sw.body.cframe.Position.sub(camera).Magnitude > Check.range) continue;

				const other: Route = sw.route === "Straight" ? "Diverge" : "Straight";
				if (!occupied(sw.exits[other]) || occupied(sw.exits[sw.route]) || occupied(sw.body)) continue;

				setRoute(sw, other);
			}
			task.delay(Check.interval, check);
		};

		const added = (instance: Instance) => {
			if (!instance.IsA("Model") || switches.has(instance)) return;

			const sw = build(instance);
			if (!sw) return;

			switches.set(instance, sw);
			if (checking) return;

			checking = true;
			task.defer(check);
		};
		const removed = (instance: Instance) => {
			const sw = switches.get(instance);
			if (!sw) return;

			switches.delete(instance);
			sw.lamp.Destroy();
		};

		this.event.subscribeRegistration(() => {
			for (const instance of CollectionService.GetTagged(TrackSwitchController.tag)) {
				added(instance);
			}

			return [
				CollectionService.GetInstanceAddedSignal(TrackSwitchController.tag).Connect(added),
				CollectionService.GetInstanceRemovedSignal(TrackSwitchController.tag).Connect(removed),
			];
		});
	}
}
