import { Objects } from "engine/shared/fixes/Objects";
import { utf8_lc_uc, utf8_uc_lc } from "engine/shared/fixes/utf8data";

// function to force hoisting of the macros, because it does not but still tries to use them
// do NOT remove and should ALWAYS be before any other code
const _ = () => [StringMacros];

declare global {
	interface String {
		contains(this: string, search: string): boolean;
		startsWith(this: string, search: string): boolean;

		trim(this: string): string;
		fullLower(this: string): string;
		fullUpper(this: string): string;
	}
}
export const StringMacros: PropertyMacros<String> = {
	contains: (str: String, search: string): boolean => {
		// LuaTuple truthy comparison trap
		return (str as string).find(search, 1, true)[0] !== undefined;
	},
	startsWith: (str: String, search: string): boolean => {
		return (str as string).sub(1, search.size()) === search;
	},

	trim: (str: String): string => {
		return (str as string).gsub("^%s*(.-)%s*$", "%1")[0];
	},
	fullLower: (str: String): string => {
		let ret = "";
		for (const c of str as string) {
			ret += utf8_uc_lc[c as never] ?? c;
		}

		return ret;
	},
	fullUpper: (str: String): string => {
		let ret = "";
		for (const c of str as string) {
			ret += utf8_lc_uc[c as never] ?? c;
		}

		return ret;
	},
};

export namespace Strings {
	function _pretty(value: unknown, seen: Map<object, string>): string {
		if (typeIs(value, "string")) return `"${value}"`;

		if (typeIs(value, "table")) {
			const circular = seen.get(value);
			if (circular) {
				return `[Circular ${circular}]`;
			}
			seen.set(value, tostring(value));

			if (1 in value) {
				return `[ ${Objects.values(value)
					.map((v) => _pretty(v, seen))
					.join()} ]`;
			}

			return `{ ${Objects.entriesArray(value)
				.map((e) => `${e[0]}: ${_pretty(e[1], seen)}`)
				.join()} }`;
		}

		return tostring(value);
	}
	export function pretty(value: unknown): string {
		return _pretty(value, new Map());
	}

	export function prettyNumber(value: number, step: number | undefined) {
		if (value !== value) return "NaN";

		const maxdigits = math.min(4, step ? math.max(0, math.ceil(-math.log(step, 10))) : math.huge);
		const multiplied = value * math.pow(10, maxdigits);

		let valuestr = string.format("%i", math.abs(multiplied));
		while (valuestr.size() < maxdigits + 1) {
			valuestr = "0" + valuestr;
		}

		const integerstr = (multiplied <= -1 ? "-" : "") + valuestr.sub(1, -maxdigits - 1);

		let floatingstr = maxdigits === 0 ? "" : valuestr.sub(-maxdigits);
		while (floatingstr.sub(-1) === "0") {
			if (floatingstr.size() === 0) break;
			floatingstr = floatingstr.sub(1, -2);
		}

		if (floatingstr.size() === 0) {
			return integerstr;
		}

		return `${integerstr}.${floatingstr}`;
	}

	export function sanitizeRichText(s: string): string {
		return s
			.gsub("&", "&amp;")[0]
			.gsub("<", "&lt;")[0]
			.gsub(">", "&gt;")[0]
			.gsub('"', "&quot;")[0]
			.gsub("'", "&apos;")[0];
	}

	export function prettySecondsAgo(seconds: number): string {
		const intervals = [
			{ label: "year", seconds: 31536000 },
			{ label: "month", seconds: 2592000 },
			{ label: "day", seconds: 86400 },
			{ label: "hour", seconds: 3600 },
			{ label: "minute", seconds: 60 },
			{ label: "second", seconds: 1 },
		];

		for (const interval of intervals) {
			const count = math.floor(seconds / interval.seconds);
			if (count >= 1) {
				return `${count} ${interval.label}${count !== 1 ? "s" : ""} ago`;
			}
		}

		return "just now";
	}

	export function prettyTime(seconds: number): string {
		const intervals = [
			{ label: "year", seconds: 31536000 },
			{ label: "month", seconds: 2592000 },
			{ label: "day", seconds: 86400 },
			{ label: "hour", seconds: 3600 },
			{ label: "min", seconds: 60 },
			{ label: "sec", seconds: 1 },
		];

		for (const interval of intervals) {
			const count = math.floor(seconds / interval.seconds);
			if (count >= 1) {
				return `${count} ${interval.label}`;
			}
		}

		return "0 sec";
	}

	/** `m:ss`, whole seconds rounded down, as a media player shows a track's position */
	export function clockTime(seconds: number): string {
		const min = math.floor(seconds / 60);
		const sec = math.floor(seconds % 60);
		return string.format("%d:%02d", min, sec);
	}

	/** `mm:ss:mmm`, minutes, seconds and milliseconds, as a race timer shows a time */
	export function stopwatchTime(seconds: number): string {
		const ms = math.floor(math.max(seconds, 0) * 1000);
		return string.format("%02d:%02d:%03d", math.floor(ms / 60_000), math.floor(ms / 1000) % 60, ms % 1000);
	}

	const durationUnits: { readonly [k in string]: number } = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };

	/** Seconds in a duration like `30s`, `1m`, `30d`, `1w2d` or `1d 12h`; a bare number is seconds. Undefined if malformed. */
	export function parseDuration(input: string): number | undefined {
		const [compact] = input.lower().gsub("%s", "");
		if (compact === "") return;

		const [bare] = compact.match("^%d+$");
		if (bare !== undefined) return tonumber(bare);

		const [rest] = compact.gsub("%d+[smhdw]", "");
		if (rest !== "") return;

		let seconds = 0;
		for (const [count, unit] of compact.gmatch("(%d+)([smhdw])")) {
			seconds += tonumber(count)! * durationUnits[tostring(unit)];
		}

		return seconds;
	}

	function abbreviate(num: number, arr: readonly string[]) {
		const round = (val: number) => (math.round(val * 100) / 100) * sign;
		const sign = math.sign(num);
		let abs = math.abs(num);

		for (const spec of arr) {
			if (abs < 1000) return `${round(abs)}${spec}`;
			abs /= 1000;
		}
		abs *= 1000;
		return `${math.floor(num)}${arr[arr.size() - 1]}`;
	}

	/** Abbreviates numbers with k, M, G, or T (kilo, mega, giga, tera) **/
	const kmt = ["", "k", "M", "G", "T"];
	export function prettyKMT(num: number): string {
		return abbreviate(num, kmt);
	}

	/** Abbreviates numbers with k, M, B, or T (kilo, million, billion, trillion) **/
	const kmb = ["", "k", "M", "B", "T", "Qd", "Qn", "Sx", "Sp", "Oc", "No", "Dc"];
	export function prettyKMB(num: number): string {
		return abbreviate(num, kmb);
	}

	/** Groups integers by 3 with commas, `-1234567.5` to `-1,234,567.5` */
	export function commaSeparated(num: number): string {
		const [sign, digits, rest] = tostring(num).match("^(-?)(%d+)(.*)$");
		if (digits === undefined) return tostring(num); // nan, inf

		// grouped from the right, so the reversed string takes a comma after every third digit
		const grouped = (digits as string).reverse().gsub("%d%d%d", "%0,")[0].reverse();
		return `${sign}${grouped.sub(1, 1) === "," ? grouped.sub(2) : grouped}${rest}`;
	}

	/** End byte for `sub(1, end)`, at most `at`, that never cuts a multi-byte character; `sub` counts bytes */
	export function utf8SafeEnd(s: string, at: number): number {
		if (at >= s.size()) return s.size();

		const start = utf8.offset(s, 0, at + 1);
		return start === undefined ? at : start - 1;
	}

	/** `""` as undefined, for a config value where empty means unset; `""` is truthy in Luau */
	export function nonEmpty(value: string | undefined): string | undefined {
		return value === "" ? undefined : value;
	}
}
