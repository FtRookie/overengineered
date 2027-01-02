import { RunService, Workspace } from "@rbxts/services";
import { ReplicatedAssets } from "shared/ReplicatedAssets";
import { WeaponCrack } from "shared/weaponProjectiles/WeaponCrack";

type MuzzleBlast = Attachment & {
	readonly Flash: ParticleEmitter;
	readonly Fire: ParticleEmitter;
	readonly Smoke: ParticleEmitter;
};
type Impact = Attachment & { readonly Sparks: ParticleEmitter; readonly Dust: ParticleEmitter };
const assets = ReplicatedAssets.waitForAsset<Folder & { readonly Muzzle: MuzzleBlast; readonly Impact: Impact }>(
	"Effects",
	"WeaponBlast",
);

const shownWithin = 2000; // studs from the camera
/** How many times larger than the smallest gun's the particles of the largest get, less one */
const growth = 5;
/** Of each caliber, reused in turn: one still burning out when its turn comes moves on with its particles left behind */
const impactsKept = 12;

const metals: ReadonlySet<Enum.Material> = new Set([
	Enum.Material.Metal,
	Enum.Material.DiamondPlate,
	Enum.Material.CorrodedMetal,
	Enum.Material.Foil,
]);

// fixme: picked, not tried with many players
const shaking = {
	fromCaliber: 20, // a smaller gun fires too often for a shake to read as anything but a blur
	degrees: 0.9, // of the largest caliber, as the view would turn at the distance the camera looks at
	reach: { least: 60, most: 300 }, // studs
	seconds: { least: 0.15, most: 0.5 },
	perSecond: 17,
} as const;
type Shake = { readonly size: number; readonly seconds: number; readonly phase: number; left: number };
const shakes: Shake[] = [];
const shakeStep = "WeaponShake";

/** Moves the camera rather than turning it, as the camera's direction steers flight controllers and its next frame */
const shakeCamera = (dt: number) => {
	const camera = Workspace.CurrentCamera;
	let x = 0;
	let y = 0;
	for (let i = shakes.size() - 1; i >= 0; i--) {
		const shake = shakes[i];
		shake.left -= dt;
		if (shake.left <= 0) {
			shakes.remove(i);
			continue;
		}

		const fade = (shake.left / shake.seconds) ** 2;
		const angle = shake.phase + shake.left * shaking.perSecond * 2 * math.pi;
		x += math.sin(angle) * shake.size * fade;
		y += math.cos(angle * 1.3) * shake.size * fade;
	}
	if (shakes.isEmpty()) RunService.UnbindFromRenderStep(shakeStep);
	// one that nothing sets anew each frame would wander off
	if (!camera || camera.CameraType === Enum.CameraType.Scriptable) return;

	const distance = math.clamp(camera.CFrame.Position.sub(camera.Focus.Position).Magnitude, 2, 100);
	camera.CFrame = camera.CFrame.mul(new CFrame(x * distance, y * distance, 0));
};

const shakeFrom = (position: Vector3, caliber: number, share: number) => {
	const camera = Workspace.CurrentCamera;
	if (!camera || caliber < shaking.fromCaliber) return;

	const { reach, seconds } = shaking;
	const near = 1 - position.sub(camera.Focus.Position).Magnitude / (reach.least + (reach.most - reach.least) * share);
	if (near <= 0) return;

	const length = seconds.least + (seconds.most - seconds.least) * share;
	const wasStill = shakes.isEmpty();
	shakes.push({
		size: math.rad(shaking.degrees) * share * near,
		seconds: length,
		phase: math.random() * 2 * math.pi,
		left: length,
	});
	if (wasStill) RunService.BindToRenderStep(shakeStep, Enum.RenderPriority.Camera.Value + 1, shakeCamera);
};

const scaled = (sequence: NumberSequence, scale: number) =>
	new NumberSequence(
		sequence.Keypoints.map((k) => new NumberSequenceKeypoint(k.Time, k.Value * scale, k.Envelope * scale)),
	);
const grow = (attachment: Attachment, scale: number) => {
	for (const emitter of attachment.GetChildren()) {
		if (!emitter.IsA("ParticleEmitter")) continue;

		// the speed by less, or a big blast is thin
		const faster = math.sqrt(scale);
		emitter.Size = scaled(emitter.Size, scale);
		emitter.Speed = new NumberRange(emitter.Speed.Min * faster, emitter.Speed.Max * faster);
	}
};

const isShown = (position: Vector3) => {
	const camera = Workspace.CurrentCamera;
	return camera !== undefined && position.sub(camera.CFrame.Position).Magnitude < shownWithin;
};

const blasts = new Map<BasePart, MuzzleBlast>();
const impacts = new Map<number, { readonly list: Impact[]; next: number }>();

/** What is seen of a shot besides the round itself */
export namespace WeaponVisuals {
	/** Flash, fire and smoke out of a muzzle, and the camera shaking from it */
	export function muzzle(originPart: BasePart, caliber: number) {
		const share = WeaponCrack.shareOf(caliber);
		shakeFrom(originPart.Position, caliber, share);
		if (!isShown(originPart.Position)) return;

		let blast = blasts.get(originPart);
		if (!blast) {
			blast = assets.Muzzle.Clone();
			grow(blast, 1 + growth * share);
			blast.Parent = originPart;
			blasts.set(originPart, blast);
			originPart.Destroying.Once(() => blasts.delete(originPart));
		}
		blast.Flash.Emit(1);
		blast.Fire.Emit(math.round(4 + 10 * share));
		blast.Smoke.Emit(math.round(1 + 14 * share));
	}

	/** Sparks and dust where a round strikes or glances off a surface, whose way out is `normal` */
	export function impact(part: BasePart, position: Vector3, normal: Vector3, caliber: number) {
		if (normal.Magnitude <= 0 || !isShown(position)) return;

		const share = WeaponCrack.shareOf(caliber);
		const kept = impacts.getOrSet(caliber, () => ({ list: [], next: 0 }));
		let at = kept.list[kept.next];
		if (!at) {
			at = assets.Impact.Clone();
			grow(at, 1 + growth * share);
			at.Parent = Workspace.Terrain;
			kept.list[kept.next] = at;
		}
		kept.next = (kept.next + 1) % impactsKept;

		const isMetal = metals.has(part.Material);
		at.WorldCFrame = CFrame.lookAlong(position, normal);
		at.Dust.Color = new ColorSequence(part.Color);
		at.Sparks.Emit(math.round((isMetal ? 8 : 2) * (1 + 2 * share)));
		at.Dust.Emit(math.round((isMetal ? 1 : 3) * (1 + 3 * share)));
	}

	/** Thickens what is seen of a round: its trail is as wide as its attachments are apart */
	export function enlarge(model: Instance, caliber: number) {
		const scale = 1.5 + 3 * WeaponCrack.shareOf(caliber);
		for (const child of model.GetDescendants()) {
			if (child.IsA("Attachment")) child.Position = child.Position.mul(scale);
			else if (child.IsA("MeshPart")) child.Size = child.Size.mul(scale);
		}
	}
}
