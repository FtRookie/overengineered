type sps = readonly [name: string, { readonly name: string; readonly pos: CFrame | undefined }];

const cf = (x: number, y: number, z: number, yrot?: number) => {
	return new CFrame(x, y, z).ToWorldSpace(CFrame.fromOrientation(0, math.rad(yrot ?? 0), 0));
};

const sps = [
	["plot", { name: "Plot", pos: undefined }],
	["drydock", { name: "Drydock", pos: cf(-6401.267, -17398.5, 5063.732) }],
	["portstation", { name: "Port Station", pos: cf(-7683.877, -16353.911, 16380) }],
] as const satisfies readonly sps[];

export const spawnPositions: readonly sps[] = sps;
export const spawnPositionsKeyed = asObject(spawnPositions.mapToMap((c) => $tuple(c[0], c[1].pos)).asReadonly());

export type SpawnPosition = (typeof spawnPositions)[number][0];
