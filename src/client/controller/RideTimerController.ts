import { ReplicatedStorage, RunService, Workspace } from "@rbxts/services";
import { LogControl } from "client/gui/static/LogControl";
import { Interface } from "engine/client/gui/Interface";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { HostedService } from "engine/shared/di/HostedService";
import { Colors } from "shared/Colors";
import { getTriggerList } from "shared/CourseTriggers";
import { CustomRemotes } from "shared/Remotes";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

/** How long a finished time stays on screen */
const SHOW_FINISHED_SECONDS = 15;
/** How long the time flashes red after a corner cut, and how many times a second it turns red */
const CUT_FLASH_SECONDS = 0.6;
const CUT_FLASH_RATE = 5;
/** How many times a second the time turns red while out of bounds */
const OUT_OF_BOUNDS_FLASH_RATE = 8;

/** The physics has to fall this much further behind before the server is told */
const LOST_STEP_SECONDS = 0.01;
// A slow frame's time is simulated in the frame after it, so what counts as lost is the least missing over this long
const LOST_WINDOW_SECONDS = 0.2;
const LOST_WINDOW_FRAMES = 3;

const white = new Color3(1, 1, 1);
const gold = Color3.fromRGB(255, 209, 82);
const orange = Color3.fromRGB(255, 150, 60);
const red = Color3.fromRGB(255, 84, 84);

type Slots = Frame & {
	readonly [k in "M1" | "M2" | "Colon1" | "S1" | "S2" | "Colon2" | "X1" | "X2" | "X3"]: TextLabel;
};
/** The `RideTimer` screen: the time a digit to a slot, so it never shifts as digits change width, and the details below */
type TimerGui = ScreenGui & {
	readonly Timer: Frame & {
		readonly Time: Slots;
		readonly Info: Frame & { readonly Percent: TextLabel; readonly Details: TextLabel };
	};
};

/** A course's markers in order, and the distance along the course from the first marker to each */
type Route = {
	readonly markers: readonly BasePart[];
	readonly points: readonly Vector3[];
	readonly along: readonly number[];
	/** From the last marker back to the first, which a lap course covers between laps */
	readonly closing: number;
};

const routeOf = (folder: string, reversed: boolean): Route | undefined => {
	const found = getTriggerList(folder) ?? [];
	if (found.size() < 2) return;

	const last = found.size() - 1;
	const markers = reversed ? found.map((_, i) => found[last - i]) : found;
	const points = markers.map((marker) => marker.Position);

	const along = [0];
	for (let i = 1; i < points.size(); i++) along.push(along[i - 1] + points[i].sub(points[i - 1]).Magnitude);
	return { markers, points, along, closing: points[points.size() - 1].sub(points[0]).Magnitude };
};

/** How far `at` has come along the straight line from `a` to `b`, in studs */
const alongSegment = (at: Vector3, a: Vector3, b: Vector3) => {
	const ab = b.sub(a);
	const lengthSquared = ab.Dot(ab);
	if (lengthSquared === 0) return 0;
	return math.clamp(at.sub(a).Dot(ab) / lengthSquared, 0, 1) * math.sqrt(lengthSquared);
};

/** The running time of the player's trigger course run on the `RideTimer` screen, from what the server timed */
@injectable
export class RideTimerController extends HostedService {
	constructor(@inject playerData: PlayerDataStorage) {
		super();

		const timer = (Interface.getPlayerGui().WaitForChild("RideTimer") as TimerGui).Timer;
		timer.Visible = false;
		const { Time: slots, Info: info } = timer;
		const digits = [slots.M1, slots.M2, slots.S1, slots.S2, slots.X1, slots.X2, slots.X3];
		const labels = [...digits, slots.Colon1, slots.Colon2, info.Percent, info.Details];
		/** Text last written to each label, so a label that has not changed is not written */
		const written = new Map<TextLabel, string>();
		const write = (label: TextLabel, text: string) => {
			if (written.get(label) === text) return;
			written.set(label, text);
			label.Text = text;
		};
		const showTime = (seconds: number) => {
			const ms = math.floor(math.max(seconds, 0) * 1000);
			const text = string.format(
				"%02d%02d%03d",
				math.min(math.floor(ms / 60_000), 99),
				math.floor(ms / 1000) % 60,
				ms % 1000,
			);
			for (let i = 0; i < digits.size(); i++) write(digits[i], text.sub(i + 1, i + 1));
		};

		let current: string | undefined;
		/** The server time the clock counts from: the run's start, moved earlier by the penalties */
		let countFrom = 0;
		/** The penalty, lap and category, shown after the progress */
		let details = "";
		const routes = new Map<string, Route | false>();
		let route: Route | undefined;
		let lap = 1;
		let laps = 1;
		let nextMarker = 1;

		/** How much of the run is behind the player, 0 to 1, measured along the straight lines between the markers */
		const progress = (at: Vector3, { points, along, closing }: Route) => {
			const last = points.size() - 1;
			const lapLength = along[last] + (laps > 1 ? closing : 0);
			const total = laps * along[last] + (laps - 1) * closing;
			const within =
				nextMarker === 0
					? along[last] + alongSegment(at, points[last], points[0])
					: along[nextMarker - 1] + alongSegment(at, points[nextMarker - 1], points[nextMarker]);
			return math.clamp(((lap - 1) * lapLength + within) / total, 0, 1);
		};
		const outline = ReplicatedStorage.Assets.Guis.CheckpointGui.Clone();
		outline.Enabled = false;
		outline.Parent = Interface.getPlayerGui();
		this.onDestroy(() => outline.Destroy());
		/** Outlines the marker the run goes to next, on the side it is reached from */
		const highlightNext = () => {
			const wanted = runStartedAt !== undefined && playerData.config.get().visuals.race.highlightCheckpoint;
			const marker = wanted ? route?.markers[nextMarker] : undefined;
			outline.Enabled = marker !== undefined;
			if (!marker || !route) return;

			const previous = route.points[nextMarker === 0 ? route.points.size() - 1 : nextMarker - 1];
			// every marker is thin along its X
			outline.Face = marker.CFrame.PointToObjectSpace(previous).X > 0 ? Enum.NormalId.Right : Enum.NormalId.Left;
			outline.Adornee = marker;
		};
		this.event.subscribeObservable(playerData.config, highlightNext);
		let stepping: RBXScriptConnection | undefined;
		let hiding: thread | undefined;

		const stop = () => {
			stepping?.Disconnect();
			stepping = undefined;
		};
		const hide = () => {
			stop();
			if (hiding && hiding !== coroutine.running()) task.cancel(hiding);
			hiding = undefined;
			current = undefined;
			runStartedAt = undefined;
			cancelsAt = undefined;
			timer.Visible = false;
			highlightNext();
		};
		const hideAfter = (seconds: number) => {
			if (hiding) task.cancel(hiding);
			hiding = task.delay(seconds, hide);
		};
		this.onDisable(hide);

		/** The run shown, told apart from a restart on the same course by its start */
		let runStartedAt: number | undefined;
		let cuts = 0;
		let penalty = 0;
		/** Orange once the run has a cut; the flashes alternate with it */
		let baseColor = white;
		let shownColor = white;
		const showColor = (color: Color3) => {
			if (color === shownColor) return;
			shownColor = color;
			for (const label of labels) label.TextColor3 = color;
		};
		let flashUntil = 0;
		/** When the server cancels the run if the player stays out of bounds; undefined while in bounds */
		let cancelsAt: number | undefined;
		/** When the physics step after the run's start ended, and the time simulated since */
		let simulatedFrom: number | undefined;
		let simulated = 0;
		/** Seconds the physics has fallen behind real time in this run, as last sent */
		let lost = 0;
		/** The least the physics was behind since the window began */
		let leastBehind = math.huge;
		let windowFrom = 0;
		let windowFrames = 0;

		const step = (dt: number) => {
			if (simulatedFrom === undefined) simulatedFrom = os.clock();
			else simulated += dt;
			const clock = os.clock();
			leastBehind = math.min(leastBehind, clock - simulatedFrom - simulated);
			windowFrames++;
			if (clock - windowFrom >= LOST_WINDOW_SECONDS && windowFrames >= LOST_WINDOW_FRAMES) {
				if (leastBehind - lost >= LOST_STEP_SECONDS && runStartedAt !== undefined) {
					lost = leastBehind;
					CustomRemotes.rideTimer.lost.send({ startedAt: runStartedAt, seconds: lost });
				}
				leastBehind = math.huge;
				windowFrom = clock;
				windowFrames = 0;
			}

			const now = Workspace.GetServerTimeNow();
			const at = LocalPlayer.rootPart.get()?.Position;
			// 100% only once the server has the finish
			showTime(now - countFrom - lost);
			write(info.Percent, route && at ? `${math.min(math.floor(progress(at, route) * 100), 99)}%` : "");
			const out = cancelsAt !== undefined ? `OUT ${math.max(0, math.ceil(cancelsAt - now))}` : "";
			write(info.Details, out !== "" ? out : details);

			const flashing =
				cancelsAt !== undefined
					? math.floor(now * OUT_OF_BOUNDS_FLASH_RATE) % 2 === 0
					: now < flashUntil && math.floor(now * CUT_FLASH_RATE) % 2 === 0;
			showColor(flashing ? red : baseColor);
		};
		const endRun = (seconds: number, text: string, color: Color3) => {
			stop();
			cancelsAt = undefined;
			runStartedAt = undefined;
			highlightNext();
			showTime(seconds);
			write(info.Percent, "100%");
			write(info.Details, text);
			showColor(color);
			hideAfter(SHOW_FINISHED_SECONDS);
		};

		this.event.subscribe(CustomRemotes.rideTimer.run.invoked, (run) => {
			if (hiding) task.cancel(hiding);
			hiding = undefined;

			const sameRun = current === run.course && runStartedAt === run.startedAt;
			if (sameRun && run.cuts > cuts) {
				flashUntil = Workspace.GetServerTimeNow() + CUT_FLASH_SECONDS;
				const added = run.cuts - cuts;
				const what = added === 1 ? "Corner cut" : `${added} corner cuts`;
				LogControl.instance.addLine(`${what}: +${run.penalty - penalty}s`, Colors.yellow);
			}
			if (!sameRun) {
				cancelsAt = undefined;
				flashUntil = 0;
				simulatedFrom = undefined;
				simulated = 0;
				lost = 0;
				leastBehind = math.huge;
				windowFrom = os.clock();
				windowFrames = 0;
			}

			current = run.course;
			runStartedAt = run.startedAt;
			cuts = run.cuts;
			penalty = run.penalty;
			if (!routes.has(run.course)) routes.set(run.course, routeOf(run.folder, run.reversed) ?? false);
			route = routes.get(run.course) || undefined;
			lap = run.lap;
			laps = run.laps;
			nextMarker = run.next;
			countFrom = run.startedAt - run.penalty;
			details = [
				...(run.penalty > 0 ? [`+${run.penalty}s`] : []),
				...(run.laps > 1 ? [`LAP ${run.lap}/${run.laps}`] : []),
				run.boosted ? "BOOSTED" : "UNBOOSTED",
			].join("  ");
			baseColor = run.cuts > 0 ? orange : white;
			timer.Visible = true;
			highlightNext();

			stepping ??= RunService.PostSimulation.Connect(step);
		});
		this.event.subscribe(CustomRemotes.rideTimer.bounds.invoked, (data) => {
			if (data.course !== current || runStartedAt === undefined) return;

			if (data.cancelsAt !== undefined && cancelsAt === undefined) {
				const seconds = math.ceil(data.cancelsAt - Workspace.GetServerTimeNow());
				LogControl.instance.addLine(`Out of bounds: get back on the course within ${seconds}s`, Colors.yellow);
			}
			cancelsAt = data.cancelsAt;
		});
		this.event.subscribe(CustomRemotes.rideTimer.finished.invoked, (data) => {
			if (data.course !== current) return;

			if (data.cuts > 0) {
				const what = data.cuts === 1 ? "1 corner cut" : `${data.cuts} corner cuts`;
				LogControl.instance.addLine(`Not on the leaderboard: ${what}`, Colors.yellow);
			}

			const cutText = data.cuts > 0 ? `${data.cuts} CUT${data.cuts === 1 ? "" : "S"}` : "FINISHED";
			endRun(data.ms / 1000, cutText, data.cuts > 0 ? orange : gold);
		});
		this.event.subscribe(CustomRemotes.rideTimer.voided.invoked, (data) => {
			if (data.course !== current) return;

			const why =
				data.reason === "bounds"
					? `out of bounds for ${data.seconds} seconds`
					: `too many corner cuts (${data.cuts}, the limit is ${data.max})`;
			LogControl.instance.addLine(`Run cancelled: ${why}`, Colors.red);
			hide();
		});
		this.event.subscribe(CustomRemotes.rideTimer.cancelled.invoked, hide);
	}
}
