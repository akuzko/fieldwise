// Type-level tests: checked by `tsc -p prototype/v2`, never executed.
import { expectTypeOf } from 'vitest';
import { z } from 'zod';
import {
  fieldwise,
  useFieldwise,
  type Errors,
  type ErrorMap,
  type FieldApi,
  type FormHooks,
  type FormInstance,
  type PathOf,
  type ValidationResult
} from './v2.js';

/* -------------------------------------------------------------------------- */
/* A nested form validated by a schema                                        */
/* -------------------------------------------------------------------------- */

const address = z.object({
  street: z.string().min(1),
  city: z.string().min(1)
});

const orderSchema = z.object({
  customer: z.object({ name: z.string().trim().min(1), email: z.email() }),
  shipping: address,
  billing: address.optional(),
  items: z
    .array(
      z.object({
        sku: z.string(),
        qty: z.coerce.number().int().positive(),
        tags: z.array(z.string())
      })
    )
    .min(1),
  notes: z.string().default('')
});

type OrderValues = z.input<typeof orderSchema>;
type OrderOutput = z.output<typeof orderSchema>;

const initial: OrderValues = {
  customer: { name: '', email: '' },
  shipping: { street: '', city: '' },
  items: [{ sku: '', qty: '1', tags: [] }]
};

const order = fieldwise(initial).schema(orderSchema);

function OrderForm() {
  const { values, errors, formError, isDirty, submit } = order.useForm();
  expectTypeOf(values).toEqualTypeOf<OrderValues>();
  expectTypeOf(isDirty).toEqualTypeOf<boolean>();
  expectTypeOf(formError).toEqualTypeOf<string | null>();
  expectTypeOf(errors['customer.email']).toEqualTypeOf<string | undefined>();
  expectTypeOf(errors['items.0.qty']).toEqualTypeOf<string | undefined>();
  expectTypeOf(errors['']).toEqualTypeOf<string | undefined>();

  // `output` is the schema output: coerced, defaulted, trimmed.
  submit(async (output, raw) => {
    expectTypeOf(output).toEqualTypeOf<OrderOutput>();
    expectTypeOf(output.items[0].qty).toEqualTypeOf<number>();
    expectTypeOf(output.notes).toEqualTypeOf<string>();
    expectTypeOf(raw).toEqualTypeOf<OrderValues>();
  });
}

function CustomerName() {
  const name = order.useField('customer.name');
  expectTypeOf(name.value).toEqualTypeOf<string>();
  name.setValue('Jane');
  name.setValue((previous) => previous.trim());
  // @ts-expect-error a string field takes strings
  name.setValue(1);
  // @ts-expect-error unknown path
  order.useField('customer.nmae');
}

function BillingCity() {
  // Under an optional parent the value may be missing.
  const city = order.useField('billing.city');
  expectTypeOf(city.value).toEqualTypeOf<string | undefined>();
}

function Items() {
  const items = order.useArray('items');
  expectTypeOf(items.items[0].path).toEqualTypeOf<`items.${number}`>();
  items.append({ sku: '', qty: '1', tags: [] });
  // @ts-expect-error missing fields
  items.append({ sku: '' });
  // @ts-expect-error not an array
  order.useArray('customer');

  return items.items.map((item) => ItemRow(item.index));
}

function ItemRow(index: number) {
  // Paths built from a number are checked and typed.
  const qty = order.useField(`items.${index}.qty`);
  // zod 4 types `z.coerce.number()` input as `unknown`.
  expectTypeOf(qty.value).toEqualTypeOf<unknown>();
  const tags = order.useArray(`items.${index}.tags`);
  tags.append('new');
  // @ts-expect-error tags are strings
  tags.append(1);
}

function Summary() {
  const { fields, setValue } = order.useSlice([
    'customer.name',
    'items.0.sku',
    'shipping'
  ]);
  expectTypeOf(fields['customer.name'].value).toEqualTypeOf<string>();
  expectTypeOf(fields['items.0.sku'].value).toEqualTypeOf<string>();
  expectTypeOf(fields.shipping.value).toEqualTypeOf<{
    street: string;
    city: string;
  }>();
  // @ts-expect-error not subscribed
  fields['customer.email'];

  setValue('shipping.city', 'Kyiv');
  // @ts-expect-error wrong value type for the path
  setValue('shipping.city', 1);
}

/* -------------------------------------------------------------------------- */
/* Reusable components                                                        */
/* -------------------------------------------------------------------------- */

type Address = { street: string; city: string };

// 1. Scope: a component for an Address, used wherever one is nested.
function AddressFields({ form }: { form: FormHooks<Address> }) {
  const city = form.useField('city');
  expectTypeOf(city.value).toEqualTypeOf<string>();
}

AddressFields({ form: order.scope('shipping') });
AddressFields({ form: order.scope('billing') }); // optional: NonNullable
// @ts-expect-error customer is not an Address
AddressFields({ form: order.scope('customer') });

// 2. Typed path props: a text input for any string path of any form.
function TextField<T>(props: {
  form: FormHooks<T, unknown>;
  path: PathOf<T, string>;
}) {
  const field = props.form.useField(props.path);
  // In generic code `PathValue<T, P>` stays unresolved, so components that
  // need the value type take it as a type argument instead (see below).
  return field;
}

TextField({ form: order, path: 'customer.name' });
TextField({ form: order, path: `items.${0}.sku` });
// @ts-expect-error qty is string | number
TextField({ form: order, path: 'items.0.qty' });

// 3. Taking an already-subscribed field: no generic form type needed at all.
function TextInput({ field }: { field: FieldApi<string, string> }) {
  field.setValue('x');
}

function CustomerEmail() {
  // `customer.email` is `string` in the zod input.
  TextInput({ field: order.useField('customer.email') });
  // @ts-expect-error a number field is not a string field
  TextInput({ field: fieldwise({ age: 1 }).useField('age') });
}

/* -------------------------------------------------------------------------- */
/* Validation and errors                                                      */
/* -------------------------------------------------------------------------- */

async function validation() {
  const result = await order.useForm().validate();
  expectTypeOf(result).toEqualTypeOf<
    ValidationResult<OrderValues, OrderOutput>
  >();
  if (result.valid) {
    expectTypeOf(result.output).toEqualTypeOf<OrderOutput>();
  } else {
    expectTypeOf(result.errors).toEqualTypeOf<ErrorMap<OrderValues>>();
  }
}

function serverErrors() {
  const { setErrors, setError } = order.useForm();
  // Server errors are plain JSON keyed by path.
  setErrors({ 'customer.email': 'Taken', 'items.2.sku': 'Unknown', '': 'Try again' });
  // @ts-expect-error unknown path
  setErrors({ 'customer.phone': 'Invalid' });
  setError('', 'Could not save');
  // Issue lists from an API (or any schema library) are accepted as they are.
  setErrors([
    { path: ['tags', 2], message: 'already taken' },
    { path: ['headers', 'X-Token'], message: 'Invalid token' },
    { message: 'Could not save' }
  ]);
  const apiIssues: { path: (string | number)[]; message: string }[] = [];
  setErrors(apiIssues);
  // @ts-expect-error an issue needs a message
  setErrors([{ path: ['tags'] }]);
  // From an untyped response: cast, or a runtime-checked helper.
  const fromServer: Record<string, string> = {};
  setErrors(fromServer as Errors<OrderValues>);
}

// Custom validators report errors; they don't change the output type.
const withCustom = order.check((values, { addError }) => {
  if (values.items.length > 10) addError('items', 'Too many items');
});
expectTypeOf(withCustom).toEqualTypeOf<typeof order>();

order.check(async (values, { addError }) => {
  await Promise.resolve();
  values.items.forEach((item, index) => {
    if (!item.sku) addError(`items.${index}.sku`, 'Required');
  });
  addError('', 'Something about the whole order');
  // @ts-expect-error unknown path
  addError('customer.phone', 'Invalid');
});

/* -------------------------------------------------------------------------- */
/* Schema input compatibility                                                 */
/* -------------------------------------------------------------------------- */

const person = z.object({ name: z.string(), age: z.coerce.number() });

// Coerced fields accept anything the coercion accepts.
fieldwise({ name: '', age: '' }).schema(person);
fieldwise({ name: '', age: 0 }).schema(person);
// @ts-expect-error name must be a string
fieldwise({ name: 0, age: 0 }).schema(person);
// @ts-expect-error missing field
fieldwise({ name: '' }).schema(z.object({ name: z.string(), age: z.number() }));

// Without a schema the output is the values.
const plain = fieldwise({ name: '' });
plain.useForm().submit((output) => {
  expectTypeOf(output).toEqualTypeOf<{ name: string }>();
});

/* -------------------------------------------------------------------------- */
/* Plugins and useFieldwise                                                   */
/* -------------------------------------------------------------------------- */

order.use((form) => {
  form.setValue('customer.name', 'Jane');
  return form.on('change', ({ path }) => {
    expectTypeOf(path).toEqualTypeOf<
      Parameters<typeof form.touch>[0]
    >();
  });
});

// A plugin typed without the output type works with any output.
const persist = (form: FormInstance<OrderValues>) =>
  form.on('change', () => JSON.stringify(form.getValues()));
order.use(persist);
fieldwise(initial).use(persist);
// @ts-expect-error a plugin for other values
order.use((_form: FormInstance<{ other: string }>) => {});

function Dialog({ id }: { id: number }) {
  const form = useFieldwise(
    () => fieldwise({ id, title: '', tags: [] as string[] }).schema(
      z.object({ id: z.number(), title: z.string().min(1), tags: z.array(z.string()) })
    ),
    [id]
  );
  expectTypeOf(form.values.tags).toEqualTypeOf<string[]>();
  form.useArray('tags').append('x');
  form.submit((output) => {
    expectTypeOf(output.title).toEqualTypeOf<string>();
  });
}

export {
  OrderForm,
  CustomerName,
  BillingCity,
  Items,
  Summary,
  CustomerEmail,
  validation,
  serverErrors,
  Dialog
};
