/** Named groups of blocks on a plot; a block's group is saved with it */
export namespace BlockGroups {
	export const maxNameLength = 32;

	export function isValidName(name: unknown): name is string {
		return typeIs(name, "string") && name.size() > 0 && name.size() <= maxNameLength && name === name.trim();
	}
}
