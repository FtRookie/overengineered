import { JSON } from "engine/shared/fixes/Json";

declare global {
	/** A Luau builtin that @rbxts/types does not declare. */
	function rawlen(t: object): number;
}

export namespace LuaSandbox {
	/** What Lua Circuit code and its parallel workers can both use: computation only, nothing that reaches the world */
	export const pure = {
		error: (message?: unknown, level?: number) => error(message, level),
		table,
		assert: (condition: unknown, message?: unknown) => {
			if (condition === undefined || condition === false) {
				error(message ?? "assertion failed!", 2);
			}
			return $tuple(condition, message);
		},
		setmetatable,
		getmetatable,
		rawget,
		rawset,
		rawequal,
		rawlen,
		pcall,
		xpcall,
		tostring,
		tonumber,
		pairs,
		ipairs,
		type,
		typeof: (obj: unknown) => typeOf(obj),
		math,
		string,
		bit32,
		Vector2,
		Vector3,
		Enum,
		CFrame,
		Color3,
		BrickColor,
		Random,
		Ray,
		vector,
		DateTime,
		os,
		time,
		buffer,
		utf8,
		next,
		select,
		coroutine,
		JSON: table.freeze({ encode: JSON.serialize, decode: JSON.deserialize }),
	};

	/** Whether `value` holds no function or thread at any depth; Actor messages carried a function across VMs in testing */
	export function isPlainData(value: unknown, seen = new Set<object>()): boolean {
		const kind = typeOf(value);
		if (kind === "function" || kind === "thread") return false;
		if (kind !== "table" || seen.has(value as object)) return true;

		seen.add(value as object);
		for (const [key, inner] of pairs(value as object)) {
			if (!isPlainData(key, seen) || !isPlainData(inner, seen)) return false;
		}
		return true;
	}

	/** An environment that reads `base` and refuses to overwrite its names; globals the code sets are kept on it */
	export function protect(base: object): object {
		return setmetatable(
			{},
			{
				__index: base as never,
				__newindex: (t, key, value) => {
					if (base[key as never] !== undefined) {
						error("Attempt to overwrite protected key: " + tostring(key), 2);
					}
					// once the key exists here, reassignments are plain writes that skip __newindex
					rawset(t, key, value);
				},
			},
		);
	}
}
