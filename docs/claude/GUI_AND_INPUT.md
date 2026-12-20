# GUI & Input

**Read this before any GUI work at all**, not only the topics named here. Covers keybind registration, touch
buttons, settings rows, and block config controls — and note that broader GUI work is left to the user unless
the pattern is already clearly established.

> Extracted from `CLAUDE.md`, which keeps the tripwires and routes here for detail.

## Keybinds and touch buttons

**Every player-facing key goes through `Keybinds`.** Register a `Keybinds.registerDefinition(action, displayPath, keys, priority?, touchButton?)` and subscribe with `keybinds.fromDefinition(def)`, never `ContextActionService.BindAction` or `InputHandler.onKeyDown("X")` directly. The registries carry a `displayPath` per action precisely so a rebinding UI can enumerate and remap them; a key bound outside the system is invisible to that and can never be rebound. A combination's **last** key is the trigger and the ones before it are modifiers held first, so `[["LeftControl", "L"]]` means holding Ctrl and pressing L.

**On-screen touch buttons are part of the same registration.** Pass a `TouchButtonInfo { description, image, position }` as the fifth argument; `KeybindRegistration` creates the ContextActionService button itself and binds `Enum.UserInputType.None` alongside the keys, so the button still works when the action has no key bound. `TouchButtonController` then lets the player drag it, persisting the position in `interface.touchButtonPositions`. A button made with a raw `BindAction` sits outside all of that — not arrangeable, not resettable, and destroyed the moment the action rebinds. The system originally had no mobile support at all, so treat any older guidance to reach for `createTouchButton` directly as superseded.

**Player rebinding** stores only overrides, in `keybinds.overrides` of `PlayerConfig`; `Keybinds.setOverrides` applies them and `register()` reads them, so a registration created later still gets the player's keys. A present but empty list means deliberately unbound. `Keybinds.definitions` fills as each keybind-defining module loads, so it is complete only after startup. `priority` is code-owned (ContextActionService ordering) and is never stored or shown in the settings page.

Raw `ContextActionService` is still correct for input that isn't a rebindable action: capturing an arbitrary key (`KeyChooserControl`), a key the player configures per block (`KeyboardBlock`), and blanket sinks that swallow whole input types while something is open (`ConfigControlColor`'s `"everything"`, `TutorialController.disableInput`).

## Settings rows

**Settings rows label the row, not the widget.** `addButton("Reset UI Position", func)` names the *row*; the text on the button itself comes from `.button.setButtonText("Reset")`, which must end the builder chain (or be split out into a `const` when another call would otherwise follow it). Passing the button's caption as the first argument silently labels the row instead.

**A settings row must be added synchronously.** `$onInjectAuto` does not run until the component is parented, which puts it after every synchronous `addX` call — so a row created inside its callback lands below every later category rather than where it was written. Add the row in place and let the callback fill in what it needs afterwards: capture the service into a `let`, and configure the row (`initToObservable`, `setValues`) from inside the callback if it depends on an injected value. Only the `addX` call has to be synchronous; the ordering is all it controls.

## Styling

The Blocks panel (`Main.Left.Inventory`) and the bottom bar are the reference. Read a value off the live instance
(`luau client:<player>`) before matching it, rather than taking it from a template you cloned: the Groups panel cloned
the graph manager and came out with the wrong corners until the two were read side by side.

- **Button labels are uppercase**: `MOVE`, `SELECT ALL`, `ISOLATE`. `MainScreenLayout`'s `addButton` uppercases what
  it is given; a caption set by hand, including one built from a player's text (`Y: <OUTPUT NAME>`), calls `.upper()`.
  Placeholders and typed text are not buttons and stay as written ("Search..").
- **A bottom-bar button is an icon, then its label**: a 20 px icon and a SemiBold label at 0.4 of the button's height,
  2 px apart, centred (`Main.Bottom.LayerTemplate.ButtonTemplate`). A panel button with room for both does the same.
  Reuse icons already in the game: eye `13321848320` / crossed eye `125716871945612`, close X `17319896424`, delete
  `12539349041`, paint `15895846447`. There is no plus icon; an add button is a "+" character at Regular weight.
- **A name or search box is one full-width strip**: 34 px, Regular weight, scaled text, centred, top and bottom padding
  0.1, placeholder ending in "..", placeholder colour `(205, 217, 221)`. An add button sits at its end as a square the
  strip's height, in `buttonActive`, with the corner of a button (8), not of the strip. `styleNameStrip` in
  `GraphManagerWindow` draws this for the graph manager and the Groups panel.
- **An empty list says how to fill it**, like the Blocks panel's "NO RESULTS": SemiBold, `(205, 217, 221)`, centred,
  wrapped with 15% padding on each side so it does not run edge to edge. `createEmptyHint` in `GraphManagerWindow`.
  Keep "press +" on one line with a no-break space written `\u{A0}`: roblox-ts copies an escape into the Luau as
  it is, and Luau rejects `\u00A0` ("malformed escape sequence"), which stops the whole module loading.
- **Corners** (`UICorner`, offset): a left-column panel and its rows and buttons 8, its header and search strip 10.
  Floating windows (Material, Grid, Freecam, the graphs) are 10 with buttons 8; only a small icon button in a title bar
  is round. A 10 px radius on a square under about 25 px makes it nearly round, so a square button keeps 8.
- **A list row is drawn like the Groups tree** (`styleTreeRow`, `addRowIcon` in `GraphManagerWindow`): the row
  carries the background, the name sits on it with no box of its own, icons such as the eye sit before the name without
  a background, and the delete square shows the delete icon rather than an "X".
- **Colours come from `Theme`**: panel `buttonNormal` at 0.05 transparency, header and rows `backgroundSecondary`, the
  open or selected row `backgroundSecondaryLight`, a primary or on-state button `buttonActive`, delete `buttonNegative`.
- **Font** is the game font (`rbxassetid://12187365364`): Bold for panel headers and tree-row names, SemiBold for button
  labels and hints, Regular in text boxes and the "+". Take the family from the template's own `FontFace` and change only the
  weight.

## Popups

**A popup is put together from parts, the way `SettingsPopup` and `AdminPopup` are.** The file that owns a template
exports its reusable pieces (`Sidebar`, `Content`; `HelpIndex`, `HelpPages`), and each popup class clones the template
and puts the pieces together in its own constructor or `$onInjectAuto`. A variant is another class built from the same
parts (`HelpQuickStartPopup`), never a mode flag passed to an existing popup's constructor.

**A popup names its gamepad default with `this.event.focusOnGamepad(button)`**, not by setting
`GuiService.SelectedObject` in `onPrepareGamepad`. Roblox refuses to select a hidden or non-interactable object, and a
popup is still hidden during the enable that shows it, so a selection made on enable is silently dropped. The hook
selects once the popup is shown and the button is interactable (the Alert's OK unlocks after a delay), and again on
switching to Gamepad, without taking the selection from another control inside the popup.

## Sizing wrapped text under the interface UIScale

**A wrapped `TextLabel` with `AutomaticSize` comes out too tall under the interface `UIScale`.** The engine works out
the wrap width with the `UIScale` applied once too often to any width set by Scale, so text that fits on one line is
sized for two or three. Measured in the help popup at a scale of 0.56: the label was 496 px wide, but its height was
worked out for about 192 px. `TextBounds` stays right, and a label whose width is a fixed Offset sizes correctly.
A wrapping `UIListLayout` inside an `AutomaticSize` frame has the same problem.

Size these from what the engine measured instead: turn `AutomaticSize` off and set the height to `TextBounds.Y` (or
the layout's `AbsoluteContentSize.Y`) divided by the combined scale from `ancestry()` in `WindowGeometry`, refitting
whenever that property changes. `fitHeight` in `HelpArticle` does this, and `Resizable` converts pixels to offsets the
same way.

## Finding live interface instances

- **A button hidden until its mode is active measures 0×0.** Read its `Size` when that is a fixed Offset;
  `AbsoluteSize` is only meaningful for something on screen.
- **Names repeat.** Build and ride mode both add a `TopRight.Freecam`, and both the centre-of-mass and weld-lines
  buttons are named `CenterOfMass`. A lookup by name finds whichever comes first, so prefer the visible one, and give
  a new button a name of its own.

## Visual effects

Measured in Studio:

- **`Rotation` turns a GuiObject about its own centre, not its `AnchorPoint`.** Rays fanned from a point are full-length
  bars through it, not half bars anchored at one end. Rotating a parent rotates its children (`AbsoluteRotation`
  follows), so one tween spins a whole group.
- **The interface uses `ZIndexBehavior.Global`**: a child can draw behind its parent's siblings by `ZIndex`.
- **`UIShadow` exists** (blur, spread, inset, colour, under a `UICorner`'s shape) and Lune's reflection knows it, so it
  can be authored in `Interface.rbxmx`. An inset shadow glows inward, which a clipping `ScrollingFrame` cannot cut off;
  an outer one is clipped at the list's sides. Several `UIStroke`s can stack on one object, ordered by their `ZIndex`.
- **Each popup is its own `ScreenGui`** under `PlayerGui.Popups`, so disabling the popup layer does not hide one.
- **A looping effect is a `TweenService` tween** (`GuiAnimator.tween`) with `RepeatCount -1` and `Reverses`: it runs in
  the engine and dies with its instance. Fade from the template's own value (`base + delta`), not to a fixed one, so the
  strength stays where it was authored.
- **A Creator Store decal id is not its image id.** `InsertService:LoadAsset(id)` in Edit gives the decal whose
  `Texture` is the image. A third-party image may still fail to load (`ContentProvider:PreloadAsync` reports
  `AssetFetchStatus.Failure`); upload one under the game's owner instead.

**Update log effects** (`UpdateLogs.ts`): a log's `Effect` (`"Halo"`) picks a template under `LogList` named after the
effect, which `UpdateLogGui` animates. A new effect is a new template beside `LogTemplate` plus one more option.

## Block config controls

**GUI config controls** — `ConfigControlBase<T, V>` is the base class for block configuration UI controls. It wraps a `SubmittableValue` (edit state + submit event) backed by an `ObservableValue`, and supports multi-block editing via `Values<V> = { [k: string]: V }`. Subclass it when building a reusable config input. Leave broader GUI work to the user unless the pattern is clearly established.
