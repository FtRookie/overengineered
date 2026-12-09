// PreToolUse hook on Bash: refuses any sed that edits in place. GNU sed -i writes a temporary file beside the
// target and renames it over; the rbxtsc watcher sees the temporary file appear and crashes when it is gone.
// GNU getopt permutes arguments, so an option anywhere after `sed` counts, and short options stack (-ni, -Ei, -i.bak).

const SEPARATORS = new Set([";", "|", "||", "&", "&&", "(", ")", "\n", "`", "$("]);

function tokenize(text) {
	const tokens = [];
	let current = "";
	let has = false;
	const push = () => {
		if (has) tokens.push(current);
		current = "";
		has = false;
	};
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (c === "'") {
			const end = text.indexOf("'", i + 1);
			current += text.slice(i + 1, end === -1 ? text.length : end);
			has = true;
			i = end === -1 ? text.length : end;
		} else if (c === '"') {
			let j = i + 1;
			for (; j < text.length && text[j] !== '"'; j++) {
				if (text[j] === "\\" && j + 1 < text.length) j++;
				current += text[j];
			}
			has = true;
			i = j;
		} else if (c === "\\" && i + 1 < text.length) {
			if (text[i + 1] !== "\n") {
				current += text[i + 1];
				has = true;
			}
			i++;
		} else if (c === " " || c === "\t" || c === "\r") {
			push();
		} else if (c === "$" && text[i + 1] === "(") {
			push();
			tokens.push("$(");
			i++;
		} else if (";|&()\n`".includes(c)) {
			push();
			const two = text.slice(i, i + 2);
			if (two === "&&" || two === "||") {
				tokens.push(two);
				i++;
			} else tokens.push(c);
		} else {
			current += c;
			has = true;
		}
	}
	push();
	return tokens;
}

function isSed(token) {
	const base = token.split(/[\\/]/).pop().toLowerCase();
	return base === "sed" || base === "sed.exe" || base === "gsed";
}

function inPlaceOption(token) {
	if (token.startsWith("--")) {
		const name = token.slice(2).split("=")[0];
		// --i is already an unambiguous abbreviation of --in-place
		return name.length > 0 && "in-place".startsWith(name) ? token : undefined;
	}
	return undefined;
}

// returns the offending option, or undefined; `depth` bounds the re-scan of quoted command strings (bash -c "...")
function findInPlace(command, depth = 0) {
	const tokens = tokenize(command);
	for (let i = 0; i < tokens.length; i++) {
		if (depth < 3 && /\s/.test(tokens[i])) {
			const nested = findInPlace(tokens[i], depth + 1);
			if (nested) return nested;
		}
		if (!isSed(tokens[i])) continue;

		let skipNext = false;
		for (let j = i + 1; j < tokens.length && !SEPARATORS.has(tokens[j]); j++) {
			const t = tokens[j];
			if (skipNext) {
				skipNext = false;
				continue;
			}
			if (t === "--") break;
			const long = inPlaceOption(t);
			if (long) return long;
			if (t.startsWith("--")) {
				if (/^--(expression|file|line-length)$/.test(t)) skipNext = true;
				continue;
			}
			if (!t.startsWith("-") || t.length < 2) continue;
			for (let k = 1; k < t.length; k++) {
				const flag = t[k];
				if (flag === "i" || flag === "I") return t;
				if (flag === "e" || flag === "f" || flag === "l") {
					if (k === t.length - 1) skipNext = true;
					break;
				}
			}
		}
	}
	return undefined;
}

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (input += chunk));
process.stdin.on("end", () => {
	let command;
	try {
		command = JSON.parse(input).tool_input?.command;
	} catch {
		return;
	}
	if (typeof command !== "string") return;

	const option = findInPlace(command);
	if (!option) return;
	process.stdout.write(
		JSON.stringify({
			hookSpecificOutput: {
				hookEventName: "PreToolUse",
				permissionDecision: "deny",
				permissionDecisionReason:
					`sed ${option} edits in place: it writes a temporary file beside the target and renames it over, ` +
					"which crashes the rbxtsc watcher. Use the Edit tool for file changes; sed is fine for reading (sed -n) and in pipes.",
			},
		}),
	);
});
