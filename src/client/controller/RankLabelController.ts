import { CollectionService, RunService, Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { PlayerTitles } from "shared/PlayerTitles";

const CYCLE_SECONDS = 5;

/** Cycles the colour of the rank labels the server tagged, stepping only while there is one */
export class RankLabelController extends HostedService {
	constructor() {
		super();

		const labels = new Set<TextLabel>();
		let stepping: RBXScriptConnection | undefined;

		const add = (label: Instance) => {
			if (!label.IsA("TextLabel")) return;

			labels.add(label);
			stepping ??= RunService.PreRender.Connect(() => {
				// the server's clock, so every client shows the same colour at the same moment
				const hue = (Workspace.GetServerTimeNow() % CYCLE_SECONDS) / CYCLE_SECONDS;
				const color = Color3.fromHSV(hue, 1, 1);
				for (const label of labels) {
					label.TextColor3 = color;
				}
			});
		};
		const remove = (label: Instance) => {
			labels.delete(label as TextLabel);
			if (labels.size() !== 0) return;

			stepping?.Disconnect();
			stepping = undefined;
		};

		this.event.subscribeRegistration(() => {
			const tag = PlayerTitles.cyclingLabelTag;
			for (const label of CollectionService.GetTagged(tag)) {
				add(label);
			}

			return [
				CollectionService.GetInstanceAddedSignal(tag).Connect(add),
				CollectionService.GetInstanceRemovedSignal(tag).Connect(remove),
			];
		});
		this.onDisable(() => {
			stepping?.Disconnect();
			stepping = undefined;
			labels.clear();
		});
	}
}
