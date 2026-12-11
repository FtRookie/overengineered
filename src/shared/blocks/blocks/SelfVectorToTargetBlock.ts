import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { AllInputKeysToObject, BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

const definition = {
	inputOrder: ["up", "front", "right", "vecToTarget", "toDegree"],
	outputOrder: ["x", "y"],
	input: {
		up: {
			displayName: "Up",
			types: {
				vector3: {
					config: new Vector3(0, 1, 0),
				},
			},
		},
		front: {
			displayName: "Front",
			types: {
				vector3: {
					config: new Vector3(-1, 0, 0),
				},
			},
		},
		right: {
			displayName: "Right",
			types: {
				vector3: {
					config: new Vector3(0, 0, -1),
				},
			},
		},
		vecToTarget: {
			displayName: "VecToTarget",
			types: {
				vector3: {
					config: new Vector3(0, 0, 0),
				},
			},
		},
		toDegree: {
			displayName: "ToDegree",
			connectorHidden: true,
			types: {
				bool: {
					config: true,
				},
			},
		},
	},
	output: {
		x: {
			displayName: "X",
			types: ["number"],
		},
		y: {
			displayName: "Y",
			types: ["number"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as SelfVectorToTargetLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);

		let inputValues: AllInputKeysToObject<(typeof definition)["input"]> | undefined;

		this.on((data) => (inputValues = data));

		this.onTicc(() => {
			if (inputValues === undefined) return;
			const dx = inputValues.vecToTarget.Dot(inputValues.right); // компонент по right
			const dy = inputValues.vecToTarget.Dot(inputValues.up); // компонент по up
			const dz = inputValues.vecToTarget.Dot(inputValues.front); // компонент по forward

			let yaw = math.atan2(dx, dz);
			const horizontalLen = math.sqrt(dx * dx + dz * dz);
			let pitch = math.atan2(dy, horizontalLen);

			if (inputValues.toDegree) {
				yaw = math.deg(yaw);
				pitch = math.deg(pitch);
			}

			this.output.x.set("number", yaw);
			this.output.y.set("number", -pitch);
		});
	}
}

const page = BlockCreation.page(
	(article) => {
		article.addPage("Inputs");
		{
			article.addHeader("Target direction and facing");
			article.addBody(
				"<b>VecToTarget</b> is the direction from you to the target in world space, such as the target's position minus your own. Its length does not matter.",
			);
			article.addBody(
				"<b>Up</b>, <b>Front</b> and <b>Right</b> say which way you face. Wire them from a Relative Vector block on your build. Unwired, they are (0, 1, 0), (-1, 0, 0) and (0, 0, -1).",
			);
		}
		article.addPage("Reading X and Y");
		{
			article.addHeader("Two angles");
			article.addBody(
				"<b>X</b> is the angle left or right, from -180 to 180. It is 0 when the target is straight along Front. It is positive when the target is toward Right and negative when it is on the opposite side. When the target is straight behind, X is 180 or -180.",
			);
			article.addBody(
				"<b>Y</b> is the angle up or down, from -90 to 90. It is negative when the target is above you (toward Up) and positive when it is below.",
			);
			article.addBody("Both are in degrees. Turn off <b>ToDegree</b> with the Configuring tool to get radians.");
		}
	},
	{ related: ["RelativeVectorblock"] },
);

export const SelfVectorToTarget = {
	...BlockCreation.defaults,
	id: "selfvectortotarget",
	displayName: "Self Vector To Target",
	description: "Returns the angles (yaw, pitch) to the target relative to the self rotation vectors",
	page,
	logic: { definition, ctor: Logic },
	modelSource: {
		model: BlockCreation.Model.fAutoCreated("x4GenericLogicBlockPrefab", "VEC-TO-TARG"),
		category: () => BlockCreation.Categories.other,
	},
} as const satisfies BlockBuilder;
