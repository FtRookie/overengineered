// Syntax highlighting for a TextBox: the box's text is dimmed and per-line RichText labels are
// overlaid with the colored code. Ported from the vendored 'boatbomber' Highlighter.
import { Lexer } from "client/gui/popup/ide/highlighter/Lexer";
import { Theme } from "client/gui/popup/ide/highlighter/Theme";
import { Utility } from "client/gui/popup/ide/highlighter/Utility";
import { Strings } from "engine/shared/fixes/String.propmacro";

interface ObjectData {
	text: string;
	labels: TextLabel[]; // [lineNumber - 1]
	lines: string[]; // [lineNumber - 1]
	unknownTokens: ReadonlySet<string>; // identifiers not defined anywhere in the file — flagged red
	diagnostics: ReadonlyMap<number, LineDiagnostic>; // by line number
}

/** A problem shown on its line: the line marked in its color, and the message after the code */
export type LineDiagnostic = { readonly message: string; readonly color: Color3 };

function withDiagnostic(data: ObjectData, lineNumber: number, code: string): string {
	const diagnostic = data.diagnostics.get(lineNumber);
	if (!diagnostic) return code;

	const color = diagnostic.color.ToHex();
	const message = Strings.sanitizeRichText(diagnostic.message);
	return `<mark color="#${color}" transparency="0.85">${code}<font color="#${color}">    ${message}</font></mark>`;
}

const textObjectData = new Map<TextBox, ObjectData>();
const cleanups = new Map<TextBox, () => void>();

function getLabelingInfo(textObject: TextBox) {
	const data = textObjectData.get(textObject);
	if (data === undefined) return undefined;

	const src = Utility.convertTabsToSpaces(Utility.removeControlChars(textObject.Text));
	const numLines = src.split("\n").size();

	// measured: TextBounds is current in the same step as a Text write and counts empty lines
	const textHeight = textObject.TextBounds.Y / numLines;
	const innerAbsoluteSize = Utility.getInnerAbsoluteSize(textObject);
	// not laid out yet; the TextBounds and AbsoluteSize signals align the labels once it is
	if (textHeight !== textHeight || innerAbsoluteSize.Y <= 0) return undefined;

	return {
		data,
		textHeight,
		innerAbsoluteSize,
		textColor: Theme.colors.iden!,
		textFont: textObject.FontFace,
		textSize: textObject.TextSize,
		// height by scale like Position: an offset is multiplied by the UIScale above, and a label taller than its
		// line reaches past the text and grows the AutomaticSize box it is positioned against.
		// no width: one by scale widens the box when the box has a UIScale of its own (measured), and the text is
		// drawn past the label's edge
		labelSize: UDim2.fromScale(0, textHeight / innerAbsoluteSize.Y),
	};
}

function alignLabels(textObject: TextBox) {
	const info = getLabelingInfo(textObject);
	if (info === undefined) return;

	for (let lineNumber = 1; lineNumber <= info.data.labels.size(); lineNumber++) {
		const lineLabel = info.data.labels[lineNumber - 1];
		lineLabel.TextColor3 = info.textColor;
		lineLabel.FontFace = info.textFont;
		lineLabel.TextSize = info.textSize;
		lineLabel.Size = info.labelSize;
		lineLabel.Position = UDim2.fromScale(0, (info.textHeight * (lineNumber - 1)) / info.innerAbsoluteSize.Y);
	}
}

// a label kept past the last line holds its place, and stretches the AutomaticSize box the labels are positioned against
function trimLabels(labels: TextLabel[], count: number) {
	while (labels.size() > count) labels.pop()!.Destroy();
}

function populateLabels(textObject: TextBox) {
	const src = Utility.convertTabsToSpaces(Utility.removeControlChars(textObject.Text));

	const data = textObjectData.get(textObject);
	if (data === undefined || data.text === src) return;
	// a TextBox refuses Text over 200000 characters
	if (src.size() > 200000) return;

	textObject.Text = src;

	const lineLabels = data.labels;
	const previousLines = data.lines;
	const lines = src.split("\n");

	data.lines = lines;
	data.text = src;

	// shortcut empty textObjects
	if (src === "") {
		trimLabels(lineLabels, 0);
		return;
	}

	const idenColor = Theme.colors.iden!;
	const unknownColor = Theme.colors.unknown ?? idenColor;
	const unknownTokens = data.unknownTokens;
	const labelingInfo = getLabelingInfo(textObject);

	const richTextBuffer: string[] = [];
	let lineNumber = 1;
	for (const [token, content] of Lexer.scan(src)) {
		let color: Color3;
		if (token === "iden") {
			// bare identifiers render plain unless the last syntax check flagged this exact name
			color = unknownTokens.has(content.gsub("%s", "")[0]) ? unknownColor : idenColor;
		} else {
			color = Theme.colors[token] ?? idenColor;
		}

		const tokenLines = Strings.sanitizeRichText(content).split("\n");

		for (let l = 0; l < tokenLines.size(); l++) {
			const tokenLine = tokenLines[l];

			// find the line label
			let lineLabel = lineLabels[lineNumber - 1];
			if (lineLabel === undefined) {
				const newLabel = new Instance("TextLabel");
				newLabel.Name = `Line_${lineNumber}`;
				newLabel.AutoLocalize = false;
				newLabel.RichText = true;
				newLabel.BackgroundTransparency = 1;
				newLabel.Text = "";
				newLabel.TextXAlignment = Enum.TextXAlignment.Left;
				newLabel.TextYAlignment = Enum.TextYAlignment.Top;
				newLabel.TextColor3 = idenColor;
				newLabel.FontFace = textObject.FontFace;
				newLabel.TextSize = textObject.TextSize;
				if (labelingInfo !== undefined) {
					newLabel.Size = labelingInfo.labelSize;
					newLabel.Position = UDim2.fromScale(
						0,
						(labelingInfo.textHeight * (lineNumber - 1)) / labelingInfo.innerAbsoluteSize.Y,
					);
				}

				newLabel.Parent = textObject.FindFirstChild("SyntaxHighlights");
				lineLabels[lineNumber - 1] = newLabel;
				lineLabel = newLabel;
			}

			// multiline token: flush the current line and move to the next
			if (l > 0) {
				if (lines[lineNumber - 1] !== previousLines[lineNumber - 1]) {
					lineLabels[lineNumber - 1].Text = withDiagnostic(data, lineNumber, richTextBuffer.join(""));
				}
				lineNumber += 1;
				table.clear(richTextBuffer);
			}

			// if changed, add the token to the line
			if (lines[lineNumber - 1] !== previousLines[lineNumber - 1]) {
				// only add RichText tags when the color is non-default and the characters are non-whitespace
				const [visible] = string.find(tokenLine, "[%S%C]");
				if (color !== idenColor && visible !== undefined) {
					richTextBuffer.push(Theme.getColoredRichText(color, tokenLine));
				} else {
					richTextBuffer.push(tokenLine);
				}
			}
		}
	}

	// set the final line
	if (richTextBuffer.size() > 0 && lineLabels[lineNumber - 1] !== undefined) {
		lineLabels[lineNumber - 1].Text = withDiagnostic(data, lineNumber, richTextBuffer.join(""));
	}

	trimLabels(lineLabels, lineNumber);
}

/**
 * Highlights a given TextBox and keeps it updated on text/layout changes.
 * Returns a cleanup function; also cleans itself up when the TextBox is unparented.
 */
export namespace Highlighter {
	/** Set the identifiers to flag red and re-colour only the affected lines. No-op if the box isn't highlighted. */
	export function setUnknownTokens(textObject: TextBox, tokens: ReadonlySet<string>): void {
		const data = textObjectData.get(textObject);
		if (data === undefined) return;

		const changed = new Set<string>();
		for (const name of tokens) {
			if (!data.unknownTokens.has(name)) changed.add(name);
		}
		for (const name of data.unknownTokens) {
			if (!tokens.has(name)) changed.add(name);
		}
		data.unknownTokens = tokens;
		if (changed.size() === 0) return;

		// invalidate only the cached lines mentioning a flipped name (substring may over-include, harmless)
		for (let i = 0; i < data.lines.size(); i++) {
			for (const name of changed) {
				if (data.lines[i].contains(name)) {
					data.lines[i] = "\0";
					break;
				}
			}
		}
		data.text = "\0"; // differ from the current text so populateLabels doesn't early-return
		populateLabels(textObject);
	}

	/** Shows each problem on its line, by line number of the box's text, and re-renders only the lines whose problem changed */
	export function setDiagnostics(textObject: TextBox, diagnostics: ReadonlyMap<number, LineDiagnostic>): void {
		const data = textObjectData.get(textObject);
		if (data === undefined) return;

		const previous = data.diagnostics;
		data.diagnostics = diagnostics;

		const same = (a?: LineDiagnostic, b?: LineDiagnostic) => a?.message === b?.message && a?.color === b?.color;
		let changed = false;
		for (const lines of [previous, diagnostics]) {
			for (const [lineNumber] of lines) {
				if (same(previous.get(lineNumber), diagnostics.get(lineNumber))) continue;
				if (lineNumber > data.lines.size()) continue;

				data.lines[lineNumber - 1] = "\0";
				changed = true;
			}
		}
		if (!changed) return;

		data.text = "\0";
		populateLabels(textObject);
	}

	export function highlight(textObject: TextBox): () => void {
		const existing = cleanups.get(textObject);
		if (existing !== undefined) {
			populateLabels(textObject);
			alignLabels(textObject);
			return existing;
		}

		const src = Utility.convertTabsToSpaces(Utility.removeControlChars(textObject.Text));

		// ensure valid object properties
		textObject.RichText = false;
		textObject.Text = src;
		textObject.TextXAlignment = Enum.TextXAlignment.Left;
		textObject.TextYAlignment = Enum.TextYAlignment.Top;
		textObject.BackgroundColor3 = Theme.colors.background!;
		textObject.TextColor3 = Theme.colors.iden!;
		textObject.TextTransparency = 0.5;

		let lineFolder = textObject.FindFirstChild("SyntaxHighlights");
		if (lineFolder === undefined) {
			const newFolder = new Instance("Folder");
			newFolder.Name = "SyntaxHighlights";
			newFolder.Parent = textObject;
			lineFolder = newFolder;
		}

		textObjectData.set(textObject, {
			text: "",
			labels: [],
			lines: [],
			unknownTokens: new Set(),
			diagnostics: new Map(),
		});

		const connections: RBXScriptConnection[] = [];
		const cleanup = () => {
			lineFolder.Destroy();
			textObjectData.delete(textObject);
			cleanups.delete(textObject);

			for (const connection of connections) {
				connection.Disconnect();
			}
			connections.clear();
		};
		cleanups.set(textObject, cleanup);

		connections.push(
			textObject.AncestryChanged.Connect(() => {
				if (textObject.Parent) return;
				cleanup();
			}),
		);
		connections.push(textObject.GetPropertyChangedSignal("Text").Connect(() => populateLabels(textObject)));
		connections.push(textObject.GetPropertyChangedSignal("TextBounds").Connect(() => alignLabels(textObject)));
		connections.push(textObject.GetPropertyChangedSignal("AbsoluteSize").Connect(() => alignLabels(textObject)));
		connections.push(textObject.GetPropertyChangedSignal("FontFace").Connect(() => alignLabels(textObject)));
		connections.push(textObject.GetPropertyChangedSignal("TextSize").Connect(() => alignLabels(textObject)));

		populateLabels(textObject);
		alignLabels(textObject);

		return cleanup;
	}
}
