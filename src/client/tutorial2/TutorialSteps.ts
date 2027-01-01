import { RunService } from "@rbxts/services";
import { bindingKeys } from "client/gui/help/HelpArticle";
import { ConfirmPopup } from "client/gui/popup/ConfirmPopup";
import { BuildingDiffer } from "client/tutorial2/BuildingDiffer";
import { TutorialTimeline } from "client/tutorial2/TutorialTimeline";
import { InputController } from "engine/client/InputController";
import { LocalPlayer } from "engine/client/LocalPlayer";
import { ComponentChild } from "engine/shared/component/ComponentChild";
import { EventHandler } from "engine/shared/event/EventHandler";
import { Keys } from "engine/shared/fixes/Keys";
import { Objects } from "engine/shared/fixes/Objects";
import { BlockConfig } from "shared/blockLogic/BlockConfig";
import { BlocksSerializer } from "shared/building/BlocksSerializer";
import { getSpawnPositions } from "shared/SpawnPositions";
import type { MainScreenLayout } from "client/gui/MainScreenLayout";
import type { PopupController } from "client/gui/PopupController";
import type { BuildingMode } from "client/modes/build/BuildingMode";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { EditToolMode } from "client/tools/EditTool";
import type { ToolBase } from "client/tools/ToolBase";
import type { ToolController } from "client/tools/ToolController";
import type { WireGuide } from "client/tools/WireTool";
import type { BuildingDiffChange } from "client/tutorial2/BuildingDiffer";
import type { TutorialStarter } from "client/tutorial2/TutorialStarter";
import type { Component } from "engine/shared/component/Component";
import type { PlacedBlockConfig } from "shared/blockLogic/BlockConfig";
import type { LatestSerializedBlock, LatestSerializedBlocks } from "shared/building/BlocksSerializer";
import type { BuildingDiffChange as ChangeListEntry } from "shared/building/BuildingDiffer";

type Tools = BuildingMode["tools"];

/** The first tutorial system's recorded changes, by name */
export type TutorialRecording<K extends string> = {
	readonly saveVersion: number;
	readonly diffs: { readonly [k in K]: readonly ChangeListEntry[] };
};

/** The UI a step points at, read every frame: the first of them on screen is outlined, none while it returns none */
export type TutorialPointer = (mode: BuildingMode) => readonly (GuiObject | undefined)[];

export type TutorialStep<K extends string> =
	// a message to read, then Next; Skip counts as Next
	| {
			readonly kind: "message";
			readonly text: string;
			readonly hints?: readonly string[];
			readonly point?: TutorialPointer;
	  }
	// done once the plot matches what a recorded change asks for; Skip sends what is still missing
	| {
			readonly kind: "goal";
			readonly diff: K;
			readonly tools: (tools: Tools) => readonly ToolBase[];
			readonly text: string;
			readonly hints: readonly string[];
			readonly modes?: readonly EditToolMode[];
			readonly point?: TutorialPointer;
	  }
	// placing what a recorded change adds; deprecated 1xN blocks in it are placed as their base block, then stretched
	// to their full size in a step of their own
	| {
			readonly kind: "build";
			readonly diff: K;
			readonly text: string;
			readonly hints: readonly string[];
			readonly point?: TutorialPointer;
	  }
	// setting the build tool's mirror planes to `mode`; Skip sets them
	| {
			readonly kind: "mirror";
			readonly mode: MirrorMode;
			readonly text: string;
			readonly hints: readonly string[];
	  }
	// done once the chosen spawn is one whose name starts with `name`; Skip picks the first of them
	| {
			readonly kind: "spawn";
			readonly name: string;
			readonly text: string;
			readonly hints: readonly string[];
	  }
	// the last step: done once the player starts the build; Skip ends it without starting
	| {
			readonly kind: "run";
			readonly text: string;
	  };

export namespace TutorialSteps {
	export function message<K extends string>(
		text: string,
		hints?: readonly string[],
		point?: TutorialPointer,
	): TutorialStep<K> {
		return { kind: "message", text, hints, point };
	}
	export function goal<K extends string>(
		diff: K,
		tools: (tools: Tools) => readonly ToolBase[],
		text: string,
		hints: readonly string[],
		modes?: readonly EditToolMode[],
		point?: TutorialPointer,
	): TutorialStep<K> {
		return { kind: "goal", diff, tools, text, hints, modes, point };
	}
	export function build<K extends string>(
		diff: K,
		text: string,
		hints: readonly string[],
		point?: TutorialPointer,
	): TutorialStep<K> {
		return { kind: "build", diff, text, hints, point };
	}
	export function mirror<K extends string>(
		mode: MirrorMode,
		text: string,
		hints: readonly string[],
	): TutorialStep<K> {
		return { kind: "mirror", mode, text, hints };
	}

	export function spawn<K extends string>(name: string, text: string, hints: readonly string[]): TutorialStep<K> {
		return { kind: "spawn", name, text, hints };
	}
	export function run<K extends string>(text: string): TutorialStep<K> {
		return { kind: "run", text };
	}

	/** Every wire {@link change} connects */
	const wireGuides = (change: BuildingDiffChange): readonly WireGuide[] => {
		const ret: WireGuide[] = [];
		for (const [uuid, config] of pairs(change.configChanged ?? {})) {
			for (const [input, value] of pairs(config as PlacedBlockConfig)) {
				if (value.type !== "wire") continue;
				ret.push({ from: value.config.blockUuid, output: value.config.connectionName, to: uuid, input });
			}
		}

		return ret;
	};

	const changeOf = <K extends string>(recording: TutorialRecording<K>, name: K) =>
		BuildingDiffer.fromChangeList(recording.diffs[name], recording.saveVersion);

	/** Recorded control keys to the keys to use instead of them */
	export type KeyMap = Readonly<Record<string, string>>;
	/** Gives a recorded control key the name of the key `keys` puts in its place, as the config tool shows it */
	export const keyNamer = (keys: KeyMap | undefined) => (key: string) => {
		const used = keys?.[key] ?? key;
		return Keys.isKey(used) ? Keys.toReadable(used) : used;
	};

	/**
	 * The keys a running tutorial asks for: `gamepad` with one in hand, `touch` on a touch screen, whose key list has
	 * only letters, digits and gamepad buttons, and the recorded keys otherwise
	 */
	export const recordedKeysFor = (gamepad: KeyMap, touch?: KeyMap): KeyMap | undefined => {
		const input = InputController.inputType.get();
		if (input === "Gamepad") return gamepad;
		return input === "Touch" ? touch : undefined;
	};

	/**
	 * Sets the steps up on {@link tutorial} and starts it; `keys` renames the control keys the recording binds, for both
	 * what a step asks for and what its Skip sets
	 */
	export function start<K extends string>(
		tutorial: TutorialStarter,
		title: string,
		recording: TutorialRecording<K>,
		steps: readonly TutorialStep<K>[],
		keys?: KeyMap,
	): void {
		tutorial.$onInjectAuto(
			(
				toolController: ToolController,
				buildingMode: BuildingMode,
				popupController: PopupController,
				blockList: BlockList,
				mainScreen: MainScreenLayout,
				playerData: PlayerDataStorage,
			) => {
				const gui = tutorial.controller.gui;
				const plot = tutorial.plot;
				const runner = tutorial.runner;
				const tools = buildingMode.tools;

				// popups go over the tutorial's own screen
				const confirm = (title: string, action: () => void) => {
					const popup = popupController.showPopup(
						new ConfirmPopup(title, "This way you will learn this lesson worse!", action, () => {}),
					);
					popup.instance.DisplayOrder = gui.instance.DisplayOrder + 1;
				};

				gui.progress.setTitle(title);
				gui.progress.setStopAction((stop) => confirm("Are you sure you want to skip the tutorial?", stop));
				gui.progress.enableSkip();
				gui.progress.setSkipAction((skip) => {
					if (RunService.IsStudio()) return skip();
					confirm("Are you sure you want to skip this step?", skip);
				});

				const changeFor = (diff: K): BuildingDiffChange => {
					const change = changeOf(recording, diff);
					if (!keys || !change.configChanged) return change;

					const configChanged: Record<BlockUuid, PlacedBlockConfig> = {};
					for (const [uuid, config] of pairs(change.configChanged)) {
						configChanged[uuid] = rebind(config as PlacedBlockConfig, keys);
					}
					return { ...change, configChanged };
				};

				// the plot as each step leaves it, replayed in the order the steps are set up, which is the order they
				// run in
				const timeline = new TutorialTimeline();

				const useTools = (scope: Component, enabled: readonly ToolBase[], modes?: readonly EditToolMode[]) => {
					toolController.enabledTools.enableOnly(...enabled);
					scope.onDestroy(() => toolController.enabledTools.disableAll());
					if (!modes) return;

					tools.editTool.enabledModes.enableOnly(...modes);
					scope.onDestroy(() => tools.editTool.enabledModes.enableAll());
				};
				// `{key:action}` becomes the player's current key for it
				const withKeys = (text: string) =>
					text.gsub("{key:([%w_]+)}", (action: string) => {
						const { overrides } = playerData.config.get().keybinds;
						return bindingKeys(action, overrides, InputController.inputType.get())?.join(" + ") ?? action;
					})[0];
				const say = (scope: Component, text: string, hints: readonly string[] = []) => {
					// at the right margin, beside the selection buttons rather than over them
					const box = gui.createText().withPositionAround(mainScreen.right.instance, "left").withText(text);
					for (const hint of hints) {
						if (hint === "") continue;
						box.withText(`• ${withKeys(hint)}`);
					}

					return scope.parent(box);
				};

				const pointAt = (scope: Component, point: TutorialPointer | undefined) => {
					if (!point) return;
					scope.parent(gui.createPointer(() => point(buildingMode)));
				};

				const message = (text: string, hints?: readonly string[], point?: TutorialPointer) => {
					let pressed = false;
					runner.add({
						begin: (scope) => {
							pressed = false;
							say(scope, text, hints).withNext(() => (pressed = true));
							pointAt(scope, point);
						},
						done: () => pressed,
						skip: () => (pressed = true),
					});
				};
				const topButton = (name: string) =>
					mainScreen.top.main.instance.FindFirstChild(name) as GuiObject | undefined;
				const spawnStep = (name: string, text: string, hints: readonly string[]) => {
					const matches = () =>
						getSpawnPositions().filter(([, position]) => position.name.sub(1, name.size()) === name);
					runner.add({
						begin: (scope) => {
							say(scope, text, hints);
							scope.parent(gui.progress.addTask(`Pick a ${name}`, 0));
							// the map opens over the button
							pointAt(scope, () => (popupController.isShown.get() ? [] : [topButton("Teleport")]));
						},
						done: () => {
							const spawns = matches();
							return spawns.isEmpty() || spawns.any(([key]) => key === buildingMode.spawnPosition.get());
						},
						skip: () => {
							const first = matches().first();
							if (first) buildingMode.spawnPosition.set(first[0]);
						},
					});
				};
				const runStep = (text: string) => {
					let skipped = false;
					runner.add({
						begin: (scope) => {
							skipped = false;
							say(scope, text);
							scope.parent(gui.progress.addTask("Press ►", 0));
							pointAt(scope, () => (popupController.isShown.get() ? [] : [topButton("Run")]));
							// the tutorial's end allows it as well, so it is not taken back
							buildingMode.runAction.canExecute.and("this_tutorialMode", true);
						},
						done: () => skipped || !buildingMode.isEnabled(),
						skip: () => (skipped = true),
					});
				};
				const ask = (
					change: BuildingDiffChange,
					enabled: readonly ToolBase[],
					text: string,
					hints: readonly string[],
					modes?: readonly EditToolMode[],
					point?: TutorialPointer,
				) => {
					const requests = plot.requests(timeline.apply(change));
					const guides = wireGuides(change);
					runner.add({
						begin: (scope) => {
							useTools(scope, enabled, modes);
							say(scope, text, hints);
							pointAt(scope, point);
							for (const request of requests) request.begin(scope);

							if (guides.isEmpty()) return;
							tools.wireTool.guides.set(guides);
							scope.onDestroy(() => tools.wireTool.guides.set([]));
						},
						done: () => requests.all((request) => request.done()),
						skip: () => {
							for (const request of requests) request.skip();
						},
					});
				};
				const build = (
					change: BuildingDiffChange,
					text: string,
					hints: readonly string[],
					point?: TutorialPointer,
				) => {
					const { place: flat, rotate } = BuildingDiffer.splitTilted(change);
					// a stretched block starts in its corner touching the build so far, so it is placed against it
					const { place: unscaled, stretch } = BuildingDiffer.splitScaled(
						flat,
						blockList,
						timeline.centre(),
						timeline.states(),
					);
					const { place, lift } = BuildingDiffer.splitFloating(unscaled, blockList, timeline.states());
					ask(place, [tools.buildTool], text, hints, undefined, point);
					if (lift) liftStep(lift);
					if (stretch) stretchStep(stretch);
					if (rotate) rotateStep(rotate);
				};
				const rotateStep = (change: BuildingDiffChange) => {
					const degrees = new Set<number>();
					for (const { uuid, to } of change.rotated ?? []) {
						const from = timeline.states().find((s) => s.uuid === uuid)?.location;
						if (!from) continue;

						const [, angle] = from.Rotation.ToObjectSpace(to.Rotation).ToAxisAngle();
						degrees.add(math.round(math.deg(angle)));
					}
					const angle = degrees.size() === 1 ? [...degrees][0] : undefined;
					const pointAtGrid: TutorialPointer = (mode) =>
						mode.rotateGrid.get() === angle ? [] : [mode.grid.rotateStepControl, mode.grid.button];

					if (angle !== undefined) {
						runner.add({
							begin: (scope) => {
								useTools(scope, [tools.editTool]);
								say(
									scope,
									`These blocks tilt by ${angle}°, so the edit tool should turn them in steps of ${angle}°.`,
									["Press the grid button at the top right", `Set the rotation step to ${angle}`],
								);
								pointAt(scope, pointAtGrid);
							},
							done: () => buildingMode.rotateGrid.get() === angle,
							skip: () => buildingMode.rotateGrid.set(angle),
						});
					}

					ask(
						change,
						[tools.editTool],
						"Now tilt them into place.",
						[
							"Select the edit tool",
							`Press "Single Selection" on the right`,
							"Select one of the highlighted blocks",
							`Press "Rotate" on the bottom`,
							angle === undefined
								? "Press the grid button at the top right and set the rotation step to the angle shown"
								: "",
							"Drag the ring around its long side until it matches its outline",
							"Do the same for every highlighted block",
						],
						["Rotate"],
						pointAtGrid,
					);
				};
				const mirrorStep = (mode: MirrorMode, text: string, hints: readonly string[]) => {
					const matches = () => {
						const current = buildingMode.mirrorMode.get();
						return current.x === mode.x && current.y === mode.y && current.z === mode.z;
					};
					runner.add({
						begin: (scope) => {
							useTools(scope, [tools.buildTool]);
							say(scope, text, hints);
						},
						done: matches,
						skip: () => buildingMode.mirrorMode.set(mode),
					});
				};
				const liftStep = (lift: BuildingDiffChange) => {
					ask(
						lift,
						[tools.editTool],
						"Now lift them up into their outlines.",
						[
							"Select the edit tool",
							`Press "Single Selection" on the right`,
							"Select one of the highlighted blocks",
							`Press "Move" on the bottom`,
							"Drag the up arrow until it fills the outline",
							"Do the same for every highlighted block",
						],
						["Move"],
					);
				};
				const stretchStep = (stretch: BuildingDiffChange) => {
					ask(
						stretch,
						[tools.editTool],
						"Now stretch them to fill their outlines.",
						[
							"Select the edit tool",
							`Press "Single Selection" on the right`,
							"Select one of the highlighted blocks",
							`Press "Scale" on the bottom`,
							"Drag the handles on its far sides until it fills the outline",
							`Press "Finish" on the bottom`,
							"Do the same for every highlighted block",
						],
						["Scale"],
					);
				};

				for (const step of steps) {
					if (step.kind === "message") {
						message(step.text, step.hints, step.point);
					} else if (step.kind === "spawn") {
						spawnStep(step.name, step.text, step.hints);
					} else if (step.kind === "run") {
						runStep(step.text);
					} else if (step.kind === "mirror") {
						mirrorStep(step.mode, step.text, step.hints);
					} else if (step.kind === "goal") {
						const change = changeFor(step.diff);
						ask(change, step.tools(tools), step.text, step.hints, step.modes, step.point);
					} else {
						build(changeFor(step.diff), step.text, step.hints, step.point);
					}
				}

				const mirrorMode = buildingMode.mirrorMode.get();
				const rotateGrid = buildingMode.rotateGrid.get();
				tutorial.onDestroy(() => {
					buildingMode.mirrorMode.set(mirrorMode);
					buildingMode.rotateGrid.set(rotateGrid);
				});
				// the mirrored copy of a block has no target, and the whole placement is refused with it
				buildingMode.mirrorMode.set({});

				tools.buildTool.multiPlaceAllowed.set(false);
				tutorial.onDestroy(() => tools.buildTool.multiPlaceAllowed.set(true));

				// walking into the seat of the build sits the player down, and nothing else says why they stopped
				const seatTask = tutorial.parent(new ComponentChild<Component>(true));
				const seatEvents = new EventHandler();
				tutorial.onDestroy(() => seatEvents.unsubscribeAll());
				tutorial.event.subscribeObservable(
					LocalPlayer.humanoid,
					(humanoid) => {
						seatEvents.unsubscribeAll();
						seatTask.clear();
						if (!humanoid) return;

						const update = () => {
							if (humanoid.Sit) seatTask.set(gui.progress.addTask("Jump to get out of the seat", 0));
							else seatTask.clear();
						};
						seatEvents.subscribe(humanoid.GetPropertyChangedSignal("Sit"), update);
						update();
					},
					true,
				);

				tutorial.start();
			},
		);
	}

	type ControlConfig = {
		readonly key?: string;
		readonly keys?: readonly { readonly key: string }[];
	};
	// every control key in `config` that `keys` names, replaced by what it maps to
	export const rebind = (config: PlacedBlockConfig, keys: KeyMap): PlacedBlockConfig => {
		const ret: Record<string, PlacedBlockConfig[string]> = {};
		for (const [name, input] of pairs(config)) {
			const control = input.controlConfig as ControlConfig | undefined;
			if (!control) {
				ret[name] = input;
				continue;
			}

			const rebound: ControlConfig = {
				...control,
				key: control.key !== undefined ? (keys[control.key] ?? control.key) : undefined,
				keys: control.keys?.map((k) => ({ ...k, key: keys[k.key] ?? k.key })),
			};
			ret[name] = { ...input, controlConfig: rebound as never };
		}

		return ret;
	};

	/**
	 * The build as the last of {@link steps} leaves it, plot-relative; `keys` renames the control keys the recording
	 * binds
	 */
	export function finished<K extends string>(
		recording: TutorialRecording<K>,
		steps: readonly TutorialStep<K>[],
		blockList: BlockList,
		keys?: KeyMap,
	): readonly LatestSerializedBlock[] {
		const timeline = new TutorialTimeline();
		for (const step of steps) {
			if (step.kind !== "goal" && step.kind !== "build") continue;
			timeline.apply(changeOf(recording, step.diff));
		}

		const states = timeline.states();
		// the save migrations expect whole configs, so only the blocks go through them
		const recorded = states.map((state) => ({
			id: state.id,
			uuid: state.uuid,
			location: state.location,
			scale: state.scale === Vector3.one ? undefined : state.scale,
		}));
		const upgraded = BlocksSerializer.upgradeSave(
			{ version: recording.saveVersion, blocks: recorded } as never,
			blockList,
		) as LatestSerializedBlocks;

		// a step records only the keys it asks for, merged onto the current defaults the way its Skip sends them
		const configs = states.mapToMap((state) => $tuple(state.uuid, state.config));
		return upgraded.blocks.map((block) => {
			const config = configs.get(block.uuid);
			const input = blockList.blocks[block.id]?.logic?.definition.input;
			if (!input || !config) return block;

			const whole = Objects.deepCombine(BlockConfig.addDefaults({}, input), config as PlacedBlockConfig);
			return { ...block, config: keys ? rebind(whole, keys) : whole };
		});
	}
}
