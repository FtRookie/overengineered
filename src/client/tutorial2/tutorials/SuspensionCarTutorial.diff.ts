import type { TutorialDiffList } from "client/tutorial/TutorialController";

export const SuspensionCarTutorialDiffs = {
	saveVersion: 41,
	diffs: {
		beam: [
			{
				block: {
					uuid: "a2aac1a8-1e83-4eee-9f6d-22ecc19a38e9",
					id: "block",
					location: new CFrame(0, 4.5, 0),
					scale: new Vector3(10, 1, 1),
				},
				type: "added",
			},
		],
		ends: [
			{
				block: {
					uuid: "86c53bfc-f99b-491d-bb7c-fe871770bb90",
					id: "block",
					location: new CFrame(-9, 6.5, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "d13e006f-d30b-4790-bc1c-77fb8a2d9014",
					id: "block",
					location: new CFrame(9, 6.5, 0),
				},
				type: "added",
			},
		],
		pivots: [
			{
				block: {
					uuid: "0A98B5C1-1813-4714-9BD7-BB8613843EB4",
					id: "sidewaysservo",
					location: new CFrame(-9, 5.5, -2, 0, 1, 0, 1, 0, 0, 0, 0, -1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "C2FFF779-9083-4B60-AB3B-B042F2F6A326",
					id: "sidewaysservo",
					location: new CFrame(-9, 5.5, 2, 0, 1, 0, 1, 0, 0, 0, 0, -1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "0775c8c7-c204-42d1-ae57-fcad7df9bc88",
					id: "sidewaysservo",
					location: new CFrame(-5, 3.5, -2, 0, 1, 0, 1, 0, 0, 0, 0, -1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "a43a19ec-4138-4dbe-bd5d-b811250e3878",
					id: "sidewaysservo",
					location: new CFrame(-5, 3.5, 2, 0, 1, 0, -1, 0, 0, 0, 0, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "24ac5a02-8ce5-497b-aed3-88da53894775",
					id: "sidewaysservo",
					location: new CFrame(5, 3.5, -2, 0, -1, 0, -1, 0, 0, 0, 0, -1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "6822c07c-2dd2-48b6-92d0-12c57aeb0669",
					id: "sidewaysservo",
					location: new CFrame(5, 3.5, 2, 0, -1, 0, 1, 0, 0, 0, 0, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "cf7d0868-ca16-4a5d-9584-cd518064e8a0",
					id: "sidewaysservo",
					location: new CFrame(9, 5.5, -2, 0, 1, 0, 1, 0, 0, 0, 0, -1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "e1b48d33-3d95-4bbc-9417-bf1b001c2bd6",
					id: "sidewaysservo",
					location: new CFrame(9, 5.5, 2, 0, 1, 0, 1, 0, 0, 0, 0, -1),
				},
				type: "added",
			},
		],
		lowerArms: [
			{
				block: {
					uuid: "84ab8eaa-3d5b-4d76-9379-d3f06ab61554",
					id: "halfblock",
					location: new CFrame(-4.5, 3.5, -4, 0, 1, 0, 0, 0, -1, -1, 0, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "738626bf-5d10-4c9e-a6e4-58185ec12c2a",
					id: "halfblock",
					location: new CFrame(-4.5, 3.5, 4, 0, 1, 0, 0, 0, -1, -1, 0, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "d592f089-7c18-4542-9ae8-3acb219fa7c8",
					id: "halfblock",
					location: new CFrame(4.5, 3.5, -4, 0, 1, 0, 0, 0, -1, -1, 0, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "f0f4bdd5-4843-4382-adf5-d0a50b7ed492",
					id: "halfblock",
					location: new CFrame(4.5, 3.5, 4, 0, 1, 0, 0, 0, -1, -1, 0, 0),
				},
				type: "added",
			},
		],
		hinges: [
			{
				block: {
					uuid: "603e983e-176a-42d2-bbe8-f76337b4f724",
					id: "smallhingeblock",
					location: new CFrame(-5.5, 4.5, -5, 0, 1, 0, 0, 0, -1, -1, 0, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "80dad742-d526-461b-931a-16345b59929a",
					id: "smallhingeblock",
					location: new CFrame(-5.5, 4.5, 5, 0, 1, 0, 0, 0, -1, -1, 0, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "2c84b9cf-3521-47ab-9771-54048514456b",
					id: "smallhingeblock",
					location: new CFrame(5.5, 4.5, -5, 0, 1, 0, 0, 0, -1, -1, 0, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "6b973a45-2430-408f-b257-5e7fcd14fada",
					id: "smallhingeblock",
					location: new CFrame(5.5, 4.5, 5, 0, 1, 0, 0, 0, -1, -1, 0, 0),
				},
				type: "added",
			},
		],
		springs: [
			{
				block: {
					uuid: "94D1D5E9-FA03-47BB-9F58-0DF07A07BFD0",
					id: "suspensionblock",
					location: new CFrame(-9, 4.5, -4, -1, 0, 0, 0, 1, 0, 0, 0, -1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "650E4AD8-EC3F-47A5-B430-FA86AE60F83A",
					id: "suspensionblock",
					location: new CFrame(-9, 4.5, 4),
				},
				type: "added",
			},
			{
				block: {
					uuid: "a2249cbd-21c5-4784-baa5-238687bca4ce",
					id: "suspensionblock",
					location: new CFrame(9, 4.5, -4, -1, 0, 0, 0, 1, 0, 0, 0, -1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "f5b5e01b-5abd-4f36-b15e-55755f3916ae",
					id: "suspensionblock",
					location: new CFrame(9, 4.5, 4),
				},
				type: "added",
			},
		],
		steering: [
			{
				block: {
					uuid: "3f25c2e5-2f6f-4a92-8f18-6ca45aaf0f30",
					id: "servomotorblock",
					location: new CFrame(-7, 3.5, -4, 1, 0, 0, 0, -1, 0, 0, 0, -1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "73476964-f6c6-4a94-b36f-26119e46ca4d",
					id: "servomotorblock",
					location: new CFrame(-7, 3.5, 4, 1, 0, 0, 0, -1, 0, 0, 0, -1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "A1036924-746E-466A-803F-28A7E123AFB0",
					id: "servomotorblock",
					location: new CFrame(7, 3.5, -4, -1, 0, 0, 0, -1, 0, 0, 0, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "BFEB3F22-C6E3-40C3-B9EA-2317DFD4A1FA",
					id: "servomotorblock",
					location: new CFrame(7, 3.5, 4, -1, 0, 0, 0, -1, 0, 0, 0, 1),
				},
				type: "added",
			},
		],
		motors: [
			{
				block: {
					uuid: "b9b8088b-a2b5-45ab-8790-b9754c2d3c70",
					id: "motorblock",
					location: new CFrame(-7, 1.5, -4, -1, 0, 0, 0, 0, -1, 0, -1, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "8cb40130-6942-4099-9f13-98d4ee05a1ad",
					id: "motorblock",
					location: new CFrame(-7, 1.5, 4, 1, 0, 0, 0, 0, -1, 0, 1, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "186D11D4-A9EE-474B-AD0B-641FB2D72E50",
					id: "motorblock",
					location: new CFrame(7, 1.5, -4, -1, 0, 0, 0, 0, -1, 0, -1, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "7D9D22E2-EAE6-4B9A-9D5D-2622EB34C2BB",
					id: "motorblock",
					location: new CFrame(7, 1.5, 4, 1, 0, 0, 0, 0, -1, 0, 1, 0),
				},
				type: "added",
			},
		],
		wheels: [
			{
				block: {
					uuid: "3bc6233d-168a-43f4-b18a-e7184195fd10",
					id: "wheel",
					location: new CFrame(-7, 1.5, -6, -1, 0, 0, 0, 0, -1, 0, -1, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "a4253568-d5d7-4b43-8149-0e5e4060828a",
					id: "wheel",
					location: new CFrame(-7, 1.5, 6, -1, 0, 0, 0, 0, -1, 0, -1, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "b8710b5e-f18f-4cdb-8820-338ea4fdc285",
					id: "wheel",
					location: new CFrame(7, 1.5, -6, -1, 0, 0, 0, 0, -1, 0, -1, 0),
				},
				type: "added",
			},
			{
				block: {
					uuid: "1f8b0e1f-7fc1-4d97-a5ba-17c7ce4f218d",
					id: "wheel",
					location: new CFrame(7, 1.5, 6, -1, 0, 0, 0, 0, -1, 0, -1, 0),
				},
				type: "added",
			},
		],
		seat: [
			{
				block: {
					uuid: "a5afbbb2-f6ea-4846-9b49-8d147e19d3d9",
					id: "vehicleseat",
					location: new CFrame(-2, 7.5, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0),
				},
				type: "added",
			},
		],
		gyro: [
			{
				block: {
					uuid: "eea58c4e-c37d-4b86-9ee3-2aad8a0e26bd",
					id: "gyroscope",
					location: new CFrame(2, 6.5, 0),
				},
				type: "added",
			},
		],
		sensor: [
			{
				block: {
					uuid: "ec5af6fd-3e82-4cd2-8224-53933aab5f35",
					id: "keysensor",
					location: new CFrame(1, 1, 16),
				},
				type: "added",
			},
		],
		configPivots: [
			{
				uuid: "0A98B5C1-1813-4714-9BD7-BB8613843EB4",
				value: { type: "bool", config: true },
				type: "configChanged",
				key: "clutch_release",
			},
			{
				uuid: "C2FFF779-9083-4B60-AB3B-B042F2F6A326",
				value: { type: "bool", config: true },
				type: "configChanged",
				key: "clutch_release",
			},
			{
				uuid: "0775c8c7-c204-42d1-ae57-fcad7df9bc88",
				value: { type: "bool", config: true },
				type: "configChanged",
				key: "clutch_release",
			},
			{
				uuid: "a43a19ec-4138-4dbe-bd5d-b811250e3878",
				value: { type: "bool", config: true },
				type: "configChanged",
				key: "clutch_release",
			},
			{
				uuid: "24ac5a02-8ce5-497b-aed3-88da53894775",
				value: { type: "bool", config: true },
				type: "configChanged",
				key: "clutch_release",
			},
			{
				uuid: "6822c07c-2dd2-48b6-92d0-12c57aeb0669",
				value: { type: "bool", config: true },
				type: "configChanged",
				key: "clutch_release",
			},
			{
				uuid: "cf7d0868-ca16-4a5d-9584-cd518064e8a0",
				value: { type: "bool", config: true },
				type: "configChanged",
				key: "clutch_release",
			},
			{
				uuid: "e1b48d33-3d95-4bbc-9417-bf1b001c2bd6",
				value: { type: "bool", config: true },
				type: "configChanged",
				key: "clutch_release",
			},
		],
		configHinges: [
			{
				uuid: "603e983e-176a-42d2-bbe8-f76337b4f724",
				value: { type: "bool", config: true },
				type: "configChanged",
				key: "enableLimits",
			},
			{
				uuid: "603e983e-176a-42d2-bbe8-f76337b4f724",
				value: { type: "number", config: -15 },
				type: "configChanged",
				key: "lowerAngleLimit",
			},
			{
				uuid: "603e983e-176a-42d2-bbe8-f76337b4f724",
				value: { type: "number", config: 15 },
				type: "configChanged",
				key: "upperAngleLimit",
			},
			{
				uuid: "80dad742-d526-461b-931a-16345b59929a",
				value: { type: "bool", config: true },
				type: "configChanged",
				key: "enableLimits",
			},
			{
				uuid: "80dad742-d526-461b-931a-16345b59929a",
				value: { type: "number", config: -15 },
				type: "configChanged",
				key: "lowerAngleLimit",
			},
			{
				uuid: "80dad742-d526-461b-931a-16345b59929a",
				value: { type: "number", config: 15 },
				type: "configChanged",
				key: "upperAngleLimit",
			},
			{
				uuid: "2c84b9cf-3521-47ab-9771-54048514456b",
				value: { type: "bool", config: true },
				type: "configChanged",
				key: "enableLimits",
			},
			{
				uuid: "2c84b9cf-3521-47ab-9771-54048514456b",
				value: { type: "number", config: -15 },
				type: "configChanged",
				key: "lowerAngleLimit",
			},
			{
				uuid: "2c84b9cf-3521-47ab-9771-54048514456b",
				value: { type: "number", config: 15 },
				type: "configChanged",
				key: "upperAngleLimit",
			},
			{
				uuid: "6b973a45-2430-408f-b257-5e7fcd14fada",
				value: { type: "bool", config: true },
				type: "configChanged",
				key: "enableLimits",
			},
			{
				uuid: "6b973a45-2430-408f-b257-5e7fcd14fada",
				value: { type: "number", config: -15 },
				type: "configChanged",
				key: "lowerAngleLimit",
			},
			{
				uuid: "6b973a45-2430-408f-b257-5e7fcd14fada",
				value: { type: "number", config: 15 },
				type: "configChanged",
				key: "upperAngleLimit",
			},
		],
		configSprings: [
			{
				uuid: "94D1D5E9-FA03-47BB-9F58-0DF07A07BFD0",
				value: { type: "number", config: 1000 },
				type: "configChanged",
				key: "damping",
			},
			{
				uuid: "94D1D5E9-FA03-47BB-9F58-0DF07A07BFD0",
				value: { type: "number", config: 15000 },
				type: "configChanged",
				key: "stiffness",
			},
			{
				uuid: "94D1D5E9-FA03-47BB-9F58-0DF07A07BFD0",
				value: { type: "number", config: 3 },
				type: "configChanged",
				key: "free_length",
			},
			{
				uuid: "94D1D5E9-FA03-47BB-9F58-0DF07A07BFD0",
				value: { type: "number", config: 100000 },
				type: "configChanged",
				key: "max_force",
			},
			{
				uuid: "650E4AD8-EC3F-47A5-B430-FA86AE60F83A",
				value: { type: "number", config: 1000 },
				type: "configChanged",
				key: "damping",
			},
			{
				uuid: "650E4AD8-EC3F-47A5-B430-FA86AE60F83A",
				value: { type: "number", config: 15000 },
				type: "configChanged",
				key: "stiffness",
			},
			{
				uuid: "650E4AD8-EC3F-47A5-B430-FA86AE60F83A",
				value: { type: "number", config: 3 },
				type: "configChanged",
				key: "free_length",
			},
			{
				uuid: "650E4AD8-EC3F-47A5-B430-FA86AE60F83A",
				value: { type: "number", config: 100000 },
				type: "configChanged",
				key: "max_force",
			},
			{
				uuid: "a2249cbd-21c5-4784-baa5-238687bca4ce",
				value: { type: "number", config: 1000 },
				type: "configChanged",
				key: "damping",
			},
			{
				uuid: "a2249cbd-21c5-4784-baa5-238687bca4ce",
				value: { type: "number", config: 15000 },
				type: "configChanged",
				key: "stiffness",
			},
			{
				uuid: "a2249cbd-21c5-4784-baa5-238687bca4ce",
				value: { type: "number", config: 3 },
				type: "configChanged",
				key: "free_length",
			},
			{
				uuid: "a2249cbd-21c5-4784-baa5-238687bca4ce",
				value: { type: "number", config: 100000 },
				type: "configChanged",
				key: "max_force",
			},
			{
				uuid: "f5b5e01b-5abd-4f36-b15e-55755f3916ae",
				value: { type: "number", config: 1000 },
				type: "configChanged",
				key: "damping",
			},
			{
				uuid: "f5b5e01b-5abd-4f36-b15e-55755f3916ae",
				value: { type: "number", config: 15000 },
				type: "configChanged",
				key: "stiffness",
			},
			{
				uuid: "f5b5e01b-5abd-4f36-b15e-55755f3916ae",
				value: { type: "number", config: 3 },
				type: "configChanged",
				key: "free_length",
			},
			{
				uuid: "f5b5e01b-5abd-4f36-b15e-55755f3916ae",
				value: { type: "number", config: 100000 },
				type: "configChanged",
				key: "max_force",
			},
		],
		configFrontSteering: [
			{
				uuid: "3f25c2e5-2f6f-4a92-8f18-6ca45aaf0f30",
				value: { type: "bool", config: true },
				type: "configChanged",
				key: "cframe",
			},
			{
				uuid: "3f25c2e5-2f6f-4a92-8f18-6ca45aaf0f30",
				value: { type: "number", config: 1 },
				type: "configChanged",
				key: "speed",
			},
			{
				uuid: "3f25c2e5-2f6f-4a92-8f18-6ca45aaf0f30",
				value: {
					type: "number",
					controlConfig: {
						enabled: true,
						keys: [
							{ key: "A", value: 25 },
							{ key: "D", value: -25 },
						],
					},
				},
				type: "configChanged",
				key: "angle",
			},
			{
				uuid: "73476964-f6c6-4a94-b36f-26119e46ca4d",
				value: { type: "bool", config: true },
				type: "configChanged",
				key: "cframe",
			},
			{
				uuid: "73476964-f6c6-4a94-b36f-26119e46ca4d",
				value: { type: "number", config: 1 },
				type: "configChanged",
				key: "speed",
			},
			{
				uuid: "73476964-f6c6-4a94-b36f-26119e46ca4d",
				value: {
					type: "number",
					controlConfig: {
						enabled: true,
						keys: [
							{ key: "A", value: 25 },
							{ key: "D", value: -25 },
						],
					},
				},
				type: "configChanged",
				key: "angle",
			},
		],
		configRearSteering: [
			{
				uuid: "A1036924-746E-466A-803F-28A7E123AFB0",
				value: { type: "bool", config: true },
				type: "configChanged",
				key: "cframe",
			},
			{
				uuid: "A1036924-746E-466A-803F-28A7E123AFB0",
				value: { type: "number", config: 1 },
				type: "configChanged",
				key: "speed",
			},
			{
				uuid: "A1036924-746E-466A-803F-28A7E123AFB0",
				value: {
					type: "number",
					controlConfig: {
						enabled: true,
						keys: [
							{ key: "D", value: 10 },
							{ key: "A", value: -10 },
						],
					},
				},
				type: "configChanged",
				key: "angle",
			},
			{
				uuid: "BFEB3F22-C6E3-40C3-B9EA-2317DFD4A1FA",
				value: { type: "bool", config: true },
				type: "configChanged",
				key: "cframe",
			},
			{
				uuid: "BFEB3F22-C6E3-40C3-B9EA-2317DFD4A1FA",
				value: { type: "number", config: 1 },
				type: "configChanged",
				key: "speed",
			},
			{
				uuid: "BFEB3F22-C6E3-40C3-B9EA-2317DFD4A1FA",
				value: {
					type: "number",
					controlConfig: {
						enabled: true,
						keys: [
							{ key: "D", value: 10 },
							{ key: "A", value: -10 },
						],
					},
				},
				type: "configChanged",
				key: "angle",
			},
		],
		configMotorsRight: [
			{
				uuid: "b9b8088b-a2b5-45ab-8790-b9754c2d3c70",
				value: {
					type: "number",
					controlConfig: {
						enabled: true,
						mode: { type: "smooth", smooth: { speed: 20, mode: "instantResetOnRelease" } },
						keys: [
							{ key: "W", value: 50 },
							{ key: "S", value: -50 },
						],
					},
				},
				type: "configChanged",
				key: "rotationSpeed",
			},
			{
				uuid: "186D11D4-A9EE-474B-AD0B-641FB2D72E50",
				value: {
					type: "number",
					controlConfig: {
						enabled: true,
						mode: { type: "smooth", smooth: { speed: 20, mode: "instantResetOnRelease" } },
						keys: [
							{ key: "W", value: 50 },
							{ key: "S", value: -50 },
						],
					},
				},
				type: "configChanged",
				key: "rotationSpeed",
			},
		],
		configMotorsLeft: [
			{
				uuid: "8cb40130-6942-4099-9f13-98d4ee05a1ad",
				value: {
					type: "number",
					controlConfig: {
						enabled: true,
						mode: { type: "smooth", smooth: { speed: 20, mode: "instantResetOnRelease" } },
						keys: [
							{ key: "S", value: 50 },
							{ key: "W", value: -50 },
						],
					},
				},
				type: "configChanged",
				key: "rotationSpeed",
			},
			{
				uuid: "7D9D22E2-EAE6-4B9A-9D5D-2622EB34C2BB",
				value: {
					type: "number",
					controlConfig: {
						enabled: true,
						mode: { type: "smooth", smooth: { speed: 20, mode: "instantResetOnRelease" } },
						keys: [
							{ key: "S", value: 50 },
							{ key: "W", value: -50 },
						],
					},
				},
				type: "configChanged",
				key: "rotationSpeed",
			},
		],
		configGyro: [
			{
				uuid: "eea58c4e-c37d-4b86-9ee3-2aad8a0e26bd",
				value: { type: "enum", config: "followAngle" },
				type: "configChanged",
				key: "gyroMode",
			},
			{
				uuid: "eea58c4e-c37d-4b86-9ee3-2aad8a0e26bd",
				value: { type: "number", config: 50000000 },
				type: "configChanged",
				key: "torque",
			},
		],
		wireGyro: [
			{
				uuid: "eea58c4e-c37d-4b86-9ee3-2aad8a0e26bd",
				value: {
					type: "wire",
					config: { blockUuid: "ec5af6fd-3e82-4cd2-8224-53933aab5f35", connectionName: "result" },
				},
				type: "configChanged",
				key: "enabled",
			},
		],
	},
} satisfies TutorialDiffList;
