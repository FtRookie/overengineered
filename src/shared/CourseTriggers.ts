import { Workspace } from "@rbxts/services";

// DO NOT CHANGE! RETURNS SORTED ARRAY!
/**
 * The group's triggers in order, by the number in each `trigger<n>` name, zero-padded or not (`trigger7` and
 * `trigger07` are both 7); undefined when the map lacks the group or any trigger in its sequence. Other parts in the
 * folder, such as a course's `penalty<n>` corner cuts, are not triggers
 */
export const getTriggerList = (group: string): (BasePart | UnionOperation)[] | undefined => {
	const tgs = Workspace.FindFirstChild("Triggers")?.FindFirstChild(group);
	if (!tgs) return;

	const byNumber = new Map<number, BasePart | UnionOperation>();
	for (const child of tgs.GetChildren()) {
		const [digits] = child.Name.match("^trigger(%d+)$");
		if (digits === undefined) continue;

		byNumber.set(tonumber(digits)!, child as BasePart | UnionOperation);
	}
	if (byNumber.size() === 0) return;

	const list: (BasePart | UnionOperation)[] = [];
	for (let i = 0; i < byNumber.size(); i++) {
		const trigger = byNumber.get(i);
		if (!trigger) return;
		list.push(trigger);
	}
	return list;
};
