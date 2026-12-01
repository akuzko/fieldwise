/**
 * React hooks over a `FormView`, built on `useSyncExternalStore`. Each hook
 * subscribes only to what it reads and keeps its previous snapshot object
 * when nothing it reads has changed, so unrelated changes don't re-render.
 */
import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import type { FieldState } from '../types/api.js';
import { joinPath } from '../core/path.js';
import type { FormStore, Listener } from '../core/store.js';
import type { FormView, ViewState } from '../core/view.js';

/* Snapshots ---------------------------------------------------------------- */

type Cache<S> = { store: FormStore<any>; version: number; key: string; value: S };

/**
 * Subscribes with `subscribe` and returns `compute()`, recomputed only after
 * the store changed, and replaced only when `equal` says it differs.
 */
function useStoreValue<S>(
  store: FormStore<any>,
  key: string,
  subscribe: (listener: Listener) => () => void,
  compute: () => S,
  equal: (a: S, b: S) => boolean
): S {
  const cache = useRef<Cache<S> | null>(null);
  const getSnapshot = () => {
    const current = cache.current;
    if (current && current.store === store && current.key === key) {
      if (current.version === store.version) return current.value;
      const next = compute();
      const value = equal(current.value, next) ? current.value : next;
      cache.current = { store, version: store.version, key, value };
      return value;
    }
    const value = compute();
    cache.current = { store, version: store.version, key, value };
    return value;
  };
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

const shallowEqual = (a: object, b: object): boolean => {
  if (a === b) return true;
  const aKeys = Object.keys(a);
  if (aKeys.length !== Object.keys(b).length) return false;
  return aKeys.every((key) =>
    Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
  );
};

const fieldStateEqual = (a: FieldState<unknown>, b: FieldState<unknown>) =>
  Object.is(a.value, b.value) &&
  a.error === b.error &&
  a.invalid === b.invalid &&
  a.isTouched === b.isTouched &&
  a.isDirty === b.isDirty &&
  shallowEqual(a.errorsBelow, b.errorsBelow);

const viewStateEqual = (a: ViewState<unknown>, b: ViewState<unknown>) =>
  a === b ||
  (Object.is(a.values, b.values) &&
    shallowEqual(a.errors, b.errors) &&
    a.formError === b.formError &&
    a.isValid === b.isValid &&
    a.isDirty === b.isDirty &&
    a.isTouched === b.isTouched &&
    a.isValidating === b.isValidating &&
    a.isSubmitting === b.isSubmitting &&
    a.submitCount === b.submitCount);

/* Input props -------------------------------------------------------------- */

function inputProps(view: FormView<any, any>, path: string, field: FieldState<unknown>) {
  return {
    name: path,
    value: field.value,
    onChange: (value: unknown) => view.setValue(path, value),
    onBlur: () => view.touch(path),
    error: field.error,
    errorsBelow: field.errorsBelow
  };
}

/* Hooks -------------------------------------------------------------------- */

function useField(view: FormView<any, any>, path: string) {
  const store = view.form.store;
  const full = view.full(path);
  const subscribe = useCallback(
    (listener: Listener) => store.subscribe(full, listener),
    [store, full]
  );
  const state = useStoreValue(store, full, subscribe, () => store.getField(full), fieldStateEqual);
  const actions = useMemo(
    () => ({
      setValue: (value: unknown) =>
        view.setValue(
          path,
          typeof value === 'function' ? value(view.getValue(path)) : value
        ),
      touch: () => view.touch(path)
    }),
    [view, path]
  );
  return useMemo(
    () => ({
      ...state,
      path,
      ...actions,
      input: () => inputProps(view, path, state)
    }),
    [state, actions, view, path]
  );
}

function useSlice(view: FormView<any, any>, pathsArg: readonly string[]) {
  const store = view.form.store;
  // Keyed on the contents, so an inline array literal doesn't resubscribe.
  const key = JSON.stringify(pathsArg.map((path) => view.full(path)));
  const paths = useMemo(() => pathsArg, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const subscribe = useCallback(
    (listener: Listener) => {
      const unsubscribes = paths.map((path) =>
        store.subscribe(view.full(path), listener)
      );
      return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
    },
    [store, view, paths]
  );
  const fields = useStoreValue(
    store,
    key,
    subscribe,
    () =>
      Object.fromEntries(
        paths.map((path) => [path, store.getField(view.full(path))])
      ) as Record<string, FieldState<unknown>>,
    (a, b) => paths.every((path) => fieldStateEqual(a[path], b[path]))
  );
  return useMemo(
    () => ({
      fields,
      i: (path: string) => inputProps(view, path, fields[path]),
      ...view.api()
    }),
    [fields, view]
  );
}

function useForm(view: FormView<any, any>) {
  const store = view.form.store;
  const subscribe = useCallback(
    (listener: Listener) => store.subscribeForm(listener),
    [store]
  );
  const state = useStoreValue(store, view.prefix, subscribe, view.getState, viewStateEqual);
  return useMemo(
    () => ({
      ...state,
      ...view.api(),
      i: (path: string) => inputProps(view, path, store.getField(view.full(path)))
    }),
    [state, view, store]
  );
}

function useArray(view: FormView<any, any>, path: string) {
  const store = view.form.store;
  const full = view.full(path);
  const subscribe = useCallback(
    (listener: Listener) => store.subscribe(full, listener),
    [store, full]
  );
  // The keys array only changes when items are added, removed or moved.
  const keys = useStoreValue(store, full, subscribe, () => store.getArrayKeys(full), Object.is);
  return useMemo(
    () => ({
      items: keys.map((key, index) => ({
        key,
        index,
        path: joinPath(path, String(index))
      })),
      append: (...items: unknown[]) => view.append(path, ...items),
      prepend: (...items: unknown[]) => view.prepend(path, ...items),
      insert: (index: number, ...items: unknown[]) => view.insert(path, index, ...items),
      remove: (index: number) => view.remove(path, index),
      move: (from: number, to: number) => view.move(path, from, to),
      swap: (a: number, b: number) => view.swap(path, a, b),
      replace: (items: unknown[]) => view.replace(path, items)
    }),
    [keys, view, path]
  );
}

/* Hooks bound to a view ---------------------------------------------------- */

export type BoundHooks = {
  useForm(): ReturnType<typeof useForm>;
  useField(path: string): ReturnType<typeof useField>;
  useSlice(paths: readonly string[]): ReturnType<typeof useSlice>;
  useArray(path: string): ReturnType<typeof useArray>;
  scope(path: string): BoundHooks;
};

const hooksByView = new WeakMap<FormView<any, any>, BoundHooks>();

/** The hooks for `view`. The same object (and functions) for the same view. */
export function hooksFor(view: FormView<any, any>): BoundHooks {
  let hooks = hooksByView.get(view);
  if (!hooks) {
    hooks = {
      useForm: () => useForm(view),
      useField: (path) => useField(view, path),
      useSlice: (paths) => useSlice(view, paths),
      useArray: (path) => useArray(view, path),
      scope: (path) => hooksFor(view.scope(path))
    };
    hooksByView.set(view, hooks);
  }
  return hooks;
}
