// What the running watcher has compiled, shared by wait-for-out.js and compile-check.js.
//
// scripts/watch-all.js tees the dev terminal into .dev.log as "<iso timestamp> [label] text". rbxtsc -w opens a
// cycle with "File change detected" and closes it with "Found N errors", and a closed cycle is a full rbxtsc
// compile of the tree: the same diagnostics compile-check.js would get, already paid for.
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..", "..", "..");
const src = path.join(root, "src");
const devLog = path.join(root, ".dev.log");

// the transformer compiles separately into its own out/, and declarations emit nothing; genvalidators rewrites
// BlockModelValidators.generated.ts on every watch start, and rbxtsc leaves its .luau alone when nothing changed
const skipped = [path.join(src, "engine", "transformer")];

function sources(dir = src, into = []) {
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (skipped.some((prefix) => full.startsWith(prefix))) continue;
		if (entry.isDirectory()) sources(full, into);
		else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts") && !entry.name.endsWith(".generated.ts"))
			into.push(full);
	}
	return into;
}

const cycleStarts = /file change detected|starting compilation|starting incremental compilation/i;
const cycleCloses = /found (\d+) errors?/i;

/**
 * The error count of the last compile cycle, if it started at or after `sinceMs` and has closed; undefined while
 * none has, or without a log
 */
function closedCycleSince(sinceMs) {
	if (!fs.existsSync(devLog) || fs.statSync(devLog).mtimeMs < sinceMs) return undefined;

	let startedAt;
	let errors;
	for (const line of fs.readFileSync(devLog, "utf8").split(/\r?\n/)) {
		if (!line.includes("[compile]")) continue;
		if (cycleStarts.test(line)) {
			startedAt = Date.parse(line.slice(0, line.indexOf(" ")));
			errors = undefined;
			continue;
		}
		const closing = cycleCloses.exec(line);
		if (closing) errors = Number(closing[1]);
	}
	if (startedAt === undefined || startedAt < sinceMs || errors === undefined) return undefined;
	return errors;
}

module.exports = { root, src, sources, closedCycleSince };
