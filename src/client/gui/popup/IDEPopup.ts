import { ToggleControl } from "client/gui/controls/ToggleControl";
import { CodeEditor } from "client/gui/popup/ide/CodeEditor";
import { findUnidentifiedTokens } from "client/gui/popup/ide/LuaIdentifiers";
import { compressIndentation } from "client/gui/popup/ide/LuaSource";
import { checkLuaSyntax } from "client/gui/popup/ide/LuaSyntaxCheck";
import { LogControl } from "client/gui/static/LogControl";
import { TextButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { ancestry, scalesAbove } from "engine/client/gui/WindowGeometry";
import { InputController } from "engine/client/InputController";
import { Colors } from "shared/Colors";
import type { ToggleControlDefinition } from "client/gui/controls/ToggleControl";
import type { LineDiagnostic } from "client/gui/popup/ide/highlighter/Highlighter";
import type { UnidentifiedToken } from "client/gui/popup/ide/LuaIdentifiers";
import type { WindowPositionController } from "client/gui/WindowPositions";

const syntaxCheckDebounce = 1; // seconds after last change
const meterColor = Color3.fromRGB(139, 148, 158);
/** Width is an offset in the template; the height is 0.875 scale, whose offset floor is therefore zero. */
const MIN_SIZE = new Vector2(600, 0);

// kept for the session, so the switch is set once and not on every open
let textSizeFix = false;

type IDEPopupDefinition = GuiObject & {
	readonly Heading: Frame & {
		readonly CloseButton: TextButton;
		readonly TextSizeFix: Frame & {
			readonly Toggle: ToggleControlDefinition;
		};
		readonly Frame: Frame & {
			readonly TitleLabel: TextLabel;
			readonly SizeLabel: TextLabel;
		};
	};
	readonly Content: Frame & {
		LimitReached: TextLabel;
		Buttons: {
			SaveButton: TextButton;
			CancelButton: TextButton;
		};
		Content: Frame & {
			Code: ScrollingFrame & {
				TextBox: TextBox;
			};
			Rows: ScrollingFrame & {
				TextLabel: TextLabel;
			};
		};
	};
};

export class IDEPopup extends Control<IDEPopupDefinition> {
	private saveButton: TextButtonControl = undefined!;
	private readonly tb: TextBox;
	private readonly editor: CodeEditor;
	private syntaxError?: string;
	private unidentified: UnidentifiedToken[] = [];
	private byteSize = 0; // stored; computed during the syntax check
	private syntaxToken = 0;
	private lastCheckedCode?: string;
	private lastLineCount = -1;
	private lastFoldStamp = -1;
	private readonly inverseScale = new Instance("UIScale");
	private readonly baseTextSize: number;
	private readonly baseSize: UDim2;

	constructor(
		private readonly lengthLimit: number,
		code: string,
		callback: (data: string) => void,
	) {
		const gui = Interface.getInterface<{
			Popups: { Crossplatform: { IDE: IDEPopupDefinition } };
		}>().Popups.Crossplatform.IDE.Clone();
		super(gui);

		let windows: WindowPositionController | undefined;
		this.$onInjectAuto((controller: WindowPositionController) => (windows = controller));

		// Deferred because showPopup parents the frame only after this constructor returns, and the screen
		// ancestor is what the drag and resize clamps are measured against.
		task.defer(() => {
			if (this.isDestroyed()) return;
			// No top grab: the heading is the drag handle, and a shared band makes the two fight over one press.
			windows?.attach(this.event, gui.Heading, gui, "IDE", { min: MIN_SIZE, edges: { top: false } });

			for (const uiscale of scalesAbove(this.tb)) {
				this.event.subscribe(uiscale.GetPropertyChangedSignal("Scale"), () => this.fitTextToScale());
			}
			this.fitTextToScale();
		});

		this.tb = gui.Content.Content.Code.TextBox;
		this.baseTextSize = this.tb.TextSize;
		this.baseSize = this.tb.Size;
		this.editor = this.parent(new CodeEditor(this.tb, code));
		this.saveButton = new TextButtonControl(gui.Content.Buttons.SaveButton);

		const fix = gui.Heading.TextSizeFix;
		const fixToggle = this.parent(new ToggleControl(fix.Toggle));
		fixToggle.value.set(textSizeFix);
		this.event.subscribe(fixToggle.submitted, (enabled) => {
			textSizeFix = enabled;
			this.fitTextToScale();
		});
		// the only clients reported to draw the box's text at the wrong size
		this.event.subscribeObservable(
			InputController.inputType,
			(inputType) => (fix.Visible = inputType === "Touch"),
			true,
		);

		this.event.subscribe(this.tb.GetPropertyChangedSignal("Text"), () => {
			this.updateDisplay();
			this.scheduleSyntaxCheck();
		});

		this.parent(new Control(gui.Heading.CloseButton).addButtonAction(() => this.hideThenDestroy()));
		this.parent(new Control(gui.Content.Buttons.CancelButton).addButtonAction(() => this.hideThenDestroy()));
		this.event.focusOnGamepad(gui.Content.Buttons.CancelButton);
		this.parent(
			this.saveButton.addButtonAction(() => {
				const code = compressIndentation(this.editor.getFullText());
				if (code.size() > this.lengthLimit) {
					LogControl.instance.addLine(`The code is over the limit of ${this.lengthLimit} bytes`, Colors.red);
					return;
				}

				callback(code);
				this.hideThenDestroy();
			}),
		);

		this.event.subscribe(this.gui.Content.Content.Code.GetPropertyChangedSignal("CanvasPosition"), () => {
			this.gui.Content.Content.Rows.CanvasPosition = this.gui.Content.Content.Code.CanvasPosition;
		});

		this.byteSize = compressIndentation(this.editor.getFullText()).size();
		this.updateDisplay();
		this.scheduleSyntaxCheck();
	}

	/**
	 * Android is reported to draw a focused TextBox's text without the UIScale above it (DevForum). A playtester's
	 * recording from an Android phone on 2026-12-08 fits that: focused lines were 40 px apart with the switch off,
	 * against 22.5 px unfocused, and 22.5 px with it on. With that scale cancelled inside the box and carried by
	 * TextSize and Size instead, the box is drawn the same and has no scale left to be drawn without.
	 */
	private fitTextToScale() {
		const tb = this.tb;
		if (!textSizeFix) {
			this.inverseScale.Parent = undefined;
			tb.TextSize = this.baseTextSize;
			tb.Size = this.baseSize;
			return;
		}

		const [ancestorScale] = ancestry(tb);
		const scale = math.max(ancestorScale, 0.001);
		const size = this.baseSize;

		// measured: the engine floors TextSize × net scale, and scale × (1 / scale) can land just under 1
		this.inverseScale.Scale = (1 / scale) * (1 + 1e-5);
		tb.TextSize = math.max(math.floor(this.baseTextSize * scale), 1);
		tb.Size = new UDim2(size.X.Scale * scale, size.X.Offset * scale, size.Y.Scale * scale, size.Y.Offset * scale);
		this.inverseScale.Parent = tb;
	}

	private scheduleSyntaxCheck() {
		const token = ++this.syntaxToken;
		task.delay(syntaxCheckDebounce, () => {
			if (
				//
				this.isDestroyed() ||
				!this.isEnabled() ||
				token !== this.syntaxToken
			)
				return;

			const code = this.editor.getFullText();
			if (code === this.lastCheckedCode) return;
			this.lastCheckedCode = code;

			const nextError = checkLuaSyntax(code);
			const nextUnknown = findUnidentifiedTokens(code);
			const nextSize = compressIndentation(code).size();
			const asKey = (tokens: UnidentifiedToken[]) => tokens.map((t) => `${t.line}:${t.name}`).join("\n");
			const unknownChanged = asKey(nextUnknown) !== asKey(this.unidentified);
			if (nextError === this.syntaxError && !unknownChanged && nextSize === this.byteSize) return;

			this.syntaxError = nextError;
			this.byteSize = nextSize;
			if (unknownChanged) {
				this.unidentified = nextUnknown;
				// flag the confirmed unknowns red now, not on every keystroke as they are typed
				this.editor.setUnknownTokens(new Set(nextUnknown.map((t) => t.name)));
			}
			this.updateDisplay();
			this.showDiagnostics();
		});
	}

	private updateDisplay() {
		const size = this.byteSize;
		const overLimit = size > this.lengthLimit;

		const sizeLabel = this.gui.Heading.Frame.SizeLabel;
		sizeLabel.Text = `(${size}/${this.lengthLimit} bytes)`;
		sizeLabel.TextColor3 = overLimit ? Colors.red : meterColor;

		// bottom line is a warning only: shown for the over-limit block or a syntax error, hidden otherwise
		const label = this.gui.Content.LimitReached;
		if (overLimit) {
			label.Visible = true;
			label.TextColor3 = Colors.red;
			label.Text = `⚠️ Limit of ${this.lengthLimit} characters reached.`;
			this.saveButton.buttonInteractabilityComponent().setInteractable(false);
		} else {
			this.saveButton.buttonInteractabilityComponent().setInteractable(true);
			if (this.syntaxError !== undefined) {
				label.Visible = true;
				label.TextColor3 = Colors.orange;
				label.Text = `⚠️ ${this.syntaxError}`;
			} else if (this.unidentified.size() > 0) {
				label.Visible = true;
				label.TextColor3 = Colors.orange;
				const first = this.unidentified[0];
				const more = this.unidentified.size() - 1;
				const suffix = more > 0 ? ` (+${more} more)` : "";
				// matches Luau's own linter phrasing and the "Line X:" form of the syntax errors above
				label.Text = `⚠️ Line ${first.line}: Unknown global '${first.name}'${suffix}`;
			} else {
				label.Visible = false;
			}
		}

		// rebuild the line-number gutter only when the line count or fold layout changes
		const lineCount = this.tb.Text.gsub("\n", "")[1] + 1;
		const foldStamp = this.editor.getFoldStamp();
		if (lineCount !== this.lastLineCount || foldStamp !== this.lastFoldStamp) {
			this.lastLineCount = lineCount;
			this.lastFoldStamp = foldStamp;

			// numbers are real (unfolded) line numbers, skipping the lines hidden inside folds
			const offsets = this.editor.getFoldOffsets();
			let str = "";
			let real = 1;
			let nextFold = 0;
			for (let index = 1; index <= lineCount; index++) {
				str += `${real}\n`;
				const fold = offsets[nextFold];
				if (fold !== undefined && fold.line === index) {
					real += fold.hidden;
					nextFold++;
				}
				real++;
			}
			this.gui.Content.Content.Rows.TextLabel.Text = str;
			this.showDiagnostics();
		}
	}

	/** The display line a real line is on: the fold's own line for a line hidden inside a fold */
	private displayLine(real: number): number {
		const offsets = this.editor.getFoldOffsets();
		let display = 1;
		let realAt = 1;
		for (const fold of offsets) {
			const before = fold.line - display;
			if (real < realAt + before) break;

			realAt += before;
			display = fold.line;
			if (real <= realAt + fold.hidden) return display;

			realAt += fold.hidden + 1;
			display++;
		}

		return display + (real - realAt);
	}

	/** The syntax error and the unknown globals on their own lines; a line with both is marked as the error */
	private showDiagnostics() {
		const problems = new Map<number, { messages: string[]; color: Color3 }>();
		const add = (line: number, message: string, color: Color3) => {
			const display = this.displayLine(line);
			const problem = problems.get(display);
			if (!problem) {
				problems.set(display, { messages: [message], color });
				return;
			}
			if (problem.messages.includes(message)) return;

			problem.messages.push(message);
			if (color === Colors.red) problem.color = color;
		};

		if (this.syntaxError !== undefined) {
			const [line, message] = string.match(this.syntaxError, "^Line (%d+): (.*)$");
			const lineNumber = tonumber(line);
			if (lineNumber !== undefined && message !== undefined) add(lineNumber, tostring(message), Colors.red);
		}
		for (const token of this.unidentified) {
			add(token.line, `Unknown global '${token.name}'`, Colors.orange);
		}

		const diagnostics = new Map<number, LineDiagnostic>();
		for (const [line, problem] of problems) {
			diagnostics.set(line, { message: problem.messages.join("  ·  "), color: problem.color });
		}
		this.editor.setDiagnostics(diagnostics);
	}
}
