import type { TutorialDiffList } from "client/tutorial/TutorialController";

export const PlaneTutorialV3Diffs = {
	saveVersion: 50,
	diffs: {
		beam: [
			{
				block: {
					uuid: "d51dba36-ac5b-4c2b-8ccb-ffbf02b53301",
					id: "block",
					location: new CFrame(4, 6.5, 0),
					scale: new Vector3(4, 1, 1),
				},
				type: "added",
			},
		],
		frame: [
			{
				block: { uuid: "55fdf598-ef0c-4b75-a898-7f5cda56a5ca", id: "block", location: new CFrame(-1, 6.5, 0) },
				type: "added",
			},
			{
				block: { uuid: "3efe8f79-60ac-478d-99c8-a0ff03826da4", id: "block", location: new CFrame(6, 4.5, 0) },
				type: "added",
			},
		],
		seat: [
			{
				block: {
					uuid: "689a99cd-a27c-44b3-a138-b43e00ebe81c",
					id: "vehicleseat",
					location: new CFrame(-3, 7.5, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0),
				},
				type: "added",
			},
		],
		engine: [
			{
				block: {
					uuid: "88793566-E7F7-465C-A146-2966708820DF",
					id: "smallrocketengine",
					location: new CFrame(10, 6.5, 0),
				},
				type: "added",
			},
		],
		wings: [
			{
				block: {
					uuid: "84d25a43-c320-4f2f-9096-2cf0b87b9c4f",
					id: "wing1x1",
					location: new CFrame(3, 6.5, -4.5),
					scale: new Vector3(1, 1, 3.5),
				},
				type: "added",
			},
			{
				block: {
					uuid: "81ed0971-c083-43e1-b209-fe554ddd36ec",
					id: "wing1x1",
					location: new CFrame(3, 6.5, 4.5),
					scale: new Vector3(1, 1, 3.5),
				},
				type: "added",
			},
		],
		wingTips: [
			{
				block: {
					uuid: "3398d0b6-99a9-41ee-bc80-7ded2549d38b",
					id: "wedgewing1x1",
					location: new CFrame(1, 6.5, -4.5),
					scale: new Vector3(1, 1, 3.5),
				},
				type: "added",
			},
			{
				block: {
					uuid: "127e32ff-080e-4240-b568-f7b94a90fa10",
					id: "wedgewing1x1",
					location: new CFrame(1, 6.5, 4.5, 0, 0, 1, 0, 1, 0, -1, 0, 0),
					scale: new Vector3(3.5, 1, 1),
				},
				type: "added",
			},
		],
		ailerons: [
			{
				block: {
					uuid: "208b773f-56ea-4a55-b1c7-547c3ea6cb94",
					id: "controlsurface",
					location: new CFrame(5, 6.5, -4.5, 1, 0, 0, 0, -1, 0, 0, 0, -1),
					scale: new Vector3(1, 1, 3.5),
				},
				type: "added",
			},
			{
				block: {
					uuid: "36b946fb-392f-41c3-9663-6efa82a0603a",
					id: "controlsurface",
					location: new CFrame(5, 6.5, 4.5),
					scale: new Vector3(1, 1, 3.5),
				},
				type: "added",
			},
		],
		fin: [
			{
				block: {
					uuid: "792a9c01-c79d-406e-8f07-2dc6c457dd15",
					id: "wing1x1",
					location: new CFrame(8, 9.5, 0, 1, 0, 0, 0, 0, -1, 0, 1, 0),
					scale: new Vector3(2, 1, 2),
				},
				type: "added",
			},
		],
		elevator: [
			{
				block: {
					uuid: "a64cac05-a485-492f-90f5-a0941ac1bc24",
					id: "controlsurface",
					location: new CFrame(12, 10.5, 0),
					scale: new Vector3(2, 1, 3),
				},
				type: "added",
			},
		],
		servo: [
			{
				block: {
					uuid: "b24f5c0b-662d-4dd3-b0e3-bbcd0246e21d",
					id: "servomotorblock",
					location: new CFrame(-3, 4.5, 1),
				},
				type: "added",
			},
			{
				uuid: "b24f5c0b-662d-4dd3-b0e3-bbcd0246e21d",
				value: {
					type: "number",
					config: 0,
					controlConfig: {
						enabled: true,
						startValue: 0,
						mode: {
							type: "instant",
							instant: { mode: "onRelease" },
							smooth: { speed: 72, mode: "stopOnRelease" },
						},
						keys: [
							{ key: "A", value: 45 },
							{ key: "D", value: -45 },
						],
					},
				},
				type: "configChanged",
				key: "angle",
			},
		],
		hinges: [
			{
				block: {
					uuid: "7b56a126-6b09-4a7f-9874-61cd6ca7d9cc",
					id: "smallhingeblock",
					location: new CFrame(6, 3.5, -1.5, 1, 0, 0, 0, 0, -1, 0, 1, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "78df057a-ea3c-4236-a601-86881523c106",
					id: "smallhingeblock",
					location: new CFrame(6, 3.5, 1.5, 1, 0, 0, 0, 0, -1, 0, 1, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "4b4120cf-ef9c-441a-82cf-7d049fd6b69e",
					id: "smallhingeblock",
					location: new CFrame(-3, 3.5, -0.5, 1, 0, 0, 0, 0, -1, 0, 1, 0),
				},
				type: "added",
			},
		],
		wheels: [
			{
				block: {
					uuid: "4d745a3d-1978-4008-925d-a8ffdf50d361",
					id: "smalloldwheel",
					location: new CFrame(6, 3.5, -2.25, 1, 0, 0, 0, 0, -1, 0, 1, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "17f15fe5-5bff-40b6-ba4e-f06a708bdf46",
					id: "smalloldwheel",
					location: new CFrame(6, 3.5, 2.25, 1, 0, 0, 0, 0, -1, 0, 1, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "1cab51e6-94b7-4e09-9096-4b30437d0625",
					id: "smalloldwheel",
					location: new CFrame(-3, 3.5, -1.25, 1, 0, 0, 0, 0, -1, 0, 1, 0),
				},
				type: "added",
			},
		],
		flightController: [
			{
				block: {
					uuid: "a60bb37d-28bd-4cdd-9963-3d5f4bf29bb8",
					id: "flightcontroller",
					location: new CFrame(3, 8, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0),
				},
				type: "added",
			},
		],
		wireController: [
			{
				uuid: "88793566-E7F7-465C-A146-2966708820DF",
				value: {
					type: "wire",
					config: { blockUuid: "a60bb37d-28bd-4cdd-9963-3d5f4bf29bb8", connectionName: "throttle" },
				},
				type: "configChanged",
				key: "thrust",
			},
			{
				uuid: "208b773f-56ea-4a55-b1c7-547c3ea6cb94",
				value: {
					type: "wire",
					config: { blockUuid: "a60bb37d-28bd-4cdd-9963-3d5f4bf29bb8", connectionName: "rightAileron" },
				},
				type: "configChanged",
				key: "angle",
			},
			{
				uuid: "36b946fb-392f-41c3-9663-6efa82a0603a",
				value: {
					type: "wire",
					config: { blockUuid: "a60bb37d-28bd-4cdd-9963-3d5f4bf29bb8", connectionName: "leftAileron" },
				},
				type: "configChanged",
				key: "angle",
			},
			{
				uuid: "a64cac05-a485-492f-90f5-a0941ac1bc24",
				value: {
					type: "wire",
					config: { blockUuid: "a60bb37d-28bd-4cdd-9963-3d5f4bf29bb8", connectionName: "leftElevator" },
				},
				type: "configChanged",
				key: "angle",
			},
		],
		configControls: [
			{
				uuid: "a60bb37d-28bd-4cdd-9963-3d5f4bf29bb8",
				value: {
					type: "number",
					config: 0,
					controlConfig: {
						enabled: true,
						startValue: 0,
						mode: {
							type: "smooth",
							instant: { mode: "onRelease" },
							smooth: { speed: 20, mode: "stopOnRelease" },
						},
						keys: [
							{ key: "LeftShift", value: 120 },
							{ key: "LeftControl", value: 0 },
						],
					},
				},
				type: "configChanged",
				key: "throttleInput",
			},
			{
				uuid: "a60bb37d-28bd-4cdd-9963-3d5f4bf29bb8",
				value: {
					type: "number",
					config: 0,
					controlConfig: {
						enabled: true,
						startValue: 0,
						mode: {
							type: "instant",
							instant: { mode: "onRelease" },
							smooth: { speed: 200, mode: "resetOnRelease" },
						},
						keys: [
							{ key: "S", value: 100 },
							{ key: "W", value: -100 },
						],
					},
				},
				type: "configChanged",
				key: "pitchInput",
			},
			{
				uuid: "a60bb37d-28bd-4cdd-9963-3d5f4bf29bb8",
				value: {
					type: "number",
					config: 0,
					controlConfig: {
						enabled: true,
						startValue: 0,
						mode: {
							type: "instant",
							instant: { mode: "onRelease" },
							smooth: { speed: 200, mode: "resetOnRelease" },
						},
						keys: [
							{ key: "D", value: 100 },
							{ key: "A", value: -100 },
						],
					},
				},
				type: "configChanged",
				key: "rollInput",
			},
		],
		configYaw: [
			{
				uuid: "a60bb37d-28bd-4cdd-9963-3d5f4bf29bb8",
				value: {
					type: "number",
					config: 0,
					controlConfig: {
						enabled: false,
						startValue: 0,
						mode: {
							type: "instant",
							instant: { mode: "onRelease" },
							smooth: { speed: 200, mode: "resetOnRelease" },
						},
						keys: [
							{ key: "E", value: 100 },
							{ key: "Q", value: -100 },
						],
					},
				},
				type: "configChanged",
				key: "yawInput",
			},
		],
		configServo: [
			{
				uuid: "b24f5c0b-662d-4dd3-b0e3-bbcd0246e21d",
				value: {
					type: "number",
					config: 0,
					controlConfig: {
						enabled: true,
						startValue: 0,
						mode: {
							type: "instant",
							instant: { mode: "onRelease" },
							smooth: { speed: 72, mode: "stopOnRelease" },
						},
						keys: [
							{ key: "A", value: 15 },
							{ key: "D", value: -15 },
						],
					},
				},
				type: "configChanged",
				key: "angle",
			},
		],
	},
} satisfies TutorialDiffList;
