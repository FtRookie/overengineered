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

	/** The id in a Roblox link: a store or creations page, or an `asset/?id=` address */
	export function idInLink(link: string): number | undefined {
		if (!link.lower().match("roblox%.com/")[0]) return undefined;

		const [query] = link.match("[?&]id=(%d+)");
		const [path] = link.match("/(%d+)");
		return idOf((query ?? path) as string | undefined);
	}

	export function uri(id: number): string {
		return `rbxassetid://${id}`;
	}

	/** Validates an id sent to other players */
	export const tId = t.custom((value): value is number => typeIs(value, "number") && isId(value));
}
