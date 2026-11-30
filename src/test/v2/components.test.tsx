import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import { act, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { Builder } from '../../builder.js';
import { z } from 'zod';
import { fieldwise, type FormHooks } from '../../index.js';

/** The runtime form behind a builder, for reading state outside React. */
const coreOf = (builder: unknown) => (builder as Builder).core;

type Address = { street: string; city: string };
type Order = {
  customer: { name: string };
  shipping: Address;
  items: { sku: string }[];
};

const initial: Order = {
  customer: { name: '' },
  shipping: { street: '', city: '' },
  items: [{ sku: 'a' }, { sku: 'b' }, { sku: 'c' }]
};

/** A controlled text input bound through `input()` props. */
const TextInput = (props: {
  label: string;
  value: unknown;
  onChange: (value: string) => void;
  onBlur: () => void;
  error: string | null;
}) =>
  h(
    'label',
    null,
    props.label,
    h('input', {
      'aria-label': props.label,
      value: String(props.value ?? ''),
      onChange: (event: { target: { value: string } }) => props.onChange(event.target.value),
      onBlur: props.onBlur
    }),
    props.error && h('span', { role: 'alert' }, props.error)
  );

describe('controlled inputs', () => {
  it('update on every keystroke and show errors after validation', async () => {
    const order = fieldwise(initial).schema(
      z.object({ customer: z.object({ name: z.string().min(3, 'Too short') }) })
    );
    const Name = () => {
      const name = order.useField('customer.name');
      return h(TextInput, { label: 'Name', ...name.input() });
    };
    const Submit = () => {
      const { submit } = order.useForm();
      return h('button', { onClick: submit(() => {}) }, 'Save');
    };
    render(h('div', null, h(Name), h(Submit)));
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Name'), 'Jo');
    expect(screen.getByLabelText('Name')).toHaveValue('Jo');

    await user.click(screen.getByText('Save'));
    expect(screen.getByRole('alert')).toHaveTextContent('Too short');

    // Editing clears the error.
    await user.type(screen.getByLabelText('Name'), 'e');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('reusable sub-forms', () => {
  it('bind the same component to different scopes', async () => {
    const order = fieldwise({ ...initial, billing: { street: '', city: '' } });
    const AddressFields = ({ form, label }: { form: FormHooks<Address>; label: string }) => {
      const city = form.useField('city');
      return h(TextInput, { ...city.input(), label: `${label} city` });
    };
    render(
      h(
        'div',
        null,
        h(AddressFields, { form: order.scope('shipping'), label: 'Shipping' }),
        h(AddressFields, { form: order.scope('billing'), label: 'Billing' })
      )
    );

    await userEvent.setup().type(screen.getByLabelText('Billing city'), 'Lviv');

    const result = coreOf(order).getValues() as Order & { billing: Address };
    expect(result.billing.city).toBe('Lviv');
    expect(result.shipping.city).toBe('');
  });
});

describe('array rows', () => {
  it('keep their DOM nodes when other rows are removed or moved', () => {
    const order = fieldwise(initial);
    const Row = ({ index }: { index: number }) => {
      const sku = order.useField(`items.${index}.sku`);
      return h('input', { 'aria-label': `sku ${sku.value}`, value: sku.value, readOnly: true });
    };
    let items!: ReturnType<typeof order.useArray<'items'>>;
    const Items = () => {
      items = order.useArray('items');
      return h(
        'div',
        null,
        items.items.map((item) => h(Row, { key: item.key, index: item.index }))
      );
    };
    render(h(Items));
    const nodeC = screen.getByLabelText('sku c');

    act(() => items.remove(0));
    expect(screen.getByLabelText('sku c')).toBe(nodeC);

    act(() => items.move(1, 0));
    expect(screen.getByLabelText('sku c')).toBe(nodeC);
    expect(screen.getAllByRole('textbox').map((input) => (input as HTMLInputElement).value)).toEqual([
      'c',
      'b'
    ]);
  });
});

describe('isValidating', () => {
  it('is shown while an async check runs', async () => {
    let finish!: () => void;
    const order = fieldwise(initial).check(
      'customer.name',
      () => new Promise<void>((resolve) => (finish = resolve))
    );
    const Status = () => {
      const { isValidating } = order.useForm();
      return h('p', null, isValidating ? 'Checking…' : 'Idle');
    };
    render(h(Status));
    let run!: Promise<unknown>;

    act(() => {
      run = coreOf(order).validate();
    });
    expect(screen.getByText('Checking…')).toBeTruthy();

    await act(async () => {
      finish();
      await run;
    });
    expect(screen.getByText('Idle')).toBeTruthy();
  });
});
