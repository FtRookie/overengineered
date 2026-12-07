import type { TutorialDiffList } from "client/tutorial/TutorialController";

export const CarTutorialDiffs = {
	saveVersion: 40,
	diffs: {
		chassis: [
			{
				block: {
					uuid: "69138173-8551-491e-95ee-6fc87827c66c",
					id: "block",
					location: new CFrame(7, 1.5, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1),
					scale: new Vector3(9, 1, 7),
				},
				type: "added",
			},
		],
		body: [
			{
				block: {
					uuid: "34a33437-5717-4ec8-8893-cc852bc9ac98",
					id: "block",
					location: new CFrame(3, 3.5, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1),
					scale: new Vector3(3, 1, 7),
				},
				type: "added",
			},
			{
				block: {
					uuid: "4d16412d-9063-431a-a7a7-f42eb3845b24",
					id: "block",
					location: new CFrame(13, 3.5, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1),
					scale: new Vector3(3, 1, 7),
				},
				type: "added",
			},
		],
		slopes: [
			{
				block: {
					uuid: "7c401fac-023a-4d5e-b795-bd2c5cc0384c",
					id: "wedge1x1",
					location: new CFrame(-1, 3.5, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0),
					scale: new Vector3(7, 1, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "7ae7a3ff-d552-4764-9d40-8465c3e1365e",
					id: "wedge1x1",
					location: new CFrame(5, 5.5, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0),
					scale: new Vector3(7, 1, 1),
				},
				type: "added",
			},
		],
		seat: [
			{
				block: {
					uuid: "a0a3f562-10f5-4d59-9644-4749a4d2ecfb",
					id: "vehicleseat",
					location: new CFrame(8, 4.5, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0),
				},
				type: "added",
			},
		],
		lift: [
			{ uuid: "69138173-8551-491e-95ee-6fc87827c66c", type: "moved", to: new Vector3(7, 9.5, 0) },
			{ uuid: "34a33437-5717-4ec8-8893-cc852bc9ac98", type: "moved", to: new Vector3(3, 11.5, 0) },
			{ uuid: "4d16412d-9063-431a-a7a7-f42eb3845b24", type: "moved", to: new Vector3(13, 11.5, 0) },
			{ uuid: "7c401fac-023a-4d5e-b795-bd2c5cc0384c", type: "moved", to: new Vector3(-1, 11.5, 0) },
			{ uuid: "7ae7a3ff-d552-4764-9d40-8465c3e1365e", type: "moved", to: new Vector3(5, 13.5, 0) },
			{ uuid: "a0a3f562-10f5-4d59-9644-4749a4d2ecfb", type: "moved", to: new Vector3(8, 12.5, 0) },
		],
		servos: [
			{
				block: {
					uuid: "c26eec94-48e9-47b6-ae76-0fc2ac6cbb14",
					id: "servomotorblock",
					location: new CFrame(0, 7.5, -6, 1, 0, 0, 0, -1, 0, 0, 0, -1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "f89bcbbb-cbf0-420e-aca7-b46555fda22e",
					id: "servomotorblock",
					location: new CFrame(0, 7.5, 6, 1, 0, 0, 0, -1, 0, 0, 0, -1),
				},
				type: "added",
			},
		],
		mounts: [
			{
				block: {
					uuid: "c382dec1-4e4c-49de-b613-82b2a6dd7287",
					id: "block",
					location: new CFrame(0, 5.5, -6, 1, 0, 0, 0, 1, 0, 0, 0, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "6bbfd81d-9648-4336-8c2b-007d4129c6ce",
					id: "block",
					location: new CFrame(0, 5.5, 6, 1, 0, 0, 0, 1, 0, 0, 0, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "1954c525-5227-47eb-bdd5-50418f3fe645",
					id: "block",
					location: new CFrame(14, 7.5, -6, 1, 0, 0, 0, 1, 0, 0, 0, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "df9e7ed2-5e17-43ac-96b1-d9689fed9479",
					id: "block",
					location: new CFrame(14, 5.5, -6, 1, 0, 0, 0, 1, 0, 0, 0, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "33f32611-1964-47ed-a6a9-5ec866aa9a43",
					id: "block",
					location: new CFrame(14, 7.5, 6, 1, 0, 0, 0, 1, 0, 0, 0, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "59b8703f-f772-40dd-a278-815b764d19c3",
					id: "block",
					location: new CFrame(14, 5.5, 6, 1, 0, 0, 0, 1, 0, 0, 0, 1),
				},
				type: "added",
			},
		],
		motors: [
			{
				block: {
					uuid: "8a255776-668b-4384-90b5-86c9a35944d1",
					id: "motorblock",
					location: new CFrame(0, 5.5, -8, 1, 0, 0, 0, 0, 1, 0, -1, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "ae218aa3-98b5-4578-b09d-d48be5cbab8b",
					id: "motorblock",
					location: new CFrame(14, 5.5, -8, 1, 0, 0, 0, 0, 1, 0, -1, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "c530f831-a163-4623-9281-fa166e1f9c44",
					id: "motorblock",
					location: new CFrame(0, 5.5, 8, 1, 0, 0, 0, 0, -1, 0, 1, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "a010225c-1dbb-45c9-9ad3-04acb0733562",
					id: "motorblock",
					location: new CFrame(14, 5.5, 8, 1, 0, 0, 0, 0, -1, 0, 1, 0),
				},
				type: "added",
			},
		],
		wheels: [
			{
				block: {
					uuid: "43ae0e0e-93a5-4d49-b4a0-be58f1d7a328",
					id: "bigwheel",
					location: new CFrame(0, 5.5, -10, 1, 0, 0, 0, 0, 1, 0, -1, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "7e8d2263-a13b-43e3-ab1b-5ac7c5ce2386",
					id: "bigwheel",
					location: new CFrame(14, 5.5, -10, 1, 0, 0, 0, 0, 1, 0, -1, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "1042d136-f8a5-4685-9120-14c2d29da243",
					id: "bigwheel",
					location: new CFrame(0, 5.5, 10, 1, 0, 0, 0, 0, 1, 0, -1, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "4e5ccd80-172b-4660-8713-f87d165f4ce2",
					id: "bigwheel",
					location: new CFrame(14, 5.5, 10, 1, 0, 0, 0, 0, 1, 0, -1, 0),
				},
				type: "added",
			},
		],
		configMotorsRight: [
			{
				uuid: "8a255776-668b-4384-90b5-86c9a35944d1",
				value: {
					controlConfig: {
						enabled: true,
						keys: [
							{ key: "W", value: 20 },
							{ key: "S", value: -20 },
						],
						startValue: 0,
					},
				},
				type: "configChanged",
				key: "rotationSpeed",
			},
			{
				uuid: "ae218aa3-98b5-4578-b09d-d48be5cbab8b",
				value: {
					controlConfig: {
						enabled: true,
						keys: [
							{ key: "W", value: 20 },
							{ key: "S", value: -20 },
						],
						startValue: 0,
					},
				},
				type: "configChanged",
				key: "rotationSpeed",
			},
		],
		configMotorsLeft: [
			{
				uuid: "c530f831-a163-4623-9281-fa166e1f9c44",
				value: {
					controlConfig: {
						enabled: true,
						keys: [
							{ key: "S", value: 20 },
							{ key: "W", value: -20 },
						],
						startValue: 0,
					},
				},
				type: "configChanged",
				key: "rotationSpeed",
			},
			{
				uuid: "a010225c-1dbb-45c9-9ad3-04acb0733562",
				value: {
					controlConfig: {
						enabled: true,
						keys: [
							{ key: "S", value: 20 },
							{ key: "W", value: -20 },
						],
						startValue: 0,
					},
				},
				type: "configChanged",
				key: "rotationSpeed",
			},
		],
		configServos: [
			{
				uuid: "c26eec94-48e9-47b6-ae76-0fc2ac6cbb14",
				value: {
					controlConfig: {
						enabled: true,
						keys: [
							{ key: "A", value: 30 },
							{ key: "D", value: -30 },
						],
						startValue: 0,
					},
				},
				type: "configChanged",
				key: "angle",
			},
			{
				uuid: "f89bcbbb-cbf0-420e-aca7-b46555fda22e",
				value: {
					controlConfig: {
						enabled: true,
						keys: [
							{ key: "A", value: 30 },
							{ key: "D", value: -30 },
						],
						startValue: 0,
					},
				},
				type: "configChanged",
				key: "angle",
			},
		],
	},
} satisfies TutorialDiffList;
