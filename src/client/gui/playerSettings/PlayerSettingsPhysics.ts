import { ConfigControlList } from "client/gui/configControls/ConfigControlsList";
import { Observables } from "engine/shared/event/Observables";
import { ImpactDestructionBounds } from "shared/config/PlayerConfig";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { GameEnvironment } from "shared/data/GameEnvironment";
import type {
	ConfigControlListDefinition,
	ConfigControlTemplateList,
} from "client/gui/configControls/ConfigControlsList";
import type { ObservableValue } from "engine/shared/event/ObservableValue";

export class PlayerSettingsPhysics extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList, value: ObservableValue<PlayerConfig>) {
		super(gui);

		this.addCategory("Impact Physics");
		{
			this.addToggle("Impact destruction") //
				.initToObjectPart(value, ["environment", "physics", "impactDestruction", "enabled"]);

			this.addToggle("Impact fire")
				.setDescription("Hard impacts heat blocks and can set them on fire")
				.initToObjectPart(value, ["environment", "physics", "impactFire"]);

			this.addSlider("Base block health modifier", {
				...ImpactDestructionBounds.blockHealthModifier,
				inputStep: 0.1,
			}).initToObjectPart(value, ["environment", "physics", "impactDestruction", "blockHealthModifier"]);

			this.addSlider("Minimal damage threshold (% from current health)", {
				...ImpactDestructionBounds.blockMinimalDamageThreshold,
				inputStep: 0.1,
			}).initToObjectPart(value, ["environment", "physics", "impactDestruction", "blockMinimalDamageThreshold"]);

			const merge = this.addToggle("Merge alike parts")
				.setDescription("Big plain builds run smoother in ride mode. Not with Impact destruction")
				.initToObjectPart(value, ["environment", "physics", "mergeParts"]);
			this.event.subscribeObservable(
				value,
				({ environment: { physics } }) => {
					const allowed = !physics.impactDestruction.enabled;
					merge.setInteractable(allowed);
					merge.setValues({ _: allowed && physics.mergeParts });
				},
				true,
			);
		}

		this.addCategory("World Physics");
		{
			const gsetsv = this.event.addObservable(
				Observables.createObservableSwitchFromObject(value, {
					earth: { environment: { physics: { customGravity: 180 } } },
					moon: { environment: { physics: { customGravity: 180 * (1.62 / 9.81) } } },
					jupiter: { environment: { physics: { customGravity: 180 * (24.79 / 9.81) } } },
					realistic: { environment: { physics: { customGravity: 9.81 * GameDefinitions.METERS_TO_STUDS } } },
					vehicle: { environment: { physics: { customGravity: 70 } } },
				}),
			);

			const gsets = this.addSwitch("Gravity Presets", [
				["earth", { name: "Earth", description: `World default of ${GameEnvironment.EarthGravity}st/s²` }],
				["moon", { name: "Moon", description: "Our closest friend in the universe" }],
				["jupiter", { name: "Jupiter", description: "Gas giant means giant gravitational forces" }],
				["realistic", { name: `"Realistic" Earth`, description: "9.81m/s²" }],
				["vehicle", { name: `Vehicles`, description: "semi-realistic preset to enhance vehicle handling" }],
			]).initToObservable(gsetsv);

			this.addSlider("Gravity", {
				min: 0,
				max: 1000,
				inputStep: 0.1,
			}).initToObjectPart(value, ["environment", "physics", "customGravity"], "value");

			this.addSlider("Air density", {
				min: 0,
				max: 5,
				inputStep: 0.05,
			})
				.setDescription("Scales air density: drag, lift, jet thrust and helium. 0 is vacuum")
				.initToObjectPart(value, ["environment", "physics", "airDensityMultiplier"], "value");

			this.addToggle("Wing heating")
				.setDescription("Extreme speed heats wings until they burn. Smooth materials heat less")
				.initToObjectPart(value, ["environment", "physics", "airHeating"]);

			const aerov = this.event.addObservable(
				Observables.createObservableSwitchFromObject(value, {
					simplified: {
						environment: { physics: { advanced_aerodynamics: false, simplified_aerodynamics: true } },
					},
					realistic: {
						environment: { physics: { advanced_aerodynamics: false, simplified_aerodynamics: false } },
					},
					fullRealistic: {
						environment: { physics: { advanced_aerodynamics: true, simplified_aerodynamics: false } },
					},
				}),
			);

			this.addSwitch("Aerodynamics", [
				["simplified", { name: "Simplified", description: "Simple custom wings script" }],
				["realistic", { name: "Realistic", description: "Roblox Fluid Forces, working on wings only" }],
				["fullRealistic", { name: "Full realistic", description: "Roblox Fluid Forces on every single block" }],
			]).initToObservable(aerov);

			this.addVector3("Wind velocity") //
				.setDescription("A bad wind simulation. Only X and Z are used. Maximum is 10000")
				.initToObjectPart(value, ["environment", "physics", "windVelocity"]);
		}

		this.addCategory("Gusts");
		{
			this.addToggle("Gusts") //
				.setDescription("Bursts of wind that push your build and character")
				.initToObjectPart(value, ["environment", "physics", "gust", "enabled"]);
			const sync = this.addToggle("Sync") //
				.setDescription("The same gusts as other players")
				.initToObjectPart(value, ["environment", "physics", "gust", "sync"]);
			const strength = this.addSlider("Strength", { min: 0, max: 200, inputStep: 1 }) //
				.setDescription("Peak gust speed in studs per second. 0 is none")
				.initToObjectPart(value, ["environment", "physics", "gust", "strength"], "value");
			const frequency = this.addSlider("Frequency", { min: 1, max: 60, inputStep: 1 }) //
				.setDescription("About how many gusts a minute")
				.initToObjectPart(value, ["environment", "physics", "gust", "frequency"], "value");

			this.event.subscribeObservable(
				value,
				({ environment }) => {
					const { enabled, sync: synced } = environment.physics.gust;
					sync.setVisibleAndEnabled(enabled);
					strength.setVisibleAndEnabled(enabled && !synced);
					frequency.setVisibleAndEnabled(enabled && !synced);
				},
				true,
			);
		}
	}
}
