import { LogService } from "@rbxts/services";
import { AgentRecording } from "shared/debug/AgentMode";
import type { Component } from "engine/shared/component/Component";

/** A command takes the one JSON value the caller sent and returns what goes back as `result`; a throw is its error */
export type AgentCommandList = { readonly [k in string]: (arg: never) => unknown };

const logSize = 500;

export namespace AgentCalls {
	/**
	 * A folder named `name` holding the BindableFunction `Call`, which a Studio console invokes with a command name and
	 * one argument, and which replies `{ ok, result }` or `{ ok: false, error }`. The console's thread lacks some
	 * capabilities and may invoke only what sits in a sandboxed container asking none it lacks; the callback still runs
	 * with this script's own (as operators-ts's `AgentCommands`)
	 */
	export function create(owner: Component, name: string, commands: AgentCommandList): Folder {
		const container = new Instance("Folder");
		container.Name = name;
		container.Sandboxed = true;

		const call = new Instance("BindableFunction");
		call.Name = "Call";
		call.OnInvoke = (command: unknown, arg: unknown) => {
			if (command === "help") return { ok: true, result: asMap(commands).keys() };
			if (!typeIs(command, "string") || !(command in commands)) {
				return { ok: false, error: `unknown command '${tostring(command)}'; 'help' lists them` };
			}

			const [ok, result] = pcall(() => commands[command](arg as never));
			return ok ? { ok: true, result } : { ok: false, error: tostring(result) };
		};
		call.Parent = container;

		owner.onDestroy(() => container.Destroy());
		return container;
	}

	/** The output since `owner` started, which the console's own history cuts short; `filter` keeps lines holding it */
	export function recordLog(owner: Component): (filter?: string) => readonly string[] {
		if (!AgentRecording) return () => ["not recorded: start the playtest with `scripts/studio-mcp.js play`"];

		const lines: string[] = [];
		owner.event.subscribe(LogService.MessageOut, (message, kind) => {
			lines.push(`[${kind.Name}] ${message}`);
			if (lines.size() > logSize) lines.remove(0);
		});

		return (filter) =>
			filter === undefined ? lines : lines.filter((line) => line.find(filter, 1, true)[0] !== undefined);
	}
}
