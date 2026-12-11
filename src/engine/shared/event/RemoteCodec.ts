import type { t } from "engine/shared/t";

/**
 * Packs remote arguments into a buffer, which Roblox compresses on the wire. Instances cannot go in a buffer, so they
 * travel in a list beside it and the buffer holds their index. Lossless unless a field is listed in `quantize`.
 *
 * An object whose type is a `t.interface` (or `strictInterface`, `partial`, an intersection of them, or a union with
 * one of them) is written without its keys, in the order of its sorted property names; keys the type does not
 * name follow with their names. Every other value carries its own type tag.
 *
 * Reading throws on anything malformed: the caller runs it under `pcall` and treats a throw as a malformed remote.
 */
export namespace RemoteCodec {
	const enum Tag {
		Nil,
		False,
		True,
		U8,
		I16,
		I32,
		F32,
		F64,
		String,
		Vector3,
		Vector2,
		Color3,
		CFrame,
		Instance,
		Enum,
		Buffer,
		Array,
		Map,
		Object,
		QuantizedVector3s,
		NumberRange,
		NumberSequence,
		ColorSequence,
	}

	const maxDepth = 32;

	/** Fields of a top-level object written as 16-bit offsets of this many studs from the list's first Vector3 */
	export type Quantize = { readonly [field in string]: number };

	type Properties = { readonly [k in string]: t.Type<unknown> };

	const sortedKeys = new Map<Properties, readonly string[]>();
	const keysOf = (properties: Properties): readonly string[] => {
		let keys = sortedKeys.get(properties);
		if (keys) return keys;

		const list: string[] = [];
		for (const [k] of pairs(properties)) list.push(k as string);
		list.sort();
		sortedKeys.set(properties, (keys = list));

		return keys;
	};

	const objectProperties = (schema: t.Type<unknown> | undefined): Properties | undefined => {
		const shape = schema?.shape;
		if (!shape) return;
		if (shape.kind === "object") return shape.properties;
		if (shape.kind === "union") {
			let found: Properties | undefined;
			for (const item of shape.items) {
				const properties = objectProperties(item);
				if (!properties) continue;
				if (found) return; // two object members: which one a value matches is not known before checking

				found = properties;
			}

			return found;
		}
		if (shape.kind === "intersection") {
			let merged: { [k in string]: t.Type<unknown> } | undefined;
			for (const item of shape.items) {
				const properties = objectProperties(item);
				if (!properties) continue;

				merged ??= {};
				for (const [k, v] of pairs(properties)) merged[k as string] = v;
			}

			return merged;
		}
	};
	// a merged intersection is a new table each time, so its keys are cached on the type
	const objectPropertiesCache = new Map<t.Type<unknown>, Properties | false>();
	const propertiesOf = (schema: t.Type<unknown> | undefined): Properties | undefined => {
		if (!schema) return;

		const cached = objectPropertiesCache.get(schema);
		if (cached !== undefined) return cached === false ? undefined : cached;

		const properties = objectProperties(schema);
		objectPropertiesCache.set(schema, properties ?? false);
		return properties;
	};

	const itemTypeOf = (schema: t.Type<unknown> | undefined): t.Type<unknown> | undefined => {
		const shape = schema?.shape;
		if (!shape) return;
		if (shape.kind === "array") return shape.item;
		if (shape.kind !== "union") return;

		let found: t.Type<unknown> | undefined;
		for (const item of shape.items) {
			const itemType = itemTypeOf(item);
			if (!itemType) continue;
			if (found) return;

			found = itemType;
		}

		return found;
	};

	const scratch = buffer.create(8);
	const isF32 = (value: number): boolean => {
		buffer.writef32(scratch, 0, value);
		return buffer.readf32(scratch, 0) === value;
	};

	export class Writer {
		private data = buffer.create(256);
		private position = 0;
		private readonly instances: Instance[] = [];
		private readonly instanceIndex = new Map<Instance, number>();

		size(): number {
			return this.position;
		}
		instanceCount(): number {
			return this.instances.size();
		}
		isEmpty(): boolean {
			return this.position === 0;
		}

		/** Where the writer is now, to undo everything written after it with `rollback` */
		mark(): LuaTuple<[position: number, instances: number]> {
			return $tuple(this.position, this.instances.size());
		}
		rollback(position: number, instances: number): void {
			this.position = position;
			for (let i = this.instances.size() - 1; i >= instances; i--) {
				this.instanceIndex.delete(this.instances[i]);
				this.instances.remove(i);
			}
		}

		/** The bytes written so far and the instances they refer to; the writer starts empty again */
		take(): { readonly data: buffer; readonly refs: Instance[] } {
			const data = buffer.create(this.position);
			buffer.copy(data, 0, this.data, 0, this.position);
			const refs = [...this.instances];

			this.position = 0;
			this.instances.clear();
			this.instanceIndex.clear();

			return { data, refs };
		}

		private reserve(bytes: number): number {
			const at = this.position;
			const needed = at + bytes;
			const capacity = buffer.len(this.data);
			if (needed > capacity) {
				let size = capacity * 2;
				while (size < needed) size *= 2;

				const grown = buffer.create(size);
				buffer.copy(grown, 0, this.data, 0, at);
				this.data = grown;
			}

			this.position = needed;
			return at;
		}

		u8(value: number): void {
			const at = this.reserve(1);
			buffer.writeu8(this.data, at, value);
		}
		u16(value: number): void {
			const at = this.reserve(2);
			buffer.writeu16(this.data, at, value);
		}
		i16(value: number): void {
			const at = this.reserve(2);
			buffer.writei16(this.data, at, value);
		}
		i32(value: number): void {
			const at = this.reserve(4);
			buffer.writei32(this.data, at, value);
		}
		f32(value: number): void {
			const at = this.reserve(4);
			buffer.writef32(this.data, at, value);
		}
		f64(value: number): void {
			const at = this.reserve(8);
			buffer.writef64(this.data, at, value);
		}
		/** Unsigned, 7 bits a byte */
		varint(value: number): void {
			while (value >= 0x80) {
				this.u8((value % 0x80) + 0x80);
				value = math.floor(value / 0x80);
			}
			this.u8(value);
		}
		string(value: string): void {
			const length = value.size();
			this.varint(length);
			const at = this.reserve(length);
			buffer.writestring(this.data, at, value);
		}
		bytes(value: buffer): void {
			const length = buffer.len(value);
			this.varint(length);
			const at = this.reserve(length);
			buffer.copy(this.data, at, value, 0, length);
		}
		instance(value: Instance): void {
			let index = this.instanceIndex.get(value);
			if (index === undefined) {
				index = this.instances.size();
				this.instances.push(value);
				this.instanceIndex.set(value, index);
			}

			this.varint(index);
		}
	}

	export class Reader {
		private position = 0;

		constructor(
			private readonly data: buffer,
			// an instance the receiver cannot see arrives as nil in its place
			private readonly refs: readonly (Instance | undefined)[],
		) {}

		atEnd(): boolean {
			return this.position >= buffer.len(this.data);
		}
		remaining(): number {
			return buffer.len(this.data) - this.position;
		}

		private advance(bytes: number): number {
			const at = this.position;
			this.position += bytes;
			return at;
		}

		u8(): number {
			return buffer.readu8(this.data, this.advance(1));
		}
		u16(): number {
			return buffer.readu16(this.data, this.advance(2));
		}
		i16(): number {
			return buffer.readi16(this.data, this.advance(2));
		}
		i32(): number {
			return buffer.readi32(this.data, this.advance(4));
		}
		f32(): number {
			return buffer.readf32(this.data, this.advance(4));
		}
		f64(): number {
			return buffer.readf64(this.data, this.advance(8));
		}
		varint(): number {
			let value = 0;
			let scale = 1;
			for (let i = 0; i < 5; i++) {
				const byte = this.u8();
				value += (byte % 0x80) * scale;
				if (byte < 0x80) return value;

				scale *= 0x80;
			}

			throw "varint longer than 5 bytes";
		}
		/** A count of things each at least one byte long, so a count larger than what is left is malformed */
		count(): number {
			const count = this.varint();
			if (count > this.remaining()) throw `count ${count} exceeds the ${this.remaining()} bytes left`;

			return count;
		}
		string(): string {
			const length = this.count();
			return buffer.readstring(this.data, this.advance(length), length);
		}
		bytes(): buffer {
			const length = this.count();
			const value = buffer.create(length);
			buffer.copy(value, 0, this.data, this.advance(length), length);
			return value;
		}
		instance(): Instance | undefined {
			return this.refs[this.varint()];
		}
	}

	const writeNumber = (w: Writer, value: number): void => {
		// -0 fails no integer test but an integer write loses its sign
		if (value % 1 === 0 && value >= -2147483648 && value <= 2147483647 && !(value === 0 && 1 / value < 0)) {
			if (value >= 0 && value <= 255) {
				w.u8(Tag.U8);
				w.u8(value);
			} else if (value >= -32768 && value <= 32767) {
				w.u8(Tag.I16);
				w.i16(value);
			} else {
				w.u8(Tag.I32);
				w.i32(value);
			}
			return;
		}

		if (isF32(value)) {
			w.u8(Tag.F32);
			w.f32(value);
		} else {
			w.u8(Tag.F64);
			w.f64(value);
		}
	};

	const isArray = (value: object): value is readonly unknown[] => {
		const size = (value as readonly unknown[]).size();
		let count = 0;
		for (const [k] of pairs(value)) {
			if (!typeIs(k, "number") || (k as number) < 1 || (k as number) > size || (k as number) % 1 !== 0)
				return false;
			count++;
		}

		return count === size;
	};

	const quantizedOffsets = (values: readonly Vector3[], step: number): boolean => {
		const base = values[0];
		for (const value of values) {
			const offset = value.sub(base).div(step);
			if (math.max(math.abs(offset.X), math.abs(offset.Y), math.abs(offset.Z)) > 32767) return false;
		}

		return true;
	};

	const writeQuantized = (w: Writer, value: unknown, step: number): boolean => {
		if (!typeIs(value, "table") || !isArray(value)) return false;

		const values = value as readonly unknown[];
		if (values.isEmpty()) return false;
		for (const v of values) if (!typeIs(v, "Vector3")) return false;
		if (!quantizedOffsets(values as readonly Vector3[], step)) return false;

		const base = values[0] as Vector3;
		w.u8(Tag.QuantizedVector3s);
		w.f32(base.X);
		w.f32(base.Y);
		w.f32(base.Z);
		w.f32(step);
		w.varint(values.size());
		for (const v of values as readonly Vector3[]) {
			w.i16(math.round((v.X - base.X) / step));
			w.i16(math.round((v.Y - base.Y) / step));
			w.i16(math.round((v.Z - base.Z) / step));
		}

		return true;
	};

	/** Writes `value` laid out by `schema` where it names an object or array shape */
	export function write(
		w: Writer,
		value: unknown,
		schema?: t.Type<unknown>,
		quantize?: Quantize,
		depth: number = 0,
	): void {
		if (depth > maxDepth) throw `nested deeper than ${maxDepth}`;

		if (value === undefined) {
			w.u8(Tag.Nil);
		} else if (value === false) {
			w.u8(Tag.False);
		} else if (value === true) {
			w.u8(Tag.True);
		} else if (typeIs(value, "number")) {
			writeNumber(w, value);
		} else if (typeIs(value, "string")) {
			w.u8(Tag.String);
			w.string(value);
		} else if (typeIs(value, "Vector3")) {
			w.u8(Tag.Vector3);
			w.f32(value.X);
			w.f32(value.Y);
			w.f32(value.Z);
		} else if (typeIs(value, "Vector2")) {
			w.u8(Tag.Vector2);
			w.f32(value.X);
			w.f32(value.Y);
		} else if (typeIs(value, "Color3")) {
			w.u8(Tag.Color3);
			w.f32(value.R);
			w.f32(value.G);
			w.f32(value.B);
		} else if (typeIs(value, "CFrame")) {
			w.u8(Tag.CFrame);
			for (const component of [...value.GetComponents()]) w.f32(component);
		} else if (typeIs(value, "Instance")) {
			w.u8(Tag.Instance);
			w.instance(value);
		} else if (typeIs(value, "EnumItem")) {
			w.u8(Tag.Enum);
			w.string(tostring(value.EnumType));
			w.varint(value.Value);
		} else if (typeIs(value, "buffer")) {
			w.u8(Tag.Buffer);
			w.bytes(value);
		} else if (typeIs(value, "NumberRange")) {
			w.u8(Tag.NumberRange);
			w.f64(value.Min);
			w.f64(value.Max);
		} else if (typeIs(value, "NumberSequence")) {
			w.u8(Tag.NumberSequence);
			w.varint(value.Keypoints.size());
			for (const k of value.Keypoints) {
				w.f64(k.Time);
				w.f64(k.Value);
				w.f64(k.Envelope);
			}
		} else if (typeIs(value, "ColorSequence")) {
			w.u8(Tag.ColorSequence);
			w.varint(value.Keypoints.size());
			for (const k of value.Keypoints) {
				w.f64(k.Time);
				w.f32(k.Value.R);
				w.f32(k.Value.G);
				w.f32(k.Value.B);
			}
		} else if (typeIs(value, "table")) {
			writeTable(w, value, schema, quantize, depth);
		} else {
			throw `RemoteCodec cannot write a ${typeOf(value)}`;
		}
	}

	const writeTable = (
		w: Writer,
		value: object,
		schema: t.Type<unknown> | undefined,
		quantize: Quantize | undefined,
		depth: number,
	): void => {
		const properties = propertiesOf(schema);
		if (properties) {
			w.u8(Tag.Object);
			for (const key of keysOf(properties)) {
				const field = value[key as never] as unknown;
				const step = quantize?.[key];
				if (step !== undefined && writeQuantized(w, field, step)) continue;

				write(w, field, properties[key], undefined, depth + 1);
			}

			let extras = 0;
			for (const [k] of pairs(value)) if (!(typeIs(k, "string") && k in properties)) extras++;
			w.varint(extras);
			if (extras === 0) return;

			for (const [k, v] of pairs(value)) {
				if (typeIs(k, "string") && k in properties) continue;

				write(w, k, undefined, undefined, depth + 1);
				write(w, v, undefined, undefined, depth + 1);
			}
			return;
		}

		if (isArray(value)) {
			const itemType = itemTypeOf(schema);
			w.u8(Tag.Array);
			w.varint(value.size());
			for (const item of value) write(w, item, itemType, undefined, depth + 1);
			return;
		}

		let count = 0;
		for (const _ of pairs(value)) count++;
		w.u8(Tag.Map);
		w.varint(count);
		for (const [k, v] of pairs(value)) {
			write(w, k, undefined, undefined, depth + 1);
			write(w, v, undefined, undefined, depth + 1);
		}
	};

	let enumsByName: Map<string, Enum> | undefined;
	const enumNamed = (name: string): Enum => {
		if (!enumsByName) {
			enumsByName = new Map();
			for (const e of Enum.GetEnums()) enumsByName.set(tostring(e), e);
		}

		const found = enumsByName.get(name);
		if (!found) throw `unknown enum ${name}`;

		return found;
	};

	/** Reads one value written by `write` with the same `schema` */
	export function read(r: Reader, schema?: t.Type<unknown>, depth: number = 0): unknown {
		if (depth > maxDepth) throw `nested deeper than ${maxDepth}`;

		const tag = r.u8();
		switch (tag) {
			case Tag.Nil:
				return undefined;
			case Tag.False:
				return false;
			case Tag.True:
				return true;
			case Tag.U8:
				return r.u8();
			case Tag.I16:
				return r.i16();
			case Tag.I32:
				return r.i32();
			case Tag.F32:
				return r.f32();
			case Tag.F64:
				return r.f64();
			case Tag.String:
				return r.string();
			case Tag.Vector3:
				return new Vector3(r.f32(), r.f32(), r.f32());
			case Tag.Vector2:
				return new Vector2(r.f32(), r.f32());
			case Tag.Color3:
				return new Color3(r.f32(), r.f32(), r.f32());
			case Tag.CFrame: {
				const c: number[] = [];
				for (let i = 0; i < 12; i++) c.push(r.f32());
				return new CFrame(c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], c[8], c[9], c[10], c[11]);
			}
			case Tag.Instance:
				return r.instance();
			case Tag.Enum: {
				const e = enumNamed(r.string());
				const value = r.varint();
				const item = e.FromValue(value);
				if (!item) throw `${tostring(e)} has no value ${value}`;

				return item;
			}
			case Tag.Buffer:
				return r.bytes();
			case Tag.NumberRange:
				return new NumberRange(r.f64(), r.f64());
			case Tag.NumberSequence: {
				const keypoints: NumberSequenceKeypoint[] = [];
				for (let i = r.count(); i > 0; i--)
					keypoints.push(new NumberSequenceKeypoint(r.f64(), r.f64(), r.f64()));
				return new NumberSequence(keypoints);
			}
			case Tag.ColorSequence: {
				const keypoints: ColorSequenceKeypoint[] = [];
				for (let i = r.count(); i > 0; i--) {
					keypoints.push(new ColorSequenceKeypoint(r.f64(), new Color3(r.f32(), r.f32(), r.f32())));
				}
				return new ColorSequence(keypoints);
			}
			case Tag.QuantizedVector3s: {
				const base = new Vector3(r.f32(), r.f32(), r.f32());
				const step = r.f32();
				const values: Vector3[] = [];
				for (let i = r.count(); i > 0; i--) {
					values.push(new Vector3(base.X + r.i16() * step, base.Y + r.i16() * step, base.Z + r.i16() * step));
				}
				return values;
			}
			case Tag.Array: {
				const itemType = itemTypeOf(schema);
				const values: unknown[] = [];
				const count = r.count();
				for (let i = 0; i < count; i++) values[i] = read(r, itemType, depth + 1);
				return values;
			}
			case Tag.Map: {
				const values = new Map<unknown, unknown>();
				for (let i = r.count(); i > 0; i--) {
					const k = read(r, undefined, depth + 1);
					const v = read(r, undefined, depth + 1);
					if (k === undefined || k !== k) throw "nil or NaN map key";

					values.set(k, v);
				}
				return values;
			}
			case Tag.Object: {
				const properties = propertiesOf(schema);
				if (!properties) throw "an object where the type names no properties";

				const value = new Map<unknown, unknown>();
				for (const key of keysOf(properties)) value.set(key, read(r, properties[key], depth + 1));

				for (let i = r.count(); i > 0; i--) {
					const k = read(r, undefined, depth + 1);
					const v = read(r, undefined, depth + 1);
					if (k === undefined || k !== k) throw "nil or NaN key";

					value.set(k, v);
				}
				return value;
			}
		}

		throw `unknown tag ${tag}`;
	}

	export function encode(
		value: unknown,
		schema?: t.Type<unknown>,
		quantize?: Quantize,
	): { readonly data: buffer; readonly refs: Instance[] } {
		const w = new Writer();
		write(w, value, schema, quantize);
		return w.take();
	}

	/** Throws on a malformed buffer, including one with bytes left over */
	export function decode(data: buffer, refs: readonly (Instance | undefined)[], schema?: t.Type<unknown>): unknown {
		const r = new Reader(data, refs);
		const value = read(r, schema);
		if (!r.atEnd()) throw `${r.remaining()} bytes left over`;

		return value;
	}
}
