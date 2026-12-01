/**
 * A form seen from a path: the whole form (prefix `''`) or a part of it
 * (`scope('shipping')`). Paths, values, errors and results are relative to
 * the prefix, so the same API works at any depth.
 */
import type { Issue } from '../types/api.js';
import type { FormCore } from './form.js';
import { getIn, isAtOrBelow, joinPath, relativePath } from './path.js';
import { toErrorMap, type ErrorRecord } from './store.js';
import type { RunResult } from './validation.js';

export type ViewState<T> = {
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

export class FormView<T = unknown, O = unknown> {
  private scopes = new Map<string, FormView<unknown, O>>();
  private cachedState: { version: number; state: ViewState<T> } | null = null;

  constructor(
    readonly form: FormCore<any, O>,
    readonly prefix: string = ''
  ) {}

  /** The absolute path of a path relative to this view. */
  full(path: string = ''): string {
    return joinPath(this.prefix, path);
  }

  /** The view for `path` below this one; the same object for the same path. */
  scope(path: string): FormView<unknown, O> {
    let view = this.scopes.get(path);
    if (!view) {
      view = new FormView(this.form, this.full(path));
      this.scopes.set(path, view);
    }
    return view;
  }

  /** Entries at or below the prefix, keyed relative to it. */
  relativeErrors(errors: ErrorRecord): ErrorRecord {
    if (this.prefix === '') return errors;
    const result: Record<string, string> = {};
    for (const [path, message] of Object.entries(errors)) {
      if (message !== undefined && isAtOrBelow(path, this.prefix)) {
        result[relativePath(path, this.prefix)] = message;
      }
    }
    return result;
  }

  /** The state of the value at the prefix; the same object until it changes. */
  getState = (): ViewState<T> => {
    const store = this.form.store;
    if (this.cachedState?.version === store.version) return this.cachedState.state;
    const snapshot = store.getSnapshot();
    let state: ViewState<T>;
    if (this.prefix === '') {
      state = snapshot as ViewState<T>;
    } else {
      const field = store.getField(this.prefix);
      const errors = this.relativeErrors(snapshot.errors);
      state = {
        values: field.value as T,
        errors,
        formError: field.error,
        isValid: !field.invalid,
        isDirty: field.isDirty,
        isTouched: field.isTouched,
        isValidating: snapshot.isValidating,
        isSubmitting: snapshot.isSubmitting,
        submitCount: snapshot.submitCount
      };
    }
    this.cachedState = { version: store.version, state };
    return state;
  };

  getValues = (): T => this.form.getValue(this.prefix) as T;

  getValue = (path: string): unknown => this.form.getValue(this.full(path));

  setValue = (path: string, value: unknown): void =>
    this.form.setValue(this.full(path), value);

  touch = (path: string): void => this.form.touch(this.full(path));

  reset = (values?: T): void => this.form.store.resetAt(this.prefix, values);

  setError = (path: string, message: string | null): void =>
    this.form.setError(this.full(path), message);

  setErrors = (errors: ErrorRecord | readonly Issue[]): void => {
    if (this.prefix === '') {
      this.form.setErrors(errors);
      return;
    }
    const prefixed = new Map<string, string>();
    for (const [path, message] of toErrorMap(errors)) {
      prefixed.set(this.full(path), message);
    }
    this.form.store.replaceErrors(prefixed, (path) =>
      isAtOrBelow(path, this.prefix)
    );
  };

  validate = async (path?: string): Promise<RunResult<T>> => {
    const scoped = this.prefix !== '' || path !== undefined;
    const result = await this.form.validate(scoped ? this.full(path) : undefined);
    return this.relativeResult(result);
  };

  submit = (
    onValid: (output: O, values: T) => void | Promise<void>,
    onInvalid?: (errors: ErrorRecord, values: T) => void | Promise<void>
  ) =>
    this.form.submit(
      (output, values) => onValid(output, getIn(values, this.prefix) as T),
      onInvalid &&
        ((errors, values) =>
          onInvalid(this.relativeErrors(errors), getIn(values, this.prefix) as T))
    );

  private relativeResult(result: RunResult<any>): RunResult<T> {
    const values = getIn(result.values, this.prefix) as T;
    return result.valid
      ? { valid: true, values, output: result.output }
      : { valid: false, values, errors: this.relativeErrors(result.errors) };
  }

  /* Arrays ------------------------------------------------------------------ */

  append = (path: string, ...items: unknown[]) =>
    this.form.append(this.full(path), ...items);
  prepend = (path: string, ...items: unknown[]) =>
    this.form.prepend(this.full(path), ...items);
  insert = (path: string, index: number, ...items: unknown[]) =>
    this.form.insert(this.full(path), index, ...items);
  remove = (path: string, index: number) => this.form.remove(this.full(path), index);
  move = (path: string, from: number, to: number) =>
    this.form.move(this.full(path), from, to);
  swap = (path: string, a: number, b: number) =>
    this.form.swap(this.full(path), a, b);
  replace = (path: string, items: unknown[]) =>
    this.form.replace(this.full(path), items);

  private commands: ReturnType<FormView<T, O>['createCommands']> | null = null;

  /** The commands of `FormApi`, bound to this view. The same object every time. */
  api() {
    this.commands ??= this.createCommands();
    return this.commands;
  }

  private createCommands() {
    const {
      getValues,
      getValue,
      setValue,
      touch,
      reset,
      setError,
      setErrors,
      validate,
      submit
    } = this;
    return { getValues, getValue, setValue, touch, reset, setError, setErrors, validate, submit };
  }
}

