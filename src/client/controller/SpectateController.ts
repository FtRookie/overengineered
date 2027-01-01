import { Players } from "@rbxts/services";
import { Interface } from "engine/client/gui/Interface";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { HostedService } from "engine/shared/di/HostedService";
import { Element } from "engine/shared/Element";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { PerspectiveService } from "shared/PerspectiveService";

const font = Element.newFont(Enum.Font.Ubuntu, Enum.FontWeight.Bold);

const button = (text: string, position: UDim2, anchor: Vector2) =>
	Element.create(
		"TextButton",
		{
			Size: new UDim2(0, 40, 0, 40),
			Position: position,
			AnchorPoint: anchor,
			BackgroundColor3: new Color3(1, 1, 1),
			BackgroundTransparency: 0.85,
			TextColor3: new Color3(1, 1, 1),
			TextSize: 24,
			FontFace: font,
			Text: text,
		},
		{ Corner: Element.create("UICorner", { CornerRadius: new UDim(0, 8) }) },
	);

/** Admin spectating: points the camera at another player's character, with a bar at the bottom to switch between players. */
@injectable
export class SpectateController extends HostedService {
	readonly target = new ObservableValue<Player | undefined>(undefined);

	constructor() {
		super();

		// fixme: should be a Studio asset
		const back = button("<", new UDim2(0, 4, 0.5, 0), new Vector2(0, 0.5));
		const forward = button(">", new UDim2(1, -48, 0.5, 0), new Vector2(1, 0.5));
		const stop = button("×", new UDim2(1, -4, 0.5, 0), new Vector2(1, 0.5));
		const label = Element.create("TextLabel", {
			Size: new UDim2(1, -144, 1, 0),
			Position: new UDim2(0, 48, 0, 0),
			BackgroundTransparency: 1,
			TextColor3: new Color3(1, 1, 1),
			TextSize: 20,
			FontFace: font,
			TextTruncate: Enum.TextTruncate.AtEnd,
		});
		const gui = Element.create("ScreenGui", { Name: "AdminSpectate", Enabled: false, DisplayOrder: 10 });
		Element.create(
			"Frame",
			{
				Size: new UDim2(0, 360, 0, 48),
				Position: new UDim2(0.5, 0, 1, -100),
				AnchorPoint: new Vector2(0.5, 1),
				BackgroundColor3: new Color3(0, 0, 0),
				BackgroundTransparency: 0.4,
				Parent: gui,
			},
			{
				Corner: Element.create("UICorner", { CornerRadius: new UDim(0, 12) }),
				Previous: back,
				Player: label,
				Next: forward,
				Stop: stop,
			},
		);
		gui.Parent = Interface.getPlayerGui();
		this.onDestroy(() => gui.Destroy());

		const step = (by: number) => {
			const players = Players.GetPlayers();
			const current = this.target.get();
			const index = current ? players.indexOf(current) : -1;
			this.target.set(players[(index + by + players.size()) % players.size()]);
		};
		this.event.subscribe(back.Activated, () => step(-1));
		this.event.subscribe(forward.Activated, () => step(1));
		this.event.subscribe(stop.Activated, () => this.target.set(undefined));

		const follow = () => {
			const camera = PerspectiveService.camera();
			if (!camera) return;

			const target = this.target.get();
			const subject = target ? target.Character?.FindFirstChildOfClass("Humanoid") : LocalPlayer.humanoid.get();
			if (subject) PerspectiveService.follow(camera, subject);
		};

		let characterAdded: RBXScriptConnection | undefined;
		this.onDestroy(() => characterAdded?.Disconnect());
		this.event.subscribeObservable(this.target, (target) => {
			characterAdded?.Disconnect();
			characterAdded = target?.CharacterAdded.Connect((character) => {
				character.WaitForChild("Humanoid");
				follow();
			});

			gui.Enabled = target !== undefined;
			if (target) label.Text = `${target.DisplayName} (@${target.Name})`;
			follow();
		});

		// the default camera script takes the camera back for a fresh character of our own
		this.event.subscribeObservable(LocalPlayer.humanoid, () => {
			if (this.target.get()) follow();
		});
		this.event.subscribe(Players.PlayerRemoving, (player) => {
			if (player !== this.target.get()) return;

			const others = Players.GetPlayers().filter((p) => p !== player && p !== Players.LocalPlayer);
			this.target.set(others[0]);
		});
	}
}
