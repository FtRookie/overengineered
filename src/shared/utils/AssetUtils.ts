import { t } from "engine/shared/t";

/** Asset ids as players enter them, and as they cross to other players: always a number, never free text */
export namespace AssetUtils {
	const isId = (value: number) => value >= 1 && value <= 2 ** 53 && value % 1 === 0;

	/** A positive whole number, bare or as `rbxassetid://`; anything else names no asset */
	export function idOf(value: string | number | undefined): number | undefined {
		if (value === undefined) return undefined;
		if (typeIs(value, "number")) return isId(value) ? value : undefined;

		const [digits] = value.match("^%s*rbxassetid://(%d+)%s*$");
		const [bare] = value.match("^%s*(%d+)%s*$");
		const id = tonumber(digits ?? bare);
		return id !== undefined && isId(id) ? id : undefined;
	}

	export function uri(id: number): string {
		return `rbxassetid://${id}`;
	}

	/** Validates an id sent to other players */
	export const tId = t.custom((value): value is number => typeIs(value, "number") && isId(value));
}
