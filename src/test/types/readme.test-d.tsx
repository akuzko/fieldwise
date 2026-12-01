// The main README snippets, type-checked so the docs stay accurate.
// Checked by `npm run typecheck`, never executed.
import React from 'react';
import { z } from 'zod';
import {
  fieldwise,
  logEvents,
  useFieldwise,
  validateOn,
  type FieldApi,
  type FormHooks,
  type FormInstance,
  type PathOf
} from './v2.js';

declare const api: {
  saveUser(user: unknown): Promise<void>;
  save(item: Item): Promise<Item>;
};
declare function isTaken(name: string, options: { signal: AbortSignal }): Promise<boolean>;

/* Quick Start */

const userSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  email: z.email('Invalid email'),
  address: z.object({ city: z.string().min(1, 'City is required') })
});

type UserValues = z.input<typeof userSchema>;

const user = fieldwise<UserValues>({
  name: '',
  email: '',
  address: { city: '' }
}).schema(userSchema);

function TextInput({ label, value, onChange, onBlur, error }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  error: string | null;
}) {
  return (
    <label>
      {label}
      <input value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} />
      {error && <span className="error">{error}</span>}
    </label>
  );
}

export function NameField() {
  const name = user.useField('name');
  return <TextInput label="Name" {...name.input()} />;
}

export function UserForm() {
  const { submit, isSubmitting, formError } = user.useForm();
  return (
    <form onSubmit={submit(async (output) => { await api.saveUser(output); })}>
      <NameField />
      {formError && <p className="error">{formError}</p>}
      <button disabled={isSubmitting}>Save</button>
    </form>
  );
}

/* Validation */

export const checked = fieldwise<UserValues>({ name: '', email: '', address: { city: '' } })
  .schema(userSchema)
  .check('name', async (name, { addError, signal }) => {
    if (await isTaken(name, { signal })) addError('Already taken');
  })
  .check(async (values, { errors, addError }) => {
    if (errors.email || errors.name) return;
    if (values.email.endsWith('@example.com')) addError('email', 'This address is blocked');
  })
  .use(validateOn('change', { afterSubmit: true }));

fieldwise.defaults({ plugins: [logEvents({ only: ['validate', 'validated'] })] });

/* Dirty state */

type Item = { id: number; title: string };
const item = fieldwise<Item>({ id: 1, title: '' });

export function ItemForm() {
  const { submit, reset, isDirty } = item.useForm();
  return (
    <form onSubmit={submit(async (output) => reset(await api.save(output)))}>
      <button disabled={!isDirty}>Save</button>
    </form>
  );
}

/* Reusable components */

type Address = { street: string; city: string };
type Order = { customer: { name: string; email: string }; shipping: Address; kind: 'basic' | 'advanced' };
const order = fieldwise<Order>({
  customer: { name: '', email: '' },
  shipping: { street: '', city: '' },
  kind: 'basic'
});

function AddressFields({ form }: { form: FormHooks<Address> }) {
  const city = form.useField('city');
  return <TextInput label="City" {...city.input()} />;
}

function TextField<T>({ form, path }: { form: FormHooks<T>; path: PathOf<T, string> }) {
  const field = form.useField(path);
  return <span>{String(field.value)}</span>;
}

function TextInputField({ field }: { field: FieldApi<string, string> }) {
  return <TextInput label="Email" {...field.input()} />;
}

export function OrderForm() {
  const { values, i } = order.useForm();
  return (
    <>
      <AddressFields form={order.scope('shipping')} />
      <TextField form={order} path="customer.name" />
      <TextInputField field={order.useField('customer.email')} />
      {values.kind === 'advanced' && <TextInput label="Street" {...i('shipping.street')} />}
    </>
  );
}

/* useFieldwise and plugins */

export function EditItemDialog({ item }: { item: Item }) {
  const form = useFieldwise(() => fieldwise(item), [item.id]);
  const title = form.useField('title');
  return <TextInput label="Title" {...title.input()} />;
}

const persist = (form: FormInstance<Order>) =>
  form.on('change', () => JSON.stringify(form.getValues()));
order.use(persist);
