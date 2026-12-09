import { Lighting, Workspace } from "@rbxts/services";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

/** Workspace.Raycast's longest single cast */
const maxCastDistance = 15000;

/** Share of full light that reaches a surface with no sun on it, at night and by day */
const nightAmbient = 0.1;
const dayAmbient = 0.5;
/** Height of the sun's direction above the horizon at which daylight is full */
const fullDaylightAt = 0.2;

const definition = {
	input: {
		maxDistance: {
			displayName: "Max Distance",
			unit: "studs",
			types: {
				number: {
					config: 500,
					clamp: {
						showAsSlider: true,
						min: 1,
						max: maxCastDistance,
					},
				},
			},
		},
	},
	output: {
		color: {
			displayName: "Color",
			types: ["color"],
		},
	},
} satisfies BlockLogicFullBothDefinitions;

const colorOf = (hit: RaycastResult): Color3 => {
	const instance = hit.Instance;
	if (!instance.IsA("Terrain")) return instance.Color;
	if (hit.Material === Enum.Material.Water) return instance.WaterColor;

	// GetMaterialColor throws for Air and Water (Creator Docs, Terrain)
	const [ok, color] = pcall(() => instance.GetMaterialColor(hit.Material));
	return ok ? color : instance.WaterColor;
};

const scaled = (color: Color3, by: number) => new Color3(color.R * by, color.G * by, color.B * by);
// the atmosphere writes FogColor channels above 1, measured 1.43 blue at noon
const clamped = (color: Color3) =>
	new Color3(math.clamp(color.R, 0, 1), math.clamp(color.G, 0, 1), math.clamp(color.B, 0, 1));

export type { Logic as PhotocellBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const params = new RaycastParams();
		params.ExcludeInstances = [this.instance];

		this.onAlwaysInputs(({ maxDistance }) => {
			const reach = math.clamp(maxDistance, 1, maxCastDistance);
			const pivot = this.instance.GetPivot();
			const sky = clamped(Lighting.FogColor);

			const hit = Workspace.Raycast(pivot.Position, pivot.UpVector.mul(reach), params);
			if (!hit) {
				this.output.color.set("color", sky);
				return;
			}

			const sun = Lighting.GetSunDirection().Unit;
			const daylight = math.clamp(sun.Y / fullDaylightAt, 0, 1);
			const ambient = nightAmbient + (dayAmbient - nightAmbient) * daylight;
			const direct = daylight * math.max(hit.Normal.Dot(sun), 0);
			const lit = scaled(colorOf(hit), ambient + (1 - ambient) * direct);

			const fade = math.clamp(hit.Distance / reach, 0, 1);
			this.output.color.set("color", lit.Lerp(sky, fade));
		});
		this.unsetOutputsOnDisable();
	}
}

export const PhotocellBlock = {
	...BlockCreation.defaults,
	id: "photocell",
	displayName: "Photocell",
	description: "Outputs the color it sees straight ahead, shaded by distance, the sun's angle and the time of day",
	search: { partialAliases: ["light", "color", "camera", "pixel", "eye"] },

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
