import { RunService } from "@rbxts/services";
import { ArgsSignal } from "engine/shared/event/Signal";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definitionScanner = {
	inputOrder: ["enabled", "frequency", "range", "visibility"],
	input: {
		enabled: {
			displayName: "Enabled",
			types: {
				bool: {
					config: true,
				},
			},
		},
		frequency: {
			displayName: "Frequency",
			types: {
				number: {
					config: 868,
					clamp: {
						showAsSlider: true,
						min: 434,
						max: 1500,
					},
				},
			},
		},
		range: {
			displayName: "Diameter",
			types: {
				number: {
					config: 50,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 2048,
					},
				},
			},
		},
		visibility: {
			displayName: "Detection Area Visibility",
			types: {
				bool: { config: false },
			},
			connectorHidden: true,
		},
	},
	output: {
		connected: {
			displayName: "Connected",
			types: ["bool"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

const definitionReceiver = {
	inputOrder: ["frequency", "range", "visibility"],
	input: {
		frequency: {
			displayName: "Frequency",
			types: {
				number: {
					config: 868,
					clamp: {
						showAsSlider: true,
						min: 434,
						max: 1500,
					},
				},
			},
		},
		range: {
			displayName: "Diameter",
			types: {
				number: {
					config: 50,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: 2048,
					},
				},
			},
		},
		visibility: {
			displayName: "Detection Area Visibility",
			types: {
				bool: { config: false },
			},
			connectorHidden: true,
		},
	},
	output: {
		scanners: {
			displayName: "Scanners",
			types: ["number"],
		},
		connected: {
			displayName: "Connected",
			types: ["bool"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

type ProximityModel = BlockModel & {
	readonly Sphere: BasePart | UnionOperation | MeshPart;
};

const update = new ArgsSignal<[receiver: ProximityReceiverBlock]>();
const allReceivers = new Map<ProximityModel, ProximityReceiverBlock>();

/** Whether a sphere reaches the box of {@link part}, from the part's CFrame and Size alone */
const sphereReachesPart = (center: Vector3, radius: number, part: BasePart): boolean => {
	const offset = part.CFrame.PointToObjectSpace(center);
	const half = part.Size.div(2);
	const x = math.max(math.abs(offset.X) - half.X, 0);
	const y = math.max(math.abs(offset.Y) - half.Y, 0);
	const z = math.max(math.abs(offset.Z) - half.Z, 0);

	return x * x + y * y + z * z <= radius * radius;
};

abstract class LogicShared<T extends typeof definitionScanner | typeof definitionReceiver> extends InstanceBlockLogic<
	T,
	ProximityModel
> {
	constructor(definition: T, block: InstanceBlockLogicArgs) {
		super(definition, block);
		const sphere = this.instance.Sphere;

		this.onk(["range"], ({ range }) => {
			sphere.Size = Vector3.one.mul(range as number);
		});

		// Config-only, so it is set in build mode and constant for the ride: read once rather than every tick.
		this.onkFirstInputs(["visibility"], ({ visibility }) => {
			sphere.Transparency = visibility ? 0.8 : 1;
		});

		const follow = () => {
			// A block destroyed mid-ride loses its PrimaryPart a tick before the runner burns its logic.
			const primary = this.instance.PrimaryPart;
			if (!primary) return;

			sphere.AssemblyLinearVelocity = primary.AssemblyLinearVelocity;
			sphere.AssemblyAngularVelocity = primary.AssemblyAngularVelocity;
			sphere.PivotTo(primary.CFrame);
		};
		this.event.subscribe(RunService.PreSimulation, follow); // for actual contact
		if (RunService.IsClient()) {
			this.event.subscribe(RunService.PreRender, follow); // for logic visualizer
		}

		// The block is regenerated on the way back to build mode, so the ride's sphere need not outlive it.
		this.onDisable(() => sphere.Destroy());
	}
}

class ProximityScannerBlock extends LogicShared<typeof definitionScanner> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definitionScanner, block);

		const sphere = this.instance.Sphere;
		const inside = new Set<ProximityModel>();
		const connected = new Set<ProximityReceiverBlock>();

		const frequencyInputCache = this.initializeInputCache("frequency");
		let scanning = false;
		// An unset frequency matches nothing. Both sides read undefined until their first tick, and comparing
		// them directly paired every scanner with every receiver that a touch had reached before then.
		const matches = (receiver: ProximityReceiverBlock) => {
			if (!scanning) return false;

			const frequency = frequencyInputCache.tryGet();
			return frequency !== undefined && receiver.frequency === frequency;
		};

		const updateOutput = () => {
			this.output.connected.set("bool", connected.size() !== 0);
		};
		// Nothing in range still has to read as false: an output never set reads as AVAILABLELATER downstream.
		this.onEnable(updateOutput);

		const connect = (receiver: ProximityReceiverBlock) => {
			if (connected.has(receiver)) return;

			connected.add(receiver);
			receiver.connected.add(this);
			receiver.setOutput.Fire();

			updateOutput();
		};
		const disconnect = (receiver: ProximityReceiverBlock) => {
			// Nothing to break, and no output moves: retuning a receiver would otherwise cost every scanner on
			// the map a pair of output writes for a link it never had.
			if (!connected.has(receiver)) return;

			connected.delete(receiver);
			receiver.connected.delete(this);
			receiver.setOutput.Fire();

			updateOutput();
		};

		const disconnectAll = () => {
			for (const receiver of connected) {
				disconnect(receiver);
			}
		};

		const recheck = (receiver: ProximityReceiverBlock) => {
			if (!matches(receiver)) {
				disconnect(receiver);
				return;
			}

			if (inside.has(receiver.instance)) {
				connect(receiver);
			}
		};
		this.event.subscribe(update, recheck);

		this.onk(["enabled"], ({ enabled }) => {
			scanning = enabled;
			if (!enabled) disconnectAll();
		});

		this.onDisable(() => {
			disconnectAll();
			inside.clear();
		});

		// Read every tick rather than from Touched/TouchEnded: those fire only from physical movement, so a receiver
		// moved in or out by a CFrame servo (a Weld.C0 tween) reports neither. Registered after the enabled and
		// frequency caches, so this tick's values are the ones read.
		this.onTicc(() => {
			if (!scanning) return;

			const primary = this.instance.PrimaryPart;
			if (!primary) return;

			inside.clear();

			// Both checks are maths on the blocks' own CFrames, measured in Studio on a build moving at speed:
			// a detection sphere is a loose part and by the tick sits up to 16 studs off its block at 1000 studs/s,
			// and a spatial query misses a part moving at 500 studs/s about once in 300 ticks.
			const center = primary.Position;
			const radius = sphere.Size.X / 2;
			for (const [model, receiver] of allReceivers) {
				const other = model.PrimaryPart;
				if (!other) continue;

				const distance = other.Position.sub(center).Magnitude;
				if (distance <= radius + model.Sphere.Size.X / 2) {
					inside.add(model);
					continue;
				}
				if (distance > radius + receiver.bodyReach) continue;

				for (const part of receiver.body) {
					if (!sphereReachesPart(center, radius, part)) continue;

					inside.add(model);
					break;
				}
			}

			for (const receiver of connected) {
				if (!inside.has(receiver.instance)) disconnect(receiver);
			}
			for (const model of inside) {
				const receiver = allReceivers.get(model);
				if (receiver) recheck(receiver);
			}
		});
	}
}
class ProximityReceiverBlock extends LogicShared<typeof definitionReceiver> {
	frequency?: number;
	readonly connected = new Set<ProximityScannerBlock>();
	readonly setOutput = new ArgsSignal<[]>();
	/** The parts a scanner's sphere can touch: the queryable ones, so not the detection sphere or the collision box */
	readonly body: readonly BasePart[];
	/** How far from the block's position the farthest corner of {@link body} is */
	readonly bodyReach: number;
	constructor(block: InstanceBlockLogicArgs) {
		super(definitionReceiver, block);

		this.body = this.instance
			.GetDescendants()
			.filter((part): part is BasePart => part.IsA("BasePart") && part.CanQuery);
		const origin = this.instance.PrimaryPart?.Position ?? this.instance.GetPivot().Position;
		let bodyReach = 0;
		for (const part of this.body) {
			bodyReach = math.max(bodyReach, part.Position.sub(origin).Magnitude + part.Size.Magnitude / 2);
		}
		this.bodyReach = bodyReach;

		this.onEnable(() => allReceivers.set(this.instance, this));
		this.onDisable(() => {
			// Undefined rather than an out-of-range number: `matches` treats it as pairing with nothing.
			this.frequency = undefined;
			update.Fire(this);
			allReceivers.delete(this.instance);
		});

		const refreshOutputs = () => {
			this.output.connected.set("bool", this.connected.size() !== 0);
			this.output.scanners.set("number", this.connected.size());
		};
		this.event.subscribe(this.setOutput, refreshOutputs);
		// Nothing connected still has to read as false and 0 rather than as an output that was never set.
		this.onEnable(refreshOutputs);

		this.onk(["frequency"], ({ frequency }) => {
			this.frequency = frequency;
			update.Fire(this);
		});
	}
}

const proximityScannerPage = BlockCreation.page(
	(article) => {
		article.addPage("Proximity Scanner");
		article.addHeader("Finding receivers");
		article.addBody(
			"The scanner connects to every Proximity Receiver on the same <b>Frequency</b> that overlaps the scanner's sphere. A receiver overlaps when its sphere does, or when the receiver block itself does. The scanner checks this each logic tick.",
		);
		article.addBody(
			"<b>Diameter</b> sets the width of the sphere in studs, up to 2048. <b>Frequency</b> goes from 434 to 1500 and has to match exactly. Only receivers on your own build count.",
		);
		article.addBody(
			"<b>Connected</b> is true while at least 1 receiver is connected, and false otherwise. Turning <b>Enabled</b> off drops every connection. <b>Detection Area Visibility</b> shows the sphere, to you only.",
		);
	},
	{ related: ["proximityreceiver"] },
);

const proximityReceiverPage = BlockCreation.page(
	(article) => {
		article.addPage("Proximity Receiver");
		article.addHeader("Found by scanners");
		article.addBody(
			"A Proximity Scanner on the same <b>Frequency</b> connects when its sphere overlaps this receiver. It overlaps when it touches this receiver's sphere or the receiver block itself. Only scanners on your own build count.",
		);
		article.addBody(
			"<b>Diameter</b> sets the width of the sphere in studs, up to 2048. <b>Frequency</b> goes from 434 to 1500 and has to match exactly.",
		);
		article.addBody(
			"<b>Connected</b> is true while at least 1 scanner is connected. <b>Scanners</b> is how many are connected. They start at false and 0.",
		);
	},
	{ related: ["proximityscanner"] },
);

export const ProximityBlocks = [
	{
		...BlockCreation.defaults,
		id: "proximityscanner",
		displayName: "Proximity Scanner",
		description: "Looks for Receivers on the same frequency, returns true when connected, false if not",
		page: proximityScannerPage,
		search: { partialAliases: ["proxy", "gun", "reader"] },
		logic: { definition: definitionScanner, ctor: ProximityScannerBlock },
	},
	{
		...BlockCreation.defaults,
		id: "proximityreceiver",
		displayName: "Proximity Receiver",
		description: "Returns if it is within proximity of a scanner on the same frequency, and how many of them",
		page: proximityReceiverPage,
		search: {
			partialAliases: ["proxy", "bullet"],
			aliases: ["keycard"],
		},

		logic: { definition: definitionReceiver, ctor: ProximityReceiverBlock },
	},
] as const satisfies BlockBuilder[];
