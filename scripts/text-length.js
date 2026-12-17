/* eslint-disable roblox-ts/no-regex */
/* eslint-disable no-undef */
// Fails on a player-facing text of 75 characters or more: update log lines (the commented-out, held-back entries too),
// and every `description`, `tooltip`, `displayName`, `setDescription()` and `setTooltipText()` in src/.
// Help pages and tutorial steps are paragraphs and are not checked.
//
// tests/text-length.json lists the long texts that were there when the limit was set. A listed text passes until it is
// edited; `--prune` drops the ones no longer in src/. Nothing adds to the list.
//
// Rich text tags are not counted. A template's ${…} counts as nothing, so its length is a minimum.
//
// Exit codes: 0 clean, 1 hits in src/, 2 self-test failed.

const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");
const BASELINE = path.join(ROOT, "tests/text-length.json");
const LOGS = "src/client/UpdateLogs.ts";
const LIMIT = 75;

const PROPERTIES = new Set(["description", "tooltip", "displayName"]);
const METHODS = new Set(["setDescription", "setTooltipText"]);
const SKIPPED = /^src\/(engine\/transformer|client\/test)\/|\.d\.ts$|\.generated\.ts$|\.test\.tsx?$/;

const BOLD = "\x1b[1m";
const RED = "\x1b[31m";
const GREEN = "\x1b[32m";
const RESET = "\x1b[0m";

const lengthOf = (text) => [...text.replace(/<\/?[a-z][^>]*>/gi, "").replace(/&(lt|gt|amp|quot|apos);/g, "_")].length;

// every text the expression can come out as
function textsOf(node, constants) {
	if (ts.isStringLiteralLike(node)) return [node.text];
	if (ts.isTemplateExpression(node)) return [node.head.text + node.templateSpans.map((s) => s.literal.text).join("")];
	if (ts.isIdentifier(node) && constants.has(node.text)) return textsOf(constants.get(node.text), new Map());
	if (ts.isConditionalExpression(node)) {
		return [...textsOf(node.whenTrue, constants), ...textsOf(node.whenFalse, constants)];
	}
	if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
		const rights = textsOf(node.right, constants);
		return textsOf(node.left, constants).flatMap((left) => rights.map((right) => left + right));
	}
	if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
		return textsOf(node.expression, constants);
	}
	return [];
}

function scanCode(file, source) {
	const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
	const constants = new Map();
	for (const statement of sf.statements) {
		if (!ts.isVariableStatement(statement)) continue;
		for (const { name, initializer } of statement.declarationList.declarations) {
			if (ts.isIdentifier(name) && initializer) constants.set(name.text, initializer);
		}
	}

	const found = [];
	const add = (node) => {
		const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
		for (const text of textsOf(node, constants)) found.push({ file, line, text });
	};
	const visit = (node) => {
		if (ts.isPropertyAssignment(node) && PROPERTIES.has(node.name.text)) add(node.initializer);
		if (
			ts.isCallExpression(node) &&
			ts.isPropertyAccessExpression(node.expression) &&
			METHODS.has(node.expression.name.text) &&
			node.arguments.length > 0
		) {
			add(node.arguments[0]);
		}
		ts.forEachChild(node, visit);
	};
	visit(sf);
	return found;
}

function scanLogs(file, source) {
	return source.split(/\r?\n/).flatMap((raw, i) => {
		const text = raw.match(/^\s*(?:\/\/\s*)?- (.*)$/)?.[1];
		return text === undefined ? [] : [{ file, line: i + 1, text: text.trimEnd() }];
	});
}

const tooLong = ({ text }) => lengthOf(text) >= LIMIT;

function selfTest() {
	const fits = "a".repeat(LIMIT - 1);
	const long = "a".repeat(LIMIT);
	const code = [
		[`x = { description: "${fits}" }`, 0],
		[`x = { description: "${long}" }`, 1],
		[`x = { tooltip: "${fits}" + "a" }`, 1],
		[`x = { displayName: y ? "a" : "${long}" }`, 1],
		[`x = { tooltip: \`${fits}\${y}a\` }`, 1],
		[`x = { description: "<b>${fits}</b>" }`, 0],
		[`const TEXT = "${long}"; x = { tooltip: TEXT }`, 1],
		[`row.setDescription("${long}")`, 1],
		[`article.addBody("${long}")`, 0],
	];
	const logs = [
		[`\t\t\t- ${fits}`, 0],
		[`\t\t\t- ${long}`, 1],
		[`\t// \t\t- ${long}`, 1],
		[`\t// ${long}`, 0],
	];

	const failures = [];
	for (const [cases, scan] of [
		[code, scanCode],
		[logs, scanLogs],
	]) {
		for (const [source, expected] of cases) {
			const hits = scan("fixture.ts", source).filter(tooLong).length;
			if (hits !== expected) failures.push(`${hits} hits, expected ${expected}: ${source}`);
		}
	}
	return failures;
}

function main() {
	console.log(`${BOLD}── text length ${"─".repeat(48)}${RESET}`);

	const failures = selfTest();
	if (failures.length > 0) {
		for (const failure of failures) console.log(`${RED}self-test failed: ${failure}${RESET}`);
		process.exit(2);
	}

	const files = fs
		.readdirSync(path.join(ROOT, "src"), { recursive: true })
		.map((file) => `src/${file.replaceAll("\\", "/")}`)
		.filter((file) => /\.tsx?$/.test(file) && !SKIPPED.test(file))
		.sort();

	const texts = files.flatMap((file) => {
		const source = fs.readFileSync(path.join(ROOT, file), "utf8");
		return file === LOGS ? scanLogs(file, source) : scanCode(file, source);
	});
	const long = texts.filter(tooLong);

	const listed = new Set(JSON.parse(fs.readFileSync(BASELINE, "utf8")));
	const present = new Set(long.map(({ text }) => text));
	const gone = [...listed].filter((text) => !present.has(text));
	if (process.argv.includes("--prune")) {
		const kept = [...listed].filter((text) => present.has(text));
		fs.writeFileSync(BASELINE, JSON.stringify(kept, undefined, "\t") + "\n");
		console.log(`dropped ${gone.length} listed texts, ${kept.length} left`);
		return;
	}

	const hits = long.filter(({ text }) => !listed.has(text));
	for (const { file, line, text } of hits) {
		console.log(`${RED}${file}:${line} ${lengthOf(text)} characters, must be under ${LIMIT}: ${text}${RESET}`);
	}

	if (gone.length > 0) {
		console.log(`${gone.length} listed texts are gone from src/: node ./scripts/text-length.js --prune`);
	}
	if (hits.length > 0) {
		console.log(`${RED}${hits.length} too long${RESET}`);
		process.exit(1);
	}
	console.log(
		`${GREEN}${BOLD}OK${RESET}${GREEN} text length: ${texts.length} texts, none new at ${LIMIT} characters or more (${listed.size} older ones listed)${RESET}`,
	);
}

main();
