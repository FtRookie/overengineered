import { PhysicsService } from "@rbxts/services";
import { simpleShapesGroup } from "shared/blocks/BlockAssertions";
import { PartGeometry } from "shared/utils/PartGeometry";

/**
 * Blocks that are one plain part. The engine's physics pays for every moving part of a build, and a ColBox would only
 * repeat the part, so they go without: the part is in a group that both radars and what hits blocks can touch.
 */
export namespace SimpleShapes {
	let registered = false;
	const register = () => {
		if (registered) return;
		registered = true;

		const others = PhysicsService.GetRegisteredCollisionGroups().map((g) => g.name);
		PhysicsService.RegisterCollisionGroup(simpleShapesGroup);
		for (const other of others) {
			const touches =
				PhysicsService.CollisionGroupsAreCollidable("Blocks", other) ||
				PhysicsService.CollisionGroupsAreCollidable("ColBoxExclusive", other);
			PhysicsService.CollisionGroupSetCollidable(simpleShapesGroup, other, touches);
		}
	};

	/**
	 * Takes the ColBox off a block's model, or leaves it as it is and returns false when it is more than one plain part
	 * @server
	 */
	export function use(model: BlockModel): boolean {
		const parts = model.GetChildren().filter((child): child is BasePart => child.IsA("BasePart"));
		const shapes = parts.filter(PartGeometry.isShapePart);
		if (shapes.size() !== 1 || model.GetChildren().any((c) => !c.IsA("BasePart") && !c.IsA("Folder"))) return false;

		const [shape] = shapes;
		if (shape.GetChildren().any((child) => !child.IsA("WeldConstraint"))) return false;

		const box = model.PrimaryPart;
		if (!box || parts.any((part) => part !== shape && part !== box)) return false;
		if (!box.Size.FuzzyEq(shape.Size, 1e-3)) return false;

		// saves keep where the pivot is, and a pivot turned with the shape would turn the block
		const pivot = box === shape ? new CFrame(shape.Position) : model.GetPivot();
		model.PrimaryPart = shape;
		const isStraight = shape.CFrame.Rotation.FuzzyEq(CFrame.identity, 1e-4);
		if (!isStraight || !model.GetPivot().FuzzyEq(pivot, 1e-3)) {
			model.PrimaryPart = box;
			return false;
		}

		if (box !== shape) {
			shape.ClearAllChildren(); // the weld to the box
			box.Destroy();
		}
		register();
		shape.CollisionGroup = simpleShapesGroup;
		return true;
	}
}
