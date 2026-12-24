import { CollectionService, RunService, TweenService } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { RailCrossing } from "shared/RailCrossing";

const Boom = {
	/** Radians from upright to across the road */
	swing: math.rad(85),
	/** Seconds the whole swing takes */
	duration: 6,
} as const;

type Crossing = {
	readonly booms: readonly { readonly part: BasePart; readonly upright: CFrame }[];
	/** How far down the booms are, 0 to 1 */
	down: number;
};

/** Swings the booms of the rail crossings down while the server has them closed */
export class RailCrossingBooms extends HostedService {
	constructor() {
		super();

		// kept once streamed out, as the booms may come back the way they were left
		const crossings = new Map<Instance, Crossing>();
		const moving = new Set<Instance>();

		const targetOf = (model: Instance) => (model.GetAttribute(RailCrossing.closed) === true ? 1 : 0);
		const draw = ({ booms, down }: Crossing) => {
			const eased = TweenService.GetValue(down, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut);
			const swing = CFrame.Angles(0, 0, -eased * Boom.swing);
			for (const { part, upright } of booms) {
				part.PivotTo(upright.mul(swing));
			}
		};

		let connection: RBXScriptConnection | undefined;
		const stop = () => {
			connection?.Disconnect();
			connection = undefined;
		};
		this.onDisable(stop);

		const move = (model: Instance) => {
			moving.add(model);
			connection ??= RunService.PreRender.Connect((dt) => {
				for (const model of moving) {
					const crossing = crossings.get(model)!;
					const target = targetOf(model);
					const step = dt / Boom.duration;
					crossing.down += math.clamp(target - crossing.down, -step, step);
					draw(crossing);

					if (crossing.down === target) moving.delete(model);
				}
				if (moving.isEmpty()) stop();
			});
		};

		const added = (model: Instance) => {
			let crossing = crossings.get(model);
			if (!crossing) {
				const booms = model
					.GetDescendants()
					.filter((part): part is BasePart => part.Name === RailCrossing.boom && part.IsA("BasePart"))
					.map((part) => ({ part, upright: part.GetPivot() }));
				crossing = { booms, down: 0 };
				crossings.set(model, crossing);
				model.GetAttributeChangedSignal(RailCrossing.closed).Connect(() => move(model));
			}

			crossing.down = targetOf(model);
			draw(crossing);
		};

		this.event.subscribeRegistration(() => {
			for (const model of CollectionService.GetTagged(RailCrossing.tag)) {
				added(model);
			}

			return CollectionService.GetInstanceAddedSignal(RailCrossing.tag).Connect(added);
		});
	}
}
