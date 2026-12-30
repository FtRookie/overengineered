/** Pitch, roll and yaw, in this order: nose up, right wing down and nose right are positive */
type PerAxis = readonly [pitch: number, roll: number, yaw: number];

const axes = [0, 1, 2] as const;

/** Solves `matrix · x = vector` for a small square matrix by Gaussian elimination; undefined if it has no one solution */
const solve = (matrix: readonly (readonly number[])[], vector: readonly number[]): number[] | undefined => {
	const size = vector.size();
	const rows = matrix.map((row, i) => [...row, vector[i]]);

	for (let column = 0; column < size; column++) {
		let pivot = column;
		for (let row = column + 1; row < size; row++) {
			if (math.abs(rows[row][column]) > math.abs(rows[pivot][column])) pivot = row;
		}
		if (math.abs(rows[pivot][column]) < 1e-9) return;

		const swapped = rows[column];
		rows[column] = rows[pivot];
		rows[pivot] = swapped;

		for (let row = 0; row < size; row++) {
			if (row === column) continue;

			const factor = rows[row][column] / rows[column][column];
			for (let i = column; i <= size; i++) rows[row][i] -= factor * rows[column][i];
		}
	}

	return rows.map((row, i) => row[size] / row[i]);
};

/** A linear least-squares fit of `target` to a number of terms, fed one sample at a time */
class Fit {
	private readonly products: number[][] = [];
	private readonly targets: number[] = [];
	private samples = 0;
	private targetSum = 0;
	private targetSquares = 0;

	constructor(private readonly terms: number) {
		for (let i = 0; i < terms; i++) {
			this.products.push(new Array<number>(terms, 0));
			this.targets.push(0);
		}
	}

	add(terms: readonly number[], target: number) {
		for (let i = 0; i < this.terms; i++) {
			for (let j = 0; j < this.terms; j++) this.products[i][j] += terms[i] * terms[j];
			this.targets[i] += terms[i] * target;
		}
		this.samples++;
		this.targetSum += target;
		this.targetSquares += target * target;
	}

	/** The factor of each term, and the share of the target's variation they explain */
	solve(): { readonly factors: readonly number[]; readonly explained: number } | undefined {
		// a term that never varied has no factor to find, which this settles at 0
		const steadied = this.products.map((row, i) => row.map((v, j) => (i === j ? v * 1.001 + 1e-6 : v)));
		const factors = solve(steadied, this.targets);
		if (!factors) return;

		const variation = this.targetSquares - (this.targetSum * this.targetSum) / math.max(this.samples, 1);
		let fitted = 0;
		for (let i = 0; i < this.terms; i++) fitted += factors[i] * this.targets[i];
		const residual = this.targetSquares - fitted;
		return { factors, explained: variation > 0 ? 1 - residual / variation : 0 };
	}
}

export type SurfaceMap = {
	/** Degrees per second squared each output turns the craft by per degree, by axis and then by output */
	readonly effects: readonly [readonly number[], readonly number[], readonly number[]];
	/** Share of its turn rate the craft loses each second about each axis */
	readonly damping: PerAxis;
	/** Degrees per second squared the craft turns into the wind by, per degree the wind is off: from below, and from a side */
	readonly stiffness: PerAxis;
	/** Degrees per second the path bends upwards per degree the wind comes from below */
	readonly lift: number;
	/** Degrees per second the path bends upwards with the wind straight ahead, from wings set at an angle */
	readonly levelLift: number;
	/** The worst of pitch and roll, from 0 to 1: how much of the craft's turning the above explains */
	readonly explained: number;
	readonly speed: number;
};

/** What a craft in flight does in one step */
export type FlightSample = {
	readonly dt: number;
	/** Degrees per second */
	readonly rates: PerAxis;
	/** Degrees the wind comes from below the nose, and from its right */
	readonly windBelow: number;
	readonly windRight: number;
	readonly speed: number;
	/** Degrees per second gravity bends the path down by, as far as it pulls out of the craft's floor */
	readonly weight: number;
	/** Degrees each output holds its surfaces at during the step */
	readonly angles: readonly number[];
};

/**
 * Works out what each output of a flight controller does to the craft, from how it turns while the outputs move: any
 * number of them, wired to any surface, either way round
 */
export class SurfaceMapper {
	private readonly fits;
	private readonly liftFit = new Fit(2);
	private last?: FlightSample;
	private speedSum = 0;
	private samples = 0;

	constructor(private readonly outputs: number) {
		// its own turn rate, the wind and a constant, then the outputs
		this.fits = axes.map(() => new Fit(outputs + 3));
	}

	add(sample: FlightSample) {
		const last = this.last;
		this.last = sample;
		if (!last || last.dt <= 0) return;

		for (const axis of axes) {
			const wind = axis === 0 ? last.windBelow : last.windRight;
			const change = (sample.rates[axis] - last.rates[axis]) / last.dt;
			this.fits[axis].add([last.rates[axis], wind, 1, ...last.angles], change);
		}
		// both ends of the step averaged, as the wind changes within it
		const bend =
			(last.rates[0] + sample.rates[0]) / 2 - (sample.windBelow - last.windBelow) / last.dt + last.weight;
		this.liftFit.add([(last.windBelow + sample.windBelow) / 2, 1], bend);
		this.speedSum += last.speed;
		this.samples++;
	}

	solve(): SurfaceMap | undefined {
		const solved = this.fits.mapFiltered((fit) => fit.solve());
		const lift = this.liftFit.solve();
		if (solved.size() !== axes.size() || !lift || this.samples === 0) return;

		const effectsOf = (axis: number) => {
			const effects: number[] = [];
			for (let i = 0; i < this.outputs; i++) effects.push(solved[axis].factors[3 + i]);
			return effects;
		};
		return {
			effects: [effectsOf(0), effectsOf(1), effectsOf(2)],
			damping: [-solved[0].factors[0], -solved[1].factors[0], -solved[2].factors[0]],
			stiffness: [-solved[0].factors[1], 0, solved[2].factors[1]],
			lift: lift.factors[0],
			levelLift: lift.factors[1],
			explained: math.min(solved[0].explained, solved[1].explained),
			speed: this.speedSum / this.samples,
		};
	}
}

export namespace SurfaceMapping {
	/**
	 * An axis turned with less than a tenth (the root of this) of what turns the strongest is given up on bit by bit: without a
	 * rudder, a little yaw would otherwise take both ailerons fully against each other
	 */
	const weakAxis = 0.01;

	/**
	 * The angles of the outputs that together turn the craft by `wanted`, in degrees per second squared, using most the
	 * ones that do the most. An axis they hardly turn gets little
	 */
	export function anglesFor(effects: SurfaceMap["effects"], wanted: PerAxis): number[] {
		const products = axes.map((a) => axes.map((b) => effects[a].reduce((sum, e, i) => sum + e * effects[b][i], 0)));
		const strongest = math.max(products[0][0], products[1][1], products[2][2]);
		for (const axis of axes) products[axis][axis] += strongest * weakAxis + 1e-9;

		const shares = solve(products, wanted);
		if (!shares) return effects[0].map(() => 0);
		return effects[0].map((_, i) => axes.reduce((sum, axis) => sum + effects[axis][i] * shares[axis], 0));
	}
}
