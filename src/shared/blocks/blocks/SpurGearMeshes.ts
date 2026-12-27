import { AssetService } from "@rbxts/services";
import { PolygonGeometry } from "shared/utils/PolygonGeometry";

// The asset stores one flank per tooth count. Studio's local mesh content does not survive RBXMX serialization.
function toothCount(variant: MeshPart) {
	return tonumber(variant.Name)!;
}

export function gearOutline(variant: MeshPart, backlash = 24) {
	const teeth = toothCount(variant);
	const points = [1, 2, 3, 4].map((i) => variant.GetAttribute(`Flank${i}`) as Vector2);
	const flank = adjustFlank(points, teeth, backlash);
	const step = (2 * math.pi) / teeth;
	const root = flank[0].Magnitude;
	const tooth = [new Vector2(root * math.cos(step / 2), -root * math.sin(step / 2))];
	for (const p of flank) tooth.push(new Vector2(p.X, -p.Y));
	for (let i = flank.size() - 1; i >= 0; i--) tooth.push(flank[i]);
	const rim: Vector2[] = [];
	for (let i = 0; i < teeth; i++) {
		const c = math.cos(step * i);
		const s = math.sin(step * i);
		for (const p of tooth) rim.push(new Vector2(p.X * c - p.Y * s, p.Y * c + p.X * s));
	}
	return rim;
}

// Each asset flank was cut with 0.128 studs of total backlash at the pitch circle.
// A full tooth occupies half the circular pitch (pi / 12 studs).
function adjustFlank(flank: Vector2[], teeth: number, backlash: number) {
	const rotation = ((0.128 - (math.pi / 6) * (backlash / 100)) * 3) / teeth;
	const c = math.cos(rotation);
	const s = math.sin(rotation);
	return flank.map(({ X, Y }) => new Vector2(X * c - Y * s, X * s + Y * c));
}

// The hub is a pitch reference. Its diameter is independent of the tooth count.
// The smallest (four tooth) gear leaves only 0.087 studs from the axis to its valley.
const markerRadius = 0.08;
export const minHoleSize = 0;

// Keep a wall inside the valley chord, even on the four-tooth profile.
export function maxHoleSize(teeth: number) {
	return math.floor((teeth / 12 - 0.21) * math.cos(math.pi / teeth) * 120) / 100;
}

export function holeSizeForGear(teeth: number, size: number) {
	return math.clamp(math.round(size * 100) / 100, minHoleSize, maxHoleSize(teeth));
}

function spurFaces(
	mesh: EditableMesh,
	rim: Vector2[],
	teeth: number,
	top: number[],
	bottom: number[],
	half: number,
	holeSize: number,
) {
	const stride = rim.size() / teeth;
	const sector: Vector2[] = [];
	for (let i = 0; i <= stride; i++) sector.push(rim[i]);
	const cap = PolygonGeometry.earClip(sector);
	if (!cap) throw "Invalid tooth outline";

	const samples = math.ceil(32 / teeth);
	const count = teeth * samples;
	const root = rim[0].Magnitude;
	const boreRadius = holeSizeForGear(teeth, holeSize) / 2;
	const hubRadius = math.max(markerRadius, boreRadius + math.min(0.04, root * 0.1));
	const recess = math.max(hubRadius + 0.002, root * 0.7);
	const directions: Vector2[] = [];
	for (let i = 0; i < count; i++) {
		const angle = (2 * math.pi * i) / count - math.pi / teeth;
		directions.push(new Vector2(math.cos(angle), math.sin(angle)));
	}
	const circle = (radius: number, z: number) =>
		directions.map((dir) => mesh.AddVertex(new Vector3(dir.X * radius, dir.Y * radius, z)));

	const face = (side: number, edge: number[]) => {
		const z = half * side;
		const floor = z * 0.84;
		const normal = mesh.AddNormal(Vector3.zAxis.mul(side));
		const flat = (a: number, b: number, c: number) => {
			const id = side > 0 ? mesh.AddTriangle(a, b, c) : mesh.AddTriangle(c, b, a);
			mesh.SetFaceNormals(id, [normal, normal, normal]);
		};
		const outer = circle(recess, z);
		const lower = circle(recess, floor);
		const inner = circle(hubRadius, floor);
		const hub = circle(hubRadius, z);
		const bore = boreRadius > 0 ? circle(boreRadius, z) : undefined;
		const center = bore ? undefined : mesh.AddVertex(new Vector3(0, 0, z));

		for (let t = 0; t < teeth; t++) {
			const i = t * stride;
			for (const [a, b, c] of cap) {
				flat(edge[(i + a) % rim.size()], edge[(i + b) % rim.size()], edge[(i + c) % rim.size()]);
			}
			const lastVertex = edge[(i + stride) % rim.size()];
			const middle = math.floor(samples / 2);
			flat(edge[i], lastVertex, outer[t * samples + middle]);
			for (let k = 0; k < samples; k++) {
				const j = t * samples + k;
				flat(k < middle ? edge[i] : lastVertex, outer[(j + 1) % count], outer[j]);
			}
		}

		for (let i = 0; i < count; i++) {
			const j = (i + 1) % count;
			flat(lower[i], lower[j], inner[j]);
			flat(lower[i], inner[j], inner[i]);
			if (bore) {
				flat(hub[i], hub[j], bore[j]);
				flat(hub[i], bore[j], bore[i]);
			} else {
				flat(hub[i], hub[j], center!);
			}
		}
		return { outer, lower, inner, hub, bore };
	};
	const front = face(1, top);
	const back = face(-1, bottom);

	// The vertical walls use radial normals, with sharp creases at the flat faces.
	const wall = (low: number[], high: number[], facing: number) => {
		const normals = directions.map((d) => mesh.AddNormal(new Vector3(d.X, d.Y, 0).mul(facing)));
		for (let i = 0; i < count; i++) {
			const j = (i + 1) % count;
			mesh.SetFaceNormals(mesh.AddTriangle(low[i], low[j], high[j]), [normals[i], normals[j], normals[j]]);
			mesh.SetFaceNormals(mesh.AddTriangle(low[i], high[j], high[i]), [normals[i], normals[j], normals[i]]);
		}
	};
	wall(front.outer, front.lower, -1);
	wall(front.inner, front.hub, 1);
	wall(back.lower, back.outer, -1);
	wall(back.hub, back.inner, 1);
	if (front.bore && back.bore) wall(front.bore, back.bore, -1);
}

export function populateGear(mesh: EditableMesh, variant: MeshPart, backlash = 24, holeSize = 0) {
	const rim = gearOutline(variant, backlash);
	const half = variant.Size.Z / 2;
	const bottom = rim.map((p) => mesh.AddVertex(new Vector3(p.X, p.Y, -half)));
	const top = rim.map((p) => mesh.AddVertex(new Vector3(p.X, p.Y, half)));
	spurFaces(mesh, rim, toothCount(variant), top, bottom, half, holeSize);
	// Smooth the flanks and keep the 30 degree creases at the tips and roots.
	const sides = rim.map((p, i) => {
		const edge = rim[(i + 1) % rim.size()].sub(p);
		return new Vector3(edge.Y, -edge.X, 0).Unit;
	});
	const normals = sides.map((normal, i) => {
		const prev = sides[(i + sides.size() - 1) % sides.size()];
		if (prev.Dot(normal) < math.cos(math.rad(30))) return [mesh.AddNormal(prev), mesh.AddNormal(normal)];
		const smooth = mesh.AddNormal(prev.add(normal).Unit);
		return [smooth, smooth];
	});
	for (let i = 0; i < rim.size(); i++) {
		const j = (i + 1) % rim.size();
		const a = normals[i][1];
		const b = normals[j][0];
		mesh.SetFaceNormals(mesh.AddTriangle(bottom[i], bottom[j], top[j]), [a, b, b]);
		mesh.SetFaceNormals(mesh.AddTriangle(bottom[i], top[j], top[i]), [a, b, a]);
	}
}

function meshPart(content: Content) {
	return AssetService.CreateMeshPartAsync(content, {
		CollisionFidelity: Enum.CollisionFidelity.PreciseConvexDecomposition,
		RenderFidelity: Enum.RenderFidelity.Precise,
	});
}

export function bakeGear(variant: MeshPart, backlash = 24, holeSize = 0) {
	const mesh = AssetService.CreateEditableMesh();
	if (!mesh) throw "Gear mesh allocation failed";
	try {
		populateGear(mesh, variant, backlash, holeSize);
		const [result, content] = AssetService.CreateDataModelContentAsync(Content.fromObject(mesh)) as LuaTuple<
			[Enum.CreateContentResult, Content]
		>;
		if (result !== Enum.CreateContentResult.Success) throw `Gear mesh: ${result}`;
		return meshPart(content);
	} finally {
		mesh.Destroy();
	}
}

// Client renders can use the editable object directly. Creating more replicated content
// here exhausts the data model's storage and leaves the replicated mesh visible.
export function renderGear(variant: MeshPart, backlash: number, holeSize: number) {
	const mesh = AssetService.CreateEditableMesh();
	if (!mesh) throw "Gear mesh allocation failed";
	try {
		populateGear(mesh, variant, backlash, holeSize);
		return meshPart(Content.fromObject(mesh));
	} catch (err) {
		mesh.Destroy();
		throw err;
	}
}
