import { RunService, UserInputService } from "@rbxts/services";
import { BlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockConfigDefinitions } from "shared/blocks/BlockConfigDefinitions";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { GameDefinitions } from "shared/data/GameDefinitions";
import type { BlockLogicArgs, BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";
import type { RadialUnit } from "shared/data/GameDefinitions";

const definition = {
	stateful: true,
	inputOrder: ["recenter", "unit"],
	outputOrder: ["rotation", "available"],
	input: {
		recenter: {
			displayName: "Recenter",
			tooltip: "When this turns true, the way the device is held right now becomes zero",
			types: BlockConfigDefinitions.bool,
		},
		unit: {
			displayName: "Unit",
			types: {
				enum: {
					config: "radian",
					elementOrder: ["radian", "degree"],
					elements: {
						radian: { displayName: "Radians", tooltip: "The default unit of 180°/π" },
						degree: { displayName: "Degrees", tooltip: "Degrees" },
					},
				},
			},
			connectorHidden: true,
		},
	},
	output: {
		rotation: {
			displayName: "Rotation",
			unit: "Angles around X, Y, Z",
			types: ["vector3"],
		},
		available: {
			displayName: "Has Gyroscope",
			types: ["bool"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

class Logic extends BlockLogic<typeof definition> {
	constructor(block: BlockLogicArgs) {
		super(definition, block);

		let unitMul = GameDefinitions.RADIANS_TO.radian;
		this.onkFirstInputs(["unit"], ({ unit }) => (unitMul = GameDefinitions.RADIANS_TO[unit as RadialUnit]));
		this.unsetOutputsOnDisable();

		if (!RunService.IsClient()) return;

		const recenter = this.initializeInputCache("recenter");
		let zero: CFrame | undefined;
		let wasRecentering = false;

		// staff on the DevForum (2016): the getter reads nothing until something connects to the event.
		// An exact identity is that empty reading, so the zero waits for the first real one
		let latest: CFrame | undefined;
		if (UserInputService.GyroscopeEnabled) {
			const [, polled] = UserInputService.GetDeviceRotation();
			if (polled !== CFrame.identity) latest = polled;
			this.event.subscribe(UserInputService.DeviceRotationChanged, (_, cframe) => (latest = cframe));
		}

		this.onTicc(() => {
			if (!UserInputService.GyroscopeEnabled) {
				this.output.available.set("bool", false);
				this.output.rotation.set("vector3", Vector3.zero);
				return;
			}

			this.output.available.set("bool", true);
			const now = latest;
			if (now === undefined) {
				this.output.rotation.set("vector3", Vector3.zero);
				return;
			}

			const recentering = recenter.get() === true;
			if (zero === undefined || (recentering && !wasRecentering)) zero = now;
			wasRecentering = recentering;

			const [x, y, z] = zero.ToObjectSpace(now).ToOrientation();
			this.output.rotation.set("vector3", new Vector3(x, y, z).mul(unitMul));
		});
	}
}

const page = BlockCreation.page(
	(article) => {
		article.addPage("Tilting your device");
		{
			article.addHeader("Rotation");
			article.addBody(
				"<b>Rotation</b> gives how far your phone or tablet has turned around each of its own axes, measured from the way you held it when the ride started.",
			);
			article.addBody(
				"<b>Recenter</b> makes the way you hold the device right now the new zero, at the moment it turns true. Wire a button to it to straighten out mid-ride.",
			);
			article.addBody("<b>Unit</b> picks degrees or radians.");
		}
		article.addPage("Without a gyroscope");
		{
			article.addHeader("Has Gyroscope");
			article.addBody(
				"<b>Has Gyroscope</b> is true when your device can sense its rotation. Computers and most consoles cannot: there it is false and Rotation stays at 0, 0, 0.",
			);
			article.addBody("Only the device of the player who built the machine counts.");
		}
	},
	{ related: ["mousesensor", "anglesensor"] },
);

export const PhoneGyroSensorBlock = {
	...BlockCreation.defaults,
	id: "phonegyrosensor",
	displayName: "Phone Gyro Sensor",
	description: "Returns how your phone or tablet is tilted, from the way you held it when the ride started",
	page,

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
