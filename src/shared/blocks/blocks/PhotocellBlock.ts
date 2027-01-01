import { Lighting, Workspace } from "@rbxts/services";
import { PerFrame } from "engine/shared/PerFrame";
import { InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { litLamps } from "shared/blocks/blocks/grouped/LampBlocks";
import { Colors } from "shared/Colors";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuilder } from "shared/blocks/Block";

/** Workspace.Raycast's longest single cast */
const maxCastDistance = 15000;

/** Share of full light that reaches a surface with no sun on it, at night and by day */
const nightAmbient = 0.1;
const dayAmbient = 0.5;
/** Height of the sun's direction above the horizon at which daylight is full */
const fullDaylightAt = 0.2;
/** See-through parts a ray passes before the next one counts as solid */
const maxSeeThroughParts = 4;
/** How far off a surface a ray from it starts, so it does not hit that surface again */
const surfaceGap = 0.01;
/**
 * Light Brightness that fully lights a surface right at the lamp, fading linearly to nothing at its Range: a Lamp at its
 * default Brightness of 20 has a light Brightness of 40
 * fixme: the engine's falloff and its Brightness scale are not documented; this is a model, not a measurement
 */
const lampFullBrightness = 40;

const definition = {
	inputOrder: ["maxDistance", "reflections", "brightness", "contrast", "tint"],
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
		reflections: {
			displayName: "Reflections",
			tooltip: "Reflective surfaces also show what they reflect, one bounce deep",
			types: { bool: { config: false } },
		},
		brightness: {
			displayName: "Brightness",
			tooltip: "Shifts the color toward black at -1 or white at 1",
			types: {
				number: {
					config: 0,
					clamp: {
						showAsSlider: true,
						min: -1,
						max: 1,
					},
				},
			},
		},
		contrast: {
			displayName: "Contrast",
			tooltip: "Pushes the color away from middle grey, or toward it below 0",
			types: {
				number: {
					config: 0,
					clamp: {
						showAsSlider: true,
						min: -1,
						max: 1,
					},
				},
			},
		},
		tint: {
			displayName: "Tint",
			tooltip: "Multiplies each channel; white leaves the color unchanged",
			types: {
				color: {
					config: Colors.white,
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

const unseen = (part: BasePart) => part.Transparency >= 1 || part.Name === "HumanoidRootPart";

const scaled = (color: Color3, by: number) => new Color3(color.R * by, color.G * by, color.B * by);
// the atmosphere writes FogColor channels above 1, measured 1.43 blue at noon
const clamped = (color: Color3) =>
	new Color3(math.clamp(color.R, 0, 1), math.clamp(color.G, 0, 1), math.clamp(color.B, 0, 1));

/** Tint multiplies and Brightness shifts toward black or white, as ColorCorrectionEffect's docs describe theirs; Contrast scales the distance from middle grey */
const graded = (color: Color3, brightness: number, contrast: number, tint: Color3) => {
	const grade = (channel: number, by: number) =>
		math.clamp((channel * by - 0.5) * (1 + contrast) + 0.5 + brightness, 0, 1);
	return new Color3(grade(color.R, tint.R), grade(color.G, tint.G), grade(color.B, tint.B));
};

/** `color` faded toward `sky` as the game's fog fades something `distance` studs away */
const fogged = (color: Color3, distance: number, sky: Color3) => {
	const start = Lighting.FogStart;
	const finish = Lighting.FogEnd;
	if (finish <= start) return distance < start ? color : sky;

	return color.Lerp(sky, math.clamp((distance - start) / (finish - start), 0, 1));
};

type LampSpot = {
	readonly part: BasePart;
	readonly frame: CFrame;
	readonly position: Vector3;
	readonly range: number;
};
/** Every Photocell checks the same lamps, so each lamp's place and range are read once per frame and shared */
const lampSpots = new PerFrame(() => new Map<Light, LampSpot>());

export type { Logic as PhotocellBlockLogic };
class Logic extends InstanceBlockLogic<typeof definition> {
	constructor(block: InstanceBlockLogicArgs) {
		super(definition, block);

		const params = new RaycastParams();
		params.ExcludeInstances = [this.instance];

		/** The light lamps throw on `hit`, per channel, or undefined if none reaches it */
		const lampLight = (hit: RaycastResult): Color3 | undefined => {
			let r = 0;
			let g = 0;
			let b = 0;
			const spots = lampSpots.get();
			const { Position: position, Normal: normal } = hit;
			for (const light of litLamps) {
				let spot = spots.get(light);
				if (!spot) {
					const holder = light.Parent;
					const part = holder?.IsA("Attachment") ? holder.Parent : holder;
					if (!holder || !part?.IsA("BasePart") || !part.IsDescendantOf(Workspace)) {
						litLamps.delete(light);
						continue;
					}

					const frame = holder.IsA("Attachment") ? holder.WorldCFrame : part.CFrame;
					spot = { part, frame, position: frame.Position, range: light.Range };
					spots.set(light, spot);
				}

				const toLight = spot.position.sub(position);
				const distance = toLight.Magnitude;
				if (!(distance > 0) || distance >= spot.range) continue;

				const towardLight = toLight.div(distance);
				const facing = normal.Dot(towardLight);
				if (facing <= 0) continue;

				if (light.IsA("SpotLight")) {
					const axis = spot.frame.VectorToWorldSpace(Vector3.FromNormalId(light.Face));
					// Angle is the whole cone's: its maximum, 180, lights a hemisphere (Creator Docs, SpotLight)
					if (axis.Dot(towardLight.mul(-1)) < math.cos(math.rad(light.Angle / 2))) continue;
				}

				const strength =
					math.min(light.Brightness / lampFullBrightness, 1) * (1 - distance / light.Range) * facing;
				if (strength <= 0) continue;
				if (light.Shadows && lampBlocked(position.add(normal.mul(surfaceGap)), spot.part, distance)) continue;

				r += light.Color.R * strength;
				g += light.Color.G * strength;
				b += light.Color.B * strength;
			}

			return r + g + b > 0 ? new Color3(r, g, b) : undefined;
		};

		const lampBlocked = (point: Vector3, lamp: BasePart, distance: number): boolean => {
			const lampBlock = lamp.FindFirstAncestorWhichIsA("Model");
			const shadowParams = new RaycastParams();
			const skipped: Instance[] = [this.instance];
			if (lampBlock) skipped.push(lampBlock);
			shadowParams.ExcludeInstances = skipped;

			const toward = lamp.Position.sub(point).Unit.mul(distance);
			for (;;) {
				const hit = Workspace.Raycast(point, toward, shadowParams);
				if (!hit) return false;
				if (!unseen(hit.Instance)) return true;

				skipped.push(hit.Instance);
				shadowParams.ExcludeInstances = skipped;
			}
		};

		const inShadow = (point: Vector3, sun: Vector3): boolean => {
			let passed: RaycastParams | undefined;
			let skipped: Instance[] | undefined;
			for (;;) {
				const hit = Workspace.Raycast(point, sun.mul(maxCastDistance), passed ?? params);
				if (!hit) return false;
				if (!unseen(hit.Instance)) return true;

				(skipped ??= [this.instance]).push(hit.Instance);
				passed ??= new RaycastParams();
				passed.ExcludeInstances = skipped;
			}
		};

		/** The color of the surface `hit` shows, lit and fogged; `traveled` is the ray's length to it */
		const surface = (
			hit: RaycastResult,
			direction: Vector3,
			traveled: number,
			reach: number,
			sky: Color3,
			reflections: boolean,
		): Color3 => {
			let color = colorOf(hit);
			// neon gives off its own light, so the sun and the shadows do not change it
			if (hit.Material !== Enum.Material.Neon) {
				const sun = Lighting.GetSunDirection().Unit;
				const daylight = math.clamp(sun.Y / fullDaylightAt, 0, 1);
				const ambient = nightAmbient + (dayAmbient - nightAmbient) * daylight;
				let direct = daylight * math.max(hit.Normal.Dot(sun), 0);
				if (direct > 0) {
					const towardSun = hit.Position.add(hit.Normal.mul(surfaceGap));
					if (inShadow(towardSun, sun)) direct = 0;
				}

				const lit = scaled(color, ambient + (1 - ambient) * direct);
				const lamps = lampLight(hit);
				color = lamps
					? clamped(
							new Color3(lit.R + color.R * lamps.R, lit.G + color.G * lamps.G, lit.B + color.B * lamps.B),
						)
					: lit;
			}

			color = fogged(color, traveled, sky);

			const reflectance = hit.Instance.Reflectance;
			if (!reflections || reflectance <= 0 || traveled >= reach) return color;

			const normal = hit.Normal;
			const mirrored = direction.sub(normal.mul(2 * direction.Dot(normal)));
			const bounced = look(hit.Position.add(normal.mul(surfaceGap)), mirrored, traveled, reach, sky, false);
			return color.Lerp(bounced, math.clamp(reflectance, 0, 1));
		};

		/**
		 * The color seen along the unit `direction` from `origin`, through up to {@link maxSeeThroughParts} see-through
		 * parts, each tinting what is behind it by how opaque it is; `traveled` is how far the ray has come already
		 */
		const look = (
			origin: Vector3,
			direction: Vector3,
			traveled: number,
			reach: number,
			sky: Color3,
			reflections: boolean,
		): Color3 => {
			let passed: RaycastParams | undefined;
			let skipped: Instance[] | undefined;
			let tints: [color: Color3, opacity: number][] | undefined;
			let from = origin;
			let color = sky;

			let pass = 0;
			while (traveled < reach) {
				const hit = Workspace.Raycast(from, direction.mul(reach - traveled), passed ?? params);
				if (!hit) break;

				const invisible = unseen(hit.Instance);
				if (!invisible) {
					const seen = surface(hit, direction, traveled + hit.Distance, reach, sky, reflections);
					const transparency = hit.Instance.Transparency;
					if (transparency <= 0 || pass >= maxSeeThroughParts) {
						color = seen;
						break;
					}

					(tints ??= []).push([seen, 1 - math.clamp(transparency, 0, 1)]);
					traveled += hit.Distance;
					from = hit.Position;
					pass++;
				}

				(skipped ??= [this.instance]).push(hit.Instance);
				passed ??= new RaycastParams();
				passed.ExcludeInstances = skipped;
			}

			if (!tints) return color;
			for (let i = tints.size() - 1; i >= 0; i--) {
				const [tint, opacity] = tints[i];
				color = color.Lerp(tint, opacity);
			}
			return color;
		};

		this.onAlwaysInputs(({ maxDistance, reflections, brightness, contrast, tint }) => {
			const reach = math.clamp(maxDistance, 1, maxCastDistance);
			const pivot = this.instance.GetPivot();
			const sky = clamped(Lighting.FogColor);
			const seen = look(pivot.Position, pivot.UpVector, 0, reach, sky, reflections);

			this.output.color.set("color", graded(seen, brightness, contrast, tint));
		});
		this.unsetOutputsOnDisable();
	}
}

export const PhotocellBlock = {
	...BlockCreation.defaults,
	id: "photocell",
	displayName: "Photocell",
	description: "Outputs the color it sees straight ahead, with light, fog and glass",
	search: { partialAliases: ["light", "color", "camera", "pixel", "eye"] },

	logic: { definition, ctor: Logic },
} as const satisfies BlockBuilder;
