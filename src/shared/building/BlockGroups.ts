/**
 * Named groups of blocks on a plot; a block's group is saved with it. Groups nest by path: a block in "Car/Wheels" is
 * in Wheels, which is inside Car. A group exists while any block is in it or in a group inside it.
 */
export namespace BlockGroups {
	export const separator = "/";
	export const maxNameLength = 32;
	export const maxDepth = 6;
	export const maxPathLength = maxDepth * (maxNameLength + separator.size()) - separator.size();

	/** One level of a path, as the player types it */
	export function isValidName(name: unknown): name is string {
		return (
			typeIs(name, "string") &&
			name.size() > 0 &&
			name.size() <= maxNameLength &&
			name === name.trim() &&
			!name.find(separator, 1, true)[0]
		);
	}

	/** What the server accepts as a block's group; loose enough that every name saved before nesting still passes */
	export function isValidPath(path: unknown): path is string {
		return typeIs(path, "string") && path.size() > 0 && path.size() <= maxPathLength && path === path.trim();
	}

	/** The path from typed text, its levels trimmed; undefined when a level is empty, too long or too deep */
	export function parse(text: string): string | undefined {
		const names = text.split(separator).map((name) => name.trim());
		if (names.size() > maxDepth) return;
		if (!names.all((name) => isValidName(name))) return;

		return names.join(separator);
	}

	export function join(parent: string | undefined, name: string): string {
		return parent === undefined ? name : `${parent}${separator}${name}`;
	}

	/** Whether a block whose group is the first argument is in the group, directly or through a group inside it */
	export function isIn(group: string | undefined, path: string): boolean {
		if (group === undefined) return false;
		if (group === path) return true;

		const prefix = path + separator;
		return group.sub(1, prefix.size()) === prefix;
	}

	export function parentOf(path: string): string | undefined {
		const names = path.split(separator);
		if (names.size() === 1) return;

		names.pop();
		return names.join(separator);
	}

	export function nameOf(path: string): string {
		const names = path.split(separator);
		return names[names.size() - 1];
	}

	export function depthOf(path: string): number {
		return path.split(separator).size() - 1;
	}

	/** The path itself and every group it is inside, outermost first */
	export function ancestry(path: string): string[] {
		const names = path.split(separator);
		const result: string[] = [];
		for (let i = 1; i <= names.size(); i++) {
			result.push(names.filter((_, j) => j < i).join(separator));
		}

		return result;
	}

	/** The group one level inside `from` on the way down to `group`; with no `from`, the outermost group */
	export function stepToward(group: string, from: string | undefined): string | undefined {
		const ancestors = ancestry(group);
		if (from === undefined) return ancestors[0];

		const at = ancestors.indexOf(from);
		if (at === -1) return;

		return ancestors[at + 1];
	}

	const orderAttribute = "groupOrder";
	/** Between the paths in the attribute; no path may hold one */
	const orderSeparator = "\n";
	export const maxOrdered = 1000;

	export function isValidOrder(order: unknown): order is readonly string[] {
		return (
			typeIs(order, "table") &&
			(order as defined[]).size() <= maxOrdered &&
			(order as defined[]).all((path) => isValidPath(path) && !path.find(orderSeparator, 1, true)[0])
		);
	}
	/**
	 * The groups the player has put in an order, kept on the plot's Blocks folder; one not among them comes after those
	 * that are, by name
	 */
	export function getOrder(blocks: Instance): readonly string[] {
		const order = blocks.GetAttribute(orderAttribute) as string | undefined;
		return order === undefined || order === "" ? [] : order.split(orderSeparator);
	}
	/** On the server it reaches the clients by itself */
	export function setOrder(blocks: Instance, order: readonly string[] | undefined) {
		blocks.SetAttribute(orderAttribute, order && !order.isEmpty() ? order.join(orderSeparator) : undefined);
	}
	export function orderChanged(blocks: Instance): RBXScriptSignal {
		return blocks.GetAttributeChangedSignal(orderAttribute);
	}

	/** The group's path once `from` is renamed to `to`, groups inside `from` moving with it */
	export function moved(group: string, from: string, to: string | undefined): string | undefined {
		if (group === from) return to;
		return join(to, group.sub(from.size() + separator.size() + 1));
	}
}
