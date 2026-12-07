// all control chars except \t and \n
const controlChars = (() => {
	let chars = "";
	for (let code = 0; code <= 31; code++) {
		if (code !== 9 && code !== 10) {
			chars += string.char(code);
		}
	}
	return chars;
})();
const controlCharsPattern = `[${controlChars}]+`;

export namespace Utility {
	export function convertTabsToSpaces(s: string): string {
		return s.gsub("\t", "    ")[0];
	}

	export function removeControlChars(s: string): string {
		return s.gsub(controlCharsPattern, "")[0];
	}

	export function getInnerAbsoluteSize(textObject: TextBox): Vector2 {
		const fullSize = textObject.AbsoluteSize;

		const padding = textObject.FindFirstChildWhichIsA("UIPadding");
		if (padding) {
			const offsetX = padding.PaddingLeft.Offset + padding.PaddingRight.Offset;
			const scaleX = fullSize.X * padding.PaddingLeft.Scale + fullSize.X * padding.PaddingRight.Scale;
			const offsetY = padding.PaddingTop.Offset + padding.PaddingBottom.Offset;
			const scaleY = fullSize.Y * padding.PaddingTop.Scale + fullSize.Y * padding.PaddingBottom.Scale;
			return new Vector2(fullSize.X - (scaleX + offsetX), fullSize.Y - (scaleY + offsetY));
		}
		return fullSize;
	}
}
