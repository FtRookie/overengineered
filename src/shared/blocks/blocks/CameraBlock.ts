import { Lighting, RunService, UserInputService, Workspace } from "@rbxts/services";
import { Component } from "engine/shared/component/Component";
import { Element } from "engine/shared/Element";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { A2SRemoteEvent } from "engine/shared/event/PERemoteEvent";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { Colors } from "shared/Colors";
import { PerspectiveService } from "shared/PerspectiveService";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { PlayerInfo } from "engine/shared/PlayerInfo";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

/** What every block that looks through a camera has */
const sharedDefinition = {
	inputOrder: ["enabled", "fov", "saturation", "brightness", "contrast", "tint"],
	input: {
		enabled: {
			displayName: "Enabled",
			types: {
				bool: {
					config: false,
					control: {
						config: {
							enabled: true,
							key: "F",
							reversed: false,
							switch: true,
						},
						canBeReversed: true,
						canBeSwitch: true,
					},
				},
			},
		},
		fov: {
			displayName: "Field Of View",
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
		saturation: {
			displayName: "Saturation",
			types: {
				number: {
					config: 0,
					clamp: {
						showAsSlider: true,
						min: -1,
						max: 1,
					},
				},
			},
		},
		brightness: {
			displayName: "Brightness",
			types: {
				number: {
					config: 0,
					clamp: {
						showAsSlider: true,
						min: -1,
						max: 1,
					},
				},
			},
		},
		contrast: {
			displayName: "Contrast",
			types: {
				number: {
					config: 0,
					clamp: {
						showAsSlider: true,
						min: -1,
						max: 1,
					},
				},
			},
		},
		tint: {
			displayName: "Tint",
			types: {
				color: {
					config: Colors.white,
				},
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

const definition = {
	inputOrder: ["enabled", "controllable", "fov", "saturation", "brightness", "contrast", "tint"],
	input: {
		...sharedDefinition.input,
		controllable: {
			displayName: "Controllable",
			connectorHidden: true,
			types: { bool: { config: false } },
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

const defaultCamera = PerspectiveService.camera();
if (RunService.IsClient() && defaultCamera) {
	// Upon setting the Workspace.CurrentCamera, all cameras that are children of Workspace get deleted, so we create a nested folder for the camera
	defaultCamera.Parent = Element.create("Folder", { Name: "Camera", Parent: Workspace });
}

type CameraView = { readonly show: () => void; readonly hide: () => void };
/** The enabled cameras in the order they were enabled; the last one has the view */
const enabledViews: CameraView[] = [];
let shownView: CameraView | undefined;
const showLatest = (restore: () => void) => {
	const latest = enabledViews[enabledViews.size() - 1];
	if (latest === shownView) return;

	shownView?.hide();
	shownView = latest;
	if (latest) latest.show();
	else restore();
};

export type CameraDefinition = typeof sharedDefinition;
export { sharedDefinition as cameraDefinition };

/** The Camera block's logic, for blocks that look through a camera with more inputs than it has */
export abstract class CameraLogicBase<TDef extends CameraDefinition> extends InstanceBlockLogic<TDef> {
	static readonly events = {
		update: new A2SRemoteEvent<{ readonly block: BlockModel; readonly enabled: boolean }>("b_camera_update"),
	} as const;

	/** Whether the player is looking through this camera */
	protected readonly viewing = new ObservableValue(false);

	/** `tinted` false leaves Tint to the subclass */
	constructor(
		def: TDef,
		block: InstanceBlockLogicArgs,
		playerData: PlayerDataStorage,
		PlayerInfo: PlayerInfo,
		tinted = true,
	) {
		super(def, block);
		// typed as the camera alone: a subclass adds inputs, and the camera reads only its own
		const cameraLogic = this as unknown as CameraLogicBase<CameraDefinition>;

		if (!RunService.IsClient()) return;
		if (!defaultCamera) return;

		const target = this.instance.WaitForChild("Target") as BasePart;
		const camera = Element.create("Camera", {
			CFrame: target.CFrame,
			CameraSubject: target,
			CameraType: Enum.CameraType.Scriptable,
			Parent: this.instance,
		});

		const effect = Element.create("ColorCorrectionEffect", {
			Enabled: false,
			Name: `ColorCorrectionCamera_${block.instance}`,
			Parent: Lighting,
		});
		// also on destroy: a machine that fails to start is destroyed without ever being enabled, so never disabled
		this.onDisable(() => effect.Destroy());
		this.onDestroy(() => effect.Destroy());

		cameraLogic.onk(["fov"], ({ fov }) => (camera.FieldOfView = fov));
		cameraLogic.onk(["brightness"], ({ brightness }) => (effect.Brightness = brightness));
		cameraLogic.onk(["contrast"], ({ contrast }) => (effect.Contrast = contrast));
		cameraLogic.onk(["saturation"], ({ saturation }) => (effect.Saturation = saturation));
		if (tinted) cameraLogic.onk(["tint"], ({ tint }) => (effect.TintColor = tint));

		const ticker = new Component();
		ticker.event.subscribe(RunService.PreRender, () => PerspectiveService.moveCamera(camera, target.CFrame));
		this.onDisable(() => ticker.disable());
		this.onDescendantDestroyed(() => ticker.destroy());

		// the character is hidden, as in first person, while the view comes from inside it, or a camera placed where the
		// head is shows the inside of the head and its accessories
		const characterParts: (BasePart | Decal)[] = [];
		const characterBoxes: BasePart[] = [];
		let characterHidden = false;
		const hideCharacter = (hide: boolean) => {
			if (!hide && !characterHidden) return;

			characterHidden = hide;
			const modifier = hide ? 1 : 0;
			for (const part of characterParts) {
				// Roblox's camera scripts put it back when the default camera's subject changes, as on sitting down
				if (part.LocalTransparencyModifier !== modifier) part.LocalTransparencyModifier = modifier;
			}
		};
		const trackCharacterPart = (instance: Instance) => {
			if (instance.IsA("BasePart")) characterBoxes.push(instance);
			if (instance.IsA("BasePart") || instance.IsA("Decal")) characterParts.push(instance);
		};
		const hider = new Component();
		hider.event.subscribeObservable(
			PlayerInfo.character,
			(character) => {
				characterParts.clear();
				characterBoxes.clear();
				for (const instance of character?.GetDescendants() ?? []) trackCharacterPart(instance);
			},
			true,
		);
		// accessories can load after the view starts
		hider.event.subscribeRegistration(() =>
			PlayerInfo.character.get()?.DescendantAdded.Connect(trackCharacterPart),
		);
		hider.onDisable(() => hideCharacter(false));
		hider.event.subscribe(RunService.PreRender, () => {
			const point = PerspectiveService.cameraPosition();
			if (!point) return;

			let inside = false;
			for (const part of characterBoxes) {
				const offset = part.CFrame.PointToObjectSpace(point);
				const half = part.Size.div(2);
				if (math.abs(offset.X) <= half.X && math.abs(offset.Y) <= half.Y && math.abs(offset.Z) <= half.Z) {
					inside = true;
					break;
				}
			}
			hideCharacter(inside);
		});
		this.event.subscribeObservable(this.viewing, (viewing) => hider.setEnabled(viewing), true);
		this.onDisable(() => hider.disable());
		this.onDescendantDestroyed(() => hider.destroy());

		const fovCache = cameraLogic.initializeInputCache("fov");
		const controllableCache =
			"controllable" in def.input
				? (this as unknown as CameraLogicBase<typeof definition>).initializeConfigCache("controllable")
				: undefined;
		// a controllable camera steers the default camera, so it is seen only while no other camera block has the view
		let controlling = false;

		this.event.readonlyObservableFromInstanceParam(Workspace, "CurrentCamera").subscribe((wcamera) => {
			const thisCamera = wcamera === camera;

			ticker.setEnabled(thisCamera);
			effect.Enabled = thisCamera;
			this.viewing.set(thisCamera || (controlling && wcamera === defaultCamera));
		});

		let cameraSub: SignalConnection | undefined;
		let cameraModeSub: SignalConnection | undefined;

		// the PlayerModule's own fade for the character, pointed at this block: it fades as the camera zooms into it.
		// The camera module resets it on every subject change, so it is set up again after each one
		const transparency = (
			PlayerInfo.getPlayerModule().GetCameras() as unknown as {
				readonly activeTransparencyController?: {
					SetupTransparency(model: Instance): void;
					TeardownTransparency(): void;
				};
			}
		).activeTransparencyController;
		const fadeBlock = () =>
			task.defer(() => {
				if (controlling && defaultCamera.CameraSubject === target)
					transparency?.SetupTransparency(this.instance);
			});

		const localTargetPos = this.instance.GetPivot().PointToObjectSpace(target.Position);
		const isFirstPerson = new ObservableValue<boolean>(false);
		isFirstPerson.subscribe((fp) => {
			if (fp) {
				target.Position = this.instance
					.GetPivot()
					.PointToWorldSpace(localTargetPos.add(new Vector3(0, 0.6, 0)));
			} else {
				target.Position = this.instance.GetPivot().PointToWorldSpace(localTargetPos);
			}
		});

		const fov = () => fovCache.tryGet() ?? definition.input.fov.types.number.config;
		const fixedView: CameraView = {
			show: () => {
				PerspectiveService.lookThrough(camera);
				camera.FieldOfView = fov();
			},
			hide: () => {},
		};
		const controllableView: CameraView = {
			show: () => {
				controlling = true;
				PerspectiveService.lookThrough(defaultCamera);
				cameraSub = defaultCamera.GetPropertyChangedSignal("CameraSubject").Connect(() => {
					if (defaultCamera.CameraSubject !== target) PerspectiveService.follow(defaultCamera, target);
					else fadeBlock();
				});
				cameraModeSub = this.event.loop(0, () =>
					isFirstPerson.set(UserInputService.MouseBehavior === Enum.MouseBehavior.LockCenter),
				);
				defaultCamera.FieldOfView = fov();
				PerspectiveService.follow(defaultCamera, target);
				fadeBlock();
				this.viewing.set(true);
			},
			hide: () => {
				cameraSub?.Disconnect();
				cameraModeSub?.Disconnect();
				isFirstPerson.set(false);
				if (defaultCamera.CameraSubject === target) transparency?.TeardownTransparency();
				controlling = false;
				this.viewing.set(false);
			},
		};

		const restoreDefault = () => {
			const humanoid = PlayerInfo.humanoid.get();
			const seat = humanoid?.SeatPart;
			// Roblox follows a VehicleSeat itself while it is sat in, zoomed for the size of the vehicle
			const subject = seat?.IsA("VehicleSeat") ? seat : humanoid;
			if (subject && defaultCamera.CameraSubject !== subject) PerspectiveService.follow(defaultCamera, subject);

			PerspectiveService.lookThrough(defaultCamera);
			defaultCamera.FieldOfView = playerData.config.get().graphics.camera.fov ?? 70;
		};
		let view: CameraView | undefined;
		const disable = () => {
			if (!view) return;

			enabledViews.remove(enabledViews.indexOf(view));
			view = undefined;
			showLatest(restoreDefault);
		};

		cameraLogic.onk(["enabled"], ({ enabled }) => {
			disable();
			if (enabled) {
				view = controllableCache?.tryGet() ? controllableView : fixedView;
				enabledViews.push(view);
				showLatest(restoreDefault);
			}

			CameraLogicBase.events.update.send({ block: this.instance, enabled });
			CameraLogicBase.update(this.instance, enabled);
		});

		this.onDisable(disable);
		this.onDescendantDestroyed(disable);
	}

	static update(block: BlockModel, enabled: boolean) {
		const led = block.FindFirstChild("LED") as BasePart | undefined;
		if (!led) return;

		led.Color = enabled ? Colors.green : Colors.red;
	}
}

export type { Logic as CameraBlockLogic };
@injectable
class Logic extends CameraLogicBase<typeof definition> {
	constructor(block: InstanceBlockLogicArgs, @inject playerData: PlayerDataStorage, @inject PlayerInfo: PlayerInfo) {
		super(definition, block, playerData, PlayerInfo);
	}
}

const page = BlockCreation.page(
	(article) => {
		article.addPage("Looking through the camera");
		{
			article.addHeader("Enabled");
			article.addBody(
				"While <b>Enabled</b> is true, your view comes from the camera block and moves and turns with it. When it turns false, your view goes back to your character, or to another Camera block that is still enabled.",
			);
			article.addBody(
				"By default, the F key switches it on and off. You can also wire <b>Enabled</b>. If your build has a Driver seat, the key stops working once you leave the seat, and works again when you sit back in it.",
			);
			article.addBody(
				"If several Camera blocks are enabled, the one enabled last is used. The light on the block is green while enabled and red while not.",
			);
		}
		article.addPage("Controllable");
		{
			article.addHeader("Turning the view yourself");
			article.addBody(
				"With <b>Controllable</b> on, your usual camera follows the block instead of your character, so you can still turn it around the block.",
			);
			article.addBody("The Camera block enabled last has the view, whether it is Controllable or not.");
			article.addBody("Saturation, Brightness, Contrast and Tint are not shown in this mode.");
		}
		article.addPage("Picture settings");
		{
			article.addHeader("Field of view and colors");
			article.addBody(
				"<b>Field Of View</b> is how wide the view is, in degrees. When the camera turns off, the field of view goes back to the one in your settings.",
			);
			article.addBody(
				"<b>Saturation</b>, <b>Brightness</b> and <b>Contrast</b> go from -1 to 1, and 0 leaves the picture unchanged. <b>Tint</b> colors the whole picture; white leaves it unchanged.",
			);
			article.addBody("These change only your own view.");
		}
	},
	{ related: ["thermalcamera", "vehicleseat"] },
);

export const CameraBlock = {
	...BlockCreation.defaults,
	id: "camera",
	logicPriority: BlockCreation.priority.Output,
	displayName: "Camera",
	description: "Does camera things",
	page,

	logic: { definition, ctor: Logic },
	mirror: {
		behaviour: "offset180",
	},
} as const satisfies BlockBuilder;
