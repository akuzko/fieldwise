/**
 * A form: the store, the validation pipeline and the commands shared by
 * hooks and plugins. Paths are plain strings here; `FormBuilder` and the
 * hooks expose the same object with typed paths.
 *
 * Methods are arrow properties so they can be destructured
 * (`const { setValue } = useForm()`) and stay stable across renders.
 */
import type { Issue } from '../types/api.js';
import { insertOrder, moveOrder, removeOrder, swapOrder } from './arrays.js';
import {
  FormStore,
  type ErrorRecord,
  type StoreEvents,
  type StoreOptions,
  type StoreSnapshot
} from './store.js';
import { Validation, type RunResult, type Step } from './validation.js';

export type SubmitEvent = { preventDefault?: () => void };

export type PluginFn<T, O> = (form: FormCore<T, O>) => void | (() => void);

export class FormCore<T, O = T> {
  readonly store: FormStore<T>;
  readonly validation: Validation<T>;
  private plugins: PluginFn<T, O>[] = [];
  private cleanups: (() => void)[] = [];
  private active = true;

  constructor(initialValues: T, options: StoreOptions = {}) {
    this.store = new FormStore(initialValues, options);
    this.validation = new Validation(this.store);
  }

  /* Setup ------------------------------------------------------------------ */

  addStep(step: Step<T>): void {
    this.validation.add(step);
  }

  use(plugin: PluginFn<T, O>): void {
    this.plugins.push(plugin);
    if (this.active) this.runPlugin(plugin);
  }

  private runPlugin(plugin: PluginFn<T, O>): void {
    const cleanup = plugin(this);
    if (typeof cleanup === 'function') this.cleanups.push(cleanup);
  }

  /** Runs plugin cleanups, e.g. when a per-component form unmounts. */
  dispose(): void {
    this.active = false;
    this.cleanups.splice(0).forEach((cleanup) => cleanup());
  }

  /**
   * Re-applies the plugins after `dispose()`, e.g. when React StrictMode
   * re-runs an effect on the same form. Does nothing while active.
   */
  activate(): void {
    if (this.active) return;
    this.active = true;
    this.plugins.forEach((plugin) => this.runPlugin(plugin));
  }

  /* Reading ---------------------------------------------------------------- */

  getValues = (): T => this.store.getValues();

  getValue = (path: string): unknown => this.store.getValue(path);

  getState = (): StoreSnapshot<T> => this.store.getSnapshot();

  on = <E extends keyof StoreEvents<T>>(
    event: E,
    handler: (payload: StoreEvents<T>[E]) => void
  ): (() => void) => this.store.on(event, handler);

  /* Writing ---------------------------------------------------------------- */

  setValue = (path: string, value: unknown): void =>
    this.store.setValue(path, value);

  touch = (path: string): void => this.store.touch(path);

  reset = (values?: T): void => this.store.reset(values);

  setError = (path: string, message: string | null): void =>
    this.store.setError(path, message);

  setErrors = (errors: ErrorRecord | readonly Issue[]): void =>
    this.store.setErrors(errors);

  /* Arrays ----------------------------------------------------------------- */

  private length(path: string): number {
    const value = this.store.getValue(path);
    return Array.isArray(value) ? value.length : 0;
  }

  append = (path: string, ...items: unknown[]): void =>
    this.insert(path, this.length(path), ...items);

  prepend = (path: string, ...items: unknown[]): void =>
    this.insert(path, 0, ...items);

  insert = (path: string, index: number, ...items: unknown[]): void =>
    this.store.rearrange(
      path,
      insertOrder(this.length(path), index, items.length),
      items
    );

  remove = (path: string, index: number): void =>
    this.store.rearrange(path, removeOrder(this.length(path), index));

  move = (path: string, from: number, to: number): void =>
    this.store.rearrange(path, moveOrder(this.length(path), from, to));

  swap = (path: string, a: number, b: number): void =>
    this.store.rearrange(path, swapOrder(this.length(path), a, b));

  replace = (path: string, items: unknown[]): void =>
    this.store.setValue(path, items);

  /* Validation and submit -------------------------------------------------- */

  validate = (path?: string): Promise<RunResult<T>> =>
    this.validation.validate(path);

  /**
   * Wraps submit callbacks into an event handler: prevents the default
   * action, validates, then calls `onValid` with the output or `onInvalid`
   * with the errors (which validation has already applied). `isSubmitting`
   * is true until the callbacks settle. Rejects if validation or a callback
   * throws.
   */
  submit =
    (
      onValid: (output: O, values: T) => void | Promise<void>,
      onInvalid?: (errors: ErrorRecord, values: T) => void | Promise<void>
    ) =>
    async (event?: SubmitEvent): Promise<void> => {
      event?.preventDefault?.();
      const store = this.store;
      store.setStatus({
        isSubmitting: true,
        submitCount: store.getSnapshot().submitCount + 1
      });
      store.emit('submit', { values: store.getValues() });
      try {
        const result = await this.validate();
        if (result.valid) {
          await onValid(result.output as O, result.values);
        } else {
          await onInvalid?.(result.errors, result.values);
        }
      } finally {
        store.setStatus({ isSubmitting: false });
      }
    };
}
