import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { Form } from './Form';
import logFormEvents from './logFormEvents';
import changeHandlers from './changeHandlers';
import errorHandlers from './errorHandlers';

import type { Values, FieldSet, EmitFn, FieldUnsubscribeFn } from './Form';

type EmitFnEnhanced<T extends Values> = EmitFn<T> & {
  later: EmitFn<T>;
};

type FormCommons<T extends Values> = {
  emit: EmitFnEnhanced<T>;
  once: typeof Form.prototype.once;
  isTouched: boolean;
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

type PluginFunction<T extends Values, TArgs extends unknown[] = []> = (
  form: Form<T>,
  ...args: TArgs
) => void;

export class FormBuilder<T extends Values> {
  private form: Form<T>;
  private allKeys: (keyof T)[];

  constructor(initialValues: T) {
    this.form = new Form<T>(initialValues);
    this.allKeys = Object.keys(initialValues) as (keyof T)[];
    if (Form.debugMode) {
      logFormEvents(this.form);
    }
    changeHandlers(this.form);
    errorHandlers(this.form);
  }

  get useSlice(): FormHooks<T>['useSlice'] {
    return (keysArg) => {
      // Key the subscription on the contents of `keys`, not the array identity,
      // so an inline literal like `useSlice(['a', 'b'])` doesn't resubscribe on
      // every render.
      const keysId = JSON.stringify(keysArg);
      const keys = useMemo(() => keysArg, [keysId]);

      const [fields, setFields] = useState(() => this.form.getSlice(keys));
      const [isValidating, setIsValidating] = useState(this.form.isValidating);
      const fieldsKeysId = useRef(keysId);

      useEffect(() => {
        const unsubscribers: FieldUnsubscribeFn[] = [];

        const updateFields = () => {
          setFields(this.form.getSlice(keys));
        };

        // The set of keys changed since `fields` was built: refresh it now
        // instead of waiting for the next field notification.
        if (fieldsKeysId.current !== keysId) {
          fieldsKeysId.current = keysId;
          updateFields();
        }

        keys.forEach((key) => {
          const unsubscribe = this.form.subscribeField(key, updateFields);
          unsubscribers.push(unsubscribe);
        });

        const unsubscribeValidationStart = this.form.on('validationStart', () =>
          setIsValidating(true)
        );
        const unsubscribeValidated = this.form.on('validated', () => {
          setIsValidating(false);
        });

        return () => {
          unsubscribers.forEach((unsubscribe) => unsubscribe());
          unsubscribeValidationStart();
          unsubscribeValidated();
        };
      }, [keys, keysId]);

      const emit: EmitFnEnhanced<T> = useMemo(() => {
        const emitFn = this.form.emit.bind(this.form);

        return Object.assign(emitFn, {
          later: this.form.emitLater.bind(this.form)
        });
      }, []);
      const once = useMemo(() => this.form.once.bind(this.form), []);
      // Derived from `fields` (which changes on every field notification) so it
      // stays current now that `keys` is stable across renders.
      const isTouched = useMemo(() => {
        return keys.some((key) => this.form.get(key).isTouched);
      }, [keys, fields]);

      const inputProps = useCallback(
        <K extends keyof T>(name: K): InputProps<K, T[K]> => {
          const field = fields[name as unknown as keyof typeof fields];
          return {
            name,
            value: field.value as unknown as T[K],
            onChange: (value: T[K]) => {
              this.form.emit('change', name, value);
            },
            error: field.error
          };
        },
        [fields]
      );

      return { fields, isTouched, isValidating, emit, once, i: inputProps };
    };
  }

  get useForm(): FormHooks<T>['useForm'] {
    return () => {
      return this.useSlice(this.allKeys) as FormCommons<T> & { fields: FieldSet<T> };
    };
  }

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

export const fieldwise = <T extends Values>(
  initialValues: T
): FormBuilder<T> => {
  return new FormBuilder<T>(initialValues);
};

export const getValues = <T extends Values>(fields: Form<T>['fields']): T => {
  return Object.entries(fields).reduce((acc, [key, field]) => {
    acc[key as keyof T] = field.value;
    return acc;
  }, {} as T);
};
