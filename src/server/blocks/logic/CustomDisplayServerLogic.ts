import { Players } from "@rbxts/services";
import { ServerBlockLogic } from "server/blocks/ServerBlockLogic";
import {
	CUSTOM_DISPLAY_INTERVAL,
	CustomDisplayBlock,
	customDisplayEvents,
	customDisplayShow,
} from "shared/blocks/blocks/CustomDisplayBlock";
import { BlockManager } from "shared/building/BlockManager";
import { TagUtils } from "shared/utils/TagUtils";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { PlayModeController } from "server/modes/PlayModeController";
import type {
	CustomDisplayBlockLogic,
	CustomDisplayDraw,
	CustomDisplayModel,
	CustomDisplayShown,
} from "shared/blocks/blocks/CustomDisplayBlock";

type Level = "None" | "Simple" | "Medium" | "Full";

const RGB = 3;
const CHANGE = 5;
/** The side of the picture a Medium setting shows */
const MEDIUM_SIZE = 64;
/** Draws of one display that may arrive at once, bunched by lag; refilled by the one its owner sends an interval */
const MAX_DRAW_BURST = 15;

type Display = {
	readonly block: CustomDisplayModel;
	readonly owner: Player;
	readonly size: number;
	readonly picture: buffer; // RGB of every pixel, row by row from the top left
	readonly flags: buffer; // 1 for each pixel changed since the last interval, which `changed` lists once each
	readonly changed: number[];
	everything: boolean; // more changed than a list of them is worth: every pixel is sent
	readonly sent: Map<Player, Level>;
	drawsLeft: number;
	refilledAt: number;
};

const newPicture = (size: number) => buffer.create(size * size * RGB);

/** Writes the average of one cell, `factor` pixels wide, of a `size` picture to `result` at the byte `to` */
const averageCell = (
	picture: buffer,
	size: number,
	factor: number,
	cx: number,
	cy: number,
	result: buffer,
	to: number,
) => {
	const area = factor * factor;
	let [r, g, b] = [0, 0, 0];
	for (let y = cy * factor; y < (cy + 1) * factor; y++) {
		for (let x = cx * factor; x < (cx + 1) * factor; x++) {
			const at = (y * size + x) * RGB;
			r += buffer.readu8(picture, at);
			g += buffer.readu8(picture, at + 1);
			b += buffer.readu8(picture, at + 2);
		}
	}

	buffer.writeu8(result, to, math.round(r / area));
	buffer.writeu8(result, to + 1, math.round(g / area));
	buffer.writeu8(result, to + 2, math.round(b / area));
};

/** The picture averaged down to `to` on each side, `size` being a multiple of it */
const shrink = (picture: buffer, size: number, to: number): buffer => {
	const factor = size / to;
	const result = newPicture(to);
	for (let cy = 0; cy < to; cy++) {
		for (let cx = 0; cx < to; cx++) {
			averageCell(picture, size, factor, cx, cy, result, (cy * to + cx) * RGB);
		}
	}

	return result;
};

/** The pixels of a `size` picture listed in `indices`, in the changed-pixel form */
const listPixels = (picture: buffer, indices: readonly number[]): buffer => {
	const result = buffer.create(indices.size() * CHANGE);
	for (let k = 0; k < indices.size(); k++) {
		const i = indices[k];
		buffer.writeu16(result, k * CHANGE, i);
		buffer.copy(result, k * CHANGE + 2, picture, i * RGB, RGB);
	}

	return result;
};

@injectable
export class CustomDisplayServerLogic extends ServerBlockLogic<typeof CustomDisplayBlockLogic> {
	private readonly displays = new Map<CustomDisplayModel, Display>();
	private looping = false;

	constructor(
		logic: typeof CustomDisplayBlockLogic,
		@inject playModeController: PlayModeController,
		@inject private readonly database: PlayerDatabase,
	) {
		super(logic, playModeController);

		customDisplayEvents.draw.addServerMiddleware((invoker, arg) => {
			if (invoker) this.draw(invoker, arg);
			return "dontsend";
		});

		Players.PlayerRemoving.Connect((player) => {
			for (const [, display] of this.displays) display.sent.delete(player);
		});
	}

	private draw(invoker: Player, { block, size, full, pixels }: CustomDisplayDraw) {
		let display = this.displays.get(block);
		// a block keeps its size and owner for as long as its model exists
		if (display && (display.size !== size || display.owner !== invoker)) return;
		// a display starts black on its owner's screen too, so changes alone build on a black picture
		if (!display) {
			if (BlockManager.manager.id.get(block) !== CustomDisplayBlock.id) return;

			display = {
				block,
				owner: invoker,
				size,
				picture: newPicture(size),
				flags: buffer.create(size * size),
				changed: [],
				everything: true,
				sent: new Map(),
				drawsLeft: MAX_DRAW_BURST,
				refilledAt: os.clock(),
			};
			block.Destroying.Once(() => this.displays.delete(block));
			this.displays.set(block, display);
		}

		const now = os.clock();
		const refilled = (now - display.refilledAt) / CUSTOM_DISPLAY_INTERVAL;
		display.drawsLeft = math.min(display.drawsLeft + refilled, MAX_DRAW_BURST);
		display.refilledAt = now;
		if (display.drawsLeft < 1) return;
		display.drawsLeft--;

		const length = buffer.len(pixels);
		if (full) {
			if (length !== size * size * RGB) return;

			buffer.copy(display.picture, 0, pixels);
			display.everything = true;
		} else {
			if (length % CHANGE !== 0) return;
			for (let at = 0; at < length; at += CHANGE) {
				if (buffer.readu16(pixels, at) >= size * size) return;
			}

			for (let at = 0; at < length; at += CHANGE) {
				const i = buffer.readu16(pixels, at);
				buffer.copy(display.picture, i * RGB, pixels, at + 2, RGB);
				if (display.everything || buffer.readu8(display.flags, i) === 1) continue;

				display.changed.push(i);
				buffer.writeu8(display.flags, i, 1);
			}
			if (display.changed.size() * CHANGE >= size * size * RGB) display.everything = true;
		}

		this.startLoop();
	}

	/** Runs while any display exists, so a joining player or a changed setting gets the picture within an interval */
	private startLoop() {
		if (this.looping) return;
		this.looping = true;

		task.spawn(() => {
			try {
				while (!this.displays.isEmpty()) {
					task.wait(CUSTOM_DISPLAY_INTERVAL);
					this.sendAll();
				}
			} finally {
				this.looping = false;
			}
		});
	}

	private sendAll() {
		const outgoing = new Map<Player, CustomDisplayShown[]>();
		const players = Players.GetPlayers().filter((p) => p.HasTag(TagUtils.allTags.PLAYER_LOADED));
		const levels = new Map<Player, Level>();
		for (const player of players) {
			levels.set(player, this.database.get(player.UserId)?.settings?.replication?.displays ?? "Medium");
		}

		for (const [block, display] of this.displays) {
			const dirty = display.everything || !display.changed.isEmpty();
			// each built once an interval, and only if a player needs it
			const cache = new Map<string, CustomDisplayShown>();
			const shownAs = (level: Level, full: boolean): CustomDisplayShown => {
				const key = `${level}${full}`;
				const cached = cache.get(key);
				if (cached) return cached;

				const result = this.shownAs(display, level, full || display.everything);
				cache.set(key, result);
				return result;
			};

			for (const player of players) {
				if (player === display.owner) continue;

				const level = levels.get(player)!;
				const before = display.sent.get(player);
				let item: CustomDisplayShown | undefined;
				if (level === "None") {
					if (before !== undefined && before !== "None") {
						item = { block, size: 0, full: true, pixels: buffer.create(0) };
					}
				} else if (before !== level) {
					item = shownAs(level, true);
				} else if (dirty) {
					item = shownAs(level, false);
				}

				display.sent.set(player, level);
				if (item) outgoing.getOrSet(player, () => []).push(item);
			}

			display.everything = false;
			for (const i of display.changed) buffer.writeu8(display.flags, i, 0);
			table.clear(display.changed);
		}

		for (const [player, items] of outgoing) customDisplayShow.send(player, items);
	}

	private shownAs(display: Display, level: Level, full: boolean): CustomDisplayShown {
		const { block, size, picture, changed } = display;
		if (level === "Simple") {
			return { block, size: 1, full: true, pixels: shrink(picture, size, 1) };
		}

		if (level === "Full" || size <= MEDIUM_SIZE) {
			if (full) {
				const pixels = newPicture(size);
				buffer.copy(pixels, 0, picture);
				return { block, size, full: true, pixels };
			}

			return { block, size, full: false, pixels: listPixels(picture, changed) };
		}

		if (full) return { block, size: MEDIUM_SIZE, full: true, pixels: shrink(picture, size, MEDIUM_SIZE) };

		const factor = size / MEDIUM_SIZE;
		const cells = new Set<number>();
		const listed: number[] = [];
		for (const i of changed) {
			const cell = math.floor(i / size / factor) * MEDIUM_SIZE + math.floor((i % size) / factor);
			if (cells.has(cell)) continue;
			cells.add(cell);
			listed.push(cell);
		}

		const pixels = buffer.create(listed.size() * CHANGE);
		for (let k = 0; k < listed.size(); k++) {
			const cell = listed[k];
			buffer.writeu16(pixels, k * CHANGE, cell);
			const [cx, cy] = [cell % MEDIUM_SIZE, math.floor(cell / MEDIUM_SIZE)];
			averageCell(picture, size, factor, cx, cy, pixels, k * CHANGE + 2);
		}

		return { block, size: MEDIUM_SIZE, full: false, pixels };
	}
}
