export namespace TagUtils {
	export const allTags = {
		ANCHORED: "ANCHORED",
		BUILD_ONLY: "BUILDONLY",

		IMPACT_STRONG: "ImpactStrong",
		IMPACT_UNBREAKABLE: "ImpactProof",

		FIREPROOF_MATERIAL: "fireproof",
		LAVAPROOF_MATERIAL: "LAVAPROOF",
		OBSTACLEPROOF_MATERIAL: "OBSTACLEPROOF",

		TRANSPARENT_MATERIAL: "TRANSPARENT",
		STATIC_MATERIAL: "STATIC_MATERIAL",
		STATIC_COLOR: "STATIC_COLOR",

		PLAYER_LOADED: "Loaded",
		GAME_LOADED: "GameLoaded",

		BLOCK_UNSCALABLE: "UNSCALABLE",
		BLOCK_NONCOLLIDABLE: "NONCOLLIDABLE",

		SPECIAL_RADARVIEW: "RADARVIEW",

		MIRROR_REFLECTIVE: "Mirror_Reflective",
		FLEX_TUBE: "FLEXTUBE",
		GLIDER_PACK: "GLIDERPACK",
	} as const;

	const tagSet: ReadonlySet<string> = asMap(allTags).valuesSet();

	export const isASystemTag = (tag: string) => tagSet.has(tag);
}
