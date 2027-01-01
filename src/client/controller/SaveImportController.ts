import { AlertPopup } from "client/gui/popup/AlertPopup";
import { ConfirmPopup } from "client/gui/popup/ConfirmPopup";
import { InvalidBlocksPopup } from "client/gui/popup/InvalidBlocksPopup";
import { LogControl } from "client/gui/static/LogControl";
import { HostedService } from "engine/shared/di/HostedService";
import { Signal } from "engine/shared/event/Signal";
import { Objects } from "engine/shared/fixes/Objects";
import { Colors } from "shared/Colors";
import type { PopupController } from "client/gui/PopupController";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { PlayerDataStorageRemotesSlots } from "shared/remotes/PlayerDataRemotes";

/**
 * A GuiObject's Text must be under 200,000 characters (Studio: "greater than or equal to max length (200000)"), the box
 * a code is pasted into included, so a longer code is shown and pasted in parts, each headed `#index/total#`. A code is
 * Base64, which has no `#`, so a whole code is never taken for a part; one that fits stays unchanged.
 */
export namespace ExportCodeParts {
	const partLength = 190_000;
	const maxTotal = 1000; // 190 MB of code, far over any build

	export function split(code: string): readonly string[] {
		if (code.size() <= partLength) return [code];

		const total = math.ceil(code.size() / partLength);
		const parts: string[] = [];
		for (let i = 1; i <= total; i++) {
			parts.push(`#${i}/${total}#${code.sub((i - 1) * partLength + 1, i * partLength)}`);
		}

		return parts;
	}

	/** `text` without what was copied along in front of a code, like the ``` of a Discord message, so a header is found */
	export function trimStart(text: string): string {
		return text.gsub("^[^%w#]+", "")[0];
	}

	/** Parts pasted together into one box: a part header after the start. Such text can never fit, as a box holds one */
	export function isSpliced(text: string): boolean {
		return text.find("#%d+/%d+#", 2)[0] !== undefined;
	}

	/** Copied from Discord's preview of a file, which shows its start and then `... (41 KB left)` */
	export function isCutByDiscord(text: string): boolean {
		return text.sub(-64).find("%.%.%.%s*%(%s*[%d%.,]+%s*[KkMm]?[Bb]%s+left%s*%)%s*$")[0] !== undefined;
	}

	/** The part header at the start of `text` (`#1/2#`), read from its first characters only, as it is being pasted */
	export function header(text: string): { readonly index: number; readonly total: number } | undefined {
		const [index, total] = text.sub(1, 16).match("^#(%d+)/(%d+)#");
		const i = tonumber(index);
		const n = tonumber(total);
		if (i === undefined || n === undefined || i < 1 || i > n) return;

		return { index: i, total: n };
	}

	export type Part = { readonly index: number; readonly total: number; readonly data: string };
	export function parse(text: string): Part | undefined {
		const [index, total, data] = text.match("^#(%d+)/(%d+)#(.*)$");
		const i = tonumber(index);
		const n = tonumber(total);
		if (i === undefined || n === undefined || !typeIs(data, "string") || i < 1 || i > n || n > maxTotal) return;

		return { index: i, total: n, data };
	}

	/** Collects the parts of one code as they are pasted, in any order; a part of a code with another total restarts it */
	export class Collector {
		private parts: (string | undefined)[] = [];
		private total = 0;

		/** @returns the whole code once every part is in, otherwise the first part still missing and how many are in */
		add(part: Part): { readonly code: string } | { readonly missing: number; readonly received: number } {
			if (part.total !== this.total) {
				this.total = part.total;
				this.parts = [];
			}
			this.parts[part.index - 1] = part.data;

			let missing: number | undefined;
			let received = 0;
			for (let i = 0; i < this.total; i++) {
				if (this.parts[i] === undefined) missing ??= i + 1;
				else received++;
			}
			if (missing !== undefined) return { missing, received };

			// every part is in: the loop above found none missing
			const code = (this.parts as string[]).join("");
			this.reset();
			return { code };
		}

		reset() {
			this.parts = [];
			this.total = 0;
		}
	}
}

@injectable
export class SaveImportController extends HostedService {
	readonly importPopupClosed = new Signal();

	constructor(
		@inject readonly popupController: PopupController,
		@inject readonly slotRemotes: PlayerDataStorageRemotesSlots,
		@inject readonly blockList: BlockList,
		@inject private readonly playerData: PlayerDataStorage,
	) {
		super();
	}

	async importSlot(payloadString: string): Promise<PlayerImportSlotExecuteResponse | undefined> {
		// Phase 1: Validate
		const validate = this.slotRemotes.importSlotValidate.send({ payloadString });
		if (!validate.success) {
			LogControl.instance.addLine(`Import validation failed: ${validate.message}`, Colors.red);
			// the log line alone goes unnoticed, and the import window gives no other sign that nothing happened
			this.popupController.showPopup(new AlertPopup(validate.message));
			return { success: false, message: validate.message };
		}

		const issues = validate.issues;
		let skipInvalidBlocks = Objects.size(issues.invalidBlocks) === 0;

		// Phase 2: Show prompts if needed
		if (!skipInvalidBlocks) {
			skipInvalidBlocks = await this.showInvalidBlocks(issues.invalidBlocks, issues.lockedBlocks);
			if (!skipInvalidBlocks) {
				return { success: false, message: "Must confirm skipping invalid blocks", errorLevel: "warn" };
			}
		}
		if (skipInvalidBlocks && issues.wouldOverwrite) {
			const confirmOverwrite = await this.showConfirmReplace();
			if (!confirmOverwrite) {
				return { success: false, message: "Must confirm overwrite", errorLevel: "warn" };
			}
		}

		// Phase 3: Execute
		const result = this.playerData.importPlayerSlot({
			reqId: validate.reqId,
			options: {
				skipInvalidBlocks,
			},
		});

		if (result.success) {
			if (result.wasShifted) LogControl.instance.addLine("Build was shifted to fit in plot", Colors.yellow);

			const reasons: string[] = [];
			for (const [reason, count] of pairs(result.leftOut)) reasons.push(`${count}x ${reason}`);
			if (!reasons.isEmpty()) {
				this.popupController.showPopup(
					new AlertPopup(`Some blocks could not be placed and were left out: ${reasons.join(", ")}`),
				);
			}
		} else {
			LogControl.instance.addLine("Error: " + result.message, Colors.red);
		}

		return result;
	}

	private showConfirmReplace(): Promise<boolean> {
		return new Promise((resolve) => {
			this.popupController.showPopup(
				new ConfirmPopup(
					"ARE YOU SURE YOU WANT TO DO THIS",
					"THIS WILL REPLACE THE BUILD AND CANNOT BE UNDONE",
					() => resolve(true),
					() => resolve(false),
				),
			);
		});
	}

	private showInvalidBlocks(blocks: Record<string, number>, locked: Record<string, string>): Promise<boolean> {
		return new Promise((resolve) => {
			this.popupController.showPopup(
				new InvalidBlocksPopup(
					this.blockList,
					blocks,
					locked,
					() => resolve(false),
					() => resolve(true),
				),
			);
		});
	}
}
