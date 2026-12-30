import { GuiService } from "@rbxts/services";
import { colorLines } from "client/gui/popup/ide/highlighter/LineColors";
import { Theme } from "client/gui/popup/ide/highlighter/Theme";
import { LineBuffer } from "client/gui/popup/ide/LineBuffer";
import { findUnidentifiedTokens } from "client/gui/popup/ide/LuaIdentifiers";
import { compressIndentation, INDENT, leadingWhitespace } from "client/gui/popup/ide/LuaSource";
import { checkLuaSyntax } from "client/gui/popup/ide/LuaSyntaxCheck";
import { IDEPopup } from "client/gui/popup/IDEPopup";
import { LogControl } from "client/gui/static/LogControl";
import { ButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { ancestry, scalesAbove } from "engine/client/gui/WindowGeometry";
import { InputController } from "engine/client/InputController";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { Colors } from "shared/Colors";
import type { PlayerDataStorage } from "client/PlayerDataStorage";

type RowDefinition = TextButton & { readonly LineNumber: TextLabel; readonly Code: TextLabel };
type TouchIDEPopupDefinition = GuiObject & {
	readonly Heading: Frame & {
		readonly UIPadding: UIPadding;
		readonly SizeLabel: TextLabel;
		readonly Undo: TextButton;
		readonly Redo: TextButton;
		readonly Whole: TextButton;
		readonly Cancel: TextButton;
		readonly Save: TextButton;
	};
	readonly Edit: Frame & { readonly LineNumber: TextLabel; readonly TextBox: TextBox };
	readonly Keys: ScrollingFrame & {
		readonly Up: TextButton;
		readonly Down: TextButton;
		readonly NewLine: TextButton;
		readonly DeleteLine: TextButton;
		readonly Indent: TextButton;
		readonly Dedent: TextButton;
		readonly Comment: TextButton;
		readonly MoveUp: TextButton;
		readonly MoveDown: TextButton;
		readonly SymbolTemplate: TextButton;
	};
	readonly Lines: ScrollingFrame & { readonly RowTemplate: RowDefinition };
	readonly Problem: TextButton;
	readonly Whole: ScrollingFrame & { readonly TextBox: TextBox };
};
type Problem = { readonly line: number; readonly message: string; readonly color: Color3 };

/** Behind a second page on a phone's keyboard */
const symbols = ["(", ")", "[", "]", "{", "}", "=", '"', ".", ",", ":", "#", "+", "-", "*", "/", "<", ">", "~", "_"];
const checkDelay = 0.6; // seconds after the last edit
const plainMeter = Color3.fromRGB(139, 148, 158);
const lineBreaks = "[\r\n]+";

/**
 * The code editor for a touch screen. While a text box has the focus, phones draw their own over it, in their own size
 * and font, so nothing can be laid over the text being typed. The colored code is therefore only shown, and one line of
 * it at a time is edited in a box of its own. The box is at the top, where no keyboard reaches.
 */
export class TouchIDEPopup extends Control<TouchIDEPopupDefinition> {
	private readonly buffer: LineBuffer;
	private readonly rows: RowDefinition[] = [];
	private readonly newRow: () => RowDefinition;
	private readonly rowHeight: number;
	private readonly charWidth: number;
	private readonly selectedColor: Color3;

	private colored: string[] = [];
	private unknown: ReadonlySet<string> = new Set();
	private problems: readonly Problem[] = [];
	private checkToken = 0;

	/** Leading spaces of the line in the box, which shows it without them */
	private indent = "";
	/** Where the caret last was: it is gone once a button takes the focus */
	private caret = 1;
	private typing = false;
	private typedAt = 0;
	private assists = true;

	constructor(
		private readonly lengthLimit: number,
		code: string,
		callback: (data: string) => void,
	) {
		const gui = Interface.getInterface<{
			Popups: { Crossplatform: { TouchIDE: TouchIDEPopupDefinition } };
		}>().Popups.Crossplatform.TouchIDE.Clone();
		super(gui);

		this.newRow = this.asTemplate(gui.Lines.RowTemplate);
		const row = this.newRow();
		this.rowHeight = row.Size.Y.Offset;
		// measured: a character of the monospace font is 0.6 of its size wide
		this.charWidth = row.Code.TextSize * 0.6;
		this.selectedColor = row.BackgroundColor3;
		row.Destroy();

		this.buffer = new LineBuffer(this.clean(code));

		// colors and assists are read before the first draw; injection happens on being parented to the popup
		this.$onInjectAuto((playerData: PlayerDataStorage) => {
			const config = playerData.config.get();
			Theme.apply(config.visuals.ide);
			this.assists = config.interface.typingAssists;
			this.refresh();
		});
		task.defer(() => {
			if (this.isDestroyed()) return;
			this.cancelScale();
			this.drawRows();
		});

		this.initializeHeading(callback);
		this.initializeBox();
		this.initializeKeys();
		this.initializeWhole();

		const { Lines, Problem } = gui;
		this.event.subscribe(Lines.GetPropertyChangedSignal("CanvasPosition"), () => this.drawRows());
		this.event.subscribe(Lines.GetPropertyChangedSignal("AbsoluteWindowSize"), () => this.drawRows());
		this.event.subscribe(Problem.Activated, () => {
			const first = this.problems[0];
			if (first) this.open(first.line, false);
		});

		this.load();
		this.refresh();
		this.check();
	}

	private clean(code: string): string {
		return code.gsub("\r\n?", "\n")[0].gsub("\t", INDENT)[0];
	}

	/** Lays the editor out in real pixels: the interface scale makes text on a phone too small to read or tap */
	private cancelScale() {
		const uiscale = new Instance("UIScale");
		const refresh = () => {
			const [scale] = ancestry(this.gui);
			uiscale.Scale = 1 / math.max(scale, 0.001);
			this.gui.Size = UDim2.fromScale(scale, scale);
		};
		for (const above of scalesAbove(this.gui)) {
			this.event.subscribe(above.GetPropertyChangedSignal("Scale"), refresh);
		}
		refresh();
		uiscale.Parent = this.gui;

		// the Roblox menu button covers the corner
		const { UIPadding } = this.gui.Heading;
		UIPadding.PaddingLeft = new UDim(0, math.max(UIPadding.PaddingLeft.Offset, GuiService.TopbarInset.Min.X));
	}

	private initializeHeading(callback: (data: string) => void) {
		const { Undo, Redo, Cancel, Save } = this.gui.Heading;
		const travel = (go: () => void) => {
			this.commit();
			go();
			this.load();
			this.refresh();
			this.reveal();
		};
		this.parent(new ButtonControl(Undo, () => travel(() => this.buffer.undo())));
		this.parent(new ButtonControl(Redo, () => travel(() => this.buffer.redo())));
		this.parent(new ButtonControl(Cancel, () => this.hideThenDestroy()));
		this.parent(
			new ButtonControl(Save, () => {
				this.commitWhole();
				this.commit();

				const code = compressIndentation(this.buffer.getText());
				if (code.size() > this.lengthLimit) {
					LogControl.instance.addLine(`The code is over the limit of ${this.lengthLimit} bytes`, Colors.red);
					return;
				}

				callback(code);
				this.hideThenDestroy();
			}),
		);
	}

	private initializeBox() {
		const box = this.gui.Edit.TextBox;
		this.event.subscribe(box.GetPropertyChangedSignal("CursorPosition"), () => {
			if (box.CursorPosition > 0) this.caret = box.CursorPosition;
		});
		this.event.subscribe(box.GetPropertyChangedSignal("Text"), () => this.preview());
		this.event.subscribe(box.Focused, () => (this.typing = true));
		this.event.subscribe(box.FocusLost, (enter) => {
			this.typing = false;
			this.typedAt = os.clock();
			this.commit();
			if (enter) this.newLine();
		});
	}
	private newLine() {
		this.commit();
		this.buffer.newLine(this.assists);
		this.load();
		this.refresh();
		this.reveal();
		// the box cannot take the focus while it is still losing it
		task.defer(() => this.focus());
	}

	private initializeKeys() {
		const { Keys } = this.gui;
		const newSymbol = this.asTemplate(Keys.SymbolTemplate);

		const key = (button: TextButton, press: () => void) => {
			this.parent(
				new ButtonControl(button, () => {
					const typing = this.wasTyping();
					press();
					if (typing) task.defer(() => this.focus());
				}),
			);
		};
		const edit = (button: TextButton, change: () => void) =>
			key(button, () => {
				this.commit();
				change();
				this.load();
				this.refresh();
				this.reveal();
			});

		edit(Keys.Up, () => this.buffer.select(this.buffer.getSelected() - 1));
		edit(Keys.Down, () => this.buffer.select(this.buffer.getSelected() + 1));
		edit(Keys.NewLine, () => this.buffer.newLine(this.assists));
		edit(Keys.DeleteLine, () => this.buffer.removeLine());
		edit(Keys.Indent, () => this.buffer.indent());
		edit(Keys.Dedent, () => this.buffer.dedent());
		edit(Keys.Comment, () => this.buffer.toggleComment());
		edit(Keys.MoveUp, () => this.buffer.moveLine(-1));
		edit(Keys.MoveDown, () => this.buffer.moveLine(1));

		symbols.forEach((symbol, i) => {
			const button = newSymbol();
			button.Name = `Symbol${i}`;
			button.Text = symbol;
			button.LayoutOrder += i;
			button.Parent = Keys;
			key(button, () => {
				const box = this.gui.Edit.TextBox;
				const at = math.clamp(this.caret, 1, box.Text.size() + 1);
				box.Text = box.Text.sub(1, at - 1) + symbol + box.Text.sub(at);
				this.caret = at + 1;
			});
		});
	}

	/** The whole code in one plain box, to copy it or paste another over it */
	private initializeWhole() {
		const { Heading, Whole } = this.gui;
		this.parent(
			new ButtonControl(Heading.Whole, () => {
				if (Whole.Visible) {
					this.commitWhole();
					return;
				}

				this.commit();
				Whole.TextBox.Text = this.buffer.getText();
				Whole.Visible = true;
				Heading.Whole.Text = "LINES";
			}),
		);
	}
	private commitWhole() {
		const { Heading, Whole } = this.gui;
		if (!Whole.Visible) return;

		Whole.Visible = false;
		Heading.Whole.Text = "ALL TEXT";
		if (!this.buffer.setText(this.clean(Whole.TextBox.Text))) return;

		this.load();
		this.refresh();
	}

	/** Selects a line and puts it in the box. `typing` also opens the keyboard */
	private open(index: number, typing: boolean) {
		this.commit();
		this.buffer.select(index);
		this.load();
		this.drawRows();
		this.reveal();
		if (typing) this.focus();
	}
	/** Whether the keyboard was open when a button was tapped, which closes it */
	private wasTyping(): boolean {
		return this.typing || os.clock() - this.typedAt < 0.7;
	}
	private focus() {
		if (this.isDestroyed()) return;

		const box = this.gui.Edit.TextBox;
		const caret = math.clamp(this.caret, 1, box.Text.size() + 1);
		box.CaptureFocus();
		box.CursorPosition = caret;
	}

	/** Puts the selected line in the box */
	private load() {
		const index = this.buffer.getSelected();
		const line = this.buffer.getLines()[index];
		this.indent = leadingWhitespace(line);

		const { TextBox, LineNumber } = this.gui.Edit;
		LineNumber.Text = `${index + 1}`;
		TextBox.Text = line.sub(this.indent.size() + 1);
		this.caret = TextBox.Text.size() + 1;
		if (this.typing) TextBox.CursorPosition = this.caret;
	}
	private boxLine(): string {
		return this.indent + this.clean(this.gui.Edit.TextBox.Text);
	}
	/** Puts the box back in the code */
	private commit() {
		if (!this.buffer.setLine(this.boxLine())) return;

		if (this.assists) this.buffer.dedentCloser();
		// the caret stays where it is unless the line became another
		if (this.buffer.getLines()[this.buffer.getSelected()] !== this.boxLine()) this.load();
		this.refresh();
	}
	/** Shows what is being typed on its row, colored on its own until it is committed */
	private preview() {
		const index = this.buffer.getSelected();
		const line = this.boxLine().gsub(lineBreaks, " ")[0];
		if (line === this.buffer.getLines()[index]) return;

		this.colored[index] = colorLines(line, this.unknown)[0];
		this.drawRows();
	}

	/** After the code changed */
	private refresh() {
		const lines = this.buffer.getLines();
		this.colored = colorLines(this.buffer.getText(), this.unknown);

		let longest = 0;
		for (const line of lines) longest = math.max(longest, line.size());
		// room under the last line, so that it can be scrolled up from behind the keyboard
		const below = this.rowHeight * 8;
		this.gui.Lines.CanvasSize = UDim2.fromOffset(
			80 + longest * this.charWidth,
			lines.size() * this.rowHeight + below,
		);

		const { Undo, Redo } = this.gui.Heading;
		Undo.TextTransparency = this.buffer.canUndo() ? 0 : 0.6;
		Redo.TextTransparency = this.buffer.canRedo() ? 0 : 0.6;
		this.drawRows();
		this.scheduleCheck();
	}

	/** Draws the rows in view, and only those: a label for every line of a long script is slow on a phone */
	private drawRows() {
		const { Lines } = this.gui;
		const first = math.max(math.floor(Lines.CanvasPosition.Y / this.rowHeight), 0);
		const count = math.ceil(Lines.AbsoluteWindowSize.Y / this.rowHeight) + 1;
		const selected = this.buffer.getSelected();

		for (let i = this.rows.size(); i < count; i++) {
			const row = this.newRow();
			row.Parent = Lines;
			this.rows.push(row);
			this.event.subscribe(row.Activated, () => {
				const index = row.GetAttribute("line") as number;
				// the first tap picks the line, so that reading does not open the keyboard; the next one types in it
				this.open(index, this.wasTyping() || index === this.buffer.getSelected());
			});
		}
		for (let i = 0; i < this.rows.size(); i++) {
			const row = this.rows[i];
			const index = first + i;
			row.Visible = i < count && index < this.buffer.getLines().size();
			if (!row.Visible) continue;

			row.SetAttribute("line", index);
			row.Position = UDim2.fromOffset(0, index * this.rowHeight);
			row.LineNumber.Text = `${index + 1}`;

			const problem = this.problems.find((p) => p.line === index);
			const message = problem
				? `<font color="#${problem.color.ToHex()}">    ${Strings.sanitizeRichText(problem.message)}</font>`
				: "";
			row.Code.Text = (this.colored[index] ?? "") + message;
			row.BackgroundTransparency = index === selected ? 0.75 : problem ? 0.85 : 1;
			row.BackgroundColor3 = index === selected || !problem ? this.selectedColor : problem.color;
		}
	}
	/** Scrolls the selected line in view, near the box it is edited in */
	private reveal() {
		const { Lines } = this.gui;
		const y = this.buffer.getSelected() * this.rowHeight;
		const top = Lines.CanvasPosition.Y;
		// the keyboard may cover all but the first rows
		if (y >= top && y <= top + this.rowHeight * 2) return;

		Lines.CanvasPosition = new Vector2(0, math.max(y - this.rowHeight, 0));
	}

	private scheduleCheck() {
		const token = ++this.checkToken;
		task.delay(checkDelay, () => {
			if (this.isDestroyed() || token !== this.checkToken) return;
			this.check();
		});
	}
	private check() {
		const code = this.buffer.getText();
		const size = compressIndentation(code).size();

		const problems: Problem[] = [];
		const failure = checkLuaSyntax(code);
		if (failure !== undefined) {
			const [line, message] = string.match(failure, "^Line (%d+): (.*)$");
			const number = tonumber(line);
			problems.push({
				line: (number ?? 1) - 1,
				message: number !== undefined ? tostring(message) : failure,
				color: Colors.red,
			});
		}
		const unknown = findUnidentifiedTokens(code);
		for (const { line, name } of unknown) {
			if (problems.any((p) => p.line === line - 1)) continue;
			problems.push({ line: line - 1, message: `Unknown global '${name}'`, color: Colors.orange });
		}
		this.problems = problems;
		this.unknown = new Set(unknown.map((u) => u.name));
		this.colored = colorLines(code, this.unknown);

		const over = size > this.lengthLimit;
		const { SizeLabel, Save } = this.gui.Heading;
		SizeLabel.Text = `${size}/${this.lengthLimit}`;
		SizeLabel.TextColor3 = over ? Colors.red : plainMeter;
		Save.TextTransparency = over ? 0.6 : 0;

		const { Problem } = this.gui;
		const first = problems[0];
		Problem.Visible = first !== undefined;
		if (first) {
			const more = problems.size() > 1 ? ` (+${problems.size() - 1} more)` : "";
			Problem.Text = `Line ${first.line + 1}: ${first.message}${more}`;
		}
		this.preview();
		this.drawRows();
	}
}

/** The code editor that suits how the player is playing right now */
export const createCodePopup = (lengthLimit: number, code: string, callback: (data: string) => void): Control =>
	InputController.inputType.get() === "Touch"
		? new TouchIDEPopup(lengthLimit, code, callback)
		: new IDEPopup(lengthLimit, code, callback);
