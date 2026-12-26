import { CollectionService, Debris, ReplicatedStorage, RunService, Workspace } from "@rbxts/services";
import { SoundController } from "client/controller/SoundController";
import { HostedService } from "engine/shared/di/HostedService";
import { PerspectiveService } from "shared/PerspectiveService";
import { RailCrossing } from "shared/RailCrossing";
import { Sound } from "shared/Sound";

const Clack = {
	/** On the model of each block that can be a train's wheel: a round one, its axle along the Y of its primary part */
	tag: "RailWheel",
	checkInterval: 0.5,
	range: 600,
	maxAxles: 16,
	/** Sounds an axle may have ringing at once, enough for a clack to end by itself at full speed */
	voices: 5,
	/** Studs between rail joints, the length of a full piece of the drawn track */
	joint: 30,
	/** Studs around the lowest point of a wheel that rails are looked for in */
	reach: 1,
	/** How much of its speed a wheel has to be turning at, which a boiler or a pipe on the train is not */
	rolling: 0.5,
	/** Studs per second: silent below the first, loudest from the second */
	minSpeed: 2,
	fullSpeed: 80,
	minVolume: 0.15,
	/** Studs a wheel is not carried in one frame, only moved */
	teleport: 50,
	/** Wheels this close, and no farther apart along the track than the second, are one axle */
	axleWidth: 12,
	axleLength: 1,
	/** The wheel diameter that plays at the recorded pitch */
	diameter: 4,
	/** Seconds a sound is kept for once its axle is no longer tracked */
	tail: 2,
} as const;

type Axle = {
	readonly wheel: BasePart;
	readonly template: Sound;
	/** The longest playing first */
	readonly voices: Sound[];
	readonly pitch: number;
	position: Vector3;
	heading: Vector3;
	/** Studs along the track, going down while rolling backwards */
	travel: number;
};

const diameterOf = (wheel: BasePart) => math.max(wheel.Size.X, wheel.Size.Z);
const isRolling = (wheel: BasePart, speed: number) => {
	const axle = wheel.CFrame.UpVector;
	if (math.abs(axle.Y) > 0.5) return false;

	const spin = math.abs(wheel.AssemblyAngularVelocity.Dot(axle));
	return (spin * diameterOf(wheel)) / 2 > speed * Clack.rolling;
};

/** Plays a clack for each axle of the trains nearby, of every player, as it passes a rail joint */
export class RailClack extends HostedService {
	constructor() {
		super();

		const templates = ReplicatedStorage.Assets.Sounds.Rail.GetChildren() as Sound[];
		const rails = new OverlapParams();
		/** Where the track pieces are; they never move, so one that streams out is kept */
		const pieces = new Set<Vector3>();
		const addLine = (line: Instance) => {
			const add = (part: Instance) => {
				if (RailCrossing.isRails(part)) pieces.add(part.Position);
			};
			this.event.subscribe(line.DescendantAdded, add);
			for (const part of line.GetDescendants()) add(part);
		};
		this.event.subscribe(CollectionService.GetInstanceAddedSignal(RailCrossing.railsTag), addLine);
		for (const line of CollectionService.GetTagged(RailCrossing.railsTag)) addLine(line);
		const isNearRails = (position: Vector3) => {
			for (const piece of pieces) {
				if (piece.sub(position).Magnitude < Clack.range + Clack.joint) return true;
			}
			return false;
		};

		let axles: ReadonlyMap<BasePart, Axle> = new Map();

		const newAxle = (wheel: BasePart, velocity: Vector3, near: Axle | undefined): Axle => {
			const template = templates[math.random(0, templates.size() - 1)];
			return {
				wheel,
				template,
				voices: [],
				pitch: template.PlaybackSpeed * math.clamp((diameterOf(wheel) / Clack.diameter) ** -0.3, 0.7, 1.4),
				position: wheel.Position,
				heading: near && velocity.Dot(near.heading) < 0 ? velocity.Unit.mul(-1) : velocity.Unit,
				// measured from an axle beside it, so that the axles of a train pass the same joints
				travel: near ? near.travel + wheel.Position.sub(near.position).Dot(near.heading) : 0,
			};
		};

		const nearest = (position: Vector3, among: ReadonlyMap<BasePart, Axle>) => {
			let near: Axle | undefined;
			let distance: number = Clack.range;
			for (const [, axle] of among) {
				const apart = axle.position.sub(position).Magnitude;
				if (apart >= distance) continue;

				near = axle;
				distance = apart;
			}
			return near;
		};

		const onRails = (wheel: BasePart) => {
			const bottom = wheel.Position.sub(new Vector3(0, diameterOf(wheel) / 2, 0));
			return Workspace.GetPartBoundsInRadius(bottom, Clack.reach, rails).any(RailCrossing.isRails);
		};

		const voiceOf = ({ wheel, template, voices }: Axle) => {
			const oldest = voices[0];
			if (oldest && (!oldest.IsPlaying || voices.size() >= Clack.voices)) {
				voices.remove(0);
				voices.push(oldest);
				return oldest;
			}

			const sound = Sound.cloneRouted(template);
			sound.Parent = wheel;
			voices.push(sound);
			return sound;
		};

		const roll = (axle: Axle) => {
			const position = axle.wheel.Position;
			const moved = position.sub(axle.position);
			const distance = moved.Magnitude;
			if (distance < 0.01) return;

			axle.position = position;
			if (distance > Clack.teleport) return;

			const direction = moved.Dot(axle.heading) < 0 ? -1 : 1;
			const before = math.floor(axle.travel / Clack.joint);
			axle.heading = moved.mul(direction / distance);
			axle.travel += distance * direction;
			if (math.floor(axle.travel / Clack.joint) === before) return;

			const speed = axle.wheel.AssemblyLinearVelocity.Magnitude;
			const loudness = math.clamp(speed / Clack.fullSpeed, Clack.minVolume, 1);
			const sound = voiceOf(axle);
			sound.Volume = SoundController.getWorldVolume(axle.template.Volume * loudness);
			sound.PlaybackSpeed = axle.pitch * (0.95 + math.random() * 0.1);
			sound.Play();
		};

		let rolling: RBXScriptConnection | undefined;
		const track = (tracked: ReadonlyMap<BasePart, Axle>) => {
			for (const [wheel, { voices }] of axles) {
				if (tracked.has(wheel)) continue;
				for (const sound of voices) Debris.AddItem(sound, Clack.tail);
			}
			axles = tracked;

			if (axles.isEmpty()) {
				rolling?.Disconnect();
				rolling = undefined;
				return;
			}
			rolling ??= RunService.PostSimulation.Connect(() => {
				for (const [, axle] of axles) roll(axle);
			});
		};
		this.onDisable(() => track(new Map()));

		this.event.loop(Clack.checkInterval, () => {
			const camera = PerspectiveService.cameraPosition();
			if (!camera) return track(new Map());

			// a build can hold thousands of cylinders, so they are only gone through beside a railway
			if (!isNearRails(camera)) return track(new Map());

			const found: { readonly wheel: BasePart; readonly velocity: Vector3; readonly distance: number }[] = [];
			for (const model of CollectionService.GetTagged(Clack.tag)) {
				const wheel = model.IsA("Model") ? model.PrimaryPart : undefined;
				if (!wheel || wheel.Anchored) continue;

				const position = wheel.Position;
				const distance = position.sub(camera).Magnitude;
				if (distance > Clack.range) continue;

				const velocity = wheel.AssemblyLinearVelocity;
				if (velocity.Magnitude < Clack.minSpeed) continue;
				// only to begin with: the spin of a fast wheel simulated elsewhere reads wrong now and then
				if (!axles.has(wheel) && !isRolling(wheel, velocity.Magnitude)) continue;

				const heading = velocity.Unit;
				const sameAxle = found.any(({ wheel: other }) => {
					const apart = other.Position.sub(position);
					return apart.Magnitude < Clack.axleWidth && math.abs(apart.Dot(heading)) < Clack.axleLength;
				});
				if (!sameAxle) found.push({ wheel, velocity, distance });
			}
			if (found.isEmpty()) return track(new Map());

			rails.IncludeInstances = CollectionService.GetTagged(RailCrossing.railsTag);

			const tracked = new Map<BasePart, Axle>();
			for (const { wheel, velocity } of found.sort((left, right) => left.distance < right.distance)) {
				if (tracked.size() >= Clack.maxAxles) break;
				if (!onRails(wheel)) continue;

				const near = nearest(wheel.Position, tracked) ?? nearest(wheel.Position, axles);
				tracked.set(wheel, axles.get(wheel) ?? newAxle(wheel, velocity, near));
			}
			track(tracked);
		});
	}
}
