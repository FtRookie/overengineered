import { Players, Workspace } from "@rbxts/services";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { Component } from "engine/shared/component/Component";
import { BB } from "engine/shared/fixes/BB";
import { PerspectiveService } from "shared/PerspectiveService";
import type { SharedPlot } from "shared/building/SharedPlot";
import type { SharedPlots } from "shared/building/SharedPlots";

@injectable
export class EnvBlacklistsController extends Component {
	private readonly blacklistInstances: Map<BasePart, BasePart> = new Map();

	constructor(@inject ownPlot: SharedPlot, @inject plots: SharedPlots) {
		super();

		let detaching = false;
		/** Sends the character home alone when it is on someone else's build. Returns false when it is not on one */
		const leaveOthersBuild = (home: CFrame): boolean => {
			const humanoid = LocalPlayer.humanoid.get();
			const root = LocalPlayer.rootPart.get();
			if (!humanoid || !root) return false;
			if (PerspectiveService.outsideJoints(root).all((j) => j.IsDescendantOf(ownPlot.instance))) return false;

			detaching = true;
			task.spawn(() => {
				try {
					if (!PerspectiveService.detachLocalCharacter(humanoid, root)) return;

					PerspectiveService.moveCharacter(root, home);
					PerspectiveService.stopCharacter(root);
				} finally {
					detaching = false;
				}
			});
			return true;
		};

		const update = (plot: BasePart, isBanned: boolean) => {
			if (isBanned && !this.blacklistInstances.has(plot)) {
				const shadowPart = new Instance("Part");
				shadowPart.Anchored = true;
				shadowPart.CastShadow = false;
				shadowPart.Size = new Vector3(plot.Size.X, 400, plot.Size.Z);
				shadowPart.Position = plot.Position.add(new Vector3(0, 100, 0));
				shadowPart.Color = new Color3(0.15, 0.15, 0.15);
				shadowPart.Parent = Workspace.FindFirstChild("Obstacles");

				this.blacklistInstances.set(plot, shadowPart);

				shadowPart.Touched.Connect((hit) => {
					if (Players.LocalPlayer.Character) {
						if (
							!hit.IsDescendantOf(Players.LocalPlayer.Character) &&
							!hit.IsDescendantOf(ownPlot.instance)
						) {
							return;
						}
					} else if (!hit.IsDescendantOf(ownPlot.instance)) {
						return;
					}

					if (
						!BB.fromPart(shadowPart)
							.withSize((s) => s.mul(new Vector3(0.9, 1, 0.9)))
							.isPointInside(hit.Position)
					) {
						return;
					}

					const home = new CFrame(ownPlot.getSpawnPosition().add(new Vector3(0, 5, 0)));
					if (!hit.IsDescendantOf(ownPlot.instance) && (detaching || leaveOthersBuild(home))) return;

					hit.PivotTo(home);
					hit.AssemblyLinearVelocity = Vector3.zero;
					hit.AssemblyAngularVelocity = Vector3.zero;
				});
			} else if (!isBanned && this.blacklistInstances.has(plot)) {
				const shadowPart = this.blacklistInstances.get(plot)!;
				this.blacklistInstances.delete(plot);
				shadowPart.Destroy();
			}
		};

		for (const plot of plots.plots) {
			if (plot === ownPlot) continue;

			this.event.subscribeObservable(
				plot.blacklistedPlayers,
				() => update(plot.instance.BuildingArea, plot.isBlacklisted(Players.LocalPlayer)),
				true,
			);

			this.event.subscribeObservable(
				plot.isolationMode,
				() => update(plot.instance.BuildingArea, plot.isBlacklisted(Players.LocalPlayer)),
				true,
			);
		}
	}
}
