import { RunService, Workspace } from "@rbxts/services";
import { Component } from "engine/shared/component/Component";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

/** Casts per frame, so also the most blocks hidden at once */
const MAX_HIDDEN = 64;
/** The cast is the panel's face, swept away from the camera */
const CAST_THICKNESS = 0.05;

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

class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		if (!RunService.IsClient()) return;

		const box = this.instance.PrimaryPart;
		const build = this.instance.Parent;
		if (!box || !build) return;

		const hidden = new Map<Instance, readonly (BasePart | Decal)[]>();
		const hide = (target: Instance) => {
			const parts: (BasePart | Decal)[] = [];
			for (const instance of target.GetDescendants()) {
				if (!instance.IsA("BasePart") && !instance.IsA("Decal")) continue;

				instance.LocalTransparencyModifier = 1;
				parts.push(instance);
			}
			hidden.set(target, parts);
		};
		const show = (target: Instance) => {
			for (const part of hidden.get(target) ?? []) part.LocalTransparencyModifier = 0;
			hidden.delete(target);
		};

		const distanceCache = this.initializeInputCache("distance");
		const params = new RaycastParams();
		params.IncludeInstances = [build];

		const ticker = new Component();
		ticker.onDisable(() => {
			for (const [target] of hidden) show(target);
		});
		ticker.event.subscribe(RunService.PreRender, () => {
			const camera = Workspace.CurrentCamera;
			if (!camera || !box.Parent) return;

			const toward = box.Position.sub(camera.CFrame.Position);
			if (toward.Magnitude < 1e-3) return;

			const direction = toward.Unit.mul(distanceCache.tryGet() ?? definition.input.distance.types.number.config);
			const size = new Vector3(box.Size.X, box.Size.Y, CAST_THICKNESS);

			// each cast finds the next block behind the panel; the blocks found are left out of the casts after it
			const found = new Set<Instance>();
			const excluded: Instance[] = [this.instance];
			for (let i = 0; i < MAX_HIDDEN; i++) {
				params.ExcludeInstances = excluded;
				const result = Workspace.Blockcast(box.CFrame, size, direction, params);
				if (!result) break;

				const target = blockOf(result.Instance, build) ?? result.Instance;
				found.add(target);
				excluded.push(target);
			}

			for (const [target] of hidden) {
				if (!found.has(target)) show(target);
			}
			for (const target of found) {
				if (!hidden.has(target)) hide(target);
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
