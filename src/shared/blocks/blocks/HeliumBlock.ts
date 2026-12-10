import { RunService } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockManager } from "shared/building/BlockManager";
import { GameEnvironment } from "shared/data/GameEnvironment";
import { Physics } from "shared/Physics";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	input: {
		density: {
			displayName: "Density",
			unit: "m/V",
			types: {
				number: {
					config: 0.17,
					clamp: {
						showAsSlider: true,
						min: 0.05,
						max: 2,
						step: 0.01,
					},
				},
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type HeliumModel = BlockModel & {
	readonly Part: BasePart & {
		readonly VectorForce: VectorForce;
	};
};

export type { Logic as HeliumBlockLogic };

@injectable
class Logic extends InstanceBlockLogic<typeof definition, HeliumModel> {
	private readonly part;
	private readonly vectorForce;
	private airDensityConstant = 1.2 / GameEnvironment.EarthAirDensity;

	constructor(block: InstanceBlockLogicArgs, @tryInject playerData?: PlayerDataStorage) {
		super(definition, block);

		this.part = this.instance.Part;
		this.vectorForce = this.part.VectorForce;

		const blockScale = BlockManager.manager.scale.get(this.instance) ?? Vector3.one;
		const scale = blockScale.X * blockScale.Y * blockScale.Z;

		const densityCache = this.initializeInputCache("density");
		let lastForce = this.vectorForce.Force;
		const f = () => {
			const density = densityCache.tryGet();
			if (!density) return;

			//tick works when block works
			const height = Physics.LocalHeight.fromGlobal(this.part.GetPivot().Y);
			const counterforce = Physics.GetGravityOnHeight(height) * this.part.Mass;
			const force = new Vector3(
				0,
				((Physics.GetAirDensityOnHeight(
					height,
					playerData?.config.get().environment.physics.airDensityMultiplier,
				) *
					this.airDensityConstant) /
					density) *
					counterforce *
					scale,
				0,
			);
			if (force === lastForce) return;

			lastForce = force;
			this.vectorForce.Force = force;
		};

		this.event.subscribe(RunService.PostSimulation, f);
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Lift");
	{
		article.addHeader("Density");
		article.addBody(
			"The block pushes itself upward. A lower <b>Density</b> lifts more. At ground level with the default gravity, a block at scale 1 lifts its own weight times 1.2 ÷ <b>Density</b>. On its own, the block rises when <b>Density</b> is below 1.2 and sinks when it is above 1.2. <b>Density</b> only changes the lift, not the block's own weight.",
		);
		article.addHeader("Height");
		article.addBody(
			`Lift follows the air density, which thins out evenly to nothing at an altitude of ${GameEnvironment.ZeroAirHeight} studs. The air density setting changes it too.`,
		);
	}
});

export const HeliumBlock = {
	...BlockCreation.defaults,
	id: "heliumblock",
	displayName: "Helium",
	description: "I still have no idea how did they manage to pump helium into soap",
	page,

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
