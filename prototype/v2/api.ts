/**
 * Proposed v2 public API, declared without an implementation so that the
 * types can be checked and discussed before any runtime code is written.
 */
import type { ArrayPath, Path, PathValue } from './paths';
import type { StandardSchemaV1 } from './standardSchema';

export type { ArrayPath, Path, PathOf, PathValue } from './paths';
export type { StandardSchemaV1 } from './standardSchema';

/* -------------------------------------------------------------------------- */
/* Errors and validation                                                      */
/* -------------------------------------------------------------------------- */

/**
 * The path of the form itself, for errors that don't belong to any field
 * (a schema-level `.refine()` without a `path`, a failed save).
 */
export type RootPath = '';

/**
 * Errors keyed by path. A plain, serializable object: server responses can be
 * passed to `setErrors` as they are, and copying it loses nothing.
 */
export type Errors<T> = { readonly [P in Path<T> | RootPath]?: string };

/**
 * An issue with an array path from the form root. Standard Schema issues
 * (`result.issues` of any schema library) have this shape.
 */
export type Issue = StandardSchemaV1.Issue;

export type ValidatorContext<T> = {
  /** Report an error. The path is checked against the form values. */
  addError(path: Path<T> | RootPath, message: string): void;
};

/**
 * A custom validator. Reports errors through `addError` rather than returning
 * an errors object: TypeScript doesn't check object literals returned from a
 * callback for unknown keys, so a misspelled path in a returned object would
 * compile.
 */
export type Validator<T> = (
  values: T,
  context: ValidatorContext<T>
) => void | Promise<void>;

export type ValidationResult<T, O> =
  | { readonly valid: true; readonly values: T; readonly output: O }
  | { readonly valid: false; readonly values: T; readonly errors: Errors<T> };

/**
 * Resolves to `unknown` when the form values are acceptable schema input, and
 * to an object type naming the mismatch otherwise, which makes the argument
 * fail to type-check with a readable message.
 */
type CheckSchemaInput<T, S extends StandardSchemaV1> = [T] extends [
  StandardSchemaV1.InferInput<S>
]
  ? unknown
  : {
      readonly '~fieldwise': 'Form values are not assignable to the schema input';
      readonly expected: StandardSchemaV1.InferInput<S>;
    };

/* -------------------------------------------------------------------------- */
/* Fields                                                                     */
/* -------------------------------------------------------------------------- */

export type FieldState<V> = {
  readonly value: V;
  /** The error at exactly this path. */
  readonly error: string | null;
  /** Whether this path or any path below it has an error. */
  readonly invalid: boolean;
  /** Whether this path or any path below it was changed or touched. */
  readonly isTouched: boolean;
  /** Whether the value differs from the initial / last reset value. */
  readonly isDirty: boolean;
};

/** Props for a controlled input. */
export type InputProps<P extends string, V> = {
  readonly name: P;
  readonly value: V;
  readonly onChange: (value: V) => void;
  readonly onBlur: () => void;
  readonly error: string | null;
};

export type FieldApi<P extends string, V> = FieldState<V> & {
  readonly path: P;
  setValue(value: V | ((previous: V) => V)): void;
  touch(): void;
  /** `<TextInput {...field.input()} />` */
  input(): InputProps<P, V>;
};

export type ArrayItem<P extends string> = {
  /** Stable across reorders and removals: use as the React `key`. */
  readonly key: string;
  readonly index: number;
  readonly path: `${P}.${number}`;
};

type ElementOf<A> = NonNullable<A> extends readonly (infer E)[] ? E : never;

export type ArrayApi<P extends string, E> = {
  readonly items: readonly ArrayItem<P>[];
  append(...items: E[]): void;
  prepend(...items: E[]): void;
  insert(index: number, ...items: E[]): void;
  remove(index: number): void;
  move(from: number, to: number): void;
  swap(a: number, b: number): void;
  replace(items: E[]): void;
};

/* -------------------------------------------------------------------------- */
/* Form                                                                       */
/* -------------------------------------------------------------------------- */

export type FormState<T> = {
  readonly values: T;
  readonly errors: Errors<T>;
  /** The error at the root path (see `RootPath`). */
  readonly formError: string | null;
  readonly isValid: boolean;
  readonly isDirty: boolean;
  readonly isTouched: boolean;
  readonly isValidating: boolean;
  readonly isSubmitting: boolean;
};

export type SubmitHandler<T, O> = (
  onValid: (output: O, values: T) => void | Promise<void>,
  onInvalid?: (errors: Errors<T>, values: T) => void | Promise<void>
) => (event?: { preventDefault?: () => void }) => Promise<void>;

/** Commands available to every hook and plugin. Stable across renders. */
export type FormApi<T, O> = {
  getValues(): T;
  getValue<P extends Path<T>>(path: P): PathValue<T, P>;
  setValue<P extends Path<T>>(path: P, value: PathValue<T, P>): void;
  touch(path: Path<T>): void;
  /** Replace the values and the dirty baseline; defaults to the initial values. */
  reset(values?: T): void;
  setError(path: Path<T> | RootPath, error: string | null): void;
  /**
   * Replace all errors, e.g. with the ones a server returned. Accepts an
   * errors object, or a list of issues with array paths from the form root
   * (the shape schema libraries and many APIs use):
   * `[{ path: ['tags', 2], message: 'already taken' }]`. A list is runtime
   * data, so its paths aren't checked at compile time; issues without a path
   * go to the root, and the first message for a path wins.
   */
  setErrors(errors: Errors<T> | readonly Issue[]): void;
  validate(): Promise<ValidationResult<T, O>>;
  submit: SubmitHandler<T, O>;
};

export type FormEvents<T, O> = {
  change: { path: Path<T>; value: unknown; previous: unknown };
  reset: { values: T };
  validated: ValidationResult<T, O>;
};

/** What a plugin receives: the full API plus event subscriptions. */
export type FormInstance<T, O = unknown> = FormApi<T, O> & {
  on<E extends keyof FormEvents<T, O>>(
    event: E,
    handler: (payload: FormEvents<T, O>[E]) => void
  ): () => void;
};

/** A plugin may return a cleanup function. */
export type Plugin<T, O = T> = (form: FormInstance<T, O>) => void | (() => void);

/* -------------------------------------------------------------------------- */
/* Hooks                                                                      */
/* -------------------------------------------------------------------------- */

type SliceFields<T, P extends readonly string[]> = {
  readonly [K in P[number]]: FieldState<
    PathValue<T, K & string>
  >;
};

/**
 * Hooks bound to a value of type `T`: the whole form, or a part of it (see
 * `scope`). Each hook subscribes only to what it reads.
 */
export type FormHooks<T, O = unknown> = {
  /** Re-renders on any change. */
  useForm(): FormState<T> & FormApi<T, O>;
  /** Re-renders when this path, or anything below it, changes. */
  useField<P extends Path<T>>(path: P): FieldApi<P, PathValue<T, P>>;
  /** Re-renders when any of `paths` changes. */
  useSlice<const P extends readonly Path<T>[]>(
    paths: P
  ): { readonly fields: SliceFields<T, P> } & FormApi<T, O>;
  /** Re-renders when items are added, removed or moved, not when they change. */
  useArray<P extends ArrayPath<T>>(
    path: P
  ): ArrayApi<P, ElementOf<PathValue<T, P>>>;
  /**
   * Hooks for the value at `path`, with paths relative to it. Lets a
   * component for an `Address` work wherever an `Address` is nested:
   * `<AddressFields form={hooks.scope('shipping')} />`.
   */
  scope<P extends Path<T>>(path: P): FormHooks<NonNullable<PathValue<T, P>>, O>;
};

/* -------------------------------------------------------------------------- */
/* Builder                                                                    */
/* -------------------------------------------------------------------------- */

export type IsEqualFn = (a: unknown, b: unknown) => boolean;

export type FieldwiseOptions = {
  /** Used for `isDirty`. Defaults to structural equality. */
  isEqual?: IsEqualFn;
};

export interface FormBuilder<T, O> extends FormHooks<T, O> {
  /**
   * Validate with a Standard Schema (zod, Valibot, ArkType, ...). Form values
   * must be acceptable schema input; the schema output becomes the `output`
   * passed to `submit` handlers.
   */
  validate<S extends StandardSchemaV1>(
    schema: S & CheckSchemaInput<T, S>
  ): FormBuilder<T, StandardSchemaV1.InferOutput<S>>;
  /** Validate with a function. Doesn't change the output type. */
  validate(validator: Validator<T>): FormBuilder<T, O>;
  use(plugin: Plugin<T, O>): FormBuilder<T, O>;
  /** The hooks without the builder methods, for exporting from a module. */
  hooks(): FormHooks<T, O>;
}

export declare function fieldwise<T extends object>(
  initialValues: T,
  options?: FieldwiseOptions
): FormBuilder<T, T>;

/** A form owned by a component; re-created when `deps` change. */
export declare function useFieldwise<T, O>(
  factory: () => FormBuilder<T, O>,
  deps?: readonly unknown[]
): FormHooks<T, O> & FormState<T> & FormApi<T, O>;
