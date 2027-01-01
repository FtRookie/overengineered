import { RunService, Workspace } from "@rbxts/services";
import { Component } from "engine/shared/component/Component";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { PerspectiveService } from "shared/PerspectiveService";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

/** The most blocks hidden at once */
const MAX_HIDDEN = 64;
/** The most parts of the build looked at behind the panel in one frame */
const MAX_PARTS = 1024;
/** Share of a block, as seen from the camera, the panel covers before the block is hidden; a block that covers this
 * share of the panel is hidden too */
const COVERED = 0.5;
/** Least depth in front of the camera, in studs, of a corner that is projected onto the screen */
const NEAR = 0.05;

const definition = {
	inputOrder: ["enabled", "distance"],
	input: {
		enabled: {
			displayName: "Enabled",
			types: { bool: { config: true } },
		},
		distance: {
			displayName: "Distance",
			types: {
				number: {
					config: 100,
					clamp: { showAsSlider: true, min: 1, max: 1000 },
				},
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

/** The block of the build that holds `part`: the ancestor that sits directly in the build's folder */
const blockOf = (part: Instance, build: Instance): Instance | undefined => {
	let current: Instance | undefined = part;
	while (current && current.Parent !== build) current = current.Parent;
	return current;
};

type HiddenBlock = {
	panels: number; // how many panels hide it
	readonly parts: ReadonlyMap<BasePart | Decal, number>; // to the LocalTransparencyModifier each had before
};
/** The blocks any panel hides, shared so that one panel does not show what another still covers */
const hiddenBlocks = new Map<Instance, HiddenBlock>();

const hideBlock = (target: Instance) => {
	const block = hiddenBlocks.get(target);
	if (block) {
		block.panels++;
		return;
	}

	const parts = new Map<BasePart | Decal, number>();
	for (const instance of target.GetDescendants()) {
		if (!instance.IsA("BasePart") && !instance.IsA("Decal")) continue;

		parts.set(instance, instance.LocalTransparencyModifier);
		instance.LocalTransparencyModifier = 1;
	}
	hiddenBlocks.set(target, { panels: 1, parts });
};
const showBlock = (target: Instance) => {
	const block = hiddenBlocks.get(target);
	if (!block) return;

	block.panels--;
	if (block.panels > 0) return;

	hiddenBlocks.delete(target);
	for (const [part, modifier] of block.parts) part.LocalTransparencyModifier = modifier;
};

/** What boxes cover on the camera's screen, in units at depth 1, and the depths they span */
class ScreenBounds {
	x0 = math.huge;
	x1 = -math.huge;
	y0 = math.huge;
	y1 = -math.huge;
	near = math.huge;
	far = -math.huge;
	/** False once a corner is at or behind the camera, where its projection means nothing */
	valid = true;

	/** Adds a box given in camera space */
	add(placement: CFrame, size: Vector3) {
		for (let i = 0; i < 8; i++) {
			const corner = placement.PointToWorldSpace(
				new Vector3(
					(i % 2 === 0 ? -0.5 : 0.5) * size.X,
					(math.floor(i / 2) % 2 === 0 ? -0.5 : 0.5) * size.Y,
					(i < 4 ? -0.5 : 0.5) * size.Z,
				),
			);
			const depth = -corner.Z;
			if (depth < NEAR) {
				this.valid = false;
				return;
			}

			const x = corner.X / depth;
			const y = corner.Y / depth;
			this.x0 = math.min(this.x0, x);
			this.x1 = math.max(this.x1, x);
			this.y0 = math.min(this.y0, y);
			this.y1 = math.max(this.y1, y);
			this.near = math.min(this.near, depth);
			this.far = math.max(this.far, depth);
		}
	}

	area() {
		return (this.x1 - this.x0) * (this.y1 - this.y0);
	}

	overlap(other: ScreenBounds) {
		const x = math.min(this.x1, other.x1) - math.max(this.x0, other.x0);
		const y = math.min(this.y1, other.y1) - math.max(this.y0, other.y0);
		return x > 0 && y > 0 ? x * y : 0;
	}
}

/** Seconds between two looks at what is behind the panel, each of which goes over up to MAX_PARTS parts */
const PASS_INTERVAL = 1 / 15;

class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		if (!RunService.IsClient()) return;

		const box = this.instance.PrimaryPart;
		const build = this.instance.Parent;
		if (!box || !build) return;

		const hidden = new Set<Instance>();
		const showAll = () => {
			for (const target of hidden) showBlock(target);
			hidden.clear();
		};

		const distanceCache = this.initializeInputCache("distance");
		const params = new OverlapParams();
		params.IncludeInstances = [build];
		params.ExcludeInstances = [this.instance];
		params.MaxParts = MAX_PARTS;

		const ticker = new Component();
		ticker.onDisable(showAll);
		let sincePass = math.huge;
		ticker.event.subscribe(RunService.PreRender, (dt) => {
			sincePass += dt;
			if (sincePass < PASS_INTERVAL) return;
			sincePass = 0;

			const view = PerspectiveService.cameraCFrame();
			if (!view || !box.Parent) return;

			const panel = new ScreenBounds();
			panel.add(view.ToObjectSpace(box.CFrame), box.Size);
			if (!panel.valid) return showAll();

			// what is seen through the panel widens with depth: the parts looked at are those in the box around that
			// view, from the panel's nearest corner to Distance past its farthest
			const near = panel.near;
			const far = panel.far + (distanceCache.tryGet() ?? definition.input.distance.types.number.config);
			const x0 = math.min(panel.x0 * near, panel.x0 * far);
			const x1 = math.max(panel.x1 * near, panel.x1 * far);
			const y0 = math.min(panel.y0 * near, panel.y0 * far);
			const y1 = math.max(panel.y1 * near, panel.y1 * far);
			const parts = Workspace.GetPartBoundsInBox(
				view.mul(new CFrame((x0 + x1) / 2, (y0 + y1) / 2, -(near + far) / 2)),
				new Vector3(x1 - x0, y1 - y0, far - near),
				params,
			);

			const blocks = new Map<Instance, ScreenBounds>();
			for (const part of parts) {
				const target = blockOf(part, build) ?? part;
				let bounds = blocks.get(target);
				if (!bounds) {
					bounds = new ScreenBounds();
					blocks.set(target, bounds);
				}
				bounds.add(view.ToObjectSpace(part.CFrame), part.Size);
			}

			const middle = (panel.near + panel.far) / 2;
			const found = new Set<Instance>();
			for (const [target, bounds] of blocks) {
				if (found.size() >= MAX_HIDDEN) break;
				if (!bounds.valid || (bounds.near + bounds.far) / 2 <= middle) continue;

				const covered = panel.overlap(bounds);
				if (covered >= bounds.area() * COVERED || covered >= panel.area() * COVERED) found.add(target);
			}

			for (const target of hidden) {
				if (found.has(target)) continue;
				hidden.delete(target);
				showBlock(target);
			}
			for (const target of found) {
				if (hidden.has(target)) continue;
				hidden.add(target);
				hideBlock(target);
			}
		});

		this.onk(["enabled"], ({ enabled }) => ticker.setEnabled(enabled));
		this.onDisable(() => ticker.disable());
		this.onDescendantDestroyed(() => ticker.destroy());
	}
}

const page = BlockCreation.page((article) => {
	article.addPage("Seeing through your build");
	{
		article.addHeader("How it works");
		article.addBody(
			"While <b>Enabled</b> is true, every block of your own build that sits behind the panel, as seen from your camera, is hidden from your view. Other players still see them, and the blocks still collide and work as usual.",
		);
		article.addBody(
			"<b>Distance</b> is how far behind the panel, in studs, blocks are hidden. Other players' builds and the world are never hidden.",
		);
	}
});

export const XRayPanelBlock = {
	...BlockCreation.defaults,
	id: "xraypanel",
	displayName: "X-Ray Panel",
	description: "Hides the blocks of your build behind it, from your own view",
	page,

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
