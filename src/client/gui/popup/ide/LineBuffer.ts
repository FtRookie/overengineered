import {
	codePart,
	endBlockCloser,
	INDENT,
	INDENT_LEN,
	isCloserLine,
	leadingWhitespace,
	opensBlock,
	unclosedBlocks,
} from "client/gui/popup/ide/LuaSource";

type Snapshot = { readonly lines: readonly string[]; readonly selected: number };

const maxUndo = 100;

/** Code edited one line at a time: the lines, the one being edited and the edits to undo. Lines count from 0 */
export class LineBuffer {
	private lines: string[];
	private index = 0;
	private readonly undos: Snapshot[] = [];
	private readonly redos: Snapshot[] = [];

	constructor(code: string) {
		this.lines = code.split("\n");
	}

	getText(): string {
		return this.lines.join("\n");
	}
	getLines(): readonly string[] {
		return this.lines;
	}
	getSelected(): number {
		return this.index;
	}
	canUndo(): boolean {
		return this.undos.size() > 0;
	}
	canRedo(): boolean {
		return this.redos.size() > 0;
	}

	select(index: number) {
		this.index = math.clamp(index, 0, this.lines.size() - 1);
	}

	/** Several lines may be pasted into one: the last of them is then selected */
	setLine(text: string): boolean {
		if (text === this.lines[this.index]) return false;

		this.remember();
		const added = text.split("\n");
		this.splice(this.index, 1, added);
		this.select(this.index + added.size() - 1);
		return true;
	}
	setText(text: string): boolean {
		if (text === this.getText()) return false;

		this.remember();
		this.lines = text.split("\n");
		this.select(this.index);
		return true;
	}

	/** Adds a line under the selected one and selects it. `assist` indents it, and closes a block just opened */
	newLine(assist: boolean) {
		this.remember();
		const line = this.lines[this.index];
		const code = codePart(line);
		const base = assist ? leadingWhitespace(line) : "";
		const added = [assist && opensBlock(code) ? base + INDENT : base];

		const closer = assist ? endBlockCloser(code) : undefined;
		if (closer !== undefined && unclosedBlocks(this.getText()) > 0) added.push(base + closer);

		this.splice(this.index + 1, 0, added);
		this.index++;
	}
	/** The last line left is emptied instead */
	removeLine() {
		if (this.lines.size() === 1) {
			this.setLine("");
			return;
		}

		this.remember();
		this.splice(this.index, 1, []);
		this.select(this.index);
	}
	moveLine(by: -1 | 1) {
		const to = this.index + by;
		if (to < 0 || to >= this.lines.size()) return;

		this.remember();
		const line = this.lines[this.index];
		this.lines[this.index] = this.lines[to];
		this.lines[to] = line;
		this.index = to;
	}

	indent() {
		this.setLine(INDENT + this.lines[this.index]);
	}
	dedent() {
		const line = this.lines[this.index];
		this.setLine(line.sub(math.min(INDENT_LEN, leadingWhitespace(line).size()) + 1));
	}
	/** A line that only closes a block belongs one level out from the line above, unless that opens the block */
	dedentCloser() {
		const line = this.lines[this.index];
		if (this.index === 0 || !isCloserLine(codePart(line))) return;

		const above = this.lines[this.index - 1];
		const level = leadingWhitespace(above).size() - (opensBlock(codePart(above)) ? 0 : INDENT_LEN);
		if (leadingWhitespace(line).size() <= math.max(level, 0)) return;

		this.lines[this.index] = string.rep(" ", math.max(level, 0)) + line.sub(leadingWhitespace(line).size() + 1);
	}
	toggleComment() {
		const line = this.lines[this.index];
		const lead = leadingWhitespace(line);
		const rest = line.sub(lead.size() + 1);
		if (!rest.startsWith("--")) this.setLine(`${lead}-- ${rest}`);
		else this.setLine(lead + rest.sub(rest.startsWith("-- ") ? 4 : 3));
	}

	undo() {
		this.travel(this.undos, this.redos);
	}
	redo() {
		this.travel(this.redos, this.undos);
	}

	private travel(from: Snapshot[], to: Snapshot[]) {
		const snapshot = from.pop();
		if (!snapshot) return;

		to.push({ lines: this.lines, selected: this.index });
		this.lines = [...snapshot.lines];
		this.select(snapshot.selected);
	}
	private remember() {
		this.redos.clear();
		this.undos.push({ lines: [...this.lines], selected: this.index });
		if (this.undos.size() > maxUndo) this.undos.remove(0);
	}
	private splice(at: number, removed: number, added: readonly string[]) {
		const result: string[] = [];
		for (let i = 0; i < at; i++) result.push(this.lines[i]);
		for (const line of added) result.push(line);
		for (let i = at + removed; i < this.lines.size(); i++) result.push(this.lines[i]);
		this.lines = result;
	}
}
