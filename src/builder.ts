/**
 * `fieldwise()` and the form builder: the typed entry point over `FormCore`.
 */
import { FormCore, type PluginFn } from './core/form.js';
import type { StandardSchemaV1 } from './types/standardSchema.js';
import { FormView } from './core/view.js';
import { hooksFor, type BoundHooks } from './react/hooks.js';
import type {
  Fieldwise,
  FieldwiseDefaults,
  FieldwiseOptions,
  FormBuilder as TypedFormBuilder
} from './types/api.js';

let defaults: FieldwiseDefaults = {};

/**
 * Runtime builder. Exposed through the `FormBuilder` type, which adds typed
 * paths; here paths are plain strings.
 */
export class Builder<T = any, O = any> {
  readonly core: FormCore<T, O>;
  readonly view: FormView<T, O>;
  readonly useForm: BoundHooks['useForm'];
  readonly useField: BoundHooks['useField'];
  readonly useSlice: BoundHooks['useSlice'];
  readonly useArray: BoundHooks['useArray'];
  readonly scope: BoundHooks['scope'];
  private readonly bound: BoundHooks;

  constructor(initialValues: T, options: FieldwiseOptions = {}) {
    this.core = new FormCore<T, O>(initialValues, {
      isEqual: options.isEqual ?? defaults.isEqual
    });
    for (const plugin of defaults.plugins ?? []) {
      this.core.use(plugin as unknown as PluginFn<T, O>);
    }
    this.view = new FormView<T, O>(this.core);
    this.bound = hooksFor(this.view);
    ({
      useForm: this.useForm,
      useField: this.useField,
      useSlice: this.useSlice,
      useArray: this.useArray,
      scope: this.scope
    } = this.bound);
  }

  schema(schema: StandardSchemaV1): this {
    this.core.addStep({ kind: 'schema', schema });
    return this;
  }

  check(
    pathOrCheck: string | ((values: T, context: any) => void | Promise<void>),
    fieldCheck?: (value: unknown, context: any) => void | Promise<void>
  ): this {
    if (typeof pathOrCheck === 'function') {
      this.core.addStep({ kind: 'check', check: pathOrCheck });
    } else {
      this.core.addStep({ kind: 'field', path: pathOrCheck, check: fieldCheck! });
    }
    return this;
  }

  use(plugin: PluginFn<T, O>): this {
    this.core.use(plugin);
    return this;
  }

  hooks(): BoundHooks {
    return this.bound;
  }
}

function createForm<T extends object>(
  initialValues: T,
  options?: FieldwiseOptions
): TypedFormBuilder<T, T> {
  return new Builder(initialValues, options) as unknown as TypedFormBuilder<T, T>;
}

/**
 * Creates a form builder:
 *
 * ```ts
 * const order = fieldwise(initialValues).schema(orderSchema);
 * const name = order.useField('customer.name');
 * ```
 */
export const fieldwise: Fieldwise = Object.assign(createForm, {
  /**
   * Sets options and plugins for every form created afterwards; replaces the
   * previous defaults.
   */
  defaults(next: FieldwiseDefaults): void {
    defaults = { ...next };
  }
});
