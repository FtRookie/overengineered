/* eslint-disable no-undef */
// Uploads place.rbxl to Roblox. Cheapest refusal first, so the usual mistake surfaces in a second, not after the
// slow checks: the guards below (a mistyped option, a missing key or place file, and a place file older than the
// code it should contain, which is what forgetting to save in Studio looks like), then placecheck (~1s), then
// `npm run check` (~10s), then the upload.

require("dotenv").config();
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const chalk = require("chalk");

const placePath = path.resolve("./place.rbxl");
const outPath = path.resolve("./out");

const refuse = (message) => {
	console.error(chalk.red(`publish: ${message}`));
	process.exit(1);
};

// `npm run publish -- --no-announce --no-restart --message "text"`: carried in the game.publish event the bot acts on
const flags = { "--no-announce": "announce", "--no-restart": "restart" };
// what players see in-game before their server restarts; the game states the time left itself
const defaultRestartText = "A new update is live!";

const args = process.argv.slice(2);
let restartText = defaultRestartText;
const messageAt = args.indexOf("--message");
if (messageAt !== -1) {
	restartText = args[messageAt + 1];
	if (restartText === undefined || restartText.trim() === "" || restartText.startsWith("--")) {
		refuse('--message needs the text after it, like --message "Bug fixes are live!"');
	}
	args.splice(messageAt, 2);
}

const unknown = args.filter((arg) => !(arg in flags));
if (unknown.length > 0) {
	refuse(`unknown option ${unknown.join(" ")}; known: ${Object.keys(flags).join(" ")} --message "text"`);
}
const announce = !args.includes("--no-announce");
const restart = !args.includes("--no-restart");
if (!restart && messageAt !== -1) refuse("--message is the restart warning, and --no-restart sends none");

if (!process.env.PUBLISH_KEY) {
	refuse("PUBLISH_KEY is not set in .env — nothing to authenticate with.");
}

if (!fs.existsSync(placePath)) {
	refuse("place.rbxl does not exist. Run `lune run assemble` first.");
}

const newestMtimeIn = (dir) => {
	let newest = 0;
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		const mtime = entry.isDirectory() ? newestMtimeIn(full) : fs.statSync(full).mtimeMs;
		if (mtime > newest) newest = mtime;
	}

	return newest;
};

if (fs.existsSync(outPath)) {
	const placeMtime = fs.statSync(placePath).mtimeMs;
	const outMtime = newestMtimeIn(outPath);
	if (outMtime > placeMtime) {
		const age = Math.round((outMtime - placeMtime) / 1000);
		refuse(
			`place.rbxl is ${age}s older than the compiled output in out/, so it does not contain the ` +
				"current code. Save the place in Studio with Rojo connected.",
		);
	}
}

for (const [label, command] of [
	["placecheck", "lune run tests/placecheck"],
	["check", "npm run check"],
]) {
	console.log(chalk.gray(`publish: ${label}...`));
	// shell, so npm resolves to npm.cmd on Windows
	const result = spawnSync(command, { stdio: "inherit", shell: true });
	if (result.status !== 0) refuse(`${label} failed, nothing was uploaded.`);
}

const PLACE_ID = 86822363308738;
const KAFKA_URL = process.env.KAFKA_BASEURL || "https://www.ftrookie.com/kafka";

// After the upload, so a failure here is a warning: the place is already live and re-publishing changes nothing
const reportToKafka = async (version) => {
	try {
		if (!process.env.KAFKA_PUBLISH_TOKEN) throw "KAFKA_PUBLISH_TOKEN is not set in .env";

		const response = await fetch(`${KAFKA_URL}/messages`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Authorization: `Bearer ${process.env.KAFKA_PUBLISH_TOKEN}`,
			},
			body: JSON.stringify({
				messages: [
					{
						eventId: crypto.randomUUID(),
						topic: "game.publish",
						at: Date.now(),
						data: { version, placeId: PLACE_ID, announce, restart, restartText },
					},
				],
			}),
			signal: AbortSignal.timeout(15_000),
		});
		const body = await response.json().catch(() => ({}));
		if (!response.ok || body.rejected?.length) {
			throw `${response.status} ${body.error ?? body.rejected?.[0]?.error ?? ""}`;
		}
		console.log(
			`Reported version ${version} to game.publish: ${announce ? "announce" : "no announcement"}, ` +
				`${restart ? `restart outdated servers, warning "${restartText}"` : "no restart"}`,
		);
	} catch (e) {
		console.warn(chalk.yellow(`publish: could not report the version to Kafka: ${e}`));
		// the bot still sees the publish by polling Roblox, but without this event it cannot know the flags
		console.warn(
			chalk.yellow(
				"publish: the bot will pick this publish up within about 90s by polling Roblox, and will announce it " +
					"and restart outdated servers" +
					(announce && restart && restartText === defaultRestartText
						? "."
						: ", whatever --no-announce / --no-restart / --message asked for."),
			),
		);
	}
};

const binary = fs.readFileSync(placePath);
const run = async () => {
	const response = await fetch(
		`https://apis.roblox.com/universes/v1/10112329226/places/${PLACE_ID}/versions?versionType=Published`,
		{
			method: "POST",
			headers: {
				"Content-Type": "application/octet-stream",
				"x-api-key": process.env.PUBLISH_KEY,
			},
			body: binary,
		},
	);
	if (!response.ok) {
		// the body carries the actual reason; status alone does not distinguish a bad key from a bad place id
		const detail = await response.text().catch(() => "");
		refuse(`upload failed: ${response.status} ${response.statusText}${detail ? `\n${detail}` : ""}`);
	}
	const result = await response.json();
	console.log("Upload successful:", result);
	await reportToKafka(result.versionNumber);
};

// Anything short of a successful upload has to be a non-zero exit, or `npm run publish` reports success to CI
// and to anything chaining off it. An unhandled rejection would otherwise exit 0 on a network error.
run().catch((e) => refuse(`upload failed: ${e}`));
