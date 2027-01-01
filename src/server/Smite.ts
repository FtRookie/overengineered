import { Debris, Workspace } from "@rbxts/services";
import { Element } from "engine/shared/Element";
import { PerspectiveService } from "shared/PerspectiveService";

// "Thunder Constant Huge Hissing Strikes Cracking 2" by ProSoundEffects, free on the Creator Store
const thunderSoundId = "rbxassetid://9126099928";
/** Studs of full volume before the Inverse rolloff starts: the default 10 made it a quarter as loud by 40 studs */
const thunderFullVolumeDistance = 150;
const boltHeight = 200;
const boltSegments = 10;
const boltSeconds = 0.4;
const charred = Color3.fromRGB(0, 0, 0);

// fixme: placeholder bolt built from parts; should be a Studio asset
const strikeBolt = (target: Vector3, start?: Vector3) => {
	const bolt = new Instance("Model");
	bolt.Name = "SmiteBolt";

	let from = start ?? target.add(new Vector3(math.random(-20, 20), boltHeight, math.random(-20, 20)));
	for (let i = 1; i <= boltSegments; i++) {
		const along = target.Lerp(from, 1 - i / boltSegments);
		const to = i === boltSegments ? target : along.add(new Vector3(math.random(-4, 4), 0, math.random(-4, 4)));

		Element.create("Part", {
			Anchored: true,
			CanCollide: false,
			CanQuery: false,
			CanTouch: false,
			CastShadow: false,
			Material: Enum.Material.Neon,
			Color: Color3.fromRGB(200, 220, 255),
			Size: new Vector3(0.6, 0.6, from.sub(to).Magnitude),
			CFrame: CFrame.lookAt(from.Lerp(to, 0.5), to),
			Parent: bolt,
		});
		from = to;
	}

	bolt.Parent = Workspace;
	Debris.AddItem(bolt, boltSeconds);
};

export namespace Smite {
	/** Strikes the player's character with lightning, strips its accessories and clothing, chars its body black and kills it; seen by everyone. The bolt comes from `boltStart`, or from the sky above */
	export function smite(player: Player, boltStart?: Vector3): boolean {
		const character = player.Character;
		const root = PerspectiveService.rootOf(player);
		if (!character || !root) return false;

		strikeBolt(root.Position, boltStart);

		// fixme: the thunder and the flash should be Studio assets
		const thunder = Element.create("Sound", {
			SoundId: thunderSoundId,
			Volume: 1,
			RollOffMinDistance: thunderFullVolumeDistance,
			Parent: root,
		});
		thunder.Play();
		Debris.AddItem(thunder, 7);

		const flash = Element.create("PointLight", { Brightness: 10, Range: 40, Parent: root });
		Debris.AddItem(flash, boltSeconds);

		for (const child of character.GetChildren()) {
			// clothing would cover the charred body
			if (child.IsA("Accessory") || child.IsA("Clothing") || child.IsA("ShirtGraphic")) child.Destroy();
		}

		const bodyColors = character.FindFirstChildOfClass("BodyColors");
		if (bodyColors) {
			bodyColors.HeadColor3 = charred;
			bodyColors.TorsoColor3 = charred;
			bodyColors.LeftArmColor3 = charred;
			bodyColors.RightArmColor3 = charred;
			bodyColors.LeftLegColor3 = charred;
			bodyColors.RightLegColor3 = charred;
		}
		for (const child of character.GetChildren()) {
			if (child.IsA("BasePart") && child !== root) child.Color = charred;
		}

		const humanoid = character.FindFirstChildOfClass("Humanoid");
		if (humanoid) humanoid.Health = 0;

		return true;
	}
}
