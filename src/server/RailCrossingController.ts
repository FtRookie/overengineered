import { CollectionService, Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { RailCrossing } from "shared/RailCrossing";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { SharedPlots } from "shared/building/SharedPlots";

const Check = {
	interval: 0.5,
	/** Studs from the crossing the trigger reaches along the track */
	range: 2048,
	/** Studs a build has to travel along the trigger to be a train: a car crossing the track barely moves along it */
	along: 100,
	/** The trigger's height, starting just under the rail tops, so that it holds wheels and little else of a build */
	height: 3,
	below: 0.5,
} as const;

type OnTrack = {
	/** Where the assembly got onto the trigger */
	readonly from: Vector3;
	readonly train: boolean;
};
type Crossing = {
	/** The trigger: one box on each piece of rail of the crossing's own line */
	readonly boxes: readonly { readonly frame: CFrame; readonly size: Vector3 }[];
	on: ReadonlyMap<BasePart, OnTrack>;
};

const isRails = (part: Instance): part is BasePart => part.IsA("BasePart") && part.Name.find("_Rails")[0] !== undefined;

/** Closes each rail crossing while a build is travelling along the track near it */
@injectable
export class RailCrossingController extends HostedService {
	constructor(@inject plots: SharedPlots, @inject playModes: PlayModeController) {
		super();

		const lines = CollectionService.GetTagged(RailCrossing.railsTag).map((line) =>
			line.GetDescendants().filter(isRails),
		);
		const newCrossing = (model: Model): Crossing => {
			const centre = model.GetPivot().Position;
			const distance = (rails: BasePart) => rails.Position.sub(centre).Magnitude;

			let own: readonly BasePart[] = [];
			let nearest = math.huge;
			for (const line of lines) {
				for (const rails of line) {
					if (distance(rails) >= nearest) continue;
					nearest = distance(rails);
					own = line;
				}
			}

			const up = Check.height / 2 - Check.below;
			const boxes = own
				.filter((rails) => distance(rails) <= Check.range)
				.map(({ CFrame: frame, Size: size }) => ({
					frame: frame.mul(new CFrame(0, size.Y / 2 + up, 0)),
					size: new Vector3(size.X, Check.height, size.Z),
				}));
			return { boxes, on: new Map() };
		};

		const crossings = new Map<Model, Crossing>();
		for (const model of CollectionService.GetTagged(RailCrossing.tag)) {
			if (model.IsA("Model")) crossings.set(model, newCrossing(model));
		}

		const builds = new OverlapParams();
		this.event.loop(Check.interval, () => {
			const moving = plots.plots.mapFiltered((plot) => {
				const owner = plot.ownerId.get();
				if (owner === undefined || playModes.getPlayerModeById(owner) !== "ride") return undefined;
				return plot.instance.FindFirstChild("Blocks");
			});
			builds.IncludeInstances = moving;

			for (const [model, crossing] of crossings) {
				const on = new Map<BasePart, OnTrack>();
				let closed = false;
				for (const { frame, size } of moving.isEmpty() ? [] : crossing.boxes) {
					for (const part of Workspace.GetPartBoundsInBox(frame, size, builds)) {
						const root = part.AssemblyRootPart;
						if (!root || root.Anchored || on.has(root)) continue;

						const last = crossing.on.get(root);
						const from = last?.from ?? root.Position;
						const along = math.abs(root.Position.sub(from).Dot(frame.LookVector));
						const train = last?.train === true || along >= Check.along;
						on.set(root, { from, train });
						closed ||= train;
					}
				}

				crossing.on = on;
				model.SetAttribute(RailCrossing.closed, closed);
			}
		});
	}
}
