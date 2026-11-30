/**
 * The framework-agnostic form state. Paths are plain strings here; the typed
 * API is layered on top by the builder and the hooks.
 */
import { isEqual as defaultIsEqual } from '../isEqual.js';
import type { FieldState, Issue } from '../types/api.js';
import {
  ancestors,
  getIn,
  isAtOrBelow,
  isBelow,
  isRelated,
  issuePath,
  joinPath,
  relativePath,
  setIn
} from './path.js';

export type IsEqualFn = (a: unknown, b: unknown) => boolean;

export type StoreOptions = {
  isEqual?: IsEqualFn;
};

/** Errors as a plain object, keyed by path. */
export type ErrorRecord = { readonly [path: string]: string | undefined };

export type Listener = () => void;

export type StoreEvents<T> = {
  change: { path: string; value: unknown; previous: unknown };
  touch: { path: string };
  reset: { values: T };
  validate: { values: T };
  validated: unknown;
  submit: { values: T };
};

type Handler<P> = (payload: P) => void;

/** The state of the whole form, as one snapshot. */
export type StoreSnapshot<T> = {
  readonly values: T;
  readonly errors: ErrorRecord;
  readonly formError: string | null;
  readonly isValid: boolean;
  readonly isDirty: boolean;
  readonly isTouched: boolean;
  readonly isValidating: boolean;
  readonly isSubmitting: boolean;
  readonly submitCount: number;
};

export class FormStore<T> {
  readonly initialValues: T;
  private values: T;
  /** What `isDirty` compares with: the initial values or the last reset. */
  private baseline: T;
  private errors = new Map<string, string>();
  private touched = new Set<string>();
  /** Stable React keys of array items, by array path. Created lazily. */
  private arrayKeys = new Map<string, readonly string[]>();
  private nextKey = 0;
  private readonly isEqual: IsEqualFn;

  private isValidating = false;
  private isSubmitting = false;
  private submitCount = 0;

  private pathListeners = new Map<string, Set<Listener>>();
  private formListeners = new Set<Listener>();
  private handlers = new Map<keyof StoreEvents<T>, Set<Handler<any>>>();

  private snapshot: StoreSnapshot<T> | null = null;
  /** Increases on every change; lets subscribers tell whether to recompute. */
  version = 0;

  constructor(initialValues: T, options: StoreOptions = {}) {
    this.initialValues = initialValues;
    this.values = initialValues;
    this.baseline = initialValues;
    this.isEqual = options.isEqual ?? defaultIsEqual;
  }

  /* ---------------------------------------------------------------------- */
  /* Reading                                                                */
  /* ---------------------------------------------------------------------- */

  getValues(): T {
    return this.values;
  }

  getValue(path: string): unknown {
    return getIn(this.values, path);
  }

  getError(path: string): string | null {
    return this.errors.get(path) ?? null;
  }

  /** Errors strictly below `path`, keyed by path relative to it. */
  getErrorsBelow(path: string): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [errorPath, message] of this.errors) {
      if (isBelow(errorPath, path)) {
        result[relativePath(errorPath, path)] = message;
      }
    }
    return result;
  }

  /** A fresh `FieldState` for `path`. Callers cache it as they need. */
  getField(path: string): FieldState<unknown> {
    const error = this.getError(path);
    const errorsBelow = this.getErrorsBelow(path);
    return {
      value: this.getValue(path),
      error,
      errorsBelow,
      invalid: error !== null || Object.keys(errorsBelow).length > 0,
      isTouched: this.isTouchedAt(path),
      isDirty: !this.isEqual(this.getValue(path), getIn(this.baseline, path))
    };
  }

  /** The whole-form state. The same object until something changes. */
  getSnapshot(): StoreSnapshot<T> {
    if (!this.snapshot) {
      const errors: Record<string, string> = Object.fromEntries(this.errors);
      this.snapshot = {
        values: this.values,
        errors,
        formError: this.errors.get('') ?? null,
        isValid: this.errors.size === 0,
        isDirty: !this.isEqual(this.values, this.baseline),
        isTouched: this.touched.size > 0,
        isValidating: this.isValidating,
        isSubmitting: this.isSubmitting,
        submitCount: this.submitCount
      };
    }
    return this.snapshot;
  }

  private isTouchedAt(path: string): boolean {
    for (const touchedPath of this.touched) {
      if (isAtOrBelow(touchedPath, path)) return true;
    }
    return false;
  }

  /**
   * Stable keys for the items of the array at `path`, one per item. The same
   * array object until the keys change. Array operations move keys with their
   * items; any other write keeps the key at each index, adding keys for new
   * items and dropping keys of removed ones.
   */
  getArrayKeys(path: string): readonly string[] {
    const value = this.getValue(path);
    const length = Array.isArray(value) ? value.length : 0;
    const keys = this.arrayKeys.get(path) ?? [];
    if (keys.length === length && this.arrayKeys.has(path)) return keys;
    const next = keys.slice(0, length);
    while (next.length < length) next.push(this.createKey());
    this.arrayKeys.set(path, next);
    return next;
  }

  private createKey(): string {
    return `k${this.nextKey++}`;
  }

  /* ---------------------------------------------------------------------- */
  /* Subscriptions                                                          */
  /* ---------------------------------------------------------------------- */

  /**
   * Calls `listener` when anything at, above or below `path` changes. Changes
   * at sibling paths don't call it.
   */
  subscribe(path: string, listener: Listener): () => void {
    let listeners = this.pathListeners.get(path);
    if (!listeners) {
      listeners = new Set();
      this.pathListeners.set(path, listeners);
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.pathListeners.delete(path);
    };
  }

  /** Calls `listener` on any change. */
  subscribeForm(listener: Listener): () => void {
    this.formListeners.add(listener);
    return () => {
      this.formListeners.delete(listener);
    };
  }

  /** Notifies the listeners related to any of `changed`. */
  private notify(changed: Iterable<string>): void {
    this.snapshot = null;
    this.version++;
    const paths = [...changed];
    const toCall = new Set<Listener>();
    for (const [path, listeners] of this.pathListeners) {
      if (paths.some((changedPath) => isRelated(path, changedPath))) {
        listeners.forEach((listener) => toCall.add(listener));
      }
    }
    this.formListeners.forEach((listener) => toCall.add(listener));
    toCall.forEach((listener) => listener());
  }

  /* ---------------------------------------------------------------------- */
  /* Events                                                                 */
  /* ---------------------------------------------------------------------- */

  on<E extends keyof StoreEvents<T>>(
    event: E,
    handler: Handler<StoreEvents<T>[E]>
  ): () => void {
    let handlers = this.handlers.get(event);
    if (!handlers) {
      handlers = new Set();
      this.handlers.set(event, handlers);
    }
    handlers.add(handler);
    return () => {
      handlers.delete(handler);
    };
  }

  emit<E extends keyof StoreEvents<T>>(
    event: E,
    payload: StoreEvents<T>[E]
  ): void {
    this.handlers.get(event)?.forEach((handler) => handler(payload));
  }

  /* ---------------------------------------------------------------------- */
  /* Writing                                                                */
  /* ---------------------------------------------------------------------- */

  /**
   * Sets a value, marks the path touched, and clears the errors the edit
   * invalidates: at the path, below it, and above it up to the root. Errors at
   * sibling paths stay.
   */
  setValue(path: string, value: unknown): void {
    const previous = this.getValue(path);
    this.values = setIn(this.values, path, value);
    this.touched.add(path);
    const cleared = this.clearErrorsForEdit(path);
    this.notify([path, ...cleared]);
    this.emit('change', { path, value, previous });
  }

  /** The errors an edit at `path` invalidates. Returns the cleared paths. */
  private clearErrorsForEdit(path: string): string[] {
    const above = new Set(ancestors(path));
    const cleared: string[] = [];
    for (const errorPath of [...this.errors.keys()]) {
      if (isAtOrBelow(errorPath, path) || above.has(errorPath)) {
        this.errors.delete(errorPath);
        cleared.push(errorPath);
      }
    }
    return cleared;
  }

  /**
   * Rearranges the array at `path`. `order` lists, for each item of the new
   * array, the index it had before, or `null` for a new item (taken from
   * `added`, in order).
   *
   * Counts as an edit of the array: clears errors at the array path and
   * above it, and the errors of removed items. Errors, touched state and keys
   * of the remaining items move with them.
   */
  rearrange(path: string, order: readonly (number | null)[], added: readonly unknown[] = []): void {
    const previous = this.getValue(path);
    const before = Array.isArray(previous) ? previous : [];
    const oldKeys = this.getArrayKeys(path);

    const newIndexOf = new Map<number, number>();
    const fresh = [...added];
    const next = order.map((oldIndex, newIndex) => {
      if (oldIndex === null) return fresh.shift();
      newIndexOf.set(oldIndex, newIndex);
      return before[oldIndex];
    });
    const keys = order.map((oldIndex) =>
      oldIndex === null ? this.createKey() : oldKeys[oldIndex]
    );

    this.values = setIn(this.values, path, next);
    this.arrayKeys.set(path, keys);

    const remap = (itemPath: string): string | null => {
      const [index, ...rest] = relativePath(itemPath, path).split('.');
      const newIndex = newIndexOf.get(Number(index));
      return newIndex === undefined ? null : joinPath(path, String(newIndex), ...rest);
    };
    const cleared: string[] = [];
    this.errors = remapEntries(this.errors, path, remap, cleared);
    this.touched = new Set(
      remapEntries(new Map([...this.touched].map((t) => [t, t])), path, remap).keys()
    );
    this.arrayKeys = remapEntries(this.arrayKeys, path, remap);
    for (const ancestor of [path, ...ancestors(path)]) {
      if (this.errors.delete(ancestor)) cleared.push(ancestor);
    }
    this.touched.add(path);

    this.notify([path, ...cleared]);
    this.emit('change', { path, value: next, previous });
  }

  touch(path: string): void {
    if (!this.touched.has(path)) {
      this.touched.add(path);
      this.notify([path]);
    }
    this.emit('touch', { path });
  }

  /**
   * Replaces the values and makes them the new `isDirty` baseline. Clears all
   * errors and touched state.
   */
  reset(values: T = this.initialValues): void {
    this.values = values;
    this.baseline = values;
    this.errors.clear();
    this.touched.clear();
    // Keys stay by index (see getArrayKeys), so rows don't remount on reset.
    this.notify(['']);
    this.emit('reset', { values });
  }

  /**
   * Resets the value at `path`, and makes it the new baseline there: to
   * `value`, or to the baseline value when omitted. Clears errors and touched
   * state at and below `path`. Resetting `''` is `reset()`.
   */
  resetAt(path: string, value?: unknown): void {
    if (path === '') {
      this.reset(value as T | undefined);
      return;
    }
    const next = value === undefined ? getIn(this.baseline, path) : value;
    this.values = setIn(this.values, path, next);
    this.baseline = setIn(this.baseline, path, next);
    for (const errorPath of [...this.errors.keys()]) {
      if (isAtOrBelow(errorPath, path)) this.errors.delete(errorPath);
    }
    for (const touchedPath of [...this.touched]) {
      if (isAtOrBelow(touchedPath, path)) this.touched.delete(touchedPath);
    }
    this.notify([path]);
    this.emit('reset', { values: this.values });
  }

  setError(path: string, message: string | null): void {
    if (message === null) {
      if (!this.errors.delete(path)) return;
    } else {
      if (this.errors.get(path) === message) return;
      this.errors.set(path, message);
    }
    this.notify([path]);
  }

  /**
   * Replaces all errors with an errors object or an issue list. Paths that
   * aren't mentioned are cleared; for a path with several messages, the first
   * one wins.
   */
  setErrors(errors: ErrorRecord | readonly Issue[]): void {
    this.replaceErrors(toErrorMap(errors));
  }

  /**
   * Replaces the errors at the paths `inScope` accepts (all paths by default)
   * with the entries of `next`; entries outside the scope are ignored. Used
   * by validation of a single path.
   */
  replaceErrors(
    next: Map<string, string>,
    inScope: (path: string) => boolean = () => true
  ): void {
    const changed = new Set<string>();
    for (const [path, message] of this.errors) {
      if (inScope(path) && next.get(path) !== message) {
        this.errors.delete(path);
        changed.add(path);
      }
    }
    for (const [path, message] of next) {
      if (!inScope(path) || this.errors.get(path) === message) {
        continue;
      }
      this.errors.set(path, message);
      changed.add(path);
    }
    if (changed.size > 0) this.notify(changed);
  }

  setStatus(status: {
    isValidating?: boolean;
    isSubmitting?: boolean;
    submitCount?: number;
  }): void {
    const before = [this.isValidating, this.isSubmitting, this.submitCount];
    this.isValidating = status.isValidating ?? this.isValidating;
    this.isSubmitting = status.isSubmitting ?? this.isSubmitting;
    this.submitCount = status.submitCount ?? this.submitCount;
    const after = [this.isValidating, this.isSubmitting, this.submitCount];
    if (before.some((value, index) => value !== after[index])) {
      // Status isn't part of any field: only whole-form listeners care.
      this.snapshot = null;
      this.version++;
      this.formListeners.forEach((listener) => listener());
    }
  }
}

/** Converts an errors object or an issue list to a map; the first message per path wins. */
export function toErrorMap(
  errors: ErrorRecord | readonly Issue[]
): Map<string, string> {
  const map = new Map<string, string>();
  if (Array.isArray(errors)) {
    for (const issue of errors as readonly Issue[]) {
      const path = issuePath(issue.path);
      if (!map.has(path)) map.set(path, issue.message);
    }
  } else {
    for (const [path, message] of Object.entries(errors as ErrorRecord)) {
      if (typeof message === 'string') map.set(path, message);
    }
  }
  return map;
}

/**
 * Copies `entries`, moving the ones strictly below `base` to the path `remap`
 * returns, or dropping them (and listing them in `dropped`) when it returns
 * `null`. Entries elsewhere are kept.
 */
function remapEntries<V>(
  entries: Map<string, V>,
  base: string,
  remap: (path: string) => string | null,
  dropped: string[] = []
): Map<string, V> {
  const result = new Map<string, V>();
  for (const [path, value] of entries) {
    if (!isBelow(path, base)) {
      result.set(path, value);
      continue;
    }
    const next = remap(path);
    if (next === null) dropped.push(path);
    else result.set(next, value);
  }
  return result;
}
