import { AssetService } from "@rbxts/services";

export type ImageColor = "Red" | "Orange" | "Yellow" | "Green" | "Blue" | "Purple" | "White" | "Gray" | "Black";

/** What a decal looks like, read from its thumbnail: scripts may not read other people's images, nor their size */
export type ImageTraits = {
	/** Width by height; a thumbnail has its image's shape, though not its size */
	readonly ratio: number;
	readonly transparent: boolean;
	/** How much of what can be seen is of each color, 0–1 */
	readonly colors: ReadonlyMap<ImageColor, number>;
};

export namespace ImageTraitsReader {
	/** Every this many pixels is looked at, both ways */
	const step = 6;
	const maxHues: readonly (readonly [hue: number, color: ImageColor])[] = [
		[0.04, "Red"],
		[0.11, "Orange"],
		[0.19, "Yellow"],
		[0.46, "Green"],
		[0.7, "Blue"],
		[0.9, "Purple"],
		[1, "Red"],
	];

	const colorOf = (r: number, g: number, b: number): ImageColor => {
		const [hue, saturation, value] = Color3.fromRGB(r, g, b).ToHSV();
		if (value < 0.18) return "Black";
		if (saturation < 0.18) return value > 0.82 ? "White" : "Gray";
		return maxHues.find(([max]) => hue <= max)?.[1] ?? "Red";
	};

	const known = new Map<string, ImageTraits>();

	/** Yields. Undefined if the thumbnail could not be read */
	export function read(decalId: string): ImageTraits | undefined {
		const found = known.get(decalId);
		if (found) return found;

		const [ok, result] = pcall(
			() =>
				AssetService.CreateEditableImageAsync(
					Content.fromUri(`rbxthumb://type=Asset&id=${decalId}&w=420&h=420`),
				) as EditableImage | undefined,
		);
		if (!ok || !result) return;

		const { X: width, Y: height } = result.Size;
		const pixels = result.ReadPixelsBuffer(Vector2.zero, result.Size);
		result.Destroy();

		let all = 0;
		let seen = 0;
		const counts = new Map<ImageColor, number>();
		for (let y = 0; y < height; y += step) {
			for (let x = 0; x < width; x += step) {
				const at = (y * width + x) * 4;
				all++;
				if (buffer.readu8(pixels, at + 3) < 128) continue;

				seen++;
				const color = colorOf(
					buffer.readu8(pixels, at),
					buffer.readu8(pixels, at + 1),
					buffer.readu8(pixels, at + 2),
				);
				counts.set(color, (counts.get(color) ?? 0) + 1);
			}
		}

		const colors = new Map<ImageColor, number>();
		for (const [color, count] of counts) colors.set(color, count / seen);
		const traits: ImageTraits = { ratio: width / height, transparent: seen < all * 0.98, colors };
		known.set(decalId, traits);
		return traits;
	}

	/** 1.77 as 16:9; one no small numbers come near as 1.53:1 */
	export function ratioText(ratio: number): string {
		const long = math.max(ratio, 1 / ratio);
		const write = (first: string | number, second: string | number) =>
			ratio >= 1 ? `${first}:${second}` : `${second}:${first}`;

		for (let short = 1; short <= 10; short++) {
			const whole = math.round(long * short);
			if (math.abs(whole / short / long - 1) < 0.008) return write(whole, short);
		}
		return write("%.2f".format(long), 1);
	}
}
