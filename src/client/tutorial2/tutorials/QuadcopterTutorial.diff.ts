import type { TutorialDiffList } from "client/tutorial/TutorialController";

export const QuadcopterTutorialDiffs = {
	saveVersion: 40,
	diffs: {
		frame: [
			{
				block: {
					uuid: "71b7cd91-4a41-4dbc-a55e-457eaad92fd0",
					id: "block",
					location: new CFrame(0, 1.5, 0),
					scale: new Vector3(8, 1, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "0ef8f94f-fa53-4f3a-8c0b-76c3a71c84b8",
					id: "block",
					location: new CFrame(-9, 1.5, 0),
					scale: new Vector3(1, 1, 7),
				},
				type: "added",
			},
			{
				block: {
					uuid: "60137f70-c47a-4664-9522-aa73e229fe43",
					id: "block",
					location: new CFrame(9, 1.5, 0),
					scale: new Vector3(1, 1, 7),
				},
				type: "added",
			},
		],
		motors: [
			{
				block: {
					uuid: "5f77031d-a0e0-4711-9e79-c0f52ae0bb2a",
					id: "motorblock",
					location: new CFrame(9, 3.5, 6),
				},
				type: "added",
			},
			{
				block: {
					uuid: "ac0589c0-4b1c-4250-ba9c-b2e7f45ca962",
					id: "motorblock",
					location: new CFrame(-9, 3.5, 6),
				},
				type: "added",
			},
			{
				block: {
					uuid: "56157591-b089-451d-9e36-83faf1113aa7",
					id: "motorblock",
					location: new CFrame(-9, 3.5, -6),
				},
				type: "added",
			},
			{
				block: {
					uuid: "e511b864-1478-4364-820e-ef97a9bfa317",
					id: "motorblock",
					location: new CFrame(9, 3.5, -6),
				},
				type: "added",
			},
		],
		hubs: [
			{
				block: {
					uuid: "0483de02-66c1-4449-b1cd-9a69cdc1e000",
					id: "block",
					location: new CFrame(-9, 5.5, -6),
				},
				type: "added",
			},
			{
				block: {
					uuid: "7765e4b3-761e-4a78-af10-e73cff61eec2",
					id: "block",
					location: new CFrame(-9, 5.5, 6),
				},
				type: "added",
			},
			{
				block: {
					uuid: "f8c0377b-d0b6-4366-a195-a1aedd88368a",
					id: "block",
					location: new CFrame(9, 5.5, 6),
				},
				type: "added",
			},
			{
				block: {
					uuid: "1fae0d90-7050-401a-9671-01853c1b0df8",
					id: "block",
					location: new CFrame(9, 5.5, -6),
				},
				type: "added",
			},
		],
		propellers: [
			{
				block: {
					uuid: "44aea7bd-5df4-46fa-8488-1ee3c9f4efd7",
					id: "wing1x1",
					location: new CFrame(
						-6,
						5.5,
						6,
						-1,
						0,
						0,
						0,
						0.9659296274185181,
						-0.2588047981262207,
						0,
						-0.2588047981262207,
						-0.9659297466278076,
					),
					scale: new Vector3(2, 1, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "5c0602e0-a4aa-4459-826d-3a2c980fc0f0",
					id: "wing1x1",
					location: new CFrame(
						6,
						5.5,
						-6,
						1,
						0,
						0,
						0,
						0.9659296274185181,
						-0.2588047981262207,
						0,
						0.2588047981262207,
						0.9659296274185181,
					),
					scale: new Vector3(2, 1, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "7f2a48c9-a2f3-4056-9afc-dd26c40c39b5",
					id: "wing1x1",
					location: new CFrame(
						-6,
						5.5,
						-6,
						-1,
						0,
						0,
						0,
						-0.9659297466278076,
						-0.2588047981262207,
						0,
						-0.2588047981262207,
						0.9659296274185181,
					),
					scale: new Vector3(2, 1, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "0e1f6f03-ebf2-47a6-a4d2-cc11b14d6407",
					id: "wing1x1",
					location: new CFrame(
						6,
						5.5,
						6,
						1,
						0,
						0,
						0,
						-0.9659297466278076,
						-0.2588047981262207,
						0,
						0.2588047981262207,
						-0.9659297466278076,
					),
					scale: new Vector3(2, 1, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "1e852bae-fb71-407b-916f-d85cbd989d2c",
					id: "wing1x1",
					location: new CFrame(
						9,
						5.5,
						3,
						0.9659296274185181,
						-0.2588047981262207,
						0,
						-0.2588047981262207,
						-0.9659297466278076,
						0,
						0,
						0,
						-1,
					),
					scale: new Vector3(1, 1, 2),
				},
				type: "added",
			},
			{
				block: {
					uuid: "fb859366-0cb1-4f5a-8598-13c621f2f692",
					id: "wing1x1",
					location: new CFrame(
						-9,
						5.5,
						-3,
						-0.9659297466278076,
						0.2588047981262207,
						0,
						-0.2588047981262207,
						-0.9659297466278076,
						0,
						0,
						0,
						1,
					),
					scale: new Vector3(1, 1, 2),
				},
				type: "added",
			},
			{
				block: {
					uuid: "9b0828cf-6739-431a-affd-5b04703cf6c1",
					id: "wing1x1",
					location: new CFrame(
						9,
						5.5,
						-3,
						0.9659296274185181,
						0.2588047981262207,
						0,
						-0.2588047981262207,
						0.9659296274185181,
						0,
						0,
						0,
						1,
					),
					scale: new Vector3(1, 1, 2),
				},
				type: "added",
			},
			{
				block: {
					uuid: "ba1bdeff-4b38-4a86-90fb-d0ce2c2ea6c0",
					id: "wing1x1",
					location: new CFrame(
						-9,
						5.5,
						3,
						-0.9659297466278076,
						-0.2588047981262207,
						0,
						-0.2588047981262207,
						0.9659296274185181,
						0,
						0,
						0,
						-1,
					),
					scale: new Vector3(1, 1, 2),
				},
				type: "added",
			},
			{
				block: {
					uuid: "b03fa6f6-49d4-45fd-8a55-42951048b918",
					id: "wing1x1",
					location: new CFrame(
						-12,
						5.5,
						-6,
						-1,
						0,
						0,
						0,
						-0.9659297466278076,
						0.2588047981262207,
						0,
						0.2588047981262207,
						0.9659296274185181,
					),
					scale: new Vector3(2, 1, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "e2b2a472-75dc-4df5-a968-86d6a0c32836",
					id: "wing1x1",
					location: new CFrame(
						12,
						5.5,
						6,
						1,
						0,
						0,
						0,
						-0.9659297466278076,
						0.2588047981262207,
						0,
						-0.2588047981262207,
						-0.9659297466278076,
					),
					scale: new Vector3(2, 1, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "44a63ac1-81fa-4f54-b8e6-cee3ead56f40",
					id: "wing1x1",
					location: new CFrame(
						-12,
						5.5,
						6,
						-1,
						0,
						0,
						0,
						0.9659296274185181,
						0.2588047981262207,
						0,
						0.2588047981262207,
						-0.9659297466278076,
					),
					scale: new Vector3(2, 1, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "621a969b-3faa-4b1a-b1f1-11e8ad77257a",
					id: "wing1x1",
					location: new CFrame(
						12,
						5.5,
						-6,
						1,
						0,
						0,
						0,
						0.9659296274185181,
						0.2588047981262207,
						0,
						-0.2588047981262207,
						0.9659296274185181,
					),
					scale: new Vector3(2, 1, 1),
				},
				type: "added",
			},
			{
				block: {
					uuid: "d608b3b0-5865-4601-ac4c-6899ec2f26a6",
					id: "wing1x1",
					location: new CFrame(
						9,
						5.5,
						9,
						0.9659296274185181,
						0.2588047981262207,
						0,
						0.2588047981262207,
						-0.9659297466278076,
						0,
						0,
						0,
						-1,
					),
					scale: new Vector3(1, 1, 2),
				},
				type: "added",
			},
			{
				block: {
					uuid: "070c42e1-3121-4221-8dbe-08ec56dbbabd",
					id: "wing1x1",
					location: new CFrame(
						9,
						5.5,
						-9,
						0.9659296274185181,
						-0.2588047981262207,
						0,
						0.2588047981262207,
						0.9659296274185181,
						0,
						0,
						0,
						1,
					),
					scale: new Vector3(1, 1, 2),
				},
				type: "added",
			},
			{
				block: {
					uuid: "0b0193c6-067d-4efc-98b7-2fc8aa042f19",
					id: "wing1x1",
					location: new CFrame(
						-9,
						5.5,
						-9,
						-0.9659297466278076,
						-0.2588047981262207,
						0,
						0.2588047981262207,
						-0.9659297466278076,
						0,
						0,
						0,
						1,
					),
					scale: new Vector3(1, 1, 2),
				},
				type: "added",
			},
			{
				block: {
					uuid: "e8d9f89d-b024-4a5f-b244-68e13a0b41be",
					id: "wing1x1",
					location: new CFrame(
						-9,
						5.5,
						9,
						-0.9659297466278076,
						0.2588047981262207,
						0,
						0.2588047981262207,
						0.9659296274185181,
						0,
						0,
						0,
						-1,
					),
					scale: new Vector3(1, 1, 2),
				},
				type: "added",
			},
		],
		seat: [
			{
				block: {
					uuid: "54e397b7-b05e-4123-b412-e6ee66ba66d8",
					id: "vehicleseat",
					location: new CFrame(0, 4.5, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0),
				},
				type: "added",
			},
		],
		controls: [
			{
				block: {
					uuid: "a036d8ac-27d7-4b23-9001-9cd54625d4ab",
					id: "controller",
					location: new CFrame(0.5, 1, 45),
				},
				type: "added",
			},
			{
				block: {
					uuid: "062e6162-3ca3-4630-9660-b616f7ff13c9",
					id: "controller",
					location: new CFrame(5.5, 1, 41),
				},
				type: "added",
			},
			{
				block: {
					uuid: "50eb9a53-e498-49d7-8cff-28b6896e38ce",
					id: "controller",
					location: new CFrame(5.5, 1, 33),
				},
				type: "added",
			},
			{
				block: {
					uuid: "d0c80b03-3f0b-4c85-bb92-364261e2c9ca",
					id: "controller",
					location: new CFrame(5.5, 1, 25),
				},
				type: "added",
			},
		],
		configClimb: [
			{
				uuid: "a036d8ac-27d7-4b23-9001-9cd54625d4ab",
				value: {
					type: "number",
					controlConfig: {
						enabled: true,
						mode: { type: "instant" },
						keys: [
							{ key: "LeftShift", value: 150 },
							{ key: "LeftControl", value: -150 },
						],
					},
				},
				type: "configChanged",
				key: "input",
			},
		],
		configPitch: [
			{
				uuid: "062e6162-3ca3-4630-9660-b616f7ff13c9",
				value: {
					type: "number",
					controlConfig: {
						enabled: true,
						mode: { type: "instant" },
						keys: [
							{ key: "W", value: 25 },
							{ key: "S", value: -25 },
						],
					},
				},
				type: "configChanged",
				key: "input",
			},
		],
		configRoll: [
			{
				uuid: "50eb9a53-e498-49d7-8cff-28b6896e38ce",
				value: {
					type: "number",
					controlConfig: {
						enabled: true,
						mode: { type: "instant" },
						keys: [
							{ key: "A", value: 25 },
							{ key: "D", value: -25 },
						],
					},
				},
				type: "configChanged",
				key: "input",
			},
		],
		configTurn: [
			{
				uuid: "d0c80b03-3f0b-4c85-bb92-364261e2c9ca",
				value: {
					type: "number",
					controlConfig: {
						enabled: true,
						mode: { type: "instant" },
						keys: [
							{ key: "E", value: 25 },
							{ key: "Q", value: -25 },
						],
					},
				},
				type: "configChanged",
				key: "input",
			},
		],
		negates: [
			{
				block: {
					uuid: "f1321df5-df2b-4aae-a8ac-a5624640a9d3",
					id: "negate",
					location: new CFrame(0.5, 1, 39),
				},
				type: "added",
			},
			{
				block: {
					uuid: "d81c4130-d4d2-45ff-acb5-bd78c2bed927",
					id: "negate",
					location: new CFrame(-2.5, 1, 39),
				},
				type: "added",
			},
		],
		additions: [
			{
				block: {
					uuid: "021d2cdc-2a60-4362-9226-23248ee7e14e",
					id: "add",
					location: new CFrame(4, 1, 37),
				},
				type: "added",
			},
			{
				block: {
					uuid: "c299fe25-077c-4407-9506-cfc3f9664fd1",
					id: "add",
					location: new CFrame(-2, 1, 37),
				},
				type: "added",
			},
			{
				block: {
					uuid: "999fb7ce-860a-4799-ad84-2ca002ff43fa",
					id: "add",
					location: new CFrame(4, 1, 29),
				},
				type: "added",
			},
			{
				block: {
					uuid: "3d48759c-6559-4879-972f-46ea937c9168",
					id: "add",
					location: new CFrame(1, 1, 29),
				},
				type: "added",
			},
		],
		subtractions: [
			{
				block: {
					uuid: "443dd370-a672-4983-a284-dff7a8df68ef",
					id: "sub",
					location: new CFrame(-5, 1, 37),
				},
				type: "added",
			},
			{
				block: {
					uuid: "48dbff06-2761-4d2d-a1ff-ad14fc07e0ff",
					id: "sub",
					location: new CFrame(1, 1, 37),
				},
				type: "added",
			},
			{
				block: {
					uuid: "b3a4c263-c58c-4b3e-90fe-c8b2e93b9a9d",
					id: "sub",
					location: new CFrame(-5, 1, 29),
				},
				type: "added",
			},
			{
				block: {
					uuid: "5e5e1509-1252-48c1-85a3-8875346dd327",
					id: "sub",
					location: new CFrame(-2, 1, 29),
				},
				type: "added",
			},
			{
				block: {
					uuid: "f09ee38a-3f41-467f-85c0-9b029d82363e",
					id: "sub",
					location: new CFrame(4, 1, 21),
				},
				type: "added",
			},
			{
				block: {
					uuid: "56371f0d-4d91-46ee-8f2b-5bb586b3e3e6",
					id: "sub",
					location: new CFrame(-5, 1, 21),
				},
				type: "added",
			},
			{
				block: {
					uuid: "d5de3da9-5607-410a-8484-18b3cd65f03b",
					id: "sub",
					location: new CFrame(1, 1, 21),
				},
				type: "added",
			},
			{
				block: {
					uuid: "2d2432f3-b4b6-4dd4-a7d6-1cb20d09ee2e",
					id: "sub",
					location: new CFrame(-2, 1, 21),
				},
				type: "added",
			},
		],
		wireCircuit: [
			{
				uuid: "f1321df5-df2b-4aae-a8ac-a5624640a9d3",
				value: {
					type: "wire",
					config: { blockUuid: "a036d8ac-27d7-4b23-9001-9cd54625d4ab", connectionName: "value" },
				},
				type: "configChanged",
				key: "value",
			},
			{
				uuid: "d81c4130-d4d2-45ff-acb5-bd78c2bed927",
				value: {
					type: "wire",
					config: { blockUuid: "a036d8ac-27d7-4b23-9001-9cd54625d4ab", connectionName: "value" },
				},
				type: "configChanged",
				key: "value",
			},
			{
				uuid: "021d2cdc-2a60-4362-9226-23248ee7e14e",
				value: {
					type: "wire",
					config: { blockUuid: "a036d8ac-27d7-4b23-9001-9cd54625d4ab", connectionName: "value" },
				},
				type: "configChanged",
				key: "value1",
			},
			{
				uuid: "021d2cdc-2a60-4362-9226-23248ee7e14e",
				value: {
					type: "wire",
					config: { blockUuid: "062e6162-3ca3-4630-9660-b616f7ff13c9", connectionName: "value" },
				},
				type: "configChanged",
				key: "value2",
			},
			{
				uuid: "443dd370-a672-4983-a284-dff7a8df68ef",
				value: {
					type: "wire",
					config: { blockUuid: "a036d8ac-27d7-4b23-9001-9cd54625d4ab", connectionName: "value" },
				},
				type: "configChanged",
				key: "value1",
			},
			{
				uuid: "443dd370-a672-4983-a284-dff7a8df68ef",
				value: {
					type: "wire",
					config: { blockUuid: "062e6162-3ca3-4630-9660-b616f7ff13c9", connectionName: "value" },
				},
				type: "configChanged",
				key: "value2",
			},
			{
				uuid: "c299fe25-077c-4407-9506-cfc3f9664fd1",
				value: {
					type: "wire",
					config: { blockUuid: "d81c4130-d4d2-45ff-acb5-bd78c2bed927", connectionName: "result" },
				},
				type: "configChanged",
				key: "value1",
			},
			{
				uuid: "c299fe25-077c-4407-9506-cfc3f9664fd1",
				value: {
					type: "wire",
					config: { blockUuid: "062e6162-3ca3-4630-9660-b616f7ff13c9", connectionName: "value" },
				},
				type: "configChanged",
				key: "value2",
			},
			{
				uuid: "48dbff06-2761-4d2d-a1ff-ad14fc07e0ff",
				value: {
					type: "wire",
					config: { blockUuid: "f1321df5-df2b-4aae-a8ac-a5624640a9d3", connectionName: "result" },
				},
				type: "configChanged",
				key: "value1",
			},
			{
				uuid: "48dbff06-2761-4d2d-a1ff-ad14fc07e0ff",
				value: {
					type: "wire",
					config: { blockUuid: "062e6162-3ca3-4630-9660-b616f7ff13c9", connectionName: "value" },
				},
				type: "configChanged",
				key: "value2",
			},
			{
				uuid: "999fb7ce-860a-4799-ad84-2ca002ff43fa",
				value: {
					type: "wire",
					config: { blockUuid: "021d2cdc-2a60-4362-9226-23248ee7e14e", connectionName: "result" },
				},
				type: "configChanged",
				key: "value1",
			},
			{
				uuid: "999fb7ce-860a-4799-ad84-2ca002ff43fa",
				value: {
					type: "wire",
					config: { blockUuid: "50eb9a53-e498-49d7-8cff-28b6896e38ce", connectionName: "value" },
				},
				type: "configChanged",
				key: "value2",
			},
			{
				uuid: "b3a4c263-c58c-4b3e-90fe-c8b2e93b9a9d",
				value: {
					type: "wire",
					config: { blockUuid: "443dd370-a672-4983-a284-dff7a8df68ef", connectionName: "result" },
				},
				type: "configChanged",
				key: "value1",
			},
			{
				uuid: "b3a4c263-c58c-4b3e-90fe-c8b2e93b9a9d",
				value: {
					type: "wire",
					config: { blockUuid: "50eb9a53-e498-49d7-8cff-28b6896e38ce", connectionName: "value" },
				},
				type: "configChanged",
				key: "value2",
			},
			{
				uuid: "3d48759c-6559-4879-972f-46ea937c9168",
				value: {
					type: "wire",
					config: { blockUuid: "48dbff06-2761-4d2d-a1ff-ad14fc07e0ff", connectionName: "result" },
				},
				type: "configChanged",
				key: "value1",
			},
			{
				uuid: "3d48759c-6559-4879-972f-46ea937c9168",
				value: {
					type: "wire",
					config: { blockUuid: "50eb9a53-e498-49d7-8cff-28b6896e38ce", connectionName: "value" },
				},
				type: "configChanged",
				key: "value2",
			},
			{
				uuid: "5e5e1509-1252-48c1-85a3-8875346dd327",
				value: {
					type: "wire",
					config: { blockUuid: "c299fe25-077c-4407-9506-cfc3f9664fd1", connectionName: "result" },
				},
				type: "configChanged",
				key: "value1",
			},
			{
				uuid: "5e5e1509-1252-48c1-85a3-8875346dd327",
				value: {
					type: "wire",
					config: { blockUuid: "50eb9a53-e498-49d7-8cff-28b6896e38ce", connectionName: "value" },
				},
				type: "configChanged",
				key: "value2",
			},
			{
				uuid: "f09ee38a-3f41-467f-85c0-9b029d82363e",
				value: {
					type: "wire",
					config: { blockUuid: "999fb7ce-860a-4799-ad84-2ca002ff43fa", connectionName: "result" },
				},
				type: "configChanged",
				key: "value1",
			},
			{
				uuid: "f09ee38a-3f41-467f-85c0-9b029d82363e",
				value: {
					type: "wire",
					config: { blockUuid: "d0c80b03-3f0b-4c85-bb92-364261e2c9ca", connectionName: "value" },
				},
				type: "configChanged",
				key: "value2",
			},
			{
				uuid: "56371f0d-4d91-46ee-8f2b-5bb586b3e3e6",
				value: {
					type: "wire",
					config: { blockUuid: "b3a4c263-c58c-4b3e-90fe-c8b2e93b9a9d", connectionName: "result" },
				},
				type: "configChanged",
				key: "value1",
			},
			{
				uuid: "56371f0d-4d91-46ee-8f2b-5bb586b3e3e6",
				value: {
					type: "wire",
					config: { blockUuid: "d0c80b03-3f0b-4c85-bb92-364261e2c9ca", connectionName: "value" },
				},
				type: "configChanged",
				key: "value2",
			},
			{
				uuid: "d5de3da9-5607-410a-8484-18b3cd65f03b",
				value: {
					type: "wire",
					config: { blockUuid: "3d48759c-6559-4879-972f-46ea937c9168", connectionName: "result" },
				},
				type: "configChanged",
				key: "value1",
			},
			{
				uuid: "d5de3da9-5607-410a-8484-18b3cd65f03b",
				value: {
					type: "wire",
					config: { blockUuid: "d0c80b03-3f0b-4c85-bb92-364261e2c9ca", connectionName: "value" },
				},
				type: "configChanged",
				key: "value2",
			},
			{
				uuid: "2d2432f3-b4b6-4dd4-a7d6-1cb20d09ee2e",
				value: {
					type: "wire",
					config: { blockUuid: "5e5e1509-1252-48c1-85a3-8875346dd327", connectionName: "result" },
				},
				type: "configChanged",
				key: "value1",
			},
			{
				uuid: "2d2432f3-b4b6-4dd4-a7d6-1cb20d09ee2e",
				value: {
					type: "wire",
					config: { blockUuid: "d0c80b03-3f0b-4c85-bb92-364261e2c9ca", connectionName: "value" },
				},
				type: "configChanged",
				key: "value2",
			},
			{
				uuid: "5f77031d-a0e0-4711-9e79-c0f52ae0bb2a",
				value: {
					type: "wire",
					config: { blockUuid: "d5de3da9-5607-410a-8484-18b3cd65f03b", connectionName: "result" },
				},
				type: "configChanged",
				key: "rotationSpeed",
			},
			{
				uuid: "ac0589c0-4b1c-4250-ba9c-b2e7f45ca962",
				value: {
					type: "wire",
					config: { blockUuid: "56371f0d-4d91-46ee-8f2b-5bb586b3e3e6", connectionName: "result" },
				},
				type: "configChanged",
				key: "rotationSpeed",
			},
			{
				uuid: "56157591-b089-451d-9e36-83faf1113aa7",
				value: {
					type: "wire",
					config: { blockUuid: "2d2432f3-b4b6-4dd4-a7d6-1cb20d09ee2e", connectionName: "result" },
				},
				type: "configChanged",
				key: "rotationSpeed",
			},
			{
				uuid: "e511b864-1478-4364-820e-ef97a9bfa317",
				value: {
					type: "wire",
					config: { blockUuid: "f09ee38a-3f41-467f-85c0-9b029d82363e", connectionName: "result" },
				},
				type: "configChanged",
				key: "rotationSpeed",
			},
		],
	},
} satisfies TutorialDiffList;
