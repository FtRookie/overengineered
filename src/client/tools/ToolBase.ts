import { Players } from "@rbxts/services";
import { TooltipsHolder } from "client/gui/static/TooltipsControl";
import { Component } from "engine/shared/component/Component";
import { Objects } from "engine/shared/fixes/Objects";
import type { Tooltip } from "client/gui/static/TooltipsControl";
import type { BuildingMode } from "client/modes/build/BuildingMode";
import type { KeybindDefinition } from "engine/client/Keybinds";
import type { ComponentEvents } from "engine/shared/component/ComponentEvents";
import type { SharedPlot } from "shared/building/SharedPlot";

/** Seconds without another arrival before a tool draws what arrived */
const ARRIVAL_SETTLE = 0.2;

/** An abstract class of tools for working with the world */
export abstract class ToolBase extends Component {
	readonly mirrorMode;
	readonly targetPlot;

	protected readonly mouse: Mouse;
	readonly mode: BuildingMode;
	protected readonly tooltipHolder: TooltipsHolder;
	protected hasArrivals = false; // something refreshOnArrival watches for arrived since the tool last cleared this

	constructor(mode: BuildingMode) {
		super();
		this.mode = mode;
		this.mirrorMode = mode.mirrorMode;
		this.targetPlot = mode.targetPlot.asReadonly();

		this.tooltipHolder = this.parent(TooltipsHolder.createComponent(this.getDisplayName()));
		this.tooltipHolder.set(this.getTooltips());

		this.mouse = Players.LocalPlayer.GetMouse();
	}

	subscribeSomethingToCurrentPlot(
		state: Component & { readonly event: ComponentEvents },
		func: (plot: SharedPlot) => void,
	) {
		state.event.subscribeObservable(
			this.targetPlot,
			(plot) => {
				state.event.eventHandler.subscribe(plot.changed, () => func(plot));
				func(plot);
			},
			true,
		);
	}
	protected subscribeToCurrentPlot(func: (plot: SharedPlot) => void) {
		this.subscribeSomethingToCurrentPlot(this, func);
	}

	/**
	 * Runs `refresh` once the instances picked by `wanted` stop arriving on the plot: those of a build still loading, or
	 * placed by another player, come without a placement of this client's to wait for. Held back while `isBusy`
	 */
	protected refreshOnArrival(wanted: (instance: Instance) => boolean, isBusy: () => boolean, refresh: () => void) {
		let arrivedAt = 0;
		let waiting = false;
		const waitToSettle = () => {
			waiting = true;
			task.delay(ARRIVAL_SETTLE, () => {
				waiting = false;
				if (!this.isEnabled() || !this.hasArrivals) return;
				if (isBusy() || os.clock() - arrivedAt < ARRIVAL_SETTLE) return waitToSettle();

				refresh();
			});
		};

		this.event.subscribeObservable(
			this.targetPlot,
			(plot) =>
				this.event.eventHandler.subscribe(plot.instance.DescendantAdded, (instance) => {
					if (!wanted(instance)) return;

					this.hasArrivals = true;
					arrivedAt = os.clock();
					if (!waiting) waitToSettle();
				}),
			true,
		);
	}

	supportsMirror() {
		return false;
	}

	/** The name of the tool, for example: `Example Mode` */
	abstract getDisplayName(): string;

	/** Image of the tool*/
	abstract getImageID(): string;

	/** The key that equips this tool directly, whatever its hotbar slot */
	abstract getSelectKeybind(): KeybindDefinition;

	protected getTooltips(): readonly Tooltip[] {
		return Objects.empty;
	}
}
