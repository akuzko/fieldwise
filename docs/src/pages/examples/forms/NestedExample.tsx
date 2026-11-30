import { useRef } from 'react';
import { fieldwise, type FormHooks } from 'fieldwise';
import { z } from 'zod';
import { Input } from '~/components/Input';
import { CodeBlock } from '~/components/CodeBlock';

const addressSchema = z.object({
  street: z.string().min(1, 'Street is required'),
  city: z.string().min(1, 'City is required')
});

const orderSchema = z.object({
  customer: z.object({ name: z.string().min(1, 'Name is required') }),
  shipping: addressSchema,
  billing: addressSchema,
  items: z
    .array(
      z.object({
        sku: z.string().min(1, 'SKU is required'),
        qty: z.coerce.number().int().positive('Quantity must be positive')
      })
    )
    .min(1, 'Add at least one item')
});

type Address = z.input<typeof addressSchema>;
type OrderValues = z.input<typeof orderSchema>;

const emptyAddress: Address = { street: '', city: '' };

const order = fieldwise<OrderValues>({
  customer: { name: '' },
  shipping: emptyAddress,
  billing: emptyAddress,
  items: [{ sku: '', qty: '1' }]
}).schema(orderSchema);

// One component for any nested address.
function AddressFields({ form, title }: { form: FormHooks<Address>; title: string }) {
  const street = form.useField('street');
  const city = form.useField('city');
  return (
    <fieldset className="slice-section">
      <legend>{title}</legend>
      <div className="form-group">
        <label>Street</label>
        <Input {...street.input()} placeholder="Street" />
      </div>
      <div className="form-group">
        <label>City</label>
        <Input {...city.input()} placeholder="City" />
      </div>
    </fieldset>
  );
}

function ItemRow({ index, onRemove }: { index: number; onRemove: () => void }) {
  const sku = order.useField(`items.${index}.sku`);
  const qty = order.useField(`items.${index}.qty`);
  const renders = useRef(1);
  return (
    <div className="form-group">
      <small>Row renders: {renders.current++}</small>
      <Input {...sku.input()} placeholder="SKU" />
      <Input {...qty.input()} placeholder="Quantity" />
      <button type="button" onClick={onRemove}>
        Remove
      </button>
    </div>
  );
}

function Items() {
  const items = order.useArray('items');
  const { error } = order.useField('items');
  return (
    <fieldset className="slice-section">
      <legend>Items</legend>
      {items.items.map((item) => (
        <ItemRow key={item.key} index={item.index} onRemove={() => items.remove(item.index)} />
      ))}
      {error && <span className="error">{error}</span>}
      <button type="button" onClick={() => items.append({ sku: '', qty: '1' })}>
        Add item
      </button>
    </fieldset>
  );
}

function CustomerName() {
  const name = order.useField('customer.name');
  return (
    <div className="form-group">
      <label>Customer name</label>
      <Input {...name.input()} placeholder="Name (try 'taken')" />
    </div>
  );
}

// Simulates a server that rejects some values after validation passed.
const saveOrder = async (output: z.output<typeof orderSchema>) => {
  await new Promise((resolve) => setTimeout(resolve, 300));
  const issues = [];
  if (output.customer.name === 'taken') {
    issues.push({ path: ['customer', 'name'], message: 'This customer already has an order' });
  }
  output.items.forEach((item, index) => {
    if (item.sku === 'X') issues.push({ path: ['items', index, 'sku'], message: 'Unknown SKU' });
  });
  return issues;
};

export default function NestedExample() {
  const { submit, setErrors, isSubmitting, formError, values } = order.useForm();

  return (
    <div className="example">
      <form
        onSubmit={submit(async (output) => {
          const issues = await saveOrder(output);
          if (issues.length > 0) {
            setErrors([...issues, { path: [], message: 'Please fix the errors below' }]);
          } else {
            alert('Saved!');
          }
        })}
      >
        <CustomerName />
        <AddressFields form={order.scope('shipping')} title="Shipping address" />
        <AddressFields form={order.scope('billing')} title="Billing address" />
        <Items />
        {formError && <p className="error">{formError}</p>}
        <button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Saving...' : 'Save order'}
        </button>
      </form>

      <div className="preview">
        <h4>Current Values:</h4>
        <pre>{JSON.stringify(values, null, 2)}</pre>
      </div>

      <CodeBlock
        title="Nested Values, Arrays and Server Errors"
        code={`const order = fieldwise<OrderValues>(initialValues).schema(orderSchema);

// One component for any nested address
function AddressFields({ form }: { form: FormHooks<Address> }) {
  const city = form.useField('city'); // paths relative to the address
  return <Input {...city.input()} />;
}

<AddressFields form={order.scope('shipping')} />
<AddressFields form={order.scope('billing')} />

// Arrays with stable keys
function Items() {
  const items = order.useArray('items');
  return items.items.map((item) => (
    <ItemRow key={item.key} index={item.index} onRemove={() => items.remove(item.index)} />
  ));
}

function ItemRow({ index }: { index: number }) {
  const sku = order.useField(\`items.\${index}.sku\`); // typed template-literal path
  return <Input {...sku.input()} />;
}

// Server errors: a list of issues with array paths, applied as they are
const { submit, setErrors } = order.useForm();

<form onSubmit={submit(async (output) => {
  const issues = await saveOrder(output);
  // e.g. [{ path: ['items', 2, 'sku'], message: 'Unknown SKU' }]
  if (issues.length > 0) setErrors(issues);
})} />`}
      />
    </div>
  );
}
