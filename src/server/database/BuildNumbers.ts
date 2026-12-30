import type { DatabaseBackend } from "engine/server/backend/DatabaseBackend";

const digits = 8;
const attempts = 5;

/** Builds shared by a short number: each stands for a whole static export code, which keeps its own access and expiry */
@injectable
export class BuildNumbers {
	constructor(private readonly codes: DatabaseBackend<string, defined[]>) {}

	/** The number in `text`, with or without spaces and dashes; undefined if it holds anything else */
	static parse(text: string): string | undefined {
		const [number] = text.gsub("[%s%-]+", "");
		return number.size() === digits && number.match("^%d+$")[0] !== undefined ? number : undefined;
	}
	static format(number: string): string {
		return `${number.sub(1, 4)} ${number.sub(5)}`;
	}

	/** Throws when the storage does not answer. @returns the number, undefined if no free one was found */
	add(code: string): string | undefined {
		for (let i = 0; i < attempts; i++) {
			const number = tostring(math.random(10 ** (digits - 1), 10 ** digits - 1));
			if (this.codes.GetAsync([number]) !== undefined) continue;

			this.codes.SetAsync(code, [number]);
			return number;
		}
	}
	/** Throws when the storage does not answer. @returns the code, undefined if no build has the number */
	find(number: string): string | undefined {
		return this.codes.GetAsync([number]);
	}
	remove(number: string) {
		this.codes.RemoveAsync([number]);
	}
}
