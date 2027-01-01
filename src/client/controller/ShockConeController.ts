import { Players, ReplicatedStorage, RunService, Workspace } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { BuildingManager } from "shared/building/BuildingManager";
import { PerspectiveService } from "shared/PerspectiveService";
import { Physics } from "shared/Physics";
import type { PlayerDataStorage } from "client/PlayerDataStorage";
import type { SharedPlot } from "shared/building/SharedPlot";
import type { SharedPlots } from "shared/building/SharedPlots";

const Shock = {
	checkInterval: 0.5,
	/** Studs from the camera past which a craft has no cone */
	range: 10000,
	/** How far past Mach 1 the cone is fully visible */
	fadeIn: 0.15,
	/** Length of the beams, in lengths of the craft */
	reach: 2,
	minLength: 40,
	maxLength: 400,
	/** Width of the beams at the open end, in spaces between them: their texture is clear at both sides, so they overlap */
	coverage: 2,
	/** Radians the cone's angle changes by before its beams are moved */
	angleStep: math.rad(0.5),
	fadeStep: 0.02,
	/** Cosine of how far a craft turns from its path before it is measured again */
	turn: math.cos(math.rad(3)),
	/** Seconds before it is measured again without turning, as it may have lost blocks */
	measureInterval: 5,
} as const;

type Craft = {
	readonly root: BasePart;
	/** The frontmost point along its path, from {@link root} */
	readonly nose: Vector3;
	readonly length: number;
	readonly path: Vector3; // direction it was measured along, in root's space
	readonly measuredAt: number;
};
type Cone = {
	readonly model: BasePart;
	readonly rims: readonly Attachment[];
	readonly beams: readonly Beam[];
	craft: Craft;
	/** As last drawn */
	angle?: number;
	length?: number;
	hidden?: number;
};

/** A part's Mach number; undefined when it is slower than sound or has no air around it */
const machOf = (part: BasePart): number | undefined => {
	const height = Physics.LocalHeight.fromGlobal(part.Position.Y);
	const mach = part.AssemblyLinearVelocity.Magnitude / Physics.GetSpeedOfSoundOnHeight(height);
	return mach > 1 && Physics.GetAirDensityModifierOnHeight(height) > 0 ? mach : undefined;
};

const craftOf = (plot: SharedPlot, root: BasePart): Craft | undefined => {
	const forward = root.AssemblyLinearVelocity.Unit;
	let front = -math.huge;
	let back = math.huge;
	const measure = (part: BasePart | undefined) => {
		if (!part || part.AssemblyRootPart !== root) return;

		const along = part.Position.Dot(forward);
		const half = part.CFrame.VectorToObjectSpace(forward).Abs().Dot(part.Size) / 2;
		front = math.max(front, along + half);
		back = math.min(back, along - half);
	};
	for (const block of plot.getBlocks()) measure(block.PrimaryPart);
	for (const [part] of BuildingManager.merged) measure(part);
	if (front < back) return;

	const middle = root.AssemblyCenterOfMass;
	const nose = middle.add(forward.mul(front - middle.Dot(forward)));
	return {
		root,
		nose: root.CFrame.PointToObjectSpace(nose),
		length: front - back,
		path: root.CFrame.VectorToObjectSpace(forward),
		measuredAt: time(),
	};
};

/** Draws the shock wave of every craft faster than sound, as beams from its nose back along the Mach cone */
@injectable
export class ShockConeController extends HostedService {
	constructor(@inject playerData: PlayerDataStorage, @inject plots: SharedPlots) {
		super();

		const template = ReplicatedStorage.Assets.Effects.ShockCone;
		const cones = new Map<Player, Cone>();
		let drawing: RBXScriptConnection | undefined;

		const remove = (player: Player) => {
			cones.get(player)?.model.Destroy();
			cones.delete(player);
			if (!cones.isEmpty()) return;

			drawing?.Disconnect();
			drawing = undefined;
		};
		this.onDisable(() => {
			for (const [player] of cones) remove(player);
		});

		const draw = (cone: Cone) => {
			const { root, nose, length } = cone.craft;
			const mach = root.Parent ? machOf(root) : undefined;
			const density = Physics.GetAirDensityModifierOnHeight(Physics.LocalHeight.fromGlobal(root.Position.Y));
			const strength = mach ? math.min((mach - 1) / Shock.fadeIn, 1) * density : 0;
			const hidden = math.round((1 - strength) / Shock.fadeStep) * Shock.fadeStep;
			if (hidden !== cone.hidden) {
				cone.hidden = hidden;
				for (const beam of cone.beams) beam.LocalTransparencyModifier = hidden;
			}
			if (!mach) return;

			const tip = root.CFrame.PointToWorldSpace(nose);
			cone.model.CFrame = CFrame.lookAlong(tip, root.AssemblyLinearVelocity);

			const angle = math.asin(1 / mach);
			if (cone.angle && math.abs(angle - cone.angle) < Shock.angleStep && length === cone.length) return;
			cone.angle = angle;
			cone.length = length;

			const slant = math.clamp(length * Shock.reach, Shock.minLength, Shock.maxLength);
			const radius = slant * math.sin(angle);
			const turn = (2 * math.pi) / cone.rims.size();
			for (const [i, rim] of ipairs(cone.rims)) {
				rim.Position = new Vector3(
					radius * math.cos(i * turn),
					radius * math.sin(i * turn),
					slant * math.cos(angle),
				);
			}
			for (const beam of cone.beams) beam.Width1 = radius * turn * Shock.coverage;
		};

		const add = (player: Player, craft: Craft) => {
			const model = template.Clone();
			const beams = model.GetChildren().filter((c): c is Beam => c.IsA("Beam"));
			const cone: Cone = { model, beams, rims: beams.map((beam) => beam.Attachment1!), craft };
			cones.set(player, cone);
			draw(cone);
			model.Parent = Workspace;

			drawing ??= RunService.PreRender.Connect(() => {
				for (const [, shown] of cones) draw(shown);
			});
		};

		const find = (player: Player): Craft | undefined => {
			const { vaporCones, othersEffects } = playerData.config.get().graphics;
			if (!vaporCones || (!othersEffects && player !== Players.LocalPlayer)) return;

			const body = player.Character?.FindFirstChild("HumanoidRootPart") as BasePart | undefined;
			const root = body?.AssemblyRootPart;
			if (!root || !machOf(root)) return;

			const camera = PerspectiveService.cameraPosition();
			if (!camera || camera.sub(root.Position).Magnitude > Shock.range) return;

			const plot = plots.tryGetPlotByOwnerID(player.UserId);
			if (!plot) return;

			const last = cones.get(player)?.craft;
			if (last && last.root === root && time() - last.measuredAt < Shock.measureInterval) {
				const path = root.CFrame.VectorToObjectSpace(root.AssemblyLinearVelocity.Unit);
				if (path.Dot(last.path) > Shock.turn) return last;
			}
			return craftOf(plot, root);
		};

		this.event.subscribe(Players.PlayerRemoving, remove);
		this.event.loop(Shock.checkInterval, () => {
			for (const player of Players.GetPlayers()) {
				const craft = find(player);
				const cone = cones.get(player);
				if (!craft) {
					if (cone) remove(player);
				} else if (cone) {
					cone.craft = craft;
				} else {
					add(player, craft);
				}
			}
		});
	}
}
