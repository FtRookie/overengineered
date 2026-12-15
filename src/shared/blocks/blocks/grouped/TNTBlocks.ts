import { RunService, Workspace } from "@rbxts/services";
import { Objects } from "engine/shared/fixes/Objects";
import { BlastImpulse, blastConeOf } from "shared/BlastImpulse";
import { ImpactController } from "shared/block/impact/ImpactController";
import { InstanceBlockLogic as InstanceBlockLogic } from "shared/blockLogic/BlockLogic";
import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockLimits } from "shared/blocks/BlockLimits";
import { BlockManager } from "shared/building/BlockManager";
import { RemoteEvents } from "shared/RemoteEvents";
import type { BlockDamageController } from "engine/shared/BlockDamageController";
import type { BlastCone } from "shared/BlastImpulse";
import type { BlockLogicFullBothDefinitions, InstanceBlockLogicArgs } from "shared/blockLogic/BlockLogic";
import type { BlockBuildersWithoutIdAndDefaults, BlockLogicInfo } from "shared/blocks/Block";

// fixme: picked, not measured. Studs/s the TNT and what it touches must close at, as ImpactController.contactSpeed
// scores it (sliding counts at its scrape scale)
const impactDetonationSpeed = 30;

export const TNT = {
	maxRadius: 20,
	maxPressure: 2500,
	standardVolume: 8,
	standardMaterial: Enum.Material.Plastic,
} as const;

const definition = {
	input: {
		explode: {
			displayName: "Explode",
			types: {
				bool: {
					config: false,
					control: {
						config: {
							enabled: true,
							key: "B",
							switch: false,
							reversed: false,
						},
						canBeSwitch: false,
						canBeReversed: false,
					},
				},
			},
		},
		radius: {
			displayName: "Explosion radius",
			types: {
				number: {
					config: 12,
					clamp: {
						showAsSlider: true,
						min: 1,
						max: TNT.maxRadius,
					},
				},
			},
		},
		pressure: {
			displayName: "Explosion pressure",
			types: {
				number: {
					config: 2500,
					clamp: {
						showAsSlider: true,
						min: 0,
						max: TNT.maxPressure,
					},
				},
			},
		},
		flammable: {
			displayName: "Flammable",
			types: {
				bool: {
					config: true,
				},
			},
		},
		impact: {
			displayName: "Impact",
			types: {
				bool: {
					config: true,
				},
			},
		},
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

const shapedChargeDefinition = {
	input: {
		...definition.input,
		radius: { ...definition.input.radius, displayName: "Cone length" },
	},
	output: {},
} satisfies BlockLogicFullBothDefinitions;

type TNTBlock = BlockModel & {
	Part: UnionOperation | BasePart;
};
// Propellant's model: ColBox is the collider the halves are welded to, its up axis out of Top
type ShapedChargeBlock = BlockModel & {
	ColBox: UnionOperation;
	Top: UnionOperation;
	Bottom: UnionOperation;
};

abstract class TNTLogicBase<TDef extends typeof definition, TBlock extends BlockModel> extends InstanceBlockLogic<
	TDef,
	TBlock
> {
	// a shaped charge's cone at the moment it goes off; a plain TNT has none
	protected coneOf: () => BlastCone | undefined = () => undefined;

	constructor(
		def: TDef,
		block: InstanceBlockLogicArgs,
		damageController: BlockDamageController,
		mainPartOf: (instance: TBlock) => BasePart,
	) {
		super(def, block);

		const mainPart = mainPartOf(this.instance);

		// read here to size the local push, and sent for the server to use only where they are wired to logic;
		// a typed value the server reads off the block, so what this client believes it to be cannot widen the blast
		const radius = this.initializeInputCache("radius");
		const pressure = this.initializeInputCache("pressure");
		const flammable = this.initializeInputCache("flammable");
		const impact = this.initializeInputCache("impact");

		// Reentrancy guard — Touched, Explode input, and `blockBroken` (self-destruct or
		// chain reaction from another TNT) all funnel here. Without this, applying damage
		// to ourselves inside the explosion loop would re-fire blockBroken → re-enter.
		let hasExploded = false;

		const explodeTNT = () => {
			if (hasExploded) return;
			hasExploded = true;

			// This client is authoritative over its own blocks, so their welds snap and the shove lands
			// immediately — no round trip. The blocks it found are sent on, since the server's own query runs
			// against lagging positions; the server settles damage, characters and the other clients.
			const epicenter = mainPart.Position;
			const cone = this.coneOf();
			// TDef only extends the TNT definition, so the caches lose the number type of these inputs
			const blastRadius = (radius.tryGet() as number | undefined) ?? 0;
			const blastPressure = (pressure.tryGet() as number | undefined) ?? 0;
			const affected = RunService.IsClient()
				? BlastImpulse.apply(epicenter, blastRadius, blastPressure, true, true, cone)
				: Objects.empty;
			// only the detonator's own character is shoved; other characters just take the blast damage
			if (RunService.IsClient()) BlastImpulse.applyToCharacter(epicenter, blastRadius, blastPressure, cone);

			// the server reads size and flammability off the block's saved config, so a forged payload cannot ask
			// for a bigger blast than the block is built for; `live` counts only for an input wired to logic
			RemoteEvents.Explode.send({
				part: mainPart,
				epicenter,
				affected,
				direction: cone?.direction,
				live: {
					radius: blastRadius,
					pressure: blastPressure,
					flammable: (flammable.tryGet() as boolean | undefined) === true,
				},
				at: Workspace.GetServerTimeNow(),
			});
			this.disable();
		};

		this.on(({ explode }) => {
			if (!explode) return;
			explodeTNT();
		});

		// the TNT's own velocity from before the physics step, as ImpactController takes its snapshots, so a hit is
		// judged by how fast it came in rather than by what the collision left of it
		let linearBefore = Vector3.zero;
		let angularBefore = Vector3.zero;
		this.event.subscribe(RunService.PreSimulation, () => {
			if (!impact.get()) return;

			linearBefore = mainPart.AssemblyLinearVelocity;
			angularBefore = mainPart.AssemblyAngularVelocity;
		});
		const velocityAt = (body: BasePart, at: Vector3) =>
			body === mainPart
				? linearBefore.add(angularBefore.Cross(at.sub(mainPart.AssemblyCenterOfMass)))
				: body.AssemblyLinearVelocity.add(
						body.AssemblyAngularVelocity.Cross(at.sub(body.AssemblyCenterOfMass)),
					);

		this.event.subscribe(mainPart.Touched, (part) => {
			if (!impact.get()) return;
			if (!part.CanCollide) return;

			const speed = ImpactController.contactSpeed(mainPart, part, velocityAt);
			if (speed >= impactDetonationSpeed) {
				// fixme: temporary, to find which contact sets an impact TNT off
				const hitModel = BlockManager.tryGetBlockModelByPart(part);
				const hitId = hitModel ? BlockManager.manager.id.get(hitModel) : undefined;
				const owner = hitModel?.Parent?.Parent?.GetAttribute("ownerid");
				print(
					`[tnt impact] ${this.instance.Name} hit ${part.GetFullName()} (block ${hitId ?? "none"}, owner ${owner ?? "none"})` +
						` contact=${string.format("%.1f", speed)} at=${mainPart.Position}` +
						` tntBefore=${linearBefore} other=${part.AssemblyLinearVelocity}` +
						` sameAssembly=${part.AssemblyRootPart === mainPart.AssemblyRootPart}`,
				);
				explodeTNT();
			}
		});

		// Chain reaction: if any damage source kills this block (including the explosive
		// damage from a neighbouring TNT), detonate. Run on a fresh coroutine — Signal.Fire
		// throws after 10 nested self-fires on the same thread, which would cap chain length.
		this.event.subscribe(damageController.blockBroken, (brokenBlock) => {
			if (brokenBlock === this.instance) task.spawn(explodeTNT);
		});
	}
}

export type { Logic as TNTBlockLogic };
@injectable
class Logic extends TNTLogicBase<typeof definition, TNTBlock> {
	constructor(block: InstanceBlockLogicArgs, @inject damageController: BlockDamageController) {
		super(definition, block, damageController, (instance) => instance.Part);
	}
}

@injectable
class ShapedChargeLogic extends TNTLogicBase<typeof shapedChargeDefinition, ShapedChargeBlock> {
	constructor(block: InstanceBlockLogicArgs, @inject damageController: BlockDamageController) {
		super(shapedChargeDefinition, block, damageController, (instance) => instance.ColBox);

		this.coneOf = () => {
			const part = this.instance.ColBox;
			return blastConeOf(part.CFrame.UpVector, part.Size);
		};
	}
}

const triggersPage = BlockCreation.page((article) => {
	article.addPage("Exploding");
	{
		article.addHeader("What makes it explode");
		article.addBody("It explodes once, when <b>Explode</b> turns true.");
		article.addBody(
			`With <b>Impact</b> on, it also explodes when it hits something at ${impactDetonationSpeed} studs per second or faster.`,
		);
		article.addBody(
			"It also explodes when it is destroyed, by damage or by another explosion. So charges near each other explode one after another.",
		);
		article.addBody("<b>Flammable</b> lets the explosion set blocks on fire.");
	}
});

const tntPage = BlockCreation.page(
	(article) => {
		triggersPage.write(article);
		article.addPage("The blast");
		{
			article.addHeader("Radius and pressure");
			article.addBody(
				`<b>Explosion radius</b> is how far the blast reaches, in studs, up to ${TNT.maxRadius}. <b>Explosion pressure</b> is how strong it is, up to ${TNT.maxPressure}.`,
			);
			article.addBody(
				"Damage and push are strongest at the center and fade to nothing at the edge of the radius.",
			);
		}
	},
	{ family: "TNT" },
);

const shapedChargePage = BlockCreation.page((article) => {
	triggersPage.write(article);
	article.addPage("The blast");
	{
		article.addHeader("A cone out of the top");
		article.addBody(
			"The blast only reaches what is inside a cone that points out of the charge's top face. Things beside or behind it are not hit.",
		);
		article.addBody(
			`<b>Cone length</b> is how far the cone reaches, in studs, up to ${TNT.maxRadius}. <b>Explosion pressure</b> is how strong it is, up to ${TNT.maxPressure}.`,
		);
		article.addBody(
			"The block's shape sets how wide the cone is. Scaling it wider widens the cone, and scaling it taller narrows it.",
		);
	}
});

const requirements = BlockLimits.achievements(["SPEND_12_HOUR"], "This will be available to you later");

const logic: BlockLogicInfo = { definition, ctor: Logic };
const list: BlockBuildersWithoutIdAndDefaults = {
	tnt: {
		lagWeight: 5,
		displayName: "TNT",
		description: "A box of explosives. DO NOT HIT!",
		page: tntPage,
		limitFamily: "tnt",
		requirements,
		logic,
	},
	cylindricaltnt: {
		lagWeight: 5,
		displayName: "Cylindrical TNT",
		description: "Not a boxed version",
		page: tntPage,
		limitFamily: "tnt",
		requirements,
		logic,
	},
	sphericaltnt: {
		lagWeight: 5,
		displayName: "Spherical TNT",
		description: "Catch this, anarchid boy!",
		page: tntPage,
		limitFamily: "tnt",
		requirements,
		logic,
	},
	halfsphericaltnt: {
		lagWeight: 5,
		displayName: "Half Spherical TNT",
		description: "Had to cut corners. Unfortunately, sphere doesn't have corners.. So we sliced it in half!",
		page: tntPage,
		limitFamily: "tnt",
		requirements,
		logic,
	},
	shapedcharge: {
		lagWeight: 5,
		displayName: "Shaped Charge",
		description: "TNT but it only explodes whats in front of it (size changes cone)",
		page: shapedChargePage,
		limitFamily: "tnt",
		requirements,
		logic: { definition: shapedChargeDefinition, ctor: ShapedChargeLogic },
	},
};
export const TNTBlocks = BlockCreation.arrayFromObject(list);
