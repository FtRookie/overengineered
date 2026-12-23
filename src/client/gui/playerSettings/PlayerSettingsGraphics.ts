import { Players } from "@rbxts/services";
import { ConfigControlList } from "client/gui/configControls/ConfigControlsList";
import { PlayerRank } from "engine/shared/PlayerRank";
import type {
	ConfigControlListDefinition,
	ConfigControlTemplateList,
} from "client/gui/configControls/ConfigControlsList";
import type { ObservableValue } from "engine/shared/event/ObservableValue";

export class PlayerSettingsGraphics extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList, value: ObservableValue<PlayerConfig>) {
		super(gui);

		this.addCategory("Shadows");
		{
			this.addToggle("World shadows") //
				.initToObjectPart(value, ["graphics", "worldShadows"])
				.setDescription("Shadows from the sun and moon. Off also hides the shadows of builds");

			this.addToggle("Local shadows") //
				.initToObjectPart(value, ["graphics", "localShadows"])
				.setDescription("Shadows of your build");

			this.addToggle("Others shadows") //
				.initToObjectPart(value, ["graphics", "othersShadows"])
				.setDescription("Shadows of other builds");
		}

		this.addCategory("Light");
		{
			this.addSlider("Sun rays", { min: 0, max: 2, inputStep: 0.1 }) //
				.initToObjectPart(value, ["graphics", "sunRays"])
				.setDescription("Rays of sunlight around trees, clouds and builds. 1 is the default, 0 is none");

			this.addToggle("Sun glare") //
				.initToObjectPart(value, ["graphics", "sunGlare"])
				.setDescription("The glow over the screen when you look toward the sun");

			this.addSlider("Bloom", { min: 0, max: 2, inputStep: 0.1 }) //
				.initToObjectPart(value, ["graphics", "bloom"])
				.setDescription("Glow around very bright things. 1 is the default, 0 is none");

			this.addToggle("Extra contrast") //
				.initToObjectPart(value, ["graphics", "colorCorrection"])
				.setDescription("A little more contrast in the whole picture");

			this.addToggle("Menu blur") //
				.initToObjectPart(value, ["graphics", "menuBlur"])
				.setDescription("Blur the world behind an open menu");

			this.addToggle("Airport lights") //
				.initToObjectPart(value, ["graphics", "airportLights"])
				.setDescription("The glow of the runway and approach lights in the dark");

			this.addToggle("Plot lights") //
				.initToObjectPart(value, ["graphics", "plotLights"])
				.setDescription("The lights around every plot");
		}

		this.addCategory("Effects");
		{
			this.addToggle("Others effects") //
				.initToObjectPart(value, ["graphics", "othersEffects"])
				.setDescription("Effects of other players (e.g. fire of the rocket engine)");

			this.addToggle("Exhaust and smoke") //
				.initToObjectPart(value, ["graphics", "exhaust"])
				.setDescription("Flames and smoke of engines, and the smoke of Extinguisher Bombs");

			this.addToggle("Fire") //
				.initToObjectPart(value, ["graphics", "fire"])
				.setDescription("Flames on burning blocks. They still burn, and you still hear them");

			this.addToggle("Explosions") //
				.initToObjectPart(value, ["graphics", "explosions"])
				.setDescription("Flash and smoke of explosions. They still do damage, and you still hear them");

			this.addToggle("Impact sparks") //
				.initToObjectPart(value, ["graphics", "sparks"])
				.setDescription("Sparks from hits, and the sweat from a light knock");

			this.addToggle("Heat glow") //
				.initToObjectPart(value, ["graphics", "heatGlow"])
				.setDescription("Hot blocks glow orange");

			this.addToggle("Vapor cones") //
				.initToObjectPart(value, ["graphics", "vaporCones"])
				.setDescription("Condensation forming around a craft as it passes through the sound barrier");

			this.addToggle("Weapon pulse") //
				.initToObjectPart(value, ["graphics", "weaponPulse"])
				.setDescription("The ripple through connected weapon blocks when you place one");

			this.addToggle("Asteroids") //
				.initToObjectPart(value, ["graphics", "asteroids"])
				.setDescription("Asteroid fields in space");
		}

		if (PlayerRank.isDev(Players.LocalPlayer)) {
			this.addCategory("Sky (developers only)");
			{
				this.addToggle("Aurora") //
					.initToObjectPart(value, ["graphics", "aurora"])
					.setDescription("On clear nights with Snow on");

				this.addToggle("Sun halo") //
					.initToObjectPart(value, ["graphics", "halo"])
					.setDescription("A ring around the sun in cold or thin cloud");

				this.addToggle("Rainbow") //
					.initToObjectPart(value, ["graphics", "rainbow"])
					.setDescription("Opposite a low sun after rain");

				this.addToggle("Milky Way") //
					.initToObjectPart(value, ["graphics", "milkyWay"])
					.setDescription("On clear nights");

				this.addToggle("Distance haze") //
					.initToObjectPart(value, ["graphics", "haze"])
					.setDescription("Far land fades toward the sky by day");
			}
		}

		this.addCategory("Logic");
		{
			this.addToggle("Logic Effects") //
				.initToObjectPart(value, ["graphics", "logicEffects"])
				.setDescription("Extra effects of logic blocks, like flickering lights");

			this.addSlider("Lua Circuit timeout", { min: 0.01, max: 10, inputStep: 0.01 }) //
				.initToObjectPart(value, ["graphics", "luaTimeout"])
				.setDescription("Seconds Lua code can run in one tick. Higher values can freeze the game");
		}
	}
}
