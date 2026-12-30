import { BadgeService, Players, RunService, Workspace } from "@rbxts/services";
import { GameMaterials } from "engine/shared/data/Materials";
import { Element } from "engine/shared/Element";
import { ArgsSignal } from "engine/shared/event/Signal";
import { Instances } from "engine/shared/fixes/Instances";
import { MathUtils } from "engine/shared/fixes/MathUtils";
import { Objects } from "engine/shared/fixes/Objects";
import { Achievement } from "server/Achievement";
import { WheelBlockLogic } from "shared/blocks/blocks/grouped/WheelBlocks";
import { WingBlocks } from "shared/blocks/blocks/grouped/WingsBlocks";
import { LogicOverclockBlock } from "shared/blocks/blocks/LogicOverclockBlock";
import { LuaCircuitBlock } from "shared/blocks/blocks/LuaCircuitBlock";
import { MassSensorBlock } from "shared/blocks/blocks/MassSensorBlock";
import { PublicEffects } from "shared/blocks/PublicEffects";
import { BlockManager } from "shared/building/BlockManager";
import { BuildingManager } from "shared/building/BuildingManager";
import { SharedPlots } from "shared/building/SharedPlots";
import { Courses } from "shared/Courses";
import { getTriggerList } from "shared/CourseTriggers";
import { GameDefinitions } from "shared/data/GameDefinitions";
import { GameEnvironment } from "shared/data/GameEnvironment";
import { Donations } from "shared/Donations";
import { PerspectiveService } from "shared/PerspectiveService";
import { CustomRemotes } from "shared/Remotes";
import { TerrainDataInfo } from "shared/TerrainDataInfo";
import { PartUtils } from "shared/utils/PartUtils";
import type { GameMaterialId } from "engine/shared/data/Materials";
import type { AchievementClass, BaseAchievementStats } from "server/Achievement";
import type { PlayerDatabase } from "server/database/PlayerDatabase";
import type { PlayModeController } from "server/modes/PlayModeController";
import type { RideTimerController } from "server/RideTimerController";
import type { ServerPlayerController } from "server/ServerPlayerController";
import type { SpreadingFireController } from "server/SpreadingFireController";
import type { CourseName } from "shared/Courses";
import type { DonationController } from "shared/Donations";
import type { FireEffect } from "shared/effects/FireEffect";
import type { PlayerDataStorageRemotesBuilding } from "shared/remotes/PlayerDataRemotes";

const mapObject = <T extends Instance>(...path: string[]) =>
	Instances.findChild<T>(Workspace, "Map", "Unloadables", ...path);

//make triggers invisible on run
for (const f of Workspace.FindFirstChild("Triggers")?.GetChildren() ?? []) {
	f.GetChildren().forEach((v) => ((v as BasePart).Transparency = 1));
}

const hasCourse = (n: CourseName) => getTriggerList(Courses[n].folder) !== undefined;

type Hydrant = Model & { Main: BasePart & { TriggeredSound: Sound } };
const hydrants = () =>
	(mapObject<Folder>("Destructibles")?.GetChildren() ?? []).filter(
		(o): o is Hydrant =>
			o.Name === "Fire Hydrant" && Instances.findChild(o, "Main", "TriggeredSound") !== undefined,
	);

/*
	PLEASE DO NOT SPOIL THE ACHIEVEMENTS FOR OTHER PLAYERS!!!
	PLEASE DO NOT SPOIL THE ACHIEVEMENTS FOR OTHER PLAYERS!!!
	PLEASE DO NOT SPOIL THE ACHIEVEMENTS FOR OTHER PLAYERS!!!
	PLEASE DO NOT SPOIL THE ACHIEVEMENTS FOR OTHER PLAYERS!!!
	PLEASE DO NOT SPOIL THE ACHIEVEMENTS FOR OTHER PLAYERS!!!
	PLEASE DO NOT SPOIL THE ACHIEVEMENTS FOR OTHER PLAYERS!!!
	PLEASE DO NOT SPOIL THE ACHIEVEMENTS FOR OTHER PLAYERS!!!
	PLEASE DO NOT SPOIL THE ACHIEVEMENTS FOR OTHER PLAYERS!!!
	PLEASE DO NOT SPOIL THE ACHIEVEMENTS FOR OTHER PLAYERS!!!
	PLEASE DO NOT SPOIL THE ACHIEVEMENTS FOR OTHER PLAYERS!!!
	PLEASE DO NOT SPOIL THE ACHIEVEMENTS FOR OTHER PLAYERS!!!
	PLEASE DO NOT SPOIL THE ACHIEVEMENTS FOR OTHER PLAYERS!!!
	PLEASE DO NOT SPOIL THE ACHIEVEMENTS FOR OTHER PLAYERS!!!
*/

@injectable
class AchievementWelcome extends Achievement {
	constructor(@inject player: Player) {
		super(player, {
			id: "WELCOME",
			name: `Hello World!`,
			description: `Welcome to OverEngineered!`,
			imageID: "139198295499377",
		});

		this.onEnable(() => this.set({ completed: true }));
	}
}

@injectable
class AchievementDonate extends Achievement {
	constructor(@inject player: Player, @inject donations: DonationController) {
		super(player, {
			id: "DONATE",
			name: "Patron of the Arts",
			imageID: "114581487428395",
			description: `Donate any amount to the developers, or click the button ${Donations.freeClicks} times.`,
		});

		this.event.subscribe(donations.donated, (who) => {
			if (who !== player) return;
			this.set({ completed: true });
		});

		this.event.subscribe(CustomRemotes.achievements.donateClicks.invoked, (who) => {
			if (who !== player) return;
			this.set({ completed: true });
		});
	}
}

@injectable
class AchievementTheIssue extends Achievement {
	constructor(@inject player: Player) {
		super(player, {
			id: "THE_ISSUE",
			name: "DMCA abuse",
			description: "A long winded tale of legal troubles",
			hidden: true,
			imageID: "76517691012059",
		});

		// fixme: unobtainable once platform-integrated chat is enabled (required from May 2027), which leaves Chatted
		// unsupported and message text unreadable
		this.event.subscribe(player.Chatted, (msg, recv) => {
			if (recv) return;
			this.set({ completed: msg.fullLower().contains("plane crazy") });
		});
	}
}

@injectable
class AchievementLuaCircuitObtained extends Achievement {
	constructor(@inject player: Player, @inject playerDatabase: PlayerDatabase) {
		super(player, {
			id: "LUA_CIRCUIT",
			name: "Oh yeah, it's big brain time",
			description: `Obtain ${LuaCircuitBlock.displayName} by joining our community server and following instructions there.`,
			imageID: "93831558669845",
		});

		this.onEnable(() => {
			const limits = playerDatabase.get(player.UserId).blocks;
			this.set({ completed: limits?.[LuaCircuitBlock.id] !== undefined });
		});
	}
}

/** The released game opened on 2026-05-02 (00:00 UTC); anything saved before then came from the previous game */
const RELEASE_UNIX = 1777680000;
/** Beta and Pre-Beta, awarded by the original game (universe 5912710468, since deleted) */
const oldGameBadges = [660085287868968, 2652394288127295];

@injectable
class AchievementReturning extends Achievement {
	constructor(@inject player: Player, @inject playerDatabase: PlayerDatabase) {
		super(player, {
			id: "OVERENGINEERED_PLAYER",
			name: "Long Time No See",
			description: "Welcome home, OverEngineerer",
			hidden: true,
			imageID: "10993876141",
		});

		this.onEnable(() => {
			const row = playerDatabase.get(player.UserId);
			const savedBefore = (row.slots ?? []).any(
				(slot) => slot.saveTime !== undefined && slot.saveTime > 0 && slot.saveTime / 1000 < RELEASE_UNIX,
			);
			const completedBefore = Objects.values(row.achievements ?? {}).any(
				(a) => a.completionDateUnix !== undefined && a.completionDateUnix < RELEASE_UNIX,
			);
			if (savedBefore || completedBefore) {
				this.set({ completed: true });
				return;
			}

			// a player in the server can be checked for any experience's badges (Creator Docs, BadgeService)
			task.spawn(() => {
				const hasOldBadge = oldGameBadges.any((badge) => {
					const [ok, owned] = pcall(() => BadgeService.UserHasBadgeAsync(player.UserId, badge));
					return ok && owned;
				});
				if (!this.isEnabled()) return;
				if (hasOldBadge) this.set({ completed: true });
			});
		});
	}
}

// completed by the bot's grantAchievement command once /verify links the account
@injectable
class AchievementVerified extends Achievement {
	constructor(@inject player: Player) {
		super(player, {
			id: "VERIFIED",
			name: "Verified, Bona fide",
			description: "Link your Roblox account in our community server with /verify.",
		});
	}
}

abstract class AchievementPlaytime extends Achievement<{ seconds_spent: number }> {
	constructor(player: Player, data: Partial<BaseAchievementStats>, target_seconds: number) {
		//1 hour
		const target_hours = target_seconds / 60 / 60;
		super(player, {
			id: "SPEND_1_HOUR",
			name: `Spare time`,
			description: `Play for over ${target_hours} ${target_hours > 1 ? "hours" : "hour"} in total`,
			max: target_seconds,
			units: "time",
			imageID: "100755497882706",
			...data,
		});

		this.onEnable(() => {
			// getData will return 0 or undefined if run before enable
			let seconds_spent = this.getData()?.seconds_spent ?? 0;
			this.event.subscribe(Achievement.sampled, (delta) => {
				seconds_spent += delta;
				this.set({ progress: seconds_spent, seconds_spent });
			});
		});
	}
}

@injectable
class AchievementPlaytime1H extends AchievementPlaytime {
	constructor(@inject player: Player) {
		super(
			player,
			{
				id: "SPEND_1_HOUR",
				name: `Spare time`,
			},
			1 * 60 * 60,
		);
	}
}

@injectable
class AchievementPlaytime4H extends AchievementPlaytime {
	constructor(@inject player: Player) {
		super(
			player,
			{
				id: "SPEND_4_HOUR",
				name: `Time well spent`,
			},
			4 * 60 * 60,
		);
	}
}

@injectable
class AchievementPlaytime12H extends AchievementPlaytime {
	constructor(@inject player: Player) {
		super(
			player,
			{
				id: "SPEND_12_HOUR",
				name: `Master Engineer`,
			},
			12 * 60 * 60,
		);
	}
}

@injectable
class AchievementPlaytime36H extends AchievementPlaytime {
	constructor(@inject player: Player) {
		super(
			player,
			{
				id: "SPEND_36_HOUR",
				name: `Get a Life`,
				hidden: true,
			},
			36 * 60 * 60,
		);
	}
}

@injectable
class AchievementPlaytime72H extends AchievementPlaytime {
	constructor(@inject player: Player) {
		super(
			player,
			{
				id: "SPEND_72_HOUR",
				name: `Get More Life`,
				hidden: true,
			},
			72 * 60 * 60,
		);
	}
}

@injectable
class AchievementPlaytime120H extends AchievementPlaytime {
	constructor(@inject player: Player) {
		super(
			player,
			{
				id: "SPEND_120_HOUR",
				name: `Unemployed Amount of Gaming`,
				hidden: true,
			},
			120 * 60 * 60,
		);
	}
}

@injectable
class AchievementAfkTime extends Achievement {
	constructor(@inject player: Player) {
		//15 minutes
		const target_seconds = 15 * 60;
		const target_minutes = target_seconds / 60;
		super(player, {
			id: "BE_AFK_15_MINUTES",
			name: `DON'T TOUCH ANYTHING!`,
			description: `Be AFK for ${target_minutes} consecutive minutes`,
			hidden: true,
			max: target_seconds,
			units: "time",
			imageID: "100755497882706",
		});

		this.onEnable(() => {
			let seconds_record = 0;
			let isAfk = false;

			this.event.loop(1, () => {
				if (!isAfk) return;
				seconds_record++;
				this.set({ progress: seconds_record });
			});

			this.event.subscribe(CustomRemotes.achievements.isAfk.invoked, (invoker, afk) => {
				if (invoker !== player) return;
				isAfk = afk;

				if (!afk) {
					seconds_record = 0;
					this.set({ progress: seconds_record });
				}
			});
		});
	}
}

@injectable
class AchievementWingScale extends Achievement<{}> {
	constructor(@inject player: Player, @inject plots: SharedPlots, @inject plot: PlayerDataStorageRemotesBuilding) {
		super(player, {
			id: "WING_SCALE",
			name: `Must've been the wind...`,
			description: `Scale a wing block to be 0.05 studs in thickness`,
			hidden: true,
			units: "precise",
			imageID: "76517691012059",
		});

		this.event.subscribe(plot.editBlocks.processed, (player, a) => {
			const id = plots.getPlotComponent(a.plot).ownerId.get();
			if (!id) return;

			const p = Players.GetPlayerByUserId(id);
			if (p !== player) return;

			const wingIDs = WingBlocks.map((block) => block.id);
			for (const ebr of a.blocks) {
				const blockId = BlockManager.getBlockDataByBlockModel(ebr.instance).id;
				if (wingIDs.contains(blockId)) {
					if (MathUtils.round(ebr.scale?.Y ?? 0, 0.01) === 0.17) {
						this.set({ completed: true });
					}
				}
			}
		});
	}
}

@injectable
class AchievementScaleAnything extends Achievement {
	constructor(@inject player: Player, @inject plots: SharedPlots, @inject plot: PlayerDataStorageRemotesBuilding) {
		super(player, {
			id: "SCALE_ANYTHING",
			name: `A whole new world of possibilities!`,
			description: `Think outside of the box? Why not just resize the box!`,
			imageID: "92568083216760",
		});

		if (!plot) return;
		this.event.subscribe(plot.editBlocks.processed, (player, a) => {
			const id = plots.getPlotComponent(a.plot).ownerId.get();
			if (!id) return;

			const p = Players.GetPlayerByUserId(id);
			if (p !== player) return;

			let scaled = false;
			for (const block of a.blocks) {
				const scl = BlockManager.getBlockDataByBlockModel(block.instance).scale ?? Vector3.one;
				if (scl !== Vector3.one) {
					scaled = true;
					break;
				}
			}
			this.set({ completed: scaled });
		});
	}
}

@injectable
class AchievementClearPlot extends Achievement {
	constructor(@inject player: Player, @inject plots: SharedPlots, @inject plot: PlayerDataStorageRemotesBuilding) {
		super(player, {
			id: "CLEAR_PLOT",
			name: `Back to the Drawing Board`,
			description: `A monkey cannot reach space by climbing progressively taller trees`,
			imageID: "12539349041",
		});

		if (!plot) return;
		this.event.subscribe(plot.deleteBlocks.processed, (player, a) => {
			const id = plots.getPlotComponent(a.plot).ownerId.get();
			if (!id) return;

			const p = Players.GetPlayerByUserId(id);
			if (p !== player) return;

			if (a.blocks === "all") this.set({ completed: true });
		});
	}
}

@injectable
class AchievementColliderTool extends Achievement {
	constructor(@inject player: Player, @inject plots: SharedPlots, @inject plot: PlayerDataStorageRemotesBuilding) {
		super(player, {
			id: "COLLIDER_TOOL",
			name: `Collision Engineers`,
			description: `All the atoms perfectly aligned to phase through one other.`,
			imageID: "120643910113970",
		});

		if (!plot) return;
		this.event.subscribe(plot.recollide.processed, (player, a) => {
			const id = plots.getPlotComponent(a.plot).ownerId.get();
			if (!id) return;

			const p = Players.GetPlayerByUserId(id);
			if (p !== player) return;

			for (const block of a.datas) {
				if (!block.enabled) {
					this.set({ completed: true });
					break;
				}
			}
		});
	}
}

@injectable
class AchievementInvisible extends Achievement {
	constructor(@inject player: Player, @inject plots: SharedPlots, @inject plot: PlayerDataStorageRemotesBuilding) {
		super(player, {
			id: "INVISIBLE_BLOCK",
			name: `Where'd it go?`,
			description: `Set the alpha of any block to 0`,
			imageID: "124389001568242",
		});

		if (!plot) return;
		this.event.subscribe(plot.paintBlocks.processed, (player, a) => {
			const id = plots.getPlotComponent(a.plot).ownerId.get();
			if (!id) return;

			const p = Players.GetPlayerByUserId(id);
			if (p !== player) return;

			if (a.color?.alpha === 0) {
				this.set({ completed: true });
			}
		});
	}
}

@injectable
class AchievementInvisibleBox extends Achievement {
	constructor(@inject player: Player, @inject plots: SharedPlots, @inject plot: PlayerDataStorageRemotesBuilding) {
		super(player, {
			id: "INVISIBLE_BOX",
			name: `INVISIBLE... INVISIBLE...`,
			description: "Has the memory gone? Are you feeling numb? Or have I become INVISIBLE?",
			hidden: true,
			imageID: "134462992139717",
		});

		if (!plot) return;
		this.event.subscribe(plot.paintBlocks.processed, (player, a) => {
			const id = plots.getPlotComponent(a.plot).ownerId.get();
			if (!id) return;

			const p = Players.GetPlayerByUserId(id);
			if (p !== player) return;

			if (a.color?.alpha !== 0) return;
			if (a.material !== GameMaterials.of(Enum.Material.Cardboard)) return;
			this.set({ completed: true });
		});
	}
}

abstract class AchievementHeightRecord extends Achievement<{ height_record: number }> {
	constructor(player: Player, name: string, description: string, targetHeight: number, hidden: boolean = false) {
		super(player, {
			id: `HEIGHT_TARGET_${targetHeight}`,
			name,
			description: `${description} (${targetHeight} studs traveled)`,
			max: targetHeight,
			hidden,
			imageID: "105060915517150",
		});

		this.onEnable(() => {
			let height_record = this.getData()?.height_record ?? 0;
			this.event.subscribe(Achievement.sampled, () => {
				const character = PerspectiveService.rootOf(player);
				if (!character) return;

				height_record = math.max(character.Position.Y - GameDefinitions.HEIGHT_OFFSET, height_record);
				this.set({ progress: height_record, height_record });
			});
		});
	}
}

@injectable
class AchievementHeightRecord25k extends AchievementHeightRecord {
	constructor(@inject player: Player) {
		super(player, `Space tourism`, `Leave the atmosphere`, 25_000);
	}
}

@injectable
class AchievementHeightRecord75k extends AchievementHeightRecord {
	constructor(@inject player: Player) {
		super(player, `SPAAAAACE`, `Deeper into the void!`, 75_000);
	}
}

@injectable
class AchievementHeightRecord150k extends AchievementHeightRecord {
	constructor(@inject player: Player) {
		super(player, `Deepfried space`, `Things are wobbly over here`, 150_000);
	}
}

@injectable
class AchievementHeightRecord500k extends AchievementHeightRecord {
	constructor(@inject player: Player) {
		super(player, `Outer Spaced`, `Long trip home`, 500_000, true);
	}
}

@injectable
class AchievementFallenStar extends Achievement {
	constructor(@inject player: Player) {
		super(player, {
			id: "FALLEN_STAR",
			name: "Fallen Star",
			description: "Fall from space to below 100 studs",
			imageID: "105060915517150", // fixme: the height records' image as a placeholder
		});

		let modes: PlayModeController | undefined;
		this.$onInjectAuto((playModeController: PlayModeController) => (modes = playModeController));

		this.onEnable(() => {
			// only a fall made in ride mode throughout: a respawn or a build mode teleport to the plot is not a descent
			let fromSpace = false;
			this.event.subscribe(player.CharacterAdded, () => (fromSpace = false));
			this.event.subscribe(Achievement.sampled, () => {
				if (modes?.getPlayerMode(player) !== "ride") {
					fromSpace = false;
					return;
				}

				const character = PerspectiveService.rootOf(player);
				if (!character) return;

				const height = character.Position.Y - GameDefinitions.HEIGHT_OFFSET;
				if (height >= GameEnvironment.ZeroGravityHeight) fromSpace = true;
				else if (fromSpace && height < 100) this.set({ completed: true });
			});
		});
	}
}

abstract class AchievementSpeedRecord extends Achievement<{ time_record: number }> {
	constructor(player: Player, name: string, targetSpeed: number, hidden = false) {
		super(player, {
			id: `SPEED_TARGET_${targetSpeed}`,
			name: name,
			description: `Reach speed over ${targetSpeed} studs/second in horizontal axis for 3 seconds`,
			hidden,
			max: 3,
			units: "time",
			imageID: "84161963549773",
		});

		this.onEnable(() => {
			let counter = 0;
			let time_record = this.getData()?.time_record ?? 0;
			this.event.subscribe(Achievement.sampled, (delta) => {
				const character = PerspectiveService.rootOf(player);
				if (!character) return (counter = 0);

				//exclude Y axis becuase it can be abused by helium and other things
				// should angular velocity really be included? No.
				const speed = character.AssemblyLinearVelocity.apply((v, a) => (a === "Y" ? 0 : v)).Magnitude;

				if (speed < targetSpeed) return (counter = 0);

				time_record = math.max((counter += delta), time_record);
				this.set({ progress: counter, time_record });
			});
		});
	}
}

@injectable
class AchievementSpeedRecord1k extends AchievementSpeedRecord {
	constructor(@inject player: Player) {
		super(player, `A bit fast, eh?`, 1000);
	}
}

@injectable
class AchievementSpeedRecord5k extends AchievementSpeedRecord {
	constructor(@inject player: Player) {
		super(player, `4.114 Machs doesn't sound like a lot`, 5000);
	}
}

@injectable
class AchievementSpeedRecord15k extends AchievementSpeedRecord {
	constructor(@inject player: Player) {
		super(player, `BRO WHERE ARE WE GOING?!`, 15_000, true);
	}
}

@injectable
class AchievementSpeedRecord50k extends AchievementSpeedRecord {
	constructor(@inject player: Player) {
		super(player, `Typical High Speed Fan`, 50_000, true);
	}
}

@injectable
class AchievementSpeedRecord100k extends AchievementSpeedRecord {
	constructor(@inject player: Player) {
		super(player, `Lightspeed Enjoyer`, 150_000, true);
	}
}

abstract class AchievementRotationalSpeedRecord extends Achievement<{ time_record: number }> {
	constructor(player: Player, name: string, targetSpeed: number, hidden = false) {
		super(player, {
			id: `SPEED_TARGET_${targetSpeed}`,
			name: name,
			description: `Reach rotational speed over ${targetSpeed} radians/second for 5 seconds`,
			hidden,
			max: 5,
			units: "time",
			imageID: "92339654002947",
		});

		this.onEnable(() => {
			let counter = 0;
			let time_record = this.getData()?.time_record ?? 0;
			this.event.subscribe(Achievement.sampled, (delta) => {
				const character = PerspectiveService.rootOf(player);
				if (!character) return (counter = 0);
				const speed = character.AssemblyAngularVelocity.Magnitude;

				if (speed < targetSpeed) return (counter = 0);

				time_record = math.max((counter += delta), time_record);
				this.set({ progress: counter, time_record });
			});
		});
	}
}

@injectable
class AchievementRotationalSpeedRecord50 extends AchievementRotationalSpeedRecord {
	constructor(@inject player: Player) {
		super(player, `A little woozy`, 50);
	}
}

@injectable
class AchievementRotationalSpeedRecord150 extends AchievementRotationalSpeedRecord {
	constructor(@inject player: Player) {
		super(player, `Getting dizzy`, 150);
	}
}

@injectable
class AchievementRotationalSpeedRecord1500 extends AchievementRotationalSpeedRecord {
	constructor(@inject player: Player) {
		super(player, `I think I'm gonna vomit`, 1500, true);
	}
}

@injectable
class AchievementRotationalSpeedRecord9K extends AchievementRotationalSpeedRecord {
	constructor(@inject player: Player) {
		super(player, `IT'S OVER 9000!!!`, 9000, true);
	}
}

@injectable
class AchievementCatchOnFire extends Achievement {
	constructor(@inject player: Player, @inject fireffect: FireEffect, @inject plots: SharedPlots) {
		super(player, {
			id: "CATCH_ON_FIRE",
			name: "OverCooked!",
			description: "Better call the fire department! (We don't have one)",
			imageID: "89747760666734",
		});

		this.event.subscribe(fireffect.event.s2c.sent, (_, args) => {
			const owner = plots.tryGetPlotComponentByDescendant(args.part)?.ownerId?.get();
			if (!owner) return;

			this.set({ completed: owner === player.UserId });
		});
	}
}

@injectable
class AchievementWheelOnFire extends Achievement {
	constructor(
		@inject player: Player,
		@inject fireffect: FireEffect,
		@inject plots: SharedPlots,
		@inject blockList: BlockList,
	) {
		super(player, {
			id: "WHEEL_ON_FIRE",
			name: "Wheels of Fire",
			description: "Took blazing the trail too literally",
			imageID: "89747760666734",
		});

		this.event.subscribe(fireffect.event.s2c.sent, (_, args) => {
			const id = BlockManager.getBlockDataByPart(args.part)?.id;
			// only complete wheels + tires, rims excluded
			if (!id || blockList.blocks[id]?.logic?.ctor !== WheelBlockLogic) return;

			const owner = plots.tryGetPlotComponentByDescendant(args.part)?.ownerId?.get();
			if (!owner) return;

			this.set({ completed: owner === player.UserId });
		});
	}
}

abstract class AchievementMassSensor extends Achievement<{ target_mass: number }> {
	constructor(player: Player, name: string, desc: string, targetMass: number) {
		super(player, {
			id: `MASS_GAMING${desc}`,
			name,
			description: `Measure a mass of ${desc} RMU with a mass sensor`,
			max: targetMass,
			imageID: "107937705270413",
			hidden: true,
		});
		this.$onInjectAuto((playModeController: PlayModeController) => {
			this.event.subscribe(CustomRemotes.modes.setOnClient.sent, () => {
				const mode = playModeController.getPlayerMode(player);
				if (mode !== "ride") return;

				const allBlocks = SharedPlots.instance.getPlotComponentByOwnerID(player.UserId).getBlocks();

				for (const model of allBlocks) {
					if (BlockManager.getBlockDataByBlockModel(model).id === MassSensorBlock.id) {
						let mass = 0;
						for (const block of BuildingManager.getMachineBlocks(model)) {
							PartUtils.applyToAllDescendantsOfType("BasePart", block, (desc) => {
								mass += desc.Mass;
							});
						}
						this.set({ progress: mass, target_mass: targetMass });
					}
				}
			});
		});
	}
}

@injectable
class AchievementMassSensor100K extends AchievementMassSensor {
	constructor(@inject player: Player) {
		super(player, "Lighter than your mom lol", "100K", 100_000);
	}
}

@injectable
class AchievementMassSensor1M extends AchievementMassSensor {
	constructor(@inject player: Player) {
		super(player, "Mass Gaming, samyy moshnyy", "1M", 1_000_000);
	}
}

@injectable
class AchievementOverclock extends Achievement {
	constructor(@inject player: Player, @inject playModeController: PlayModeController, @inject plots: SharedPlots) {
		super(player, {
			id: "USE_OVERCLOCK",
			name: "OverClocked!",
			description: "What's that noise? OHHH MY PC",
			imageID: "75746597939007",
		});

		// Rescan the plot on ride entry rather than tracking place/delete — this also catches an overclock
		// block that arrived via a slot load, which fires no placeBlocks event.
		this.event.subscribe(CustomRemotes.modes.setOnClient.sent, () => {
			if (playModeController.getPlayerMode(player) !== "ride") return;

			const blocks = plots.getPlotComponentByOwnerID(player.UserId).getBlocks();
			const hasOverClock = blocks.any((m) => BlockManager.manager.id.get(m) === LogicOverclockBlock.id);
			this.set({ completed: hasOverClock });
		});
	}
}

/** Completed by a run of one of the courses without corner cuts, finished within `seconds` when there is a limit */
abstract class AchievementCourseRun extends Achievement {
	constructor(
		player: Player,
		rideTimer: RideTimerController,
		data: BaseAchievementStats,
		seconds: number | undefined,
		course: CourseName,
	) {
		super(player, data);

		this.event.subscribe(rideTimer.finished, (runner, finished, ms, cuts) => {
			if (runner !== player || finished !== course || cuts > 0) return;
			if (seconds !== undefined && ms > seconds * 1000) return;

			this.set({ completed: true });
		});
	}
}

//may be will be used some day
const getExtremesOfArray = (arr: number[]): LuaTuple<[number, number]> => $tuple(math.min(...arr), math.max(...arr));

@injectable
class AchievementAirRingsEasy extends AchievementCourseRun {
	static readonly available = () => hasCourse("AirRingsEasy");

	constructor(@inject player: Player, @inject rideTimer: RideTimerController) {
		super(
			player,
			rideTimer,
			{
				id: `AIR_COURSE_EASY`,
				name: "Flight School Graduate",
				description: `Finish easy difficulty air course`,
				imageID: "101267722343574",
			},
			undefined,
			"AirRingsEasy",
		);
	}
}

@injectable
class AchievementRacetrack extends AchievementCourseRun {
	static readonly available = () => hasCourse("Racetrack");

	constructor(@inject player: Player, @inject rideTimer: RideTimerController) {
		super(
			player,
			rideTimer,
			{
				id: "COURSE_RACETRACK",
				name: "Checkered Flag",
				description: "Finish the Race Track without cutting a corner",
				imageID: "103876818849553",
			},
			undefined,
			"Racetrack",
		);
	}
}

@injectable
class AchievementRacetrack2m extends AchievementCourseRun {
	static readonly available = () => hasCourse("Racetrack");

	constructor(@inject player: Player, @inject rideTimer: RideTimerController) {
		super(
			player,
			rideTimer,
			{
				id: "COURSE_RACETRACK_120",
				name: "Finding the Line",
				description: "Finish the Race Track cleanly in 2 minutes or less",
				imageID: "103876818849553",
			},
			120,
			"Racetrack",
		);
	}
}

@injectable
class AchievementRacetrack1m30 extends AchievementCourseRun {
	static readonly available = () => hasCourse("Racetrack");

	constructor(@inject player: Player, @inject rideTimer: RideTimerController) {
		super(
			player,
			rideTimer,
			{
				id: "COURSE_RACETRACK_90",
				name: "Purple Sector",
				description: "Finish the Race Track cleanly in 1 minute 30 or less",
				imageID: "103876818849553",
			},
			90,
			"Racetrack",
		);
	}
}

@injectable
class AchievementRacetrack1m04 extends AchievementCourseRun {
	static readonly available = () => hasCourse("Racetrack");

	constructor(@inject player: Player, @inject rideTimer: RideTimerController) {
		super(
			player,
			rideTimer,
			{
				id: "COURSE_RACETRACK_64",
				name: "Track Record",
				description: "Finish the Race Track cleanly in 1:04.391 or less",
				hidden: true,
				imageID: "103876818849553",
			},
			64.391,
			"Racetrack",
		);
	}
}

@injectable
class AchievementTurnpikeUp extends AchievementCourseRun {
	static readonly available = () => hasCourse("TurnpikeUp");

	constructor(@inject player: Player, @inject rideTimer: RideTimerController) {
		super(
			player,
			rideTimer,
			{
				id: "COURSE_TURNPIKE_UP",
				name: "Uphill Battle",
				description: "Finish Turnpike Uphill without cutting a corner",
				imageID: "103876818849553",
			},
			undefined,
			"TurnpikeUp",
		);
	}
}

@injectable
class AchievementTurnpikeDown extends AchievementCourseRun {
	static readonly available = () => hasCourse("TurnpikeDown");

	constructor(@inject player: Player, @inject rideTimer: RideTimerController) {
		super(
			player,
			rideTimer,
			{
				id: "COURSE_TURNPIKE_DOWN",
				name: "All Downhill from Here",
				description: "Finish Turnpike Downhill without cutting a corner",
				imageID: "103876818849553",
			},
			undefined,
			"TurnpikeDown",
		);
	}
}

@injectable
class AchievementTurnpikeUp4m extends AchievementCourseRun {
	static readonly available = () => hasCourse("TurnpikeUp");

	constructor(@inject player: Player, @inject rideTimer: RideTimerController) {
		super(
			player,
			rideTimer,
			{
				id: "COURSE_TURNPIKE_UP_240",
				name: "Express Lane",
				description: "Finish Turnpike Uphill cleanly in 4 minutes or less",
				imageID: "103876818849553",
			},
			240,
			"TurnpikeUp",
		);
	}
}

@injectable
class AchievementTurnpikeUp3m extends AchievementCourseRun {
	static readonly available = () => hasCourse("TurnpikeUp");

	constructor(@inject player: Player, @inject rideTimer: RideTimerController) {
		super(
			player,
			rideTimer,
			{
				id: "COURSE_TURNPIKE_UP_180",
				name: "No Speed Limit",
				description: "Finish Turnpike Uphill cleanly in 3 minutes or less",
				imageID: "103876818849553",
			},
			180,
			"TurnpikeUp",
		);
	}
}

@injectable
class AchievementTougeUp extends AchievementCourseRun {
	static readonly available = () => hasCourse("TougeUp");

	constructor(@inject player: Player, @inject rideTimer: RideTimerController) {
		super(
			player,
			rideTimer,
			{
				id: "COURSE_TOUGE_UP",
				name: "Mountain Goat",
				description: "Finish Touge Uphill without cutting a corner",
				imageID: "103876818849553",
			},
			undefined,
			"TougeUp",
		);
	}
}

@injectable
class AchievementTougeDown extends AchievementCourseRun {
	static readonly available = () => hasCourse("TougeDown");

	constructor(@inject player: Player, @inject rideTimer: RideTimerController) {
		super(
			player,
			rideTimer,
			{
				id: "COURSE_TOUGE_DOWN",
				name: "Tofu Delivery",
				description: "Finish Touge Downhill without cutting a corner",
				imageID: "103876818849553",
			},
			undefined,
			"TougeDown",
		);
	}
}

abstract class AchievementFindGetNearObject extends Achievement {
	constructor(
		player: Player,
		data: BaseAchievementStats,
		targetObject: BasePart | UnionOperation | undefined,
		activationDistance: number,
	) {
		super(player, data);

		let counter = 0;
		this.event.subscribe(Achievement.sampled, (delta) => {
			const character = PerspectiveService.rootOf(player);

			if (!character || !targetObject) {
				counter = 0;
				return;
			}

			// same result, purposefully separated conditions
			if (character.Position.sub(targetObject.Position).Magnitude > activationDistance) {
				counter = 0;
				return;
			}

			counter += delta;

			this.set({ progress: counter });
		});
	}
}

@injectable
class AchievementFindBanana extends AchievementFindGetNearObject {
	static readonly available = () => mapObject<Model>("Space Objects", "Banana")?.PrimaryPart !== undefined;

	constructor(@inject player: Player) {
		super(
			player,
			{
				id: "FIND_BANANA",
				name: "Completely bananas!",
				description: "Find the banana!",
				hidden: true,
				max: 4,
				imageID: "132805406903978",
			},
			mapObject<Model>("Space Objects", "Banana")?.PrimaryPart,
			40,
		);
	}
}

@injectable
class AchievementFindUFO extends AchievementFindGetNearObject {
	static readonly available = () => mapObject<Model>("Space Objects", "UFO")?.PrimaryPart !== undefined;

	constructor(@inject player: Player) {
		super(
			player,
			{
				id: "FIND_UFO",
				name: "I Want to Believe!",
				description: "Find the UFO!",
				hidden: true,
				max: 4,
				imageID: "110520480308001",
			},
			mapObject<Model>("Space Objects", "UFO")?.PrimaryPart,
			150,
		);
	}
}

const findCee = () => mapObject<Model>("Cargo Port", "Props", "Cee");

const CEE_HOME_RADIUS = 20; // studs
const CEE_FALLEN_HEIGHT = 1; // studs below where Cee stands; a shove along the ledge lowers them by about half
/** Cee is only watched this long after a touch, and from leaving the crane until put back */
const CEE_WATCH_SECONDS = 3;
const CEE_FLOAT_HEIGHT = 3; // studs, a swimmer's root part stays above the surface
const CEE_WET_SECONDS = 5;
const CEE_SCREAM_ID = "rbxassetid://114649226298771";
/** The last of the three screams in the audio, in seconds */
const CEE_SCREAM_REGION = new NumberRange(6.1, 8.1);
const CEE_SCREAM_FULL_VOLUME = 60; // studs
/** Until Cee is put back after leaving the crane without reaching the water: destroyed, carried off or on the quay */
const CEE_LOST_SECONDS = 30;

/** Fired with the player who touched Cee last, themselves or with their build, once Cee is in the water */
let ceeSplashed: ArgsSignal<[player: Player]> | undefined;
/** Starts watching Cee on the first call; one for the whole server, as every player pushes the same one */
const watchCee = (): ArgsSignal<[player: Player]> => {
	if (ceeSplashed) return ceeSplashed;

	const splashed = (ceeSplashed = new ArgsSignal<[player: Player]>());
	let cee = findCee()!;
	const template = cee.Clone();
	const props = cee.Parent;
	const home = cee.PrimaryPart!.Position;

	let lastTouch: Player | undefined;
	let lastTouchAt = 0;
	let watching: RBXScriptConnection | undefined;
	let secondsAway = 0;
	let wet = false;
	let screamed = false;
	let scream: Sound | undefined;

	const listen = () => {
		for (const part of cee.GetDescendants()) {
			if (!part.IsA("BasePart")) continue;

			part.Touched.Connect((hit) => {
				if (wet) return;

				const block = BlockManager.tryGetBlockModelByPart(hit);
				const owner = block && PublicEffects.ownerOf(block);
				const character = hit.FindFirstAncestorWhichIsA("Model");
				const player =
					(owner !== undefined ? Players.GetPlayerByUserId(owner) : undefined) ??
					(character && Players.GetPlayerFromCharacter(character));
				if (!player) return;

				lastTouch = player;
				lastTouchAt = os.clock();
				// made on the first touch rather than the fall, so every client has loaded the audio by then
				scream ??= Element.create("Sound", {
					SoundId: CEE_SCREAM_ID,
					PlaybackRegionsEnabled: true,
					PlaybackRegion: CEE_SCREAM_REGION,
					Volume: 1,
					RollOffMinDistance: CEE_SCREAM_FULL_VOLUME,
					Parent: cee.PrimaryPart,
				});
				watching ??= RunService.PostSimulation.Connect(watch);
			});
		}
	};

	const watch = (delta: number) => {
		const root = cee.PrimaryPart;
		const position = root?.Position;
		if (!screamed && root && root.Position.Y < home.Y - CEE_FALLEN_HEIGHT) {
			screamed = true;
			scream?.Play();
		}
		if (!screamed && position && position.sub(home).Magnitude < CEE_HOME_RADIUS) {
			secondsAway = 0;
			if (os.clock() - lastTouchAt < CEE_WATCH_SECONDS) return;

			watching?.Disconnect();
			watching = undefined;
			return;
		}

		secondsAway += delta;
		if (!wet && position && position.Y < TerrainDataInfo.waterLevel + CEE_FLOAT_HEIGHT) {
			wet = true;
			secondsAway = 0;
			if (lastTouch?.Parent) splashed.Fire(lastTouch);
		}
		if (secondsAway < (wet ? CEE_WET_SECONDS : CEE_LOST_SECONDS)) return;

		watching?.Disconnect();
		watching = undefined;
		cee.Destroy();
		cee = template.Clone();
		cee.Parent = props;
		lastTouch = undefined;
		secondsAway = 0;
		wet = false;
		screamed = false;
		scream = undefined;
		listen();
	};
	listen();

	return splashed;
};

@injectable
class AchievementPushCee extends Achievement {
	static readonly available = () => ceeSplashed !== undefined || findCee() !== undefined;

	constructor(@inject player: Player) {
		super(player, {
			id: "CEE_SPLASH",
			name: "Lost at Cee",
			description: "Push Cee off the port crane into the water, how rude >:(",
			imageID: "137225554885751",
			hidden: true,
		});

		this.event.subscribe(watchCee(), (pusher) => {
			if (pusher !== player) return;
			this.set({ completed: true });
		});
	}
}

@injectable
class AchievementBreakSomething extends Achievement {
	static readonly available = () => !hydrants().isEmpty();

	constructor(@inject player: Player) {
		super(player, {
			id: "BREAK_MAP_DESTRUCTABLE",
			name: "Breaking Change",
			description: "Break a hydrant or something, or be near when it happens",
			imageID: "79485719904367",
		});

		const activationDistance = 15;
		for (const obj of hydrants()) {
			this.event.subscribe(obj.Main.TriggeredSound.Played, () => {
				const character = PerspectiveService.rootOf(player);
				if (!character) return;
				this.set({ completed: character.Position.sub(obj.Main.Position).Magnitude < activationDistance });
			});
		}
	}
}

@injectable
class AchievementFOVMax extends Achievement {
	constructor(@inject player: Player, @inject serverPlayerController: ServerPlayerController) {
		super(player, {
			id: "FOV_MAX",
			name: "Quake pro",
			description: "Set your FOV to the maximum value",
			hidden: true,
			max: 120,
			imageID: "129519370592474",
		});

		this.event.subscribe(serverPlayerController.remotes.player.updateSettings.invoked, (p, s) => {
			if (p !== player) return;
			if (!s.graphics?.camera?.fov) return;
			this.set({ progress: s.graphics.camera.fov });
		});
	}
}

@injectable
class AchievementFOVMin extends Achievement {
	constructor(@inject player: Player, @inject serverPlayerController: ServerPlayerController) {
		super(player, {
			id: "FOV_MIN",
			name: "Eye Spy!",
			description: "Set your FOV to the minimum value",
			hidden: true,
			max: 100,
			imageID: "80192428651955",
		});

		this.event.subscribe(serverPlayerController.remotes.player.updateSettings.invoked, (p, s) => {
			if (p !== player) return;
			if (!s.graphics?.camera?.fov) return;
			this.set({ progress: math.max(0, 100 / s.graphics.camera.fov) });
		});
	}
}

abstract class AchievementBlocksPlacedPlaceholder extends Achievement<{ placedBlocks: number }> {
	constructor(player: Player, plot: PlayerDataStorageRemotesBuilding, info: Partial<BaseAchievementStats>) {
		super(player, {
			id: "PLACED_BLOCKS_PLACEHOLDER",
			name: "Placed Blocks Achievement Placeholder",
			description: `Place ${info.max} blocks in total`,
			hidden: false,
			max: 0,
			imageID: "80735728329955",
			units: "precise",
			...info,
		});

		this.onEnable(() => {
			let placedBlocks = this.getData()?.placedBlocks ?? 0;
			this.event.subscribe(plot.placeBlocks.processed, (p, _, response) => {
				if (p !== player) return;
				placedBlocks += response.uuids.size();
				this.set({ progress: placedBlocks, placedBlocks });
			});
		});
	}
}

@injectable
class AchievementTutorial extends Achievement {
	constructor(@inject player: Player) {
		super(player, {
			id: "TUTORIAL_FINISHED",
			name: "So it begins..",
			description: "Finish the basic tutorial.",
		});

		this.event.subscribe(CustomRemotes.tutorial.finished.invoked, (sender) => {
			if (sender !== player) return;
			this.set({ completed: true });
		});
	}
}

// the names of the tutorials players can start, as the client's TutorialDescription.name gives them
const allTutorials = ["Basics/plane", "Vehicles/quadcopter", "Vehicles/suspension car"];

@injectable
class AchievementAllTutorials extends Achievement<{ tutorials_finished: string[] }> {
	constructor(@inject player: Player) {
		super(player, {
			id: "ALL_TUTORIALS_FINISHED",
			name: "Booksmart",
			description: "Finish every tutorial.",
			max: allTutorials.size(),
			units: "precise",
		});

		this.onEnable(() => {
			const finished = new Set(this.getData()?.tutorials_finished ?? []);
			const record = () => {
				const tutorials_finished = [...finished];
				this.set({ progress: tutorials_finished.size(), tutorials_finished });
			};
			// a merge after a lost session keeps the larger progress, not the union's size
			if (finished.size() !== (this.getData()?.progress ?? 0)) record();

			let running: string | undefined;

			this.event.subscribe(CustomRemotes.tutorial.progress.invoked, (sender, { tutorial }) => {
				if (sender !== player) return;
				running = tutorial;
			});
			this.event.subscribe(CustomRemotes.tutorial.finished.invoked, (sender) => {
				if (sender !== player || running === undefined || !allTutorials.includes(running)) return;

				finished.add(running);
				record();
			});
		});
	}
}

@injectable
class AchievementBlocksPlaced_100 extends AchievementBlocksPlacedPlaceholder {
	constructor(@inject player: Player, @inject plot: PlayerDataStorageRemotesBuilding) {
		super(player, plot, {
			id: "PLACED_BLOCKS_100",
			name: "Playing with bricks",
			max: 100,
		});
	}
}

@injectable
class AchievementBlocksPlaced_1K extends AchievementBlocksPlacedPlaceholder {
	constructor(@inject player: Player, @inject plot: PlayerDataStorageRemotesBuilding) {
		super(player, plot, {
			id: "PLACED_BLOCKS_1K",
			name: "Builder",
			max: 1000,
		});
	}
}

@injectable
class AchievementBlocksPlaced_10K extends AchievementBlocksPlacedPlaceholder {
	constructor(@inject player: Player, @inject plot: PlayerDataStorageRemotesBuilding) {
		super(player, plot, {
			id: "PLACED_BLOCKS_10K",
			name: "Mason Worker",
			max: 10_000,
			hidden: true,
		});
	}
}

@injectable
class AchievementBlocksPlaced_100K extends AchievementBlocksPlacedPlaceholder {
	constructor(@inject player: Player, @inject plot: PlayerDataStorageRemotesBuilding) {
		super(player, plot, {
			id: "PLACED_BLOCKS_100K",
			name: "Bricklayer",
			max: 100_000,
			hidden: true,
		});
	}
}

@injectable
class AchievementFireExtinguished extends Achievement {
	constructor(@inject player: Player, @inject spreadingFire: SpreadingFireController) {
		super(player, {
			id: "FIRE_EXTINGUISH",
			name: "Wee woo!",
			description: "Put out a fire",
			hidden: false,
			imageID: "95009037532190",
		});

		// Fired by the server fire controller only when a detonation actually put out a burning part.
		this.event.subscribe(spreadingFire.extinguished, (extinguisher) => {
			if (extinguisher !== player) return;
			this.set({ completed: true });
		});
	}
}

@injectable
class AchievementPlayerExtinguished extends Achievement {
	constructor(@inject player: Player, @inject spreadingFire: SpreadingFireController) {
		super(player, {
			id: "PLAYER_EXTINGUISH",
			name: "Stop, Drop, and Roll",
			description: "Extinguish a burning player",
			hidden: true,
			imageID: "95009037532190",
		});

		// granted to the extinguisher; only worked once players could actually catch fire
		this.event.subscribe(spreadingFire.extinguished, (extinguisher, _blocks, playersExtinguished) => {
			if (extinguisher !== player) return;
			if (playersExtinguished.isEmpty()) return;
			this.set({ completed: true });
		});
	}
}

@injectable
class AchievementEveryMaterial extends Achievement {
	constructor(
		@inject player: Player,
		@inject plots: SharedPlots,
		@inject building: PlayerDataStorageRemotesBuilding,
		@inject serverPlayerController: ServerPlayerController,
	) {
		super(player, {
			id: "EVERY_MATERIAL",
			name: "How did we get here?",
			description: "Have a block of every material on your plot at the same time",
			hidden: true,
			max: GameMaterials.builtInPickable.size(),
			units: "precise",
			imageID: "92371646247437",
		});

		// remove() can't read a destroyed/repainted instance — it finds the owner set via Set.delete
		const materialBlocks = new Map<GameMaterialId, Set<BlockModel>>();

		const add = (block: BlockModel) => {
			const mat = BlockManager.manager.material.get(block);
			// only count materials the target set (builtInPickable) includes, so an out-of-set material
			// can't inflate the distinct count to the max without genuinely having every allowed material
			if (!GameMaterials.builtInPickable.includes(mat)) return;
			materialBlocks.getOrSet(mat, () => new Set()).add(block);
		};
		const remove = (block: BlockModel) => {
			for (const [mat, blocks] of materialBlocks) {
				if (!blocks.delete(block)) continue;
				if (blocks.size() === 0) materialBlocks.delete(mat);
				break;
			}
		};
		const check = () => this.set({ progress: materialBlocks.size() });
		const rescan = () => {
			materialBlocks.clear();
			// a slot load can finish after the player has left and the plot is no longer theirs
			const plot = plots.tryGetPlotByOwnerID(player.UserId);
			if (!plot) return;

			for (const block of plot.getBlocks()) add(block);
			check();
		};

		const isOwnPlot = (plot: PlotModel) => plots.getPlotComponent(plot).ownerId.get() === player.UserId;

		this.event.subscribe(building.placeBlocks.processed, (_, arg, response) => {
			if (!isOwnPlot(arg.plot)) return;
			const plot = plots.getPlotComponent(arg.plot);
			for (const uuid of response.uuids) {
				const block = plot.tryGetBlock(uuid);
				if (block) add(block);
			}
			check();
		});

		this.event.subscribe(building.deleteBlocks.processed, (_, arg) => {
			if (!isOwnPlot(arg.plot)) return;
			if (arg.blocks === "all") {
				materialBlocks.clear();
				check();
				return;
			}

			for (const block of arg.blocks) remove(block);
			check();
		});

		this.event.subscribe(building.paintBlocks.processed, (_, arg) => {
			if (arg.material === undefined) return; // colour-only repaint
			if (!isOwnPlot(arg.plot)) return;
			if (arg.blocks === "all") return rescan();

			for (const block of arg.blocks) {
				remove(block);
				add(block);
			}
			check();
		});

		// Bulk events replace block instances wholesale — recount from the live plot.
		const slots = serverPlayerController.remotes.slots;
		this.event.subscribe(slots.load.processed, (p) => {
			if (p === player) rescan();
		});

		this.event.subscribe(slots.loadFromHistory.processed, (p) => {
			if (p === player) rescan();
		});

		this.$onInjectAuto((playModeController: PlayModeController) => {
			// ride→build regenerates every block instance, leaving stale instances in materialBlocks.
			this.event.subscribe(CustomRemotes.modes.setOnClient.sent, () => {
				if (playModeController.getPlayerMode(player) !== "build") return;
				rescan();
			});
		});

		this.onEnable(() => rescan());
	}
}

@injectable
class AchievementCartographer extends Achievement<{ chunks_generated: number }> {
	constructor(@inject player: Player) {
		const target = 5_000;
		super(player, {
			id: "CARTOGRAPHER",
			name: "Cartographer",
			description: `Generate ${target} unique terrain chunks`,
			max: target,
			units: "precise",
			imageID: "111212518009456",
		});

		this.onEnable(() => {
			// getData will return 0 or undefined if run before enable
			let generated = this.getData()?.chunks_generated ?? 0;
			this.event.subscribe(CustomRemotes.achievements.reportChunks.invoked, (p, delta) => {
				if (p !== player) return;
				// NaN slips past math.clamp and would stick in the total for good
				if (!typeIs(delta, "number") || delta !== delta) return;
				// clamp: one spoofed packet can't finish it
				generated += math.clamp(math.floor(delta), 0, 100);
				this.set({ progress: generated, chunks_generated: generated });
			});
		});
	}
}

/** In the order players see them, each under the id it is saved by */
export const allAchievements = [
	["DONATE", AchievementDonate],
	["WELCOME", AchievementWelcome],
	["OVERENGINEERED_PLAYER", AchievementReturning],
	["LUA_CIRCUIT", AchievementLuaCircuitObtained],
	["VERIFIED", AchievementVerified],
	["SPEND_1_HOUR", AchievementPlaytime1H],
	["SPEND_4_HOUR", AchievementPlaytime4H],
	["SPEND_12_HOUR", AchievementPlaytime12H],
	["SPEND_36_HOUR", AchievementPlaytime36H],
	["SPEND_72_HOUR", AchievementPlaytime72H],
	["SPEND_120_HOUR", AchievementPlaytime120H],
	["BE_AFK_15_MINUTES", AchievementAfkTime],

	["HEIGHT_TARGET_25000", AchievementHeightRecord25k],
	["HEIGHT_TARGET_75000", AchievementHeightRecord75k],
	["HEIGHT_TARGET_150000", AchievementHeightRecord150k],
	["HEIGHT_TARGET_500000", AchievementHeightRecord500k],
	["FALLEN_STAR", AchievementFallenStar],

	["SPEED_TARGET_1000", AchievementSpeedRecord1k],
	["SPEED_TARGET_5000", AchievementSpeedRecord5k],
	["SPEED_TARGET_15000", AchievementSpeedRecord15k],
	["SPEED_TARGET_50000", AchievementSpeedRecord50k],
	["SPEED_TARGET_150000", AchievementSpeedRecord100k],

	["SPEED_TARGET_50", AchievementRotationalSpeedRecord50],
	["SPEED_TARGET_150", AchievementRotationalSpeedRecord150],
	["SPEED_TARGET_1500", AchievementRotationalSpeedRecord1500],
	["SPEED_TARGET_9000", AchievementRotationalSpeedRecord9K],

	["CATCH_ON_FIRE", AchievementCatchOnFire],
	["FIRE_EXTINGUISH", AchievementFireExtinguished],
	["PLAYER_EXTINGUISH", AchievementPlayerExtinguished],
	["EVERY_MATERIAL", AchievementEveryMaterial],
	["CARTOGRAPHER", AchievementCartographer],
	["SCALE_ANYTHING", AchievementScaleAnything],
	["CLEAR_PLOT", AchievementClearPlot],
	["COLLIDER_TOOL", AchievementColliderTool],
	["INVISIBLE_BLOCK", AchievementInvisible],
	["INVISIBLE_BOX", AchievementInvisibleBox], // duran duran

	["MASS_GAMING100K", AchievementMassSensor100K],
	["MASS_GAMING1M", AchievementMassSensor1M],

	["TUTORIAL_FINISHED", AchievementTutorial],
	["ALL_TUTORIALS_FINISHED", AchievementAllTutorials],
	["PLACED_BLOCKS_100", AchievementBlocksPlaced_100],
	["PLACED_BLOCKS_1K", AchievementBlocksPlaced_1K],
	["PLACED_BLOCKS_10K", AchievementBlocksPlaced_10K],
	["PLACED_BLOCKS_100K", AchievementBlocksPlaced_100K],

	["THE_ISSUE", AchievementTheIssue],
	["WING_SCALE", AchievementWingScale],
	["USE_OVERCLOCK", AchievementOverclock],
	["FOV_MAX", AchievementFOVMax],
	["FOV_MIN", AchievementFOVMin],

	// map-specific ones
	["BREAK_MAP_DESTRUCTABLE", AchievementBreakSomething],
	["FIND_BANANA", AchievementFindBanana],
	["FIND_UFO", AchievementFindUFO],
	["CEE_SPLASH", AchievementPushCee],

	["AIR_COURSE_EASY", AchievementAirRingsEasy],

	["COURSE_RACETRACK", AchievementRacetrack],
	["COURSE_RACETRACK_120", AchievementRacetrack2m],
	["COURSE_RACETRACK_90", AchievementRacetrack1m30],
	["COURSE_RACETRACK_64", AchievementRacetrack1m04],
	["COURSE_TURNPIKE_UP", AchievementTurnpikeUp],
	["COURSE_TURNPIKE_UP_240", AchievementTurnpikeUp4m],
	["COURSE_TURNPIKE_UP_180", AchievementTurnpikeUp3m],
	["COURSE_TURNPIKE_DOWN", AchievementTurnpikeDown],
	["COURSE_TOUGE_UP", AchievementTougeUp],
	["COURSE_TOUGE_DOWN", AchievementTougeDown],
] as const satisfies readonly (readonly [id: string, achievement: AchievementClass])[];

/** The id of a registered achievement */
export type AchievementId = (typeof allAchievements)[number][0];
