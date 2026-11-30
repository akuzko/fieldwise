import { describe, it, expect, vi } from 'vitest';
import { createElement } from 'react';
import { act, render, renderHook } from '@testing-library/react';
import { z } from 'zod';
import { FormCore } from '../../core/form.js';
import { FormView } from '../../core/view.js';
import { hooksFor } from '../../react/hooks.js';

type Order = {
  customer: { name: string; email: string };
  shipping: { street: string; city: string };
  items: { sku: string; qty: number }[];
  kind: 'basic' | 'advanced';
};

const initial: Order = {
  customer: { name: 'John', email: 'john@example.com' },
  shipping: { street: 'Main 1', city: 'Kyiv' },
  items: [
    { sku: 'a', qty: 1 },
    { sku: 'b', qty: 2 }
  ],
  kind: 'basic'
};

const setup = () => {
  const form = new FormCore<Order, Order>(initial);
  return { form, hooks: hooksFor(new FormView<Order, Order>(form)) };
};

/** Renders a component that calls `use` and counts its renders. */
const renderCounting = <R,>(use: () => R) => {
  const renders = vi.fn();
  let latest!: R;
  const Component = () => {
    latest = use();
    renders();
    return null;
  };
  render(createElement(Component));
  return { renders, current: () => latest };
};

describe('useField', () => {
  it('returns the field state and updates it', () => {
    const { hooks } = setup();
    const { result } = renderHook(() => hooks.useField('customer.name'));

    expect(result.current).toMatchObject({
      path: 'customer.name',
      value: 'John',
      error: null,
      errorsBelow: {},
      invalid: false,
      isTouched: false,
      isDirty: false
    });

    act(() => result.current.setValue('Jane'));
    expect(result.current).toMatchObject({ value: 'Jane', isDirty: true, isTouched: true });

    act(() => result.current.setValue((previous: unknown) => `${previous}!`));
    expect(result.current.value).toBe('Jane!');
  });

  it('re-renders only for its own path, ancestors and descendants', () => {
    const { hooks, form } = setup();
    const name = renderCounting(() => hooks.useField('customer.name'));
    const customer = renderCounting(() => hooks.useField('customer'));
    const city = renderCounting(() => hooks.useField('shipping.city'));

    act(() => form.setValue('customer.name', 'Jane'));

    expect(name.renders).toHaveBeenCalledTimes(2);
    expect(customer.renders).toHaveBeenCalledTimes(2);
    expect(city.renders).toHaveBeenCalledTimes(1);
  });

  it("doesn't re-render when a change leaves its state equal", () => {
    const { hooks, form } = setup();
    const customer = renderCounting(() => hooks.useField('customer'));

    // The root is an ancestor, so the listener is notified, but the field's
    // own state (value, errors at and below it) is unchanged.
    act(() => form.setError('', 'Could not save'));
    expect(customer.renders).toHaveBeenCalledTimes(1);

    act(() => form.setError('customer.email', 'Taken'));
    expect(customer.renders).toHaveBeenCalledTimes(2);
    expect(customer.current().errorsBelow).toEqual({ email: 'Taken' });
  });

  it('keeps setValue, touch and the result stable across unrelated renders', () => {
    const { hooks } = setup();
    const { result, rerender } = renderHook(() => hooks.useField('customer.name'));
    const first = result.current;

    rerender();

    expect(result.current).toBe(first);
  });

  it('gives input props with errors below the path', () => {
    const { hooks, form } = setup();
    const { result } = renderHook(() => hooks.useField('items'));

    act(() => form.setErrors({ 'items.1.sku': 'Unknown SKU' }));
    const input = result.current.input();

    expect(input).toMatchObject({
      name: 'items',
      value: initial.items,
      error: null,
      errorsBelow: { '1.sku': 'Unknown SKU' }
    });
    act(() => input.onBlur());
    expect(result.current.isTouched).toBe(true);
    act(() => input.onChange([]));
    expect(result.current.value).toEqual([]);
  });

  it('follows a path that changes between renders', () => {
    const { hooks } = setup();
    const { result, rerender } = renderHook(
      ({ index }) => hooks.useField(`items.${index}.sku`),
      { initialProps: { index: 0 } }
    );

    rerender({ index: 1 });

    expect(result.current.value).toBe('b');
  });
});

describe('useSlice', () => {
  it('subscribes to the given paths only', () => {
    const { hooks, form } = setup();
    const slice = renderCounting(() =>
      hooks.useSlice(['customer.name', 'items.0.sku'])
    );

    act(() => form.setValue('shipping.city', 'Lviv'));
    expect(slice.renders).toHaveBeenCalledTimes(1);

    act(() => form.setValue('items.0.sku', 'z'));
    expect(slice.renders).toHaveBeenCalledTimes(2);
    expect(slice.current().fields['items.0.sku'].value).toBe('z');
  });

  it("doesn't resubscribe for an inline array literal", () => {
    const { hooks, form } = setup();
    const subscribe = vi.spyOn(form.store, 'subscribe');
    const { rerender } = renderHook(() => hooks.useSlice(['customer.name']));
    const calls = subscribe.mock.calls.length;

    rerender();
    rerender();

    expect(subscribe.mock.calls.length).toBe(calls);
  });

  it('provides i() for its paths and the form commands', () => {
    const { hooks } = setup();
    const { result } = renderHook(() => hooks.useSlice(['customer.email']));

    act(() => result.current.i('customer.email').onChange('x@y.z'));
    expect(result.current.fields['customer.email'].value).toBe('x@y.z');

    act(() => result.current.setValue('customer.email', 'a@b.c'));
    expect(result.current.fields['customer.email'].value).toBe('a@b.c');
  });
});

describe('useForm', () => {
  it('returns the whole form state and re-renders on any change', () => {
    const { hooks } = setup();
    const { result } = renderHook(() => hooks.useForm());

    expect(result.current).toMatchObject({
      values: initial,
      errors: {},
      formError: null,
      isValid: true,
      isDirty: false,
      isTouched: false,
      isValidating: false,
      isSubmitting: false,
      submitCount: 0
    });

    act(() => result.current.setValue('kind', 'advanced'));
    expect(result.current.values.kind).toBe('advanced');
    expect(result.current.isDirty).toBe(true);

    act(() => result.current.setErrors([{ message: 'Could not save' }]));
    expect(result.current.formError).toBe('Could not save');
    expect(result.current.isValid).toBe(false);
  });

  it('provides i() for any path, e.g. a conditionally shown field', () => {
    const { hooks } = setup();
    const { result } = renderHook(() => hooks.useForm());

    act(() => result.current.i('shipping.street').onChange('Side 2'));

    expect(result.current.values.shipping.street).toBe('Side 2');
    expect(result.current.i('shipping.street').value).toBe('Side 2');
  });

  it('submits through the form', async () => {
    const { hooks, form } = setup();
    form.addStep({
      kind: 'schema',
      schema: z.object({ customer: z.object({ name: z.string().min(1, 'Required') }) })
    });
    const { result } = renderHook(() => hooks.useForm());
    const onValid = vi.fn();

    act(() => result.current.setValue('customer.name', ''));
    await act(() => result.current.submit(onValid)());

    expect(onValid).not.toHaveBeenCalled();
    expect(result.current.errors).toEqual({ 'customer.name': 'Required' });
    expect(result.current.submitCount).toBe(1);
  });
});

describe('useArray', () => {
  it('lists items with stable keys and re-renders only on structural changes', () => {
    const { hooks, form } = setup();
    const items = renderCounting(() => hooks.useArray('items'));
    const [a, b] = items.current().items.map((item) => item.key);

    expect(items.current().items).toEqual([
      { key: a, index: 0, path: 'items.0' },
      { key: b, index: 1, path: 'items.1' }
    ]);

    act(() => form.setValue('items.0.qty', 5));
    expect(items.renders).toHaveBeenCalledTimes(1);

    act(() => items.current().move(0, 1));
    expect(items.renders).toHaveBeenCalledTimes(2);
    expect(items.current().items.map((item) => item.key)).toEqual([b, a]);

    act(() => items.current().append({ sku: 'c', qty: 1 }));
    expect(items.current().items).toHaveLength(3);
    expect(form.getValue('items.2.sku')).toBe('c');
  });
});

describe('scope', () => {
  it('gives the same hooks with paths relative to the scope', () => {
    const { hooks, form } = setup();
    const shipping = hooks.scope('shipping');
    expect(hooks.scope('shipping')).toBe(shipping);

    const { result } = renderHook(() => shipping.useField('city'));
    act(() => result.current.setValue('Lviv'));

    expect(form.getValue('shipping.city')).toBe('Lviv');
  });

  it('scopes useForm: values, errors, dirty state and commands', async () => {
    const { hooks, form } = setup();
    const { result } = renderHook(() => hooks.scope('shipping').useForm());

    act(() => form.setErrors({ 'shipping.city': 'Unknown city', 'customer.name': 'x' }));
    expect(result.current.values).toBe(initial.shipping);
    expect(result.current.errors).toEqual({ city: 'Unknown city' });
    expect(result.current.isValid).toBe(false);

    act(() => result.current.setValue('street', 'Side 2'));
    expect(result.current.isDirty).toBe(true);

    act(() => result.current.setErrors({ street: 'Too short' }));
    expect(form.getState().errors).toEqual({
      'shipping.street': 'Too short',
      'customer.name': 'x'
    });

    // Resetting the scope reverts only this part.
    act(() => result.current.reset());
    expect(result.current.values).toEqual(initial.shipping);
    expect(result.current.isDirty).toBe(false);
    expect(form.getState().errors).toEqual({ 'customer.name': 'x' });
  });

  it("doesn't re-render a scoped useForm for changes elsewhere", () => {
    const { hooks, form } = setup();
    const shipping = renderCounting(() => hooks.scope('shipping').useForm());

    act(() => form.setValue('customer.name', 'Jane'));

    expect(shipping.renders).toHaveBeenCalledTimes(1);
  });

  it('nests and works with arrays', () => {
    const { hooks } = setup();
    const { result } = renderHook(() => hooks.scope('items').scope('1').useField('sku'));

    expect(result.current.value).toBe('b');
  });
});
