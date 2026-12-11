import { Keybinds } from "engine/client/Keybinds";
import { Component } from "engine/shared/component/Component";

export abstract class PlayMode extends Component {
	static readonly updateLogsKeybind = Keybinds.registerDefinition("updateLogs", ["Update logs"], []);

	abstract getName(): PlayModes;
	abstract onSwitchToNext(mode: PlayModes | undefined): void;
	abstract onSwitchFromPrev(prev: PlayModes | undefined): void;
	onImmediateSwitchToNext(mode: PlayModes | undefined): void {}
	onImmediateSwitchFromPrev(prev: PlayModes | undefined): void {}
}
