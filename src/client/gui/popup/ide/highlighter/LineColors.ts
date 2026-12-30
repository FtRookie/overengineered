import { Lexer } from "client/gui/popup/ide/highlighter/Lexer";
import { Theme } from "client/gui/popup/ide/highlighter/Theme";
import { Strings } from "engine/shared/fixes/String.propmacro";

/** The code as rich text, a string for each line. One line alone may be given: it is then colored on its own */
export function colorLines(source: string, unknownTokens: ReadonlySet<string>): string[] {
	const plain = Theme.colors.iden!;
	const result: string[] = [];
	let line = "";

	for (const [token, content] of Lexer.scan(source)) {
		const unknown = token === "iden" && unknownTokens.has(content.gsub("%s", "")[0]);
		const color = Theme.colors[unknown ? "unknown" : token] ?? plain;

		const parts = Strings.sanitizeRichText(content).split("\n");
		for (let i = 0; i < parts.size(); i++) {
			if (i > 0) {
				result.push(line);
				line = "";
			}

			const part = parts[i];
			line += color === plain || part.trim() === "" ? part : Theme.getColoredRichText(color, part);
		}
	}
	result.push(line);
	return result;
}
