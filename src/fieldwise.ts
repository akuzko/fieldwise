import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import type { DependencyList } from 'react';
import { Form } from './Form';
import logFormEvents from './logFormEvents';
import changeHandlers from './changeHandlers';
import errorHandlers from './errorHandlers';

import type {
  Values,
  FieldSet,
  EmitFn,
  FieldUnsubscribeFn,
  FormOptions
} from './Form';

type EmitFnEnhanced<T extends Values> = EmitFn<T> & {
  later: EmitFn<T>;
};

type FormCommons<T extends Values> = {
  emit: EmitFnEnhanced<T>;
  once: typeof Form.prototype.once;
  isTouched: boolean;
  /** Whether any subscribed field differs from the snapshot taken at creation or last reset. */
  isDirty: boolean;
  isValidating: boolean;
  i: <K extends keyof T>(key: K) => InputProps<K, T[K]>;
};

type InputProps<K, T> = {
  name: K;
  value: T;
  onChange: (value: T) => void;
  error: string | null;
};
type FormHooks<T extends Values> = {
  useSlice<K extends keyof T>(
    keys: readonly K[]
  ): FormCommons<T> & { fields: FieldSet<Pick<T, K>> };
  useForm(): FormCommons<T> & { fields: FieldSet<T> };
};

type SliceState<T extends Values, K extends keyof T> = {
  form: Form<T>;
  keysId: string;
  fields: Pick<FieldSet<T>, K>;
  isValidating: boolean;
};

/**
 * Subscribes a component to `keys` of `form`. Shared by the module-level hooks
 * returned from `.hooks()` and by the per-component `useFieldwise` hook.
 */
function useFormSlice<T extends Values, K extends keyof T>(
  form: Form<T>,
  keysArg: readonly K[]
): FormCommons<T> & { fields: FieldSet<Pick<T, K>> } {
  // Key the subscription on the contents of `keys`, not the array identity,
  // so an inline literal like `useSlice(['a', 'b'])` doesn't resubscribe on
  // every render.
  const keysId = JSON.stringify(keysArg);
  const keys = useMemo(() => keysArg, [keysId]);

  const [state, setState] = useState<SliceState<T, K>>(() => ({
    form,
    keysId,
    fields: form.getSlice(keys),
    isValidating: form.isValidating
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
      isValidating: form.isValidating
    };
    setState(current);
  }
  const { fields, isValidating } = current;

  useEffect(() => {
    const unsubscribers: FieldUnsubscribeFn[] = [];

    // Ignore notifications that arrive after a render has already switched
    // to another form or key set but before this effect is cleaned up.
    const isCurrent = (prev: SliceState<T, K>) =>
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

    return () => {
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [form, keys, keysId]);

  const emit: EmitFnEnhanced<T> = useMemo(() => {
    const emitFn = form.emit.bind(form);

    return Object.assign(emitFn, {
      later: form.emitLater.bind(form)
    });
  }, [form]);
  const once = useMemo(() => form.once.bind(form), [form]);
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
    emit,
    once,
    i: inputProps
  };
}

type PluginFunction<T extends Values, TArgs extends unknown[] = []> = (
  form: Form<T>,
  ...args: TArgs
) => void;

export class FormBuilder<T extends Values> {
  private form: Form<T>;
  private allKeys: (keyof T)[];

  constructor(initialValues: T, options?: FormOptions) {
    this.form = new Form<T>(initialValues, options);
    this.allKeys = Object.keys(initialValues) as (keyof T)[];
    if (Form.debugMode) {
      logFormEvents(this.form);
    }
    changeHandlers(this.form);
    errorHandlers(this.form);
  }

  // Defined once per builder (not as getters) so the hook functions have a
  // stable identity and can be passed down to child components.
  readonly useSlice: FormHooks<T>['useSlice'] = (keys) =>
    useFormSlice(this.form, keys);

  readonly useForm: FormHooks<T>['useForm'] = () =>
    useFormSlice(this.form, this.allKeys) as FormCommons<T> & {
      fields: FieldSet<T>;
    };

  use<TArgs extends unknown[]>(
    plugin: PluginFunction<T, TArgs>,
    ...args: TArgs
  ): FormBuilder<T> {
    plugin(this.form, ...args);
    return this;
  }

  hooks(): FormHooks<T> {
    return {
      useSlice: this.useSlice,
      useForm: this.useForm
    };
  }
}

export type UseFieldwiseResult<T extends Values> = FormCommons<T> & {
  fields: FieldSet<T>;
  /**
   * A `useSlice` hook bound to this component's form instance. Pass it to
   * child components (via props or context) so they can subscribe to a subset
   * of fields. Its identity changes only when the instance is re-created.
   */
  useSlice: FormHooks<T>['useSlice'];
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
export function useFieldwise<T extends Values>(
  factory: () => FormBuilder<T>,
  deps: DependencyList = []
): UseFieldwiseResult<T> {
  // A ref rather than `useMemo`: React may discard memoized values, which
  // would silently reset the form.
  const ref = useRef<{ builder: FormBuilder<T>; deps: DependencyList } | null>(
    null
  );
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
