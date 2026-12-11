import { Strings } from "engine/shared/fixes/String.propmacro";

type TupleToIntersection<T extends readonly unknown[]> = { [K in keyof T]: (x: T[K]) => void } extends {
	[K: number]: (x: infer I) => void;
}
	? I
	: never;

namespace RealT {
	class TypeCheckResult {
		private text?: string;
		private children?: TypeCheckResult[];

		getText(): string | undefined {
			return this.text;
		}
		setText(text: string): void {
			this.text = text;
		}

		next(): TypeCheckResult {
			const result = new TypeCheckResult();
			this.children ??= [];
			this.children.push(result);

			return result;
		}

		toString(layer: number = 0): string {
			return [this.text ?? "", ...(this.children ?? []).map((c) => c.toString(layer + 1))]
				.filter((c) => c.size() !== 0)
				.map((c) => `${string.rep(" ", layer)}${c}`)
				.join("\n");
		}
	}

	const pretty = Strings.pretty;

	export type Infer<T extends Type<unknown>> = T extends Type<infer V> ? V : never;
	type UnwrapObject<T extends { readonly [k in string]: Type<unknown> }> = Reconstruct<{
		readonly [k in keyof T]: Infer<T[k]>;
	}>;
	type UnwrapArrayUnion<T extends readonly Type<unknown>[]> = { readonly [k in keyof T]: Infer<T[k]> }[number];
	type UnwrapArrayIntersection<T extends readonly Type<unknown>[]> = TupleToIntersection<{
		readonly [k in keyof T]: Infer<T[k]>;
	}>;

	type InstanceTreeChild =
		keyof Instances | Type<Instance | undefined> | readonly [keyof Instances, InstanceTreeSpec];
	type InstanceTreeSpec = { readonly [name in string]: InstanceTreeChild };
	type InferTreeChild<S> = S extends keyof Instances
		? Instances[S]
		: S extends Type<infer V>
			? V
			: S extends readonly [infer C extends keyof Instances, infer Ch extends InstanceTreeSpec]
				? Instances[C] & InferTree<Ch>
				: never;
	type InferTree<Spec extends InstanceTreeSpec> = { readonly [k in keyof Spec]: InferTreeChild<Spec[k]> };

	const toType = <T, TAdditional>(
		t: Type<T>["func"],
		additional?: TAdditional,
		shape?: TypeShape,
	): Type<T, TAdditional> => ({ func: t, props: additional, shape }) as never;
	/** The structure of a type made of other types, which `RemoteCodec` reads to lay a value out without its keys */
	export type TypeShape =
		| { readonly kind: "object"; readonly properties: { readonly [k in string]: Type<unknown> } }
		| { readonly kind: "array"; readonly item: Type<unknown> }
		| { readonly kind: "union" | "intersection"; readonly items: readonly Type<unknown>[] };
	export interface Type<T, TAdditional = unknown> extends t_type_propmacro<T> {
		readonly func: (value: unknown, result?: TypeCheckResult) => value is T;
		readonly props: TAdditional;
		readonly shape?: TypeShape;
	}

	function ofType<K extends keyof CheckableTypes>(name: K): Type<CheckableTypes[K]> {
		return toType((value, result): value is CheckableTypes[K] => {
			if (typeIs(value, name)) {
				return true;
			}

			result?.setText(`Value ${pretty(value)} is not of type ${name}`);
			return false;
		});
	}

	function ofEnum<T extends EnumItem>(enumObject: Enum & { GetEnumItems(): Array<T> }): Type<T> {
		return toType((value, result): value is T => {
			if (typeIs(value, "EnumItem") && value.EnumType === enumObject) {
				return true;
			}

			result?.setText(`Value ${pretty(value)} is not of enum ${tostring(enumObject)}`);
			return false;
		});
	}

	function _checkPropertiesKV(
		value: object,
		tkey: t.Type<string | number>,
		tvalue: t.Type<unknown>,
		result: TypeCheckResult | undefined,
	): boolean {
		const childr = result?.next();
		for (const [k, v] of pairs(value)) {
			if (!t.typeCheck(k, tkey, childr)) {
				result?.setText(`Key ${tostring(k)} of ${pretty(value)} has failed the check`);
				return false;
			}
			if (!t.typeCheck(v, tvalue, childr)) {
				result?.setText(`Value ${pretty(v)} of ${pretty(value)} has failed the check`);
				return false;
			}
		}

		return true;
	}
	function _checkProperties(
		value: object,
		properties: { readonly [k in string]: Type<unknown> },
		result: TypeCheckResult | undefined,
	): boolean {
		const childr = result?.next();
		for (const [k, prop] of pairs(properties)) {
			if (!t.typeCheck(value[k as keyof object], prop, childr)) {
				result?.setText(`Property ${tostring(k)} of ${pretty(value)} has failed the check`);
				return false;
			}
		}

		return true;
	}
	function _checkPropertiesPartial(
		value: object,
		properties: { readonly [k in string]: Type<unknown> },
		result: TypeCheckResult | undefined,
	): boolean {
		const childr = result?.next();
		for (const [k, prop] of pairs(properties)) {
			const val = value[k as keyof object];
			if (val === undefined) continue;

			if (!t.typeCheck(val, prop, childr)) {
				result?.setText(`Property ${tostring(k)} of ${pretty(value)} has failed the check`);
				return false;
			}
		}

		return true;
	}

	function _checkInstanceTree(inst: Instance, spec: InstanceTreeSpec, result: TypeCheckResult | undefined): boolean {
		for (const [name, childSpec] of pairs(spec)) {
			const childResult = result?.next();
			const child = inst.FindFirstChild(name);

			if (typeIs(childSpec, "string")) {
				if (child === undefined) {
					childResult?.setText(`Child '${name}' of ${inst.ClassName} '${inst.Name}' is missing`);
					return false;
				}
				const actualClass = child.ClassName;
				if (!child.IsA(childSpec)) {
					childResult?.setText(`Child '${name}' is a ${actualClass}, expected ${childSpec}`);
					return false;
				}
			} else if ("func" in childSpec) {
				if (!t.typeCheck(child, childSpec, childResult)) {
					return false;
				}
			} else {
				if (child === undefined) {
					childResult?.setText(`Child '${name}' of ${inst.ClassName} '${inst.Name}' is missing`);
					return false;
				}
				const actualClass = child.ClassName;
				const [className, nested] = childSpec;
				if (!child.IsA(className)) {
					childResult?.setText(`Child '${name}' is a ${actualClass}, expected ${className}`);
					return false;
				}
				if (!_checkInstanceTree(child, nested, childResult)) {
					return false;
				}
			}
		}

		return true;
	}

	//

	export const t = {
		newResult: () => new TypeCheckResult(),
		typeCheck<T>(value: unknown, vtype: Type<T>, result?: TypeCheckResult): value is T {
			if (!vtype) {
				result?.setText(`Unknown type`);
				return false;
			}

			return vtype.func(value, result);
		},
		typeCheckWithThrow<T>(value: unknown, vtype: Type<T>): asserts value is T {
			const result = new TypeCheckResult();
			if (!t.typeCheck(value, vtype, result)) {
				throw result.toString();
			}
		},

		custom: toType,
		type: ofType,
		enum: ofEnum,
		any: toType((v): v is unknown => true),
		anyInstance: ofType("Instance"),
		undefined: ofType("nil"),
		number: ofType("number"),
		boolean: ofType("boolean"),
		string: ofType("string"),
		object: ofType("table"),
		unknownArray: toType((value, result): value is unknown[] => {
			if (!t.typeCheck(value, t.object, result)) {
				return false;
			}

			return true;
		}),

		const: <const T>(val: T) => toType((value, result): value is T => value === val),

		true: toType((v: unknown, result?: TypeCheckResult): v is true => {
			if (!(v === true)) {
				result?.setText(`${v} is not true`);
				return false;
			}

			return true;
		}),
		false: toType((v: unknown, result?: TypeCheckResult): v is false => {
			if (!(v === false)) {
				result?.setText(`${v} is not false`);
				return false;
			}

			return true;
		}),

		vector2: ofType("Vector2"),
		vector3: ofType("Vector3"),
		cframe: ofType("CFrame"),
		color: ofType("Color3"),
		material: ofEnum(Enum.Material),

		instance: <const T extends keyof Instances>(name: T): Type<Instances[T]> =>
			toType((value, result): value is Instances[T] => {
				if (!t.typeCheck(value, t.anyInstance, result)) {
					return false;
				}

				if (!value.IsA(name)) {
					result?.setText(`${value.ClassName} ${value.Name} is not of type ${name}`);
					return false;
				}

				return true;
			}),
		instanceTree: <const Root extends keyof Instances, const Spec extends InstanceTreeSpec>(
			root: Root,
			children: Spec,
		): Type<Instances[Root] & InferTree<Spec>> =>
			toType((value, result): value is Instances[Root] & InferTree<Spec> => {
				if (!t.typeCheck(value, t.anyInstance, result)) {
					return false;
				}
				if (!value.IsA(root)) {
					result?.setText(`${value.ClassName} '${value.Name}' is not a ${root}`);
					return false;
				}

				return _checkInstanceTree(value, children, result);
			}, children),
		interface: <const T extends { readonly [k in string]: Type<unknown> }>(
			properties: T,
		): Type<UnwrapObject<T>, T> =>
			toType(
				(value, result): value is UnwrapObject<T> => {
					if (!t.typeCheck(value, t.object, result)) {
						return false;
					}

					return _checkProperties(value, properties, result);
				},
				properties,
				{ kind: "object", properties },
			),
		partial: <const T extends { readonly [k in string]: Type<unknown> }>(
			properties: T,
		): Type<Partial<UnwrapObject<T>>, T> =>
			toType(
				(value, result): value is Partial<UnwrapObject<T>> => {
					if (!t.typeCheck(value, t.object, result)) {
						return false;
					}

					return _checkPropertiesPartial(value, properties, result);
				},
				properties,
				{ kind: "object", properties },
			),
		mappedInterfaceKV: <const K extends t.Type<string | number>, const V extends t.Type<unknown>>(
			tkey: K,
			tvalue: V,
		): Type<{ [k in Infer<K>]: Infer<V> }> =>
			toType((value, result): value is { [k in Infer<K>]: Infer<V> } => {
				if (!t.typeCheck(value, t.object, result)) {
					return false;
				}

				return _checkPropertiesKV(value, tkey, tvalue, result);
			}),
		strictInterface: <const T extends { readonly [k in string]: Type<unknown> }>(
			properties: T,
		): Type<UnwrapObject<T>> =>
			toType(
				(value, result): value is UnwrapObject<T> => {
					if (!t.typeCheck(value, t.object, result)) {
						return false;
					}

					for (const [k] of pairs(value)) {
						if (!(k in properties)) {
							result?.setText(`Property ${tostring(k)} of ${pretty(value)} should not exist`);
							return false;
						}
					}

					return _checkProperties(value, properties, result);
				},
				undefined,
				{ kind: "object", properties },
			),

		array: <const T>(itemType: Type<T>): Type<T[]> =>
			toType(
				(value, result): value is T[] => {
					if (!t.typeCheck(value, t.unknownArray, result)) {
						return false;
					}

					for (const item of value) {
						if (!t.typeCheck(item, itemType, result)) {
							return false;
						}
					}

					return true;
				},
				undefined,
				{ kind: "array", item: itemType },
			),

		intersection: <const T extends readonly Type<unknown>[]>(...items: T): Type<UnwrapArrayIntersection<T>> =>
			toType(
				(value, result): value is UnwrapArrayIntersection<T> => {
					const childr = result?.next();

					for (const item of items) {
						if (!t.typeCheck(value, item, childr)) {
							result?.setText(`Value ${pretty(value)} has failed one of the intersection checks`);
							return false;
						}
					}

					return true;
				},
				undefined,
				{ kind: "intersection", items },
			),
		union: <const T extends readonly Type<unknown>[]>(...items: T): Type<UnwrapArrayUnion<T>> =>
			toType(
				(value, result): value is UnwrapArrayUnion<T> => {
					for (const item of items) {
						if (t.typeCheck(value, item, result?.next())) {
							return true;
						}
					}

					result?.setText(`Value ${pretty(value)} has failed all of the union checks`);
					return false;
				},
				undefined,
				{ kind: "union", items },
			),
	} as const;
}

export namespace t {
	export type Infer<T extends Type<unknown>> = RealT.Infer<T>;
	export interface Type<T, TAdditional = unknown> extends RealT.Type<T, TAdditional> {}
	export type TypeShape = RealT.TypeShape;

	export interface Interface<T> extends Type<T, T> {}
}
export const t: typeof RealT.t &
	t_propmacro & {
		readonly instanceTree: <const T>() => t.Type<T>;
	} = RealT.t as never;
