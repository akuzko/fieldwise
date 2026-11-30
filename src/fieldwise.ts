import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import type { DependencyList } from 'react';
import { Form } from './Form.js';
import logFormEvents from './logFormEvents.js';
import changeHandlers from './changeHandlers.js';
import errorHandlers from './errorHandlers.js';

import type {
  Values,
  Errors,
  FieldSet,
  EmitFn,
  FieldUnsubscribeFn,
  FormOptions
} from './Form.js';

type EmitFnEnhanced<T extends Values, O = T> = EmitFn<T, O> & {
  later: EmitFn<T, O>;
};

/**
 * Wraps a submit handler: prevents the event's default action, validates the
 * form, and then calls `onValid` with the validators' output (`parsed`) and
 * the raw values, or emits `errors` and calls `onInvalid`. The returned
 * function resolves once the callback has finished.
 */
export type SubmitFn<T extends Values, O = T> = (
  onValid: (parsed: O, values: T) => void | Promise<void>,
  onInvalid?: (errors: Errors<T>, values: T) => void | Promise<void>
) => (event?: { preventDefault?: () => void }) => Promise<void>;

type FormCommons<T extends Values, O = T> = {
  emit: EmitFnEnhanced<T, O>;
  once: Form<T, O>['once'];
  submit: SubmitFn<T, O>;
  isTouched: boolean;
  /** Whether any subscribed field differs from the snapshot taken at creation or last reset. */
  isDirty: boolean;
  isValidating: boolean;
  /**
   * The form-level error (see `FORM_ERROR`), e.g. from a schema-level
   * `.refine()` without a `path`. Cleared on any change and on reset.
   */
  formError: string | null;
  i: <K extends keyof T>(key: K) => InputProps<K, T[K]>;
};

type InputProps<K, T> = {
  name: K;
  value: T;
  onChange: (value: T) => void;
  error: string | null;
};
type FormHooks<T extends Values, O = T> = {
  useSlice<K extends keyof T>(
    keys: readonly K[]
  ): FormCommons<T, O> & { fields: FieldSet<Pick<T, K>> };
  useForm(): FormCommons<T, O> & { fields: FieldSet<T> };
};

type SliceState<T extends Values, O, K extends keyof T> = {
  form: Form<T, O>;
  keysId: string;
  fields: Pick<FieldSet<T>, K>;
  isValidating: boolean;
  formError: string | null;
};

/**
 * Subscribes a component to `keys` of `form`. Shared by the module-level hooks
 * returned from `.hooks()` and by the per-component `useFieldwise` hook.
 */
function useFormSlice<T extends Values, O, K extends keyof T>(
  form: Form<T, O>,
  keysArg: readonly K[]
): FormCommons<T, O> & { fields: FieldSet<Pick<T, K>> } {
  // Key the subscription on the contents of `keys`, not the array identity,
  // so an inline literal like `useSlice(['a', 'b'])` doesn't resubscribe on
  // every render.
  const keysId = JSON.stringify(keysArg);
  const keys = useMemo(() => keysArg, [keysId]);

  const [state, setState] = useState<SliceState<T, O, K>>(() => ({
    form,
    keysId,
    fields: form.getSlice(keys),
    isValidating: form.isValidating,
    formError: form.formError
  }));

  // The form instance (e.g. re-created by `useFieldwise`) or the set of keys
  // changed since `state` was built: rebuild it during render, so this render
  // already reflects the new form instead of the previous one.
  let current = state;
  if (state.form !== form || state.keysId !== keysId) {
    current = {
      form,
      keysId,
      fields: form.getSlice(keys),
      isValidating: form.isValidating,
      formError: form.formError
    };
    setState(current);
  }
  const { fields, isValidating, formError } = current;

  useEffect(() => {
    const unsubscribers: FieldUnsubscribeFn[] = [];

    // Ignore notifications that arrive after a render has already switched
    // to another form or key set but before this effect is cleaned up.
    const isCurrent = (prev: SliceState<T, O, K>) =>
      prev.form === form && prev.keysId === keysId;

    const updateFields = () => {
      setState((prev) =>
        isCurrent(prev) ? { ...prev, fields: form.getSlice(keys) } : prev
      );
    };
    const setIsValidating = (isValidating: boolean) => {
      setState((prev) => (isCurrent(prev) ? { ...prev, isValidating } : prev));
    };

    keys.forEach((key) => {
      unsubscribers.push(form.subscribeField(key, updateFields));
    });
    unsubscribers.push(form.on('validationStart', () => setIsValidating(true)));
    unsubscribers.push(form.on('validated', () => setIsValidating(false)));
    unsubscribers.push(
      form.subscribeFormError((formError) =>
        setState((prev) => (isCurrent(prev) ? { ...prev, formError } : prev))
      )
    );

    return () => {
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [form, keys, keysId]);

  const emit: EmitFnEnhanced<T, O> = useMemo(() => {
    const emitFn = form.emit.bind(form);

    return Object.assign(emitFn, {
      later: form.emitLater.bind(form)
    });
  }, [form]);
  const once = useMemo(() => form.once.bind(form), [form]);
  const submit: SubmitFn<T, O> = useCallback(
    (onValid, onInvalid) => (event) => {
      event?.preventDefault?.();

      return new Promise<void>((resolve, reject) => {
        // Register before emitting: synchronous validators emit `validated`
        // before `emit('validate')` returns.
        form.once('validated', (values, errors, parsed) => {
          let done: void | Promise<void>;
          try {
            if (errors) {
              form.emit('errors', errors);
              done = onInvalid?.(errors, values);
            } else {
              done = onValid(parsed as O, values);
            }
          } catch (error) {
            return reject(error);
          }
          Promise.resolve(done).then(resolve, reject);
        });
        form.emit('validate');
      });
    },
    [form]
  );
  // Derived from `fields` (which changes on every field notification) so it
  // stays current while `keys` is stable across renders.
  const isTouched = useMemo(() => {
    return keys.some((key) => form.get(key).isTouched);
  }, [form, keys, fields]);
  const isDirty = useMemo(() => {
    return keys.some((key) => form.get(key).isDirty);
  }, [form, keys, fields]);

  const inputProps = useCallback(
    <N extends keyof T>(name: N): InputProps<N, T[N]> => {
      const field = fields[name as unknown as K];
      return {
        name,
        value: field.value as unknown as T[N],
        onChange: (value: T[N]) => {
          form.emit('change', name, value);
        },
        error: field.error
      };
    },
    [form, fields]
  );

  return {
    fields: fields as unknown as FieldSet<Pick<T, K>>,
    isTouched,
    isDirty,
    isValidating,
    formError,
    emit,
    once,
    submit,
    i: inputProps
  };
}

type PluginFunction<T extends Values, TArgs extends unknown[] = []> = (
  form: Form<T>,
  ...args: TArgs
) => void;

declare const pluginTypes: unique symbol;

/**
 * A plugin whose validator produces output of type `O` for form values
 * assignable to `I` (e.g. the `zod` plugin: schema input and output).
 * `.use()` with such a plugin types `parsed` as `O`. The tag is type-only:
 * create one by casting a plain plugin function.
 */
export type OutputPlugin<I, O> = ((form: Form<any, any>) => void) & {
  readonly [pluginTypes]: { input: (values: I) => void; output: O };
};

export class FormBuilder<T extends Values, O = T> {
  private form: Form<T, O>;
  private allKeys: (keyof T)[];

  constructor(initialValues: T, options?: FormOptions) {
    this.form = new Form<T, O>(initialValues, options);
    this.allKeys = Object.keys(initialValues) as (keyof T)[];
    if (Form.debugMode) {
      logFormEvents(this.form);
    }
    changeHandlers(this.form);
    errorHandlers(this.form);
  }

  // Defined once per builder (not as getters) so the hook functions have a
  // stable identity and can be passed down to child components.
  readonly useSlice: FormHooks<T, O>['useSlice'] = (keys) =>
    useFormSlice(this.form, keys);

  readonly useForm: FormHooks<T, O>['useForm'] = () =>
    useFormSlice(this.form, this.allKeys) as FormCommons<T, O> & {
      fields: FieldSet<T>;
    };

  /**
   * Applies a plugin. A plugin that produces validation output (such as
   * `zod(schema)`) sets the type of `parsed` to its output type.
   */
  use<P extends OutputPlugin<T, unknown>>(
    plugin: P
  ): FormBuilder<T, P[typeof pluginTypes]['output']>;
  use<TArgs extends unknown[]>(
    // Excludes output plugins, so one whose input doesn't match `T` is a type
    // error rather than silently treated as a plain plugin.
    plugin: PluginFunction<T, TArgs> & { readonly [pluginTypes]?: never },
    ...args: TArgs
  ): FormBuilder<T, O>;
  use(plugin: (form: Form<T>, ...args: unknown[]) => void, ...args: unknown[]) {
    plugin(this.form as unknown as Form<T>, ...args);
    return this;
  }

  hooks(): FormHooks<T, O> {
    return {
      useSlice: this.useSlice,
      useForm: this.useForm
    };
  }
}

export type UseFieldwiseResult<T extends Values, O = T> = FormCommons<T, O> & {
  fields: FieldSet<T>;
  /**
   * A `useSlice` hook bound to this component's form instance. Pass it to
   * child components (via props or context) so they can subscribe to a subset
   * of fields. Its identity changes only when the instance is re-created.
   */
  useSlice: FormHooks<T, O>['useSlice'];
};

const depsChanged = (prev: DependencyList, next: DependencyList): boolean =>
  prev.length !== next.length ||
  prev.some((dep, index) => !Object.is(dep, next[index]));

/**
 * Creates and owns a form instance for the calling component.
 *
 * `factory` runs on mount and again whenever `deps` change (compared with
 * `Object.is`, like `useMemo`). Without `deps`, the instance lives for the
 * whole lifetime of the component. Subscriptions are released on unmount.
 *
 * ```tsx
 * const { fields, i, emit, once } = useFieldwise(
 *   () => fieldwise(toFormValues(item)).use(zod(itemSchema)),
 *   [item.id]
 * );
 * ```
 */
export function useFieldwise<T extends Values, O = T>(
  factory: () => FormBuilder<T, O>,
  deps: DependencyList = []
): UseFieldwiseResult<T, O> {
  // A ref rather than `useMemo`: React may discard memoized values, which
  // would silently reset the form.
  const ref = useRef<{
    builder: FormBuilder<T, O>;
    deps: DependencyList;
  } | null>(null);
  if (ref.current === null || depsChanged(ref.current.deps, deps)) {
    ref.current = { builder: factory(), deps };
  }
  const { builder } = ref.current;

  const result = builder.useForm();

  return { ...result, useSlice: builder.useSlice };
}

export const fieldwise = <T extends Values>(
  initialValues: T,
  options?: FormOptions
): FormBuilder<T> => {
  return new FormBuilder<T>(initialValues, options);
};

export const getValues = <T extends Values>(fields: Form<T>['fields']): T => {
  return Object.entries(fields).reduce((acc, [key, field]) => {
    acc[key as keyof T] = field.value;
    return acc;
  }, {} as T);
};
