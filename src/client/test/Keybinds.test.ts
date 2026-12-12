import { Keybinds } from "engine/client/Keybinds";

export namespace Tests.KeybindsTests {
	/** registerDefinition keeps the first definition of an action id, so a second place using the id is ignored */
	export function noActionRegisteredTwice() {
		const definitions = Keybinds.definitions.getAll();
		const found: string[] = [];

		for (const [action] of definitions) {
			const sites = Keybinds.definitionSites.get(action);
			if (!sites || sites.isEmpty()) throw `${action} was registered without its call site being recorded`;
			if (sites.size() > 1) found.push(`${action}: ${[...sites].join(", ")}`);
		}

		if (!found.isEmpty())
			throw `${found.size()} keybind ids registered from more than one place:\n${found.join("\n")}`;
	}
}
