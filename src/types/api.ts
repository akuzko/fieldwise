/**
 * Public types of the v2 API. Behaviour that types can't express is specified
 * in the doc comments here.
 */
import type { ArrayPath, Path, PathValue } from './paths.js';
import type { StandardSchemaV1 } from './standardSchema.js';

export type { ArrayPath, Path, PathOf, PathValue } from './paths.js';
export type { StandardSchemaV1 } from './standardSchema.js';

/* -------------------------------------------------------------------------- */
/* Errors                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * The path of the form itself, for errors that don't belong to any field
 * (a schema-level `.refine()` without a `path`, a failed save). An issue with
 * an empty path (`path: []`) lands here.
 */
export type RootPath = '';

/**
 * Errors keyed by path, as written by the app. Keys are checked against the
 * form values. A plain, serializable object: copying it loses nothing.
 */
export type Errors<T> = { readonly [P in Path<T> | RootPath]?: string };

/**
 * Errors as read back from the form. Besides the paths of `Errors<T>`, it may
 * hold paths *inside* a single value, e.g. `'config.retries'` under a string
 * field holding JSON, which only issue lists can set.
 */
export type ErrorMap<T> = Errors<T> & {
  readonly [path: string]: string | undefined;
};

/**
 * An issue with an array path from the form root. Standard Schema issues
 * (`result.issues` of any schema library) have this shape, as do many API
 * error responses. Paths are runtime data and aren't checked at compile time;
 * they may point inside a single value.
 */
export type Issue = StandardSchemaV1.Issue;

/* -------------------------------------------------------------------------- */
/* Validation                                                                 */
/* -------------------------------------------------------------------------- */

export type ValidatorContext<T> = {
  /**
   * Errors reported so far in this validation run: by the schema and the
   * checks added before this one. Lets a check skip work, e.g. an expensive
   * request, when earlier validation already failed.
   */
  readonly errors: ErrorMap<T>;
  /**
   * Aborted when this validation run is superseded by a newer one (the user
   * edited and validation started again). Pass it to `fetch` and the like.
   */
  readonly signal: AbortSignal;
  /** Report an error. The path is checked against the form values. */
  addError(path: Path<T> | RootPath, message: string): void;
  /**
   * Report issues with runtime paths, e.g. from parsing a JSON field with
   * another schema. `at` prefixes every issue path, so issues found inside the
   * value of `at` can be reported relative to it.
   */
  addIssues(issues: readonly Issue[], at?: Path<T>): void;
};

/**
 * A whole-form check, added with `.check(fn)`.
 *
 * - It receives the raw form values, never the schema output.
 * - It reports errors through `addError` rather than returning an errors
 *   object: TypeScript doesn't check object literals returned from a callback
 *   for unknown keys, so a misspelled path in a returned object would compile.
 * - See `FormApi.validate` for when it runs.
 */
export type Validator<T> = (
  values: T,
  context: ValidatorContext<T>
) => void | Promise<void>;

export type FieldValidatorContext<T> = Omit<
  ValidatorContext<T>,
  'addError' | 'addIssues'
> & {
  /** All form values, for rules that depend on other fields. */
  readonly values: T;
  /** Report an error at the checked path. */
  addError(message: string): void;
  /** Report issues with paths relative to the checked path. */
  addIssues(issues: readonly Issue[]): void;
};

/**
 * A check for one path, added with `.check(path, fn)`. It is skipped when the
 * validators before it already reported an error at or below its path, so an
 * async uniqueness check runs only on values the schema accepted. When
 * validating a single path (see `validate(path)`), only the field checks for
 * that path run.
 */
export type FieldValidator<T, V> = (
  value: V,
  context: FieldValidatorContext<T>
) => void | Promise<void>;

export type ValidationResult<T, O> =
  | { readonly valid: true; readonly values: T; readonly output: O }
  | { readonly valid: false; readonly values: T; readonly errors: ErrorMap<T> };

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
  /**
   * Errors strictly below this path, keyed by path relative to it:
   * `{ '2': 'already taken' }` for a `tags` array, `{ 'retries': '...' }` for
   * a JSON string. Lets a single controlled component (a list or key/value
   * editor) find the entries that are wrong. Empty when there are none.
   */
  readonly errorsBelow: { readonly [relativePath: string]: string };
  /** Whether this path or anything below it has an error. */
  readonly invalid: boolean;
  /** Whether this path or anything below it was changed or touched. */
  readonly isTouched: boolean;
  /**
   * Whether the value differs from the baseline: the initial values, or the
   * values of the last `reset`. Compared structurally (see `isEqual`), so
   * adding a row and removing it again is clean, and reordering rows is dirty.
   */
  readonly isDirty: boolean;
};

/** Props for a controlled input. */
export type InputProps<P extends string, V> = {
  readonly name: P;
  readonly value: V;
  readonly onChange: (value: V) => void;
  readonly onBlur: () => void;
  readonly error: string | null;
  readonly errorsBelow: { readonly [relativePath: string]: string };
};

export type FieldApi<P extends string, V> = FieldState<V> & {
  readonly path: P;
  /** See `FormApi.setValue` for which errors this clears. */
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

/**
 * Every operation counts as an edit of the array path: it clears the errors
 * at the array path and above it (an array-level "at least one" or
 * "duplicate" error described the old list), and the errors of removed items.
 * Errors, touched state and keys of the remaining items move with them.
 *
 * Writing the array directly (`setValue`, `reset`) keeps the key at each
 * index, so rows don't remount.
 */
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
  readonly errors: ErrorMap<T>;
  /** The error at the root path (see `RootPath`). */
  readonly formError: string | null;
  readonly isValid: boolean;
  /** See `FieldState.isDirty`. */
  readonly isDirty: boolean;
  readonly isTouched: boolean;
  readonly isValidating: boolean;
  readonly isSubmitting: boolean;
  /** How many times `submit` was called; e.g. to show errors after the first attempt. */
  readonly submitCount: number;
};

export type SubmitHandler<T, O> = (
  onValid: (output: O, values: T) => void | Promise<void>,
  onInvalid?: (errors: ErrorMap<T>, values: T) => void | Promise<void>
) => (event?: { preventDefault?: () => void }) => Promise<void>;

/**
 * Commands available to every hook and plugin. Stable across renders.
 *
 * Operations that don't take a path type-check for a generic `T` too, so
 * generic helpers over several forms can use them.
 */
export type FormApi<T, O> = {
  getValues(): T;
  getValue<P extends Path<T>>(path: P): PathValue<T, P>;
  /**
   * Sets a value and clears the errors it invalidates:
   * - the error at `path` and every error below it (they described the old
   *   value),
   * - the errors above it, up to and including the root error (`items.2`,
   *   `items`, `''`: an array-level `min(1)` or "duplicate entry" error
   *   described the old value too).
   * Errors at sibling paths stay until the next validation.
   */
  setValue<P extends Path<T>>(path: P, value: PathValue<T, P>): void;
  touch(path: Path<T>): void;
  /**
   * Replaces the values and makes them the new `isDirty` baseline (e.g.
   * `reset(saved)` after a successful save); defaults to the initial values.
   * Clears all errors and touched state.
   */
  reset(values?: T): void;
  setError(path: Path<T> | RootPath, error: string | null): void;
  /**
   * Replaces all errors, e.g. with the ones a server returned: paths that
   * aren't mentioned are cleared. Accepts an errors object (keys checked), or
   * a list of issues with array paths from the form root:
   * `[{ path: ['tags', 2], message: 'already taken' }, { path: [], message }]`.
   * Issues without a path or with an empty one go to the root. The first
   * message for a path wins.
   */
  setErrors(errors: Errors<T> | readonly Issue[]): void;
  /**
   * Runs the schema and the checks one after another, in the order they were
   * added; each check waits for the ones before it and sees their errors.
   * - Every whole-form check runs, even after errors, so all problems show at
   *   once; a check can return early by looking at `context.errors`.
   * - A field check is skipped when its path already has an error at or
   *   below it.
   * - For a path with several errors, the first one in that order wins (add a
   *   friendlier check before the schema to override its message).
   * - Starting a new run aborts the previous one (`context.signal`); its
   *   results are discarded and its promise resolves with the newer run's
   *   result.
   * - If a check throws, the run rejects and errors are left unchanged.
   *
   * With `path`, the schema and whole-form checks still run, but only the
   * field checks related to `path` (at, above or below it), and only errors
   * at related paths are updated: sibling fields keep theirs (used by
   * `validateOn`). Ancestors are included because editing a path clears the
   * errors above it, e.g. an array-level "duplicate entries" error.
   */
  validate(path?: Path<T>): Promise<ValidationResult<T, O>>;
  submit: SubmitHandler<T, O>;
};

/** Input props for paths read through a whole-form or slice hook. */
export type InputHelper<T, P extends string = Path<T>> = <K extends P>(
  path: K
) => InputProps<K, PathValue<T, K>>;

export type FormEvents<T, O> = {
  change: { path: Path<T>; value: unknown; previous: unknown };
  /** A path was touched, e.g. an input lost focus. */
  touch: { path: Path<T> };
  reset: { values: T };
  validate: { values: T };
  validated: ValidationResult<T, O>;
  /** `submit` was called; fired before validation. */
  submit: { values: T };
};

export type FormEventName = keyof FormEvents<unknown, unknown>;

/** What a plugin receives: the full API, the current state and event subscriptions. */
export type FormInstance<T, O = unknown> = FormApi<T, O> & {
  /** The current form state. */
  getState(): FormState<T>;
  on<E extends FormEventName>(
    event: E,
    handler: (payload: FormEvents<T, O>[E]) => void
  ): () => void;
};

/** A plugin may return a cleanup function. */
export type Plugin<T, O = T> = (form: FormInstance<T, O>) => void | (() => void);

export type LogEventsOptions = { only?: readonly FormEventName[] };

export type ValidateOnTrigger = 'change' | 'blur';
export type ValidateOnOptions = { afterSubmit?: boolean };

/* -------------------------------------------------------------------------- */
/* Hooks                                                                      */
/* -------------------------------------------------------------------------- */

type SliceFields<T, P extends readonly string[]> = {
  readonly [K in P[number]]: FieldState<PathValue<T, K & string>>;
};

/**
 * Hooks bound to a value of type `T`: the whole form, or a part of it (see
 * `scope`). Each hook subscribes only to what it reads.
 *
 * `useField` and `scope` also accept top-level keys through `keyof T`, which
 * TypeScript can check when `T` is a type parameter: a generic helper over
 * `T extends { common: Common }` can call `scope('common')`.
 */
export type FormHooks<T, O = unknown> = {
  /** Re-renders on any change. */
  useForm(): FormState<T> & FormApi<T, O> & { i: InputHelper<T> };
  /** Re-renders when this path, or anything below it, changes. */
  useField<P extends Path<T>>(path: P): FieldApi<P, PathValue<T, P>>;
  useField<K extends keyof T & string>(key: K): FieldApi<K, T[K]>;
  /**
   * Re-renders when any of `paths`, or anything below them, changes. `i()`
   * accepts the subscribed paths only.
   */
  useSlice<const P extends readonly Path<T>[]>(
    paths: P
  ): { readonly fields: SliceFields<T, P>; i: InputHelper<T, P[number]> } &
    FormApi<T, O>;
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
  scope<K extends keyof T & string>(key: K): FormHooks<NonNullable<T[K]>, O>;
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
  schema<S extends StandardSchemaV1>(
    schema: S & CheckSchemaInput<T, S>
  ): FormBuilder<T, StandardSchemaV1.InferOutput<S>>;
  /**
   * Validate with a function (see `Validator`). Runs after everything added
   * before it; see `FormApi.validate`. Doesn't change the output type.
   */
  check(validator: Validator<T>): FormBuilder<T, O>;
  /** Validate one path (see `FieldValidator`). */
  check<P extends Path<T>>(
    path: P,
    validator: FieldValidator<T, PathValue<T, P>>
  ): FormBuilder<T, O>;
  check<K extends keyof T & string>(
    key: K,
    validator: FieldValidator<T, T[K]>
  ): FormBuilder<T, O>;
  use(plugin: Plugin<T, O>): FormBuilder<T, O>;
  /** The hooks without the builder methods, for exporting from a module. */
  hooks(): FormHooks<T, O>;
}

export type FieldwiseDefaults = FieldwiseOptions & {
  /**
   * Applied to every form created afterwards, before its own plugins, e.g.
   * `fieldwise.defaults({ plugins: [logEvents({ only: ['reset'] })] })`.
   */
  plugins?: readonly Plugin<any, any>[];
};

export type Fieldwise = {
  <T extends object>(initialValues: T, options?: FieldwiseOptions): FormBuilder<
    T,
    T
  >;
  /** Sets options and plugins for every form created afterwards. */
  defaults(defaults: FieldwiseDefaults): void;
};

export type UseFieldwiseResult<T, O> = FormHooks<T, O> &
  FormState<T> &
  FormApi<T, O> & { i: InputHelper<T> };
