import { AssetService, Players, SoundService, UserInputService } from "@rbxts/services";
import { NumberTextBoxControl } from "client/gui/controls/NumberTextBoxControl";
import { SliderControlNullable } from "client/gui/controls/SliderControl";
import { ToggleControlNullable } from "client/gui/controls/ToggleControl";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { TextBoxControl } from "engine/client/gui/TextBoxControl";
import { EventHandler } from "engine/shared/event/EventHandler";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { Signal } from "engine/shared/event/Signal";
import { MathUtils } from "engine/shared/fixes/MathUtils";
import { Strings } from "engine/shared/fixes/String.propmacro";
import type { SliderControlDefinition } from "client/gui/controls/SliderControl";
import type { ToggleControlDefinition } from "client/gui/controls/ToggleControl";
import type { BlockLogicTypes } from "shared/blockLogic/BlockLogicTypes";

type SoundValue = BlockLogicTypes.SoundValue;

type SliderRowDefinition = GuiObject & {
	readonly SliderControl: SliderControlDefinition;
	readonly ManualControl: TextBox;
};
type RegionSliderDefinition = GuiObject & {
	readonly Filled: GuiObject;
};
type SoundEditorPopupDefinition = GuiObject & {
	readonly Sound: GuiObject & {
		readonly Heading: GuiObject & {
			readonly CloseButton: GuiButton;
		};
		readonly Content: GuiObject & {
			readonly TextLabel: TextLabel;
			readonly Template: GuiObject & {
				readonly Time: TextLabel;
				readonly Play: TextButton;
				readonly Select: GuiButton;
				readonly Repeat: GuiButton;
			};
		};
		readonly Template: GuiObject & {
			readonly TextBox: TextBox;
			readonly Time: TextLabel;
			readonly Play: TextButton;
			readonly Select: GuiButton;
			readonly Repeat: GuiButton;
		};
	};
	readonly Properties: GuiObject & {
		readonly Heading: GuiObject & {
			readonly Repeat: GuiButton;
		};
		readonly Content: GuiObject & {
			readonly Volume: SliderRowDefinition;
			readonly Speed: SliderRowDefinition;
			readonly PlaybackRegion: GuiObject & {
				readonly SliderControl: RegionSliderDefinition;
			};
			readonly Strict: GuiObject & {
				readonly Toggle: ToggleControlDefinition;
			};
		};
	};
};

/** One input the editor sets on every selected block; `value` is undefined while the blocks disagree */
type SoundEditorField<T> = {
	readonly value: T | undefined;
	readonly set: (value: T) => void;
	readonly default: T;
};
export type SoundEditorFields = {
	readonly sound: {
		/** The sound of each selected block */
		readonly values: () => readonly SoundValue[];
		/** Changes each block's sound by `change`, so what it does not touch stays as each block had it */
		readonly edit: (change: (value: SoundValue) => SoundValue) => void;
		readonly default: SoundValue;
	};
	readonly volume?: SoundEditorField<number> & { readonly min: number; readonly max: number };
	readonly loop?: SoundEditorField<boolean>;
};

/** Creator Store audio, as AudioPages lists it */
type AudioResult = { readonly Id: number; readonly Title: string; readonly Duration: number };
const searchPageSize = 30;

const speedRange = { min: 0.1, max: 4, step: 0.01 };
const regionStep = 0.01;

const same = <T>(values: readonly T[]): T | undefined => {
	const first = values[0];
	return values.all((v) => v === first) ? first : undefined;
};

/** A slider with a knob at each end of a span, for a start and an end */
class RegionSlider extends Control<RegionSliderDefinition> {
	readonly start = new ObservableValue(0);
	readonly finish = new ObservableValue(0);
	readonly length = new ObservableValue(0);
	readonly submitted = new Signal<() => void>();

	constructor(gui: RegionSliderDefinition) {
		super(gui);

		// both knobs share a name in the template, so they are told apart by order
		const knobs = gui.GetChildren().filter((c): c is GuiObject => c.Name === "Knob" && c.IsA("GuiObject"));
		for (const knob of knobs) knob.Selectable = false; // a gamepad types in the boxes under it instead

		const render = () => {
			const length = this.length.get();
			const from = length > 0 ? this.start.get() / length : 0;
			const to = length > 0 ? this.finish.get() / length : 1;

			knobs[0].Position = new UDim2(from, 0, 0.5, 0);
			knobs[1].Position = new UDim2(to, 0, 0.5, 0);
			gui.Filled.Position = new UDim2(from, 0, 0, 0);
			gui.Filled.Size = new UDim2(to - from, 0, 1, 0);
		};
		this.event.subscribeObservable(this.start, render);
		this.event.subscribeObservable(this.finish, render);
		this.event.subscribeObservable(this.length, render, true);

		const drag = new EventHandler();
		this.onDestroy(() => drag.unsubscribeAll());

		const mouse = Players.LocalPlayer.GetMouse();
		const at = () =>
			MathUtils.round(
				math.clamp((mouse.X - gui.AbsolutePosition.X) / gui.AbsoluteSize.X, 0, 1) * this.length.get(),
				regionStep,
			);

		const begin = (input: InputObject) => {
			if (input.UserInputState !== Enum.UserInputState.Begin) return;
			if (
				input.UserInputType !== Enum.UserInputType.MouseButton1 &&
				input.UserInputType !== Enum.UserInputType.Touch
			)
				return;
			if (this.length.get() <= 0) return;

			const pressed = at();
			const moving =
				math.abs(pressed - this.start.get()) < math.abs(pressed - this.finish.get()) ||
				(pressed < this.start.get() && this.start.get() === this.finish.get())
					? this.start
					: this.finish;

			const move = () => {
				const value = at();
				if (moving === this.start) this.start.set(math.min(value, this.finish.get()));
				else this.finish.set(math.max(value, this.start.get()));
			};
			move();

			drag.unsubscribeAll();
			drag.subscribe(mouse.Move, move);
			drag.subscribe(UserInputService.InputEnded, (ended) => {
				if (
					ended.UserInputType !== Enum.UserInputType.MouseButton1 &&
					ended.UserInputType !== Enum.UserInputType.Touch
				)
					return;

				drag.unsubscribeAll();
				this.submitted.Fire();
			});
		};

		gui.Active = true;
		for (const part of [gui, gui.Filled, ...knobs]) {
			this.event.subscribe(part.InputBegan, begin);
		}
	}
}

/**
 * Edits a sound value and the inputs that play it: the sound's id, speed and playback region, and the block's own
 * volume and looping where it has them. Every change is written as it is made.
 */
export class SoundEditorPopup extends Control<SoundEditorPopupDefinition> {
	constructor(fields: SoundEditorFields) {
		const gui = Interface.getInterface<{
			Popups: { Crossplatform: { Sounds: SoundEditorPopupDefinition } };
		}>().Popups.Crossplatform.Sounds.Clone();
		super(gui);

		this.parent(new Control(gui.Sound.Heading.CloseButton).addButtonAction(() => this.hideThenDestroy()));

		const preview = new Instance("Sound");
		preview.Parent = SoundService;
		this.onDestroy(() => preview.Destroy());

		const length = new ObservableValue<number | undefined>(undefined);
		const current = () => fields.sound.values()[0] ?? fields.sound.default;

		const row = gui.Sound.Template;
		const idBox = this.parent(new TextBoxControl(row.TextBox));
		const playButton = this.parent(new Control(row.Play));

		const props = gui.Properties.Content;
		const speed = this.parent(
			new SliderControlNullable(props.Speed.SliderControl, speedRange, { TextBox: props.Speed.ManualControl }),
		);
		const region = this.parent(new RegionSlider(props.PlaybackRegion.SliderControl));
		const [startBox, finishBox] = props.PlaybackRegion.GetChildren()
			.filter((c): c is TextBox => c.Name === "ManualControl" && c.IsA("TextBox"))
			.sort((left, right) => left.AnchorPoint.X < right.AnchorPoint.X);
		const startNumber = this.parent(new NumberTextBoxControl(startBox, region.start));
		const finishNumber = this.parent(new NumberTextBoxControl(finishBox, region.finish));

		const volumeField = fields.volume;
		const volume = volumeField
			? this.parent(
					new SliderControlNullable(
						props.Volume.SliderControl,
						{ min: volumeField.min, max: volumeField.max, step: 0.01 },
						{ TextBox: props.Volume.ManualControl },
					),
				)
			: undefined;
		props.Volume.Visible = volume !== undefined;
		let volumeValue = volumeField?.value;

		const loopField = fields.loop;
		const loop = loopField ? this.parent(new ToggleControlNullable(props.Strict.Toggle)) : undefined;
		props.Strict.Visible = loop !== undefined;
		let loopValue = loopField?.value;

		const applyPreview = () => {
			const sound = current();
			const id = sound.id === "" ? "" : `rbxassetid://${sound.id}`;
			if (preview.SoundId !== id) {
				preview.Stop();
				preview.SoundId = id;
				length.set(preview.IsLoaded ? preview.TimeLength : undefined);
			}

			preview.PlaybackSpeed = sound.speed ?? 1;
			preview.PlaybackRegionsEnabled = sound.start !== undefined || sound.length !== undefined;
			if (preview.PlaybackRegionsEnabled) {
				preview.PlaybackRegion = new NumberRange(sound.start ?? 0, (sound.start ?? 0) + (sound.length ?? 999));
			}
			preview.Volume = volumeValue ?? 1;
			preview.Looped = loopValue ?? false;
		};

		const show = () => {
			const values = fields.sound.values();
			idBox.text.set(same(values.map((v) => v.id)) ?? "");
			speed.value.set(same(values.map((v) => v.speed ?? 1)));

			const soundLength = length.get();
			region.length.set(soundLength ?? 0);
			const start = same(values.map((v) => v.start ?? 0)) ?? 0;
			const finish = values.all((v) => v.length !== undefined)
				? same(values.map((v) => (v.start ?? 0) + (v.length ?? 0)))
				: undefined;
			region.start.set(start);
			region.finish.set(math.min(finish ?? soundLength ?? 0, soundLength ?? math.huge));

			volume?.value.set(volumeValue);
			loop?.value.set(loopValue);
			row.Time.Text = soundLength === undefined ? "-:--" : Strings.clockTime(soundLength);
		};

		const edit = (change: (value: SoundValue) => SoundValue) => {
			fields.sound.edit(change);
			applyPreview();
			show();
		};

		const submitRegion = () => {
			const soundLength = length.get();
			if (soundLength === undefined) return;

			const start = MathUtils.round(math.clamp(region.start.get(), 0, soundLength), regionStep);
			const finish = MathUtils.round(
				math.clamp(region.finish.get(), start, math.max(start, soundLength)),
				regionStep,
			);
			const whole = start <= 0 && finish >= MathUtils.round(soundLength, regionStep);
			edit((v) => ({
				...v,
				start: whole ? undefined : start,
				length: whole ? undefined : finish - start,
			}));
		};

		const submitId = (text: string) => {
			const id = text.trim();
			if (id === (same(fields.sound.values().map((v) => v.id)) ?? "")) return;
			edit((v) => ({ ...v, id }));
		};
		this.event.subscribe(idBox.submitted, submitId);
		this.parent(new Control(row.Select).addButtonAction(() => submitId(idBox.text.get())));
		this.parent(
			new Control(row.Repeat).addButtonAction(() => edit((v) => ({ ...v, id: fields.sound.default.id }))),
		);

		this.event.subscribe(speed.submitted, (value) =>
			edit((v) => ({ ...v, speed: value === 1 ? undefined : value })),
		);
		this.event.subscribe(region.submitted, submitRegion);
		this.event.subscribe(startNumber.submitted, submitRegion);
		this.event.subscribe(finishNumber.submitted, submitRegion);

		if (volume && volumeField) {
			this.event.subscribe(volume.submitted, (value) => {
				volumeValue = value;
				volumeField.set(value);
				applyPreview();
			});
		}
		if (loop && loopField) {
			this.event.subscribe(loop.submitted, (value) => {
				loopValue = value;
				loopField.set(value);
				applyPreview();
			});
		}

		this.parent(
			new Control(gui.Properties.Heading.Repeat).addButtonAction(() => {
				edit((v) => ({ ...v, speed: undefined, start: undefined, length: undefined }));

				if (volumeField) {
					volumeValue = volumeField.default;
					volumeField.set(volumeField.default);
				}
				if (loopField) {
					loopValue = loopField.default;
					loopField.set(loopField.default);
				}

				applyPreview();
				show();
			}),
		);

		const showPlaying = () => (row.Play.Text = preview.IsPlaying ? "■" : "▶");
		playButton.addButtonAction(() => {
			if (preview.IsPlaying) {
				preview.Stop();
			} else {
				applyPreview();
				preview.Play();
			}
			showPlaying();
		});
		this.event.subscribe(preview.Ended, showPlaying);
		this.event.subscribe(preview.Stopped, showPlaying);
		this.event.subscribe(preview.Played, showPlaying);

		this.event.subscribe(preview.Loaded, () => {
			length.set(preview.TimeLength);
			show();
		});

		const content = gui.Sound.Content;
		const status = content.TextLabel;
		status.Visible = false;
		status.LayoutOrder = 1;
		const entryTemplate = content.Template;
		entryTemplate.Visible = false;

		const searchBox = row.TextBox.Clone();
		searchBox.Text = "";
		searchBox.PlaceholderText = "Search sounds";
		searchBox.AnchorPoint = new Vector2(1, 0.5);
		searchBox.Position = new UDim2(1, -45, 0.5, 0);
		searchBox.Size = new UDim2(0, 200, 0, 30);
		searchBox.Parent = gui.Sound.Heading;
		const search = this.parent(new TextBoxControl(searchBox));

		const listen = new Instance("Sound");
		listen.Parent = SoundService;
		this.onDestroy(() => listen.Destroy());

		const entries: Control[] = [];
		const clearEntries = () => {
			for (const entry of entries) entry.destroy();
			entries.clear();
			listen.Stop();
		};

		const showResults = (results: readonly AudioResult[] | undefined) => {
			clearEntries();
			status.Visible = results === undefined || results.size() === 0;
			status.Text = results === undefined ? "Search failed, try again" : "No sounds found";
			if (!results) return;

			for (const result of results) {
				const entry = entryTemplate.Clone();
				entry.Visible = true;
				entry.LayoutOrder = 2 + entries.size();
				(entry.FindFirstChild("Name") as TextLabel).Text = result.Title;
				entry.Time.Text = Strings.clockTime(result.Duration);
				entry.Repeat.Visible = false;
				entry.Parent = content;
				const control = this.parent(new Control(entry));
				entries.push(control);

				const id = tostring(result.Id);
				const play = control.parent(new Control(entry.Play));
				play.addButtonAction(() => {
					const soundId = `rbxassetid://${id}`;
					if (listen.IsPlaying && listen.SoundId === soundId) {
						listen.Stop();
						return;
					}
					listen.SoundId = soundId;
					listen.Play();
				});
				control.parent(new Control(entry.Select)).addButtonAction(() => submitId(id));
			}
		};

		// AssetService allows few searches, so one runs only when the query changes and none is in flight
		let searched = "";
		let searching = false;
		this.event.subscribe(search.submitted, (text) => {
			const query = text.trim();
			if (query === "" || query === searched || searching) return;

			searched = query;
			searching = true;
			clearEntries();
			status.Visible = true;
			status.Text = "Searching...";

			task.spawn(() => {
				const params = new Instance("AudioSearchParams");
				params.SearchKeyword = query;
				// in the Creator Docs, missing from @rbxts/types
				(params as AudioSearchParams & { MaxPageSize: number }).MaxPageSize = searchPageSize;

				let results: readonly AudioResult[] | undefined;
				try {
					results = AssetService.SearchAudioAsync(
						params,
					).GetCurrentPage() as unknown as readonly AudioResult[];
				} catch {
					searched = "";
				} finally {
					params.Destroy();
					searching = false;
				}
				if (this.isDestroyed()) return;

				showResults(results);
			});
		});

		applyPreview();
		show();
		this.event.focusOnGamepad(row.Play);
	}
}
