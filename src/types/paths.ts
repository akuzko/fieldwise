/**
 * Path types for v2: every field of a nested value is addressed by a dotted
 * string path, e.g. `'address.city'`, `'items.0.name'`, `'headers.X-Token'`.
 *
 * Type-only prototype: nothing here has a runtime counterpart yet.
 */

/**
 * Values that are never descended into: they have no sub-paths and are
 * compared, validated and replaced as a whole.
 */
export type Atomic =
  | string
  | number
  | boolean
  | bigint
  | symbol
  | null
  | undefined
  | Date
  | RegExp
  | Blob
  | ((...args: any[]) => unknown)
  | ReadonlyMap<unknown, unknown>
  | ReadonlySet<unknown>;

/**
 * Maximum number of path segments. Bounds recursion for self-referencing types
 * (trees) and keeps compile time predictable. `items.0.name` is 3 segments.
 */
export type MaxDepth = 8;

// Prev[N] = N - 1
type Prev = [0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

type IsAny<T> = 0 extends 1 & T ? true : false;

type IsTuple<T extends readonly unknown[]> = number extends T['length']
  ? false
  : true;

/** Keys of an object type that become path segments. */
type SegmentKey<T> = keyof T & (string | number);

/**
 * All paths of `T`, including intermediate ones: for
 * `{ address: { city: string } }` that is `'address' | 'address.city'`.
 *
 * - Arrays contribute `${number}` segments: `items.${number}.name`.
 * - Records with `string` keys contribute `${string}` segments.
 * - Optional and nullable values are descended into (see `PathValue` for the
 *   resulting `| undefined`).
 * - `any` and `unknown` values allow any sub-path.
 */
export type Path<T, D extends number = MaxDepth> = D extends 0
  ? never
  : IsAny<T> extends true
    ? string
    : unknown extends T
      ? string
      : T extends Atomic
        ? never
        : T extends readonly (infer E)[]
          ? IsTuple<T> extends true
            ? {
                [K in keyof T & `${number}`]: SubPath<K, T[K], D>;
              }[keyof T & `${number}`]
            : SubPath<`${number}`, E, D>
          : T extends object
            ? { [K in SegmentKey<T>]-?: SubPath<`${K}`, T[K], D> }[SegmentKey<T>]
            : never;

type SubPath<K extends string, V, D extends number> =
  | K
  | `${K}.${Path<NonNull<V>, Prev[D]>}`;

// `NonNullable<unknown>` is `{}`, which would lose "any sub-path is allowed".
type NonNull<V> = unknown extends V ? V : NonNullable<V>;

/**
 * Paths of `T` whose value is an array: valid targets for `useArray`.
 * Collected in one traversal (like `Path`) rather than by computing
 * `PathValue` for every path, which is far slower on large forms.
 */
export type ArrayPath<T> = Extract<CollectArrayPaths<T>, Path<T>>;

type CollectArrayPaths<T, D extends number = MaxDepth> = D extends 0
  ? never
  : IsAny<T> extends true
    ? never
    : T extends Atomic
      ? never
      : T extends readonly (infer E)[]
        ? IsTuple<T> extends true
          ? {
              [K in keyof T & `${number}`]: ArraySubPath<K, T[K], D>;
            }[keyof T & `${number}`]
          : ArraySubPath<`${number}`, E, D>
        : T extends object
          ? {
              [K in SegmentKey<T>]-?: ArraySubPath<`${K}`, T[K], D>;
            }[SegmentKey<T>]
          : never;

type ArraySubPath<K extends string, V, D extends number> =
  | ([NonNullable<V>] extends [readonly unknown[]] ? K : never)
  | `${K}.${CollectArrayPaths<NonNull<V>, Prev[D]>}`;

/**
 * Paths of `T` whose value is assignable to `V`. Used to type reusable field
 * components: `path: PathOf<T, string>` only accepts string fields. Values
 * under an optional or nullable parent include `undefined`, as in `PathValue`.
 */
export type PathOf<T, V> = Extract<CollectPathsOf<T, V>, Path<T>>;

// `Extract<..., Path<T>>` above costs little, and lets generic code (where `T`
// is a type parameter) pass a `PathOf<T, V>` wherever a `Path<T>` is expected.
type CollectPathsOf<
  T,
  V,
  D extends number = MaxDepth,
  Nullable extends boolean = false
> = D extends 0
  ? never
  : IsAny<T> extends true
    ? never
    : T extends Atomic
      ? never
      : T extends readonly (infer E)[]
        ? IsTuple<T> extends true
          ? {
              [K in keyof T & `${number}`]: MatchingSubPath<K, T[K], V, D, Nullable>;
            }[keyof T & `${number}`]
          : MatchingSubPath<`${number}`, E, V, D, Nullable>
        : T extends object
          ? {
              [K in SegmentKey<T>]-?: MatchingSubPath<`${K}`, T[K], V, D, Nullable>;
            }[SegmentKey<T>]
          : never;

type MatchingSubPath<
  K extends string,
  Value,
  V,
  D extends number,
  Nullable extends boolean
> =
  | ([Nullable extends true ? Value | undefined : Value] extends [V] ? K : never)
  | `${K}.${CollectPathsOf<
      NonNull<Value>,
      V,
      Prev[D],
      Nullable extends true ? true : null extends Value ? true : undefined extends Value ? true : false
    >}`;

/**
 * The value at `P` in `T`. A segment under an optional or nullable parent adds
 * `| undefined`, so `PathValue<{ a?: { b: string } }, 'a.b'>` is
 * `string | undefined`. Array elements are not (index access is unchecked,
 * as with `noUncheckedIndexedAccess` off).
 */
export type PathValue<T, P extends string> = P extends `${infer H}.${infer R}`
  ? PathValue<Child<T, H>, R>
  : Child<T, P>;

type Child<T, K extends string> = IsAny<T> extends true
  ? any
  : T extends null | undefined
    ? undefined
    : T extends readonly (infer E)[]
      ? IsTuple<T> extends true
        ? K extends keyof T
          ? T[K]
          : never
        : E
      : K extends keyof T
        ? T[K]
        : // Numeric keys: `Record<number, X>` or `{ 0: X }` addressed as '0'.
          K extends `${infer N extends number}`
          ? N extends keyof T
            ? T[N]
            : never
          : unknown extends T
            ? unknown
            : never;

/** Paths that start with `P.`, i.e. strictly below `P`. */
export type SubPaths<T, P extends string> = Extract<Path<T>, `${P}.${string}`>;
