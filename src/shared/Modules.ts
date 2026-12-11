// Typed handles to the ModuleScripts under ReplicatedStorage.Modules.
import { ReplicatedStorage } from "@rbxts/services";

// vLuau (Fiu): a Luau interpreter written in Luau. luau_execute compiles `code` and returns a start
// closure without running it, so a pcall around it is a side-effect-free parse check.

export namespace Modules {
	/** The running function as the VM sees it — the only place a fault's line in the *user's* source is known. */
	export type VLuauProto = {
		readonly lineinfoenabled: boolean;
		/** Keyed by pc, which is 1-based; an index signature so roblox-ts doesn't offset it like an array. */
		readonly instructionlineinfo?: { readonly [pc: number]: number };
	};
	export type VLuauSettings = {
		/** Off, the raw Luau error escapes carrying the interpreter's own position instead of the script's. */
		errorHandling: boolean;
		callHooks: {
			interruptHook?: () => void;
			/** Fires once per frame as an error unwinds, innermost first, before the VM reformats it. */
			panicHook?: (
				message: unknown,
				stack: unknown,
				debugging: { readonly pc: number },
				proto: VLuauProto,
			) => void;
		};
	};
	export type VLuau = {
		/** Errors with the compile message, prefixed with `chunkname` */
		luau_compile: (source: string, chunkname?: string) => string;
		luau_execute: (
			code: string,
			env: unknown,
			chunkname?: string,
			settings?: VLuauSettings,
		) => LuaTuple<[start: () => void, close: () => void]>;
		create_settings: () => VLuauSettings;
	};
	/** Required on first use, not at startup: its compiler holds 27 MB once loaded */
	export const vLuau = () => require(ReplicatedStorage.Modules.vLuau) as VLuau;

	export type Fiu = {
		luau_load: (
			bytecode: string,
			env: unknown,
			settings: VLuauSettings,
		) => LuaTuple<[start: () => unknown, close: () => void]>;
	};
	/** The interpreter alone, without the compiler: runs bytecode made by `vLuau().luau_compile` */
	export const fiu = () => require(ReplicatedStorage.Modules.vLuau.Fiu) as Fiu;

	/** vLuau's own createSettings, which luau_execute uses; Fiu's luau_newsettings has different defaults */
	export const fiuSettings = (): VLuauSettings =>
		({
			vectorCtor: (x: number, y: number, z: number) => new Vector3(x, y, z),
			vectorSize: 3,
			useNativeNamecall: false,
			namecallHandler: () => error("Native __namecall handler was not provided"),
			extensions: {},
			callHooks: {},
			errorHandling: false,
			generalizedIteration: false,
			allowProxyErrors: false,
			useImportConstants: false,
			staticEnvironment: {},
			decodeOp: (op: number) => op,
		}) as VLuauSettings;
}
