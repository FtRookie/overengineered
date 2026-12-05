import { GuiService, Workspace } from "@rbxts/services";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder, BlockCategoryPath, BlockModelSource } from "shared/blocks/Block";

const autoModel = (prefab: BlockCreation.Model.PrefabName, text: string, category: BlockCategoryPath) => {
	return {
		model: BlockCreation.Model.fAutoCreated(prefab, text),
		category: () => category,
	} satisfies BlockModelSource;
};
const definition = {
	inputOrder: ["position", "cameraDir", "upDir", "cameraPos", "fov", "guiInset"],
	input: {
		position: {
			displayName: "Position",
			types: {
				vector3: {
					config: new Vector3(),
				},
			},
			configHidden: true,
		},
		cameraPos: {
			displayName: "Camera Position",
			types: {
				vector3: {
					config: new Vector3(),
				},
			},
			configHidden: true,
		},
		upDir: {
			displayName: "Up Direction",
			types: {
				vector3: {
					config: new Vector3(),
				},
			},
			configHidden: true,
		},
		cameraDir: {
			displayName: "Camera Direction",
			types: {
				vector3: {
					config: new Vector3(),
				},
			},
			configHidden: true,
		},
		fov: {
			displayName: "Field of View",
			types: {
				number: {
					config: 70,
					clamp: {
						showAsSlider: true,
						min: 1,
						max: 120,
					},
				},
			},
		},
		guiInset: {
			displayName: "GUI Inset",
			tooltip: "Keep on for GUI blocks",
			types: {
				bool: {
					config: true,
				},
			},
			connectorHidden: true,
		},
	},
	outputOrder: ["result", "visible"],
	output: {
		result: {
			displayName: "Screen Position",
			unit: "X, Y, none",
			types: ["vector3"],
		},
		visible: {
			displayName: "On Screen",
			types: ["bool"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

export type { Logic as PointToScreenSpaceBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);

		this.onkRecalcInputs(
			["position", "cameraPos", "upDir", "cameraDir", "fov", "guiInset"],
			({ position, cameraPos, cameraDir, upDir, fov, guiInset }) => {
				const screenSize = Workspace.CurrentCamera!.ViewportSize;
				const right = cameraDir.Cross(upDir).Unit;
				const trueUp = right.Cross(cameraDir).Unit;

				const difference = position.sub(cameraPos);
				const depth = difference.Dot(cameraDir);
				if (depth <= 0) {
					this.output.result.unset();
					this.output.visible.set("bool", false);
					return;
				}

				const X = difference.Dot(right);
				const Y = difference.Dot(trueUp);
				const rfov = math.tan(math.rad(fov / 2));
				const aspect = screenSize.X / screenSize.Y;

				const ndcX = X / (depth * rfov) / aspect;
				const ndcY = Y / (depth * rfov);

				const pixelX = (0.5 + ndcX / 2) * screenSize.X;
				const pixelY = (0.5 - ndcY / 2) * screenSize.Y;

				const inset = guiInset ? GuiService.GetGuiInset()[0] : Vector2.zero;
				const scaleX = (pixelX - inset.X) / (screenSize.X - inset.X);
				const scaleY = (pixelY - inset.Y) / (screenSize.Y - inset.Y);

				this.output.result.set("vector3", new Vector3(scaleX, scaleY, 0));
				this.output.visible.set("bool", true);
			},
		);
	}
}
const page = BlockCreation.page((article) => {
	article.addPage("Wiring the camera");
	{
		article.addHeader("Where the camera is and where it looks");
		article.addBody(
			"Wire <b>Camera Position</b>, <b>Camera Direction</b> and <b>Up Direction</b> from the camera. Owner Camera Locator gives all three.",
		);
		article.addBody(
			"<b>Position</b> is the point in the world to find on screen. Measure it the same way as Camera Position.",
		);
		article.addBody(
			"Set <b>Field of View</b> to the camera's field of view in degrees, measured from the top of the screen to the bottom.",
		);
	}
	article.addPage("Reading the result");
	{
		article.addHeader("0 to 1 across the screen");
		article.addBody(
			"<b>Screen Position</b> X goes from 0 at the left edge to 1 at the right edge. Y goes from 0 at the top to 1 at the bottom. Z is always 0.",
		);
		article.addBody("A point off the side of the screen gives numbers below 0 or above 1.");
		article.addBody(
			"When Position is behind the camera, Screen Position has no value (AVAILABLELATER) and <b>On Screen</b> is false. Otherwise On Screen is true, even when the point is past the edge of the screen.",
		);
		article.addBody("Keep <b>GUI Inset</b> on when the result places something on a GUI block.");
	}
});

export const PointToScreenSpaceBlock = {
	...BlockCreation.defaults,
	displayName: "Point to Screen Space",
	id: "pointtoscreenspace",
	description: "Converts a world position into a normalized screen position",
	page,
	modelSource: autoModel("x4GuiLogicBlockPrefab", "Point->Screen", BlockCreation.Categories.converterVector),
	search: { aliases: ["crosshair", "ptss"], partialAliases: ["gui"] },
	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
