import { BlockManager } from "shared/building/BlockManager";
import { EffectBase } from "shared/effects/EffectBase";
import type { EffectCreator } from "shared/effects/EffectBase";

type MotorParts = Instance & {
	readonly ColBox: BasePart;
	readonly Body: BasePart;
	readonly EffectEmitter: BasePart;
};

type Args = {
	readonly body: BasePart;
	/** Fraction of the fuel left, 0 to 1 */
	readonly fuel: number;
};
@injectable
export class MotorFuelEffect extends EffectBase<Args> {
	static readonly blockId = "solidrocketmotor";
	/** Fraction of the length left once the fuel is gone: the casing's top */
	private static readonly spentLength = 0.05;
	/** The emitter's distance above the bottom face, as a fraction of the full length */
	private static readonly emitterInset = 0.025;

	constructor(@inject creator: EffectCreator) {
		super(creator, "motor_fuel_effect");
	}

	/** Shortens the Body from its bottom so its length is the fuel left, its top staying on the ColBox's */
	static shape(model: MotorParts, fuel: number) {
		const colbox = model.ColBox;
		const full = colbox.Size.Y;
		const length = full * math.max(fuel, this.spentLength);
		const up = colbox.CFrame.UpVector;
		const top = colbox.Position.add(up.mul(full / 2));

		// the cylinder's axis is the union's X; Position, unlike CFrame, moves only this part within its welds
		const body = model.Body;
		body.Size = new Vector3(length, body.Size.Y, body.Size.Z);
		body.Position = top.sub(up.mul(length / 2));
		model.EffectEmitter.Position = top.sub(up.mul(length - full * this.emitterInset));
	}

	override justRun({ body, fuel }: Args): void {
		if (!body || !body.Parent) return;
		if (!BlockManager.isActiveBlockPart(body)) return;

		const model = BlockManager.tryGetBlockModelByPart(body);
		if (!model || body.Parent !== model || body.Name !== "Body") return;
		if (BlockManager.manager.id.get(model) !== MotorFuelEffect.blockId) return;

		MotorFuelEffect.shape(model as unknown as MotorParts, fuel);
	}
}
