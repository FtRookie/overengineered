import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { AllInputKeysToObject, BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	stateful: true,
	inputOrder: ["target", "p", "i", "d", "now", "imin", "imax", "behaviour"],
	input: {
		target: {
			displayName: "Target value",
			types: {
				number: {
					config: 0,
				},
				vector3: {
					config: Vector3.zero,
				},
			},
			group: "1",
		},
		p: {
			displayName: "Proportional",
			tooltip: "Direct response",
			types: {
				number: {
					config: 0,
				},
				vector3: {
					config: Vector3.zero,
				},
			},
			group: "1",
		},
		i: {
			displayName: "Integral",
			tooltip: "Change over time / drift",
			types: {
				number: {
					config: 0,
				},
				vector3: {
					config: Vector3.zero,
				},
			},
			group: "1",
		},
		d: {
			displayName: "Derivative",
			tooltip: "Prevent overshoot",
			types: {
				number: {
					config: 0,
				},
				vector3: {
					config: Vector3.zero,
				},
			},
			group: "1",
		},
		now: {
			displayName: "Current Value",
			types: {
				number: {
					config: 0,
				},
				vector3: {
					config: Vector3.zero,
				},
			},
			group: "1",
		},
		imin: {
			displayName: "Min Integral border",
			tooltip: "Both borders at 0 means no limit",
			types: {
				number: {
					config: 0,
				},
				vector3: {
					config: Vector3.zero,
				},
			},
			group: "1",
			connectorHidden: true,
		},
		imax: {
			displayName: "Max Integral border",
			tooltip: "Both borders at 0 means no limit",
			types: {
				number: {
					config: 0,
				},
				vector3: {
					config: Vector3.zero,
				},
			},
			group: "1",
			connectorHidden: true,
		},
		behaviour: {
			displayName: "Integral Behaviour",
			types: {
				enum: {
					config: "new",
					elementOrder: ["new", "legacy"],
					elements: {
						new: {
							displayName: "New",
							tooltip: "Integral banks at the gain of the moment, derivative reads the measurement",
						},
						legacy: {
							displayName: "Legacy",
							tooltip: "Integral banks raw error, derivative reads error and jumps on a new target",
						},
					},
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		output: {
			displayName: "Output",
			types: ["number", "vector3"],
			group: "1",
		},
		integral: {
			displayName: "integral",
			types: ["number", "vector3"],
			group: "1",
		},
	},
} satisfies BlockLogicFullBothDefinitions;

type Axis = "X" | "Y" | "Z";
/** A scalar answers for every axis, which is how one gain still covers a vector target. */
const componentOf = (v: number | Vector3, axis: Axis): number => (typeIs(v, "Vector3") ? v[axis] : v);

export type { Logic as PIDControllerBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);

		let inputValues: AllInputKeysToObject<(typeof definition)["input"]> | undefined;

		this.on((data) => (inputValues = data));

		// One controller per axis. `nowPrev` is unset until a second reading exists — a stored zero would
		// read as a real measurement and kick exactly as hard as the setpoint step it avoids.
		const state = {
			X: { errorPrev: 0, integral: 0, nowPrev: undefined as number | undefined },
			Y: { errorPrev: 0, integral: 0, nowPrev: undefined as number | undefined },
			Z: { errorPrev: 0, integral: 0, nowPrev: undefined as number | undefined },
		};

		// Held here rather than passed, so the step below can be built once instead of per tick.
		let dtNow = 0;
		let legacyNow = false;

		const stepAxis = (_: number, axis: Axis): number => {
			const values = inputValues!;
			const s = state[axis];

			const now = componentOf(values.now, axis);
			const errorCost = componentOf(values.target, axis) - now;
			const i = componentOf(values.i, axis);

			const banked = legacyNow ? errorCost * dtNow : i * errorCost * dtNow;
			const imin = componentOf(values.imin, axis);
			const imax = componentOf(values.imax, axis);
			// both borders at 0, the defaults, mean no limit
			s.integral = imin === 0 && imax === 0 ? s.integral + banked : math.clamp(s.integral + banked, imin, imax);

			// d(SP)/dt is taken as 0, which leaves -d(PV)/dt — hence the reversed subtraction. A raw
			// difference over a frame carries whatever noise the measurement has; smoothing it is a
			// filter's job upstream, not a controller's.
			const derivative = legacyNow
				? (errorCost - s.errorPrev) / dtNow
				: s.nowPrev !== undefined
					? (s.nowPrev - now) / dtNow
					: 0;

			s.errorPrev = errorCost;
			s.nowPrev = now;

			// P takes the whole error, so a stepped target moves the output by p·Δtarget in one frame.
			// Setpoint weighting would soften that, at the cost of a gain this block does not expose.
			const term = legacyNow ? i * s.integral : s.integral;
			return componentOf(values.p, axis) * errorCost + term + componentOf(values.d, axis) * derivative;
		};

		this.onTicc(({ dt }) => {
			if (dt === 0 || inputValues === undefined) return;

			dtNow = dt;
			legacyNow = inputValues.behaviour === "legacy";

			if (typeIs(inputValues.target, "Vector3")) {
				const output = inputValues.target.apply(stepAxis);

				this.output.integral.set("vector3", new Vector3(state.X.integral, state.Y.integral, state.Z.integral));
				this.output.output.set("vector3", output);
				return;
			}

			const output = stepAxis(0, "X");

			this.output.integral.set("number", state.X.integral);
			this.output.output.set("number", output);
		});
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Steering to a target");
	{
		article.addHeader("Target, current value and error");
		article.addBody(
			"Wire what you measure into <b>Current Value</b> and set where it should be in <b>Target value</b>. <b>Target value</b> minus <b>Current Value</b> is the error.",
		);
		article.addBody(
			"Each logic tick, <b>Output</b> is <b>Proportional</b> × error, plus the integral total, minus <b>Derivative</b> × how fast <b>Current Value</b> is changing per second.",
		);
		article.addBody(
			"Any of these can be a vector. With a vector <b>Target value</b>, each axis gets its own controller, and a number gain applies to all 3 axes.",
		);
	}
	article.addPage("The gains");
	{
		article.addHeader("What each gain does");
		article.addBody(
			"A gain is a number that sets how strongly one part reacts. All three start at 0, so <b>Output</b> stays 0 until you set at least <b>Proportional</b>.",
		);
		article.addBody("<b>Proportional</b> pushes harder the further <b>Current Value</b> is from the target.");
		article.addBody(
			"<b>Integral</b> adds up the error over time into the integral total. This removes a steady offset that <b>Proportional</b> alone leaves.",
		);
		article.addBody(
			"<b>Derivative</b> works against fast movement of <b>Current Value</b>, which reduces overshoot. Changing the target does not make it jump.",
		);
	}
	article.addPage("Integral borders");
	{
		article.addHeader("Limiting the integral");
		article.addBody(
			"The integral total is held between <b>Min Integral border</b> and <b>Max Integral border</b>. With both at 0 (the default), it has no limit.",
		);
		article.addBody("Keep the Min border at or below the Max border, or the block burns.");
		article.addBody("To turn the integral off, set <b>Integral</b> to 0.");
		article.addBody("The <b>integral</b> output shows the integral total as it is now.");
		article.addHeader("Integral Behaviour");
		article.addBody("<b>Integral Behaviour</b> sets how the integral total is built. It is <b>New</b> by default.");
		article.addBody(
			"In <b>New</b> mode, each logic tick adds <b>Integral</b> × error × the tick length in seconds to the total. The borders limit how much the total adds to <b>Output</b>, in Output's units.",
		);
		article.addBody(
			"In <b>Legacy</b> mode, the total adds up the error alone and is multiplied by <b>Integral</b> afterwards. The borders limit the total before that multiplication.",
		);
		article.addBody(
			"In <b>Legacy</b> mode, <b>Derivative</b> also reads how fast the error changes instead of <b>Current Value</b>. So a new target makes <b>Output</b> jump.",
		);
	}
});

export const PIDControllerBlock = {
	...BlockCreation.defaults,
	id: "pidcontrollerblock",
	displayName: "PID Controller",
	description: "Controller: P/I/D - Proportional-Integral-Derivative",
	page,
	logic: { definition, ctor: Logic },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("x4GenericLogicBlockPrefab", "PID"),
		category: () => BlockCreation.Categories.other,
	},
} as const satisfies BlockBuilder;
