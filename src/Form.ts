import { isEqual } from './isEqual';

export type Field<T> = {
  value: T;
  error: string | null;
  isTouched: boolean;
  /** Whether `value` differs from the snapshot taken at creation or last reset. */
  isDirty: boolean;
};
export type FieldSet<T extends Values> = {
  [K in keyof T]: Field<T[K]>;
};

export type FieldSubscriber<T> = (field: Field<T>) => void;
export type FieldUnsubscribeFn = () => void;

export type EventHandler<TArgs extends unknown[] = []> = (
  ...args: TArgs
) => void;
export type EventUnsubscribeFn = () => void;
export type Values = Record<string, unknown>;
export type Errors<T extends Values> = Partial<Record<keyof T, string>>;
export type EventMap<T extends Values, O = T> = {
  change: [key: keyof T, value: T[keyof T]];
  changeMany: [payload: Partial<T>];
  touch: [key: keyof T];
  touchMany: [keys: (keyof T)[]];
  reset: [snapshot?: T];
  errors: [errors: Errors<T>];
  validate: [];
  /**
   * `parsed` is set when validation passes (`errors` is `null`): the
   * validators' output (see `withOutput`), or the raw values when no
   * validator provides one. It is `undefined` when there are errors.
   */
  validated: [values: T, errors: Errors<T> | null, parsed?: O];
  validationStart: [];
};

export type EmitFn<T extends Values, O = T> = <
  K extends keyof EventMap<T, O>
>(
  event: K,
  ...args: EventMap<T, O>[K]
) => void;

export type DebugMode = boolean | DebugModeConfig;
export type DebugModeConfig = {
  only: (keyof EventMap<Values>)[];
};

export type IsEqualFn = (a: unknown, b: unknown) => boolean;

export type FormOptions = {
  /**
   * Compares a field's value with its snapshot value to compute `isDirty`.
   * Defaults to a structural comparison of JSON-like values.
   */
  isEqual?: IsEqualFn;
};

const OUTPUT = Symbol('fieldwise.validatorOutput');
const NO_OUTPUT = Symbol('fieldwise.noOutput');

/** A validator result that carries output along with errors. See `withOutput`. */
export type ValidatorOutput<T extends Values> = {
  readonly errors: Errors<T> | null;
  readonly [OUTPUT]: unknown;
};

export type ValidatorResult<T extends Values> =
  | Errors<T>
  | null
  | ValidatorOutput<T>;

export type Validator<T extends Values> = (
  values: T,
  syncErrors?: Errors<T>
) => ValidatorResult<T> | Promise<ValidatorResult<T>>;

/**
 * Wraps a validator's result so it also contributes `output`: the value passed
 * as `parsed` to `validated` handlers and to `submit` callbacks when the form
 * is valid. If several validators provide output, the last registered one
 * wins. Output is ignored when the form has errors.
 *
 * ```ts
 * form.registerValidator((values) =>
 *   withOutput(null, { ...values, name: values.name.trim() })
 * );
 * ```
 */
export function withOutput<T extends Values>(
  errors: Errors<T> | null,
  output: unknown
): ValidatorOutput<T> {
  return { errors, [OUTPUT]: output };
}

const isValidatorOutput = <T extends Values>(
  result: ValidatorResult<T>
): result is ValidatorOutput<T> =>
  typeof result === 'object' && result !== null && OUTPUT in result;

export class Form<T extends Values, O = T> {
  public static debugMode: DebugMode = false;
  public initialValues: T;
  public isValidating: boolean = false;
  private fields: FieldSet<T>;
  private snapshot: T;
  private isEqual: IsEqualFn;
  private fieldSubscribers: Map<keyof T, Set<FieldSubscriber<T[keyof T]>>> =
    new Map();
  private validators: Validator<T>[] = [];

  private eventHandlers: Map<
    keyof EventMap<T, O>,
    Set<(...args: EventMap<T, O>[keyof EventMap<T, O>]) => void>
  > = new Map();

  private eventQueue: Map<
    keyof EventMap<T, O>,
    Array<EventMap<T, O>[keyof EventMap<T, O>]>
  > = new Map();

  constructor(initialValues: T, options: FormOptions = {}) {
    this.initialValues = initialValues;
    this.isEqual = options.isEqual ?? isEqual;
    this.snapshot = initialValues;
    this.fields = this.valuesToFields(initialValues);

    // Set up validation handler
    this.on('validate', () => {
      this.runValidation();
    });
  }

  registerValidator(validator: Validator<T>): void {
    this.validators.push(validator);
  }

  getValue<K extends keyof T>(key: K): T[K] {
    return this.fields[key].value;
  }

  getValues(): T {
    return Object.entries(this.fields).reduce((acc, [key, field]) => {
      acc[key as keyof T] = field.value;
      return acc;
    }, {} as T);
  }

  get<K extends keyof T>(key: K): Field<T[K]> {
    return this.fields[key];
  }

  setValue<K extends keyof T>(key: K, value: T[K]): void {
    if (key in this.fields && this.fields[key].value !== value) {
      this.fields[key].value = value;
      this.fields[key].error = null;
      this.fields[key].isTouched = true;
      this.fields[key].isDirty = !this.isEqual(value, this.snapshot[key]);
      this.notify(key, this.fields[key]);
    }
  }

  setValues(newValues: Partial<T>): void {
    (Object.keys(newValues) as (keyof T)[]).forEach((key) => {
      this.setValue(key, newValues[key] as T[keyof T]);
    });
  }

  touch<K extends keyof T>(key: K): void {
    const field = this.fields[key];
    if (!field.isTouched) {
      field.isTouched = true;
      this.notify(key, field);
    }
  }

  setError<K extends keyof T>(key: K, error: string | null): void {
    if (this.fields[key].error !== error) {
      this.fields[key].error = error;
      this.notify(key, this.fields[key]);
    }
  }

  setErrors(newErrors: Partial<Record<keyof T, string>>): void {
    (Object.keys(this.fields) as (keyof T)[]).forEach((key) => {
      this.setError(key, newErrors[key] || null);
    });
  }

  /**
   * Replaces all values with `snapshot`, clears errors and touched state, and
   * makes `snapshot` the new baseline for `isDirty`.
   */
  reset(snapshot: T): void {
    this.snapshot = snapshot;
    this.fields = this.valuesToFields(snapshot);
    Object.entries(this.fields).forEach(([name, field]) => {
      this.notify(name, field);
    });
  }

  getSlice<K extends keyof T>(keys: readonly K[]): Pick<FieldSet<T>, K> {
    return keys.reduce((acc, key) => {
      acc[key] = this.fields[key];
      return acc;
    }, {} as Pick<FieldSet<T>, K>);
  }

  subscribeField<K extends keyof T>(
    key: K,
    callback: FieldSubscriber<T[K]>
  ): FieldUnsubscribeFn {
    if (!this.fieldSubscribers.has(key)) {
      this.fieldSubscribers.set(key, new Set());
    }

    const subscribers = this.fieldSubscribers.get(key)!;
    subscribers.add(callback as FieldSubscriber<T[keyof T]>);

    return () => {
      subscribers.delete(callback as FieldSubscriber<T[keyof T]>);
    };
  }

  on<E extends keyof EventMap<T, O>>(
    event: E,
    handler: EventHandler<EventMap<T, O>[E]>
  ): EventUnsubscribeFn {
    if (!this.eventHandlers.has(event)) {
      this.eventHandlers.set(event, new Set());
    }

    const handlers = this.eventHandlers.get(event)!;
    handlers.add(handler as (...args: EventMap<T, O>[keyof EventMap<T, O>]) => void);

    // Process queued events when first handler is added
    this.processQueuedEvents(event);

    return () => {
      handlers.delete(
        handler as (...args: EventMap<T, O>[keyof EventMap<T, O>]) => void
      );
    };
  }

  once<E extends keyof EventMap<T, O>>(
    event: E,
    handler: EventHandler<EventMap<T, O>[E]>
  ): void {
    const wrapper = (...args: EventMap<T, O>[E]) => {
      handler(...args);
      this.eventHandlers
        .get(event)
        ?.delete(wrapper as (...args: EventMap<T, O>[keyof EventMap<T, O>]) => void);
    };

    if (!this.eventHandlers.has(event)) {
      this.eventHandlers.set(event, new Set());
    }

    this.eventHandlers
      .get(event)!
      .add(wrapper as (...args: EventMap<T, O>[keyof EventMap<T, O>]) => void);

    // Process queued events when first handler is added
    this.processQueuedEvents(event);
  }

  emit: EmitFn<T, O> = (event, ...args) => {
    this.doEmit(event, ...args);
  };

  emitLater: EmitFn<T, O> = (event, ...args) => {
    setTimeout(() => {
      this.doEmit(event, ...args);
    }, 0);
  };

  private doEmit<E extends keyof EventMap<T, O>>(
    event: E,
    ...args: EventMap<T, O>[E]
  ): void {
    const handlers = this.eventHandlers.get(event);

    if (!handlers || handlers.size === 0) {
      // Queue event if no handlers exist
      if (!this.eventQueue.has(event)) {
        this.eventQueue.set(event, []);
      }
      this.eventQueue.get(event)!.push(args);
    } else {
      // Emit to handlers immediately
      handlers.forEach((handler) => {
        handler(...args);
      });
    }
  }

  private processQueuedEvents<E extends keyof EventMap<T, O>>(event: E): void {
    const queue = this.eventQueue.get(event);
    if (!queue || queue.length === 0) return;

    const handlers = this.eventHandlers.get(event);

    // Process all queued events in FIFO order while handlers exist
    while (queue.length > 0 && handlers && handlers.size > 0) {
      const args = queue.shift()!;
      handlers.forEach((handler) => {
        handler(...args);
      });
    }

    // Clean up empty queue
    if (queue.length === 0) {
      this.eventQueue.delete(event);
    }
  }

  private notify<K extends keyof T>(key: K, field: Field<T[K]>): void {
    const subscribers = this.fieldSubscribers.get(key);
    if (subscribers) {
      subscribers.forEach((callback) => {
        callback(field);
      });
    }
  }

  private valuesToFields(values: T): FieldSet<T> {
    return Object.keys(values).reduce((acc, key) => {
      acc[key as keyof T] = {
        value: values[key as keyof T],
        error: null,
        isTouched: false,
        isDirty: false
      };
      return acc;
    }, {} as FieldSet<T>);
  }

  private async runValidation(): Promise<void> {
    this.isValidating = true;
    this.emit('validationStart');

    const values = this.getValues();
    const errors: Errors<T> = {};
    // Output per validator, by registration index (`NO_OUTPUT` when none).
    const outputs: unknown[] = this.validators.map(() => NO_OUTPUT);

    const collect = (result: ValidatorResult<T>, index: number) => {
      if (isValidatorOutput(result)) {
        outputs[index] = result[OUTPUT];
        if (result.errors) Object.assign(errors, result.errors);
      } else if (result) {
        Object.assign(errors, result);
      }
    };

    const indexed = this.validators.map((validator, index) => ({
      validator,
      index
    }));
    // Partition validators by arity: pure validators vs error-dependent validators
    const pureValidators = indexed.filter(({ validator }) => validator.length < 2);
    const errorDependentValidators = indexed.filter(
      ({ validator }) => validator.length >= 2
    );
    const pending: Array<{ index: number; promise: Promise<ValidatorResult<T>> }> =
      [];

    // Run pure validators first, then call error-dependent validators with
    // the errors collected so far
    for (const { validator, index } of pureValidators) {
      const result = validator(values);
      if (result instanceof Promise) pending.push({ index, promise: result });
      else collect(result, index);
    }
    for (const { validator, index } of errorDependentValidators) {
      const result = validator(values, errors);
      if (result instanceof Promise) pending.push({ index, promise: result });
      else collect(result, index);
    }

    // Wait for all async validators (both pure and error-dependent)
    if (pending.length > 0) {
      const asyncResults = await Promise.all(pending.map((p) => p.promise));
      asyncResults.forEach((result, i) => collect(result, pending[i].index));
    }

    this.isValidating = false;

    if (Object.keys(errors).length > 0) {
      this.emit('validated', values, errors);
    } else {
      // The last registered validator that provided output wins; without
      // any, `parsed` falls back to the raw values.
      const provided = outputs.filter((output) => output !== NO_OUTPUT);
      const parsed = provided.length > 0 ? provided[provided.length - 1] : values;
      this.emit('validated', values, null, parsed as O);
    }
  }
}
