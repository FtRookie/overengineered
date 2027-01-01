import { GuiService } from "@rbxts/services";
import { Element } from "engine/shared/Element";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { dataToString } from "shared/blocks/blocks/ScreenBlock";
import { PerspectiveService } from "shared/PerspectiveService";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder, BlockCategoryPath, BlockModelSource } from "shared/blocks/Block";
import type { ScreenBlockModel } from "shared/blocks/blocks/ScreenBlock";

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

/** Where `position` shows on a screen of `screenSize`, 0 to 1 across and down; undefined when it is behind the camera */
const toScreen = (
	position: Vector3,
	cameraPos: Vector3,
	cameraDir: Vector3,
	upDir: Vector3,
	fov: number,
	screenSize: Vector2,
	guiInset: boolean,
): Vector3 | undefined => {
	const right = cameraDir.Cross(upDir).Unit;
	const trueUp = right.Cross(cameraDir).Unit;

	const difference = position.sub(cameraPos);
	const depth = difference.Dot(cameraDir);
	if (depth <= 0) return;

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

	return new Vector3(scaleX, scaleY, 0);
};

export type { Logic as PointToScreenSpaceBlockLogic };
class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);

		this.onkRecalcInputs(
			["position", "cameraPos", "upDir", "cameraDir", "fov", "guiInset"],
			({ position, cameraPos, cameraDir, upDir, fov, guiInset }) => {
				const result = toScreen(
					position,
					cameraPos,
					cameraDir,
					upDir,
					fov,
					PerspectiveService.camera()!.ViewportSize,
					guiInset,
				);
				if (!result) {
					this.output.result.unset();
					this.output.visible.set("bool", false);
					return;
				}

				this.output.result.set("vector3", result);
				this.output.visible.set("bool", true);
			},
		);
	}
}
const ponder = BlockCreation.ponder((p) => {
	const fov = definition.input.fov.types.number.config;
	/** The drawn screen's size; its aspect is the one the result is worked out for */
	const screenSize = new Vector2(256, 144);
	const screenText = CFrame.Angles(0, math.rad(-35), 0);
	let elapsed = 0;
	/** When the target started moving behind the camera, on the scene's clock */
	let behindAt: number | undefined;

	p.setTitle("Point to Screen Space", "Finding a point on the screen")
		.step(4, (s) => {
			elapsed = 0;
			behindAt = undefined;
			s.placeBlock("convert", "pointtoscreenspace", new CFrame(2, 0, -5)).highlightBlock(
				"convert",
				"Point to Screen Space finds where a point in the world shows on your screen",
			);
		})
		.step(6, (s) =>
			s
				// the camera looks out of its top with its +X up, so this turns it to look along +X, upright
				.placeBlock(
					"camera",
					"camera",
					CFrame.fromMatrix(new Vector3(-8, 0, 0), Vector3.yAxis, Vector3.xAxis, Vector3.zAxis.mul(-1)),
				)
				.placeBlock("locator", "ownercameralocator", new CFrame(-2, 0, -5))
				.createMarker("cameraPosOut", "locator", "output", "position")
				.createMarker("cameraDirOut", "locator", "output", "direction")
				.createMarker("upOut", "locator", "output", "up")
				.createMarker("cameraPosIn", "convert", "input", "cameraPos")
				.createMarker("cameraDirIn", "convert", "input", "cameraDir")
				.createMarker("upIn", "convert", "input", "upDir")
				.connectMarkers("cameraPosOut", "cameraPosIn")
				.connectMarkers("cameraDirOut", "cameraDirIn")
				.connectMarkers("upOut", "upIn")
				.highlightBlock(
					"locator",
					"Owner Camera Locator gives where your camera is, where it looks and which way is up. The camera block stands in for yours",
				),
		)
		.step(10, (s) => {
			s.placeBlock("target", "block", new CFrame(6, 2, 0), {}, false)
				.placeBlock("result", "screen", new CFrame(6, 0, -7).mul(screenText))
				.placeBlock("visible", "screen", new CFrame(9, 0, -7).mul(screenText))
				.createMarker("resultOut", "convert", "output", "result")
				.createMarker("visibleOut", "convert", "output", "visible")
				.createMarker("resultIn", "result", "input", "data")
				.createMarker("visibleIn", "visible", "input", "data")
				.connectMarkers("resultOut", "resultIn")
				.connectMarkers("visibleOut", "visibleIn")
				.text("Screen Position is where Position shows, from 0 to 1 across and down the screen");

			const screen = Element.create("Frame", {
				AnchorPoint: new Vector2(1, 1),
				Position: UDim2.fromScale(0.97, 0.8),
				Size: UDim2.fromOffset(screenSize.X, screenSize.Y),
				BackgroundColor3: Color3.fromRGB(20, 20, 24),
				BackgroundTransparency: 0.2,
				ClipsDescendants: true,
				Parent: s.ponder.instance.Overlay,
			});
			Element.create("UIStroke", { Color: Color3.fromRGB(255, 255, 255), Thickness: 2, Parent: screen });
			Element.create("TextLabel", {
				Size: new UDim2(1, 0, 0, 20),
				BackgroundTransparency: 1,
				TextColor3: Color3.fromRGB(200, 200, 200),
				Text: "Your screen",
				Parent: screen,
			});
			const dot = Element.create("Frame", {
				AnchorPoint: new Vector2(0.5, 0.5),
				Size: UDim2.fromOffset(12, 12),
				BackgroundColor3: Color3.fromRGB(255, 80, 80),
				BorderSizePixel: 0,
				Parent: screen,
			});
			Element.create("UICorner", { CornerRadius: new UDim(1, 0), Parent: dot });
			s.ponder.scene.onDestroy(() => screen.Destroy());

			const camera = s.model("camera").WaitForChild("Target") as BasePart;
			const eye = s.at("camera", camera);
			const target = s.model("target");
			const start = s.at("target");
			const resultLabel = s.model<ScreenBlockModel>("result").Part.SurfaceGui.TextLabel;
			const visibleLabel = s.model<ScreenBlockModel>("visible").Part.SurfaceGui.TextLabel;
			let shown: Vector2 | undefined;
			s.readout("Screen Position", () =>
				shown ? string.format("%.2f, %.2f", shown.X, shown.Y) : "no value",
			).readout("On Screen", () => tostring(shown !== undefined));
			s.sceneLoop((dt) => {
				elapsed += dt;
				const away = behindAt !== undefined ? math.min(elapsed - behindAt, 2) / 2 : 0;
				const wander = new Vector3(0, 2 * math.sin(elapsed * 1.3), 4 * math.sin(elapsed * 0.8));
				target.PivotTo(start.add(wander.mul(1 - away)).add(new Vector3(-20 * away, 0, 0)));

				const result = toScreen(
					target.GetPivot().Position,
					eye.Position,
					eye.LookVector,
					eye.UpVector,
					fov,
					screenSize,
					false,
				);
				shown = result && new Vector2(result.X, result.Y);
				dot.Visible = result !== undefined;
				if (result) dot.Position = UDim2.fromScale(result.X, result.Y);
				resultLabel.Text = result ? dataToString(result) : "";
				visibleLabel.Text = dataToString(result !== undefined);
			});
		})
		.step(6, (s) => {
			behindAt = elapsed;
			s.text("Behind the camera, Screen Position has no value and On Screen is false");
		});
});

const page = BlockCreation.page(
	(article) => {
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
	},
	{ related: ["ownercameralocator"] },
);

export const PointToScreenSpaceBlock = {
	...BlockCreation.defaults,
	displayName: "Point to Screen Space",
	id: "pointtoscreenspace",
	description: "Converts a world position into a normalized screen position",
	page,
	ponder,
	modelSource: autoModel("x4GuiLogicBlockPrefab", "Point->Screen", BlockCreation.Categories.converterVector),
	search: { aliases: ["crosshair", "ptss"], partialAliases: ["gui"] },
	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
