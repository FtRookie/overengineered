import { Objects } from "engine/shared/fixes/Objects";
import { TagUtils } from "shared/utils/TagUtils";
import type { BlockLogicFullBothDefinitions } from "shared/blockLogic/BlockLogic";

/** The collision group of blocks without a ColBox ({@link SimpleShapes}); here for the headless checks to load */
export const simpleShapesGroup = "SimpleBlocks";

export namespace BlockAssertions {
	type AssertedModel = Model & { PrimaryPart: BasePart };

	function isPrimaryPartSet(block: Model): block is AssertedModel {
		return block.PrimaryPart !== undefined;
	}
	function* assertColboxIsPrimaryPartIfExists(block: AssertedModel) {
		for (const child of block.GetDescendants()) {
			if (child.Name.lower() === "colbox") {
				if (block.PrimaryPart !== child) {
					yield `Colbox in Block '${block.Name}' is not a primary part!`;
				}
			}
		}
	}

	// A colbox is a hitbox, not structure — mass on one is carried by every machine that places the block.
	function* assertColboxIsMassless(block: Model) {
		for (const child of block.GetDescendants()) {
			if (!child.IsA("BasePart")) continue;
			if (child.Name.lower() !== "colbox") continue;

			if (!child.Massless) {
				yield `Colbox in Block '${block.Name}' is not massless!`;
			}
		}
	}

	function* assertFluidForcesIsDisabled(block: Model) {
		for (const child of block.GetDescendants()) {
			if (child.IsA("BasePart") && child.EnableFluidForces === true) {
				yield `Fluid forces in part "${child.Name}" of block '${block.Name}' is enabled!`;
			}
		}
	}

	function* assertColboxWeldedIfExists(block: AssertedModel) {
		if (block.PrimaryPart.Name.lower() !== "colbox") return;

		for (const weld of block.GetDescendants()) {
			if (!weld.IsA("WeldConstraint")) continue;

			if (weld.Part0 === block.PrimaryPart && weld.Part1 && weld.Part1 !== block.PrimaryPart) {
				return;
			}
			if (weld.Part1 === block.PrimaryPart && weld.Part0 && weld.Part0 !== block.PrimaryPart) {
				return;
			}
		}

		yield `Colbox in Block '${block.Name}' is not welded to anything!`;
	}
	function* assertValidVelds(block: Model) {
		for (const weld of block.GetDescendants()) {
			if (!weld.IsA("WeldConstraint")) continue;

			if (!weld.Enabled) {
				yield `Disabled weld found in block ${block.Name} in weld parent ${weld.Parent}`;
			}
			if (!weld.Part0 || !weld.Part1) {
				yield `Partial weld found in block ${block.Name} in weld parent ${weld.Parent}`;
			}
			if (
				(weld.Part0 && !weld.Part0.IsDescendantOf(block)) ||
				(weld.Part1 && !weld.Part1.IsDescendantOf(block))
			) {
				yield `Outer weld reference found in block ${block.Name} in weld parent ${weld.Parent}`;
			}
		}
	}
	function* assertSomethingAnchored(block: Model) {
		for (const part of block.GetDescendants()) {
			if (part.IsA("BasePart") && part.Anchored) {
				return;
			}
		}

		yield `No parts in block '${block.Name}' are anchored!`;
	}
	function* assertNoPrimaryPartRotation(block: AssertedModel) {
		if (block.PrimaryPart.CFrame.Rotation !== CFrame.identity) {
			yield `Block ${block.Name} has a non-zero rotation in its PrimaryPart ${block.PrimaryPart.Name}`;
		}
	}
	function* assertNoBallCylinderParts(block: Model) {
		function* check(instance: Instance) {
			for (const child of instance.GetChildren()) {
				if (child.Parent?.Name === "WeldRegions" || child.Parent?.Name === "WeldRegionsV46") continue;

				if (child.IsA("Part")) {
					if (child.HasTag(TagUtils.allTags.BLOCK_UNSCALABLE)) continue;

					if (child.Shape === Enum.PartType.Ball || child.Shape === Enum.PartType.Cylinder) {
						yield `Block ${block.Name} part ${child.Name} shape is ${tostring(child.Shape).sub("Enum.PartType.".size() + 1)} which does not scale well. Replace with union or a mesh.`;
					}
				}
			}
		}

		for (const err of check(block)) {
			yield err;
		}
	}

	function* assertUsePartColor(block: Model) {
		for (const part of block.GetDescendants()) {
			if (part.IsA("UnionOperation") && !part.UsePartColor) {
				yield `Block ${block.Name} part ${part.Name} has UsePartColor disabled`;
			}
		}
	}
	function* assertCollisionGroup(block: Model) {
		const allowedExceptions = ["colbox", "radarview"];

		for (const child of block.GetDescendants()) {
			if (child.Parent?.Name === "WeldRegions" || child.Parent?.Name === "WeldRegionsV46") continue;
			if (!child.IsA("BasePart")) continue;
			if (!child.CanCollide) continue;

			// check for exceptions
			const isInGroup = child.CollisionGroup === "Blocks" || child.CollisionGroup === simpleShapesGroup;
			if (!isInGroup && !allowedExceptions.includes(child.Name.fullLower())) {
				yield `Block ${block.Name} part ${child.Name} has a wrong collision group ${child.CollisionGroup}!`;
			}
		}
	}
	function* assertNoRepeatedPartNames(block: Model) {
		function* check(parent: Instance): Generator<string> {
			const names = new Set<string>();
			for (const child of parent.GetChildren()) {
				for (const err of check(child)) {
					yield err;
				}

				if (!child.IsA("BasePart")) continue;

				if (names.has(child.Name)) {
					yield `Block ${block.Name} has duplicate child name ${child.Name}`;
				}

				names.add(child.Name);
			}
		}

		for (const err of check(block)) {
			yield err;
		}
	}

	function getAllModelErrors(block: Model): readonly string[] {
		// Only the checks that read PrimaryPart are gated on it; the rest inspect parts directly and must still run, so a
		// genuinely-missing PrimaryPart (reported on its own) does not mask every other part-level violation.
		const primaryPartErrors = isPrimaryPartSet(block)
			? [
					...assertColboxIsPrimaryPartIfExists(block),
					...assertColboxWeldedIfExists(block),
					...assertNoPrimaryPartRotation(block),
				]
			: [`PrimaryPart in Block '${block.Name}' is not set!`];

		return [
			...primaryPartErrors,
			...assertValidVelds(block),
			...assertColboxIsMassless(block),
			...assertFluidForcesIsDisabled(block),
			...assertSomethingAnchored(block),
			...assertNoBallCylinderParts(block),
			...assertUsePartColor(block),
			...assertCollisionGroup(block),
			...assertNoRepeatedPartNames(block),
		];
	}

	function* checkNoSameNamesInLogicDefinition(block: Block, defs: BlockLogicFullBothDefinitions) {
		const keys = [...Objects.keys(defs.input), ...Objects.keys(defs.output)];

		if (keys.size() !== new Set(keys).size()) {
			yield `Block ${block.id} has duplicate keys between logic input and output`;
		}
	}

	function* checkDefinitionOrder(block: Block, defs: BlockLogicFullBothDefinitions) {
		if (defs.inputOrder) {
			if (
				defs.inputOrder.any((c) => !(c in defs.input)) ||
				Objects.keys(defs.input).any((c) => !defs.inputOrder!.includes(c))
			) {
				yield `Block ${block.id} definition has invalid inputOrder`;
			}
		}

		if (defs.outputOrder) {
			if (
				defs.outputOrder.any((c) => !(c in defs.output)) ||
				Objects.keys(defs.output).any((c) => !defs.outputOrder!.includes(c))
			) {
				yield `Block ${block.id} definition has invalid outputOrder`;
			}
		}
	}

	function* checkLowercaseAlias(block: Block) {
		if (
			block.search?.aliases?.any((a) => a.fullLower() !== a) ||
			block.search?.partialAliases?.any((a) => a.fullLower() !== a)
		) {
			yield `Block ${block.id} has non-lowercase aliases ${[
				...(block.search?.aliases?.filter((a) => a.fullLower() !== a) ?? []),
				...(block.search?.partialAliases?.filter((a) => a.fullLower() !== a) ?? []),
			].join()}`;
		}
	}

	function getAllLogicErrors(block: Block, logic: Block["logic"] & defined): readonly string[] {
		return [
			...checkNoSameNamesInLogicDefinition(block, logic.definition),
			...checkDefinitionOrder(block, logic.definition),
			//
		];
	}

	/** Everything checkable from the definition alone, with no model. Blocks stamped from a prefab have no
	 * model file of their own, so the headless check can only reach these by calling them directly. */
	export function getAllDefinitionErrors(block: Block): readonly string[] {
		return [...(block.logic ? getAllLogicErrors(block, block.logic) : []), ...checkLowercaseAlias(block)];
	}

	export function getAllErrors(block: Block): readonly string[] {
		return [...getAllModelErrors(block.model), ...getAllDefinitionErrors(block)];
	}
}
