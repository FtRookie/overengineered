import { TweenService } from "@rbxts/services";
import type { PonderScope } from "client/ponders/Ponder";

/** Scripted motion for ponders, run on the ponder's clock */
export namespace Motion {
	/** Runs `func` with the seconds since it started, until this step ends, or with `scene` until the ponder restarts */
	export function elapsed(s: PonderScope, func: (elapsed: number, dt: number) => void, scene = false) {
		let passed = 0;
		const step = (dt: number) => {
			passed += dt;
			func(passed, dt);
		};

		if (scene) s.sceneLoop(step);
		else s.loop(step);
	}

	/** Runs `func` with this step's progress through `seconds`, eased from 0 to 1, then held at 1 */
	export function timed(
		s: PonderScope,
		seconds: number,
		style: Enum.EasingStyle,
		direction: Enum.EasingDirection,
		func: (alpha: number) => void,
	) {
		elapsed(s, (passed) => func(TweenService.GetValue(math.min(passed / seconds, 1), style, direction)));
	}

	/** Moves placed blocks by `transform`, a world-space transform applied to where each was placed */
	export function moveFromPlaced(s: PonderScope, uids: readonly string[], transform: CFrame) {
		for (const uid of uids) s.model(uid).PivotTo(transform.mul(s.at(uid)));
	}
}
