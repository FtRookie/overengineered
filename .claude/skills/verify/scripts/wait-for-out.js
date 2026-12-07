#!/usr/bin/env node
// Waits until out/ reflects src/: every compiled module at least as new as its source.
//
// While `npm run dev` runs, rbxtsc -w owns out/ and a second compiler must not be started against it. So
// after an edit the only honest move is to wait for the watcher, and this is how long to wait: it returns
// when every source file has a fresher .luau twin, and on timeout names the ones that never got one.
//
// rbxtsc leaves a .luau untouched when an edit changes nothing it emits (types, comments), so such a source stays
// newer than its twin. The watcher's log settles those: a cycle that started after the newest stale edit and
// closed with no errors covers it, and one that closed with errors fails at once instead of at the timeout.
//
// A file that stays stale while everything else refreshes is the watcher refusing it — a compile error in
// the dev terminal you cannot see. Reserved Luau identifiers are the usual cause.
//
//   node wait-for-out.js [--timeout 30]
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { root, src, sources, closedCycleSince } = require("./dev-log");

const out = path.join(root, "out");
// it returns the moment the watcher's cycle closes, so the limit only bounds a watcher that never answers
const timeoutSeconds = Number(process.argv[process.argv.indexOf("--timeout") + 1]) || 30;

function stale() {
	const behind = [];
	for (const file of sources()) {
		const twin = path.join(out, path.relative(src, file)).replace(/\.ts$/, ".luau");
		const sourceTime = fs.statSync(file).mtimeMs;
		const outTime = fs.existsSync(twin) ? fs.statSync(twin).mtimeMs : -1;
		if (outTime < sourceTime) behind.push({ file, sourceTime });
	}
	return behind;
}

const showCycle = () => spawnSync(process.execPath, [path.join(__dirname, "dev-errors.js")], { stdio: "inherit" });

const started = Date.now();
const poll = () => {
	const behind = stale();
	if (behind.length === 0) {
		console.log(`out/ is fresh (${sources().length} modules)`);
		process.exit(0);
	}

	const errors = closedCycleSince(Math.max(...behind.map((b) => b.sourceTime)));
	if (errors === 0) {
		console.log(`out/ is fresh: the watcher compiled ${behind.length} edit(s) that emit no change`);
		process.exit(0);
	}
	if (errors !== undefined) {
		console.error(`the watcher refused the edit with ${errors} error(s):`);
		showCycle();
		process.exit(1);
	}

	if (Date.now() - started > timeoutSeconds * 1000) {
		console.error(`out/ still behind after ${timeoutSeconds}s for ${behind.length} file(s):`);
		for (const { file } of behind) console.error(`  ${path.relative(root, file)}`);
		// the watcher tees its terminal into .dev.log; show what it said rather than guessing why
		if (showCycle().status === 2) console.error("If npm run dev is not running, npm run build is the right call.");
		process.exit(1);
	}
	setTimeout(poll, 100);
};
poll();
